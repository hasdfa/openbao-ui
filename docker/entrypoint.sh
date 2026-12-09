#!/bin/sh
# Boots OpenBao (background) and the Next.js server (foreground) in one image.
set -eu
ulimit -c 0

OPENBAO_ADDR="${OPENBAO_ADDR:-http://127.0.0.1:8200}"

# --- one-time `file` -> raft storage migration -----------------------------
#
# OpenBao 2.7 dropped the `file` storage backend. Volumes written by older
# images keep file-backend data at the root of /bao/file (core/, sys/, logical/,
# ...), which 2.7 refuses to start on. Before starting the server, copy it into
# raft with a 2.6.x `bao` bundled only for this (`bao-legacy`). Unseal keys and
# the root token are unchanged: the data is copied still encrypted.
#
# Safe to interrupt: the source is never modified (only moved aside, one
# rename per entry), a raft directory without the completion marker is treated
# as a partial copy and redone, and the server never starts until the copy is
# complete. The old data stays in legacy-file/ as a rollback copy.
DATA_DIR=/bao/file
RAFT_DIR="$DATA_DIR/raft"
LEGACY_DIR="$DATA_DIR/legacy-file"
MIGRATED_MARKER="$DATA_DIR/.migrated-to-raft"

migrate_legacy_file_storage() {
  [ -e "$MIGRATED_MARKER" ] && return 0
  # `core/` holds the seal config; a file-backend volume always has it.
  [ -d "$DATA_DIR/core" ] || [ -d "$LEGACY_DIR/core" ] || return 0

  # Child namespaces break after this migration: OpenBao converts only the
  # root mount table, and every boot after the first panics ("token store does
  # not exist", openbao/openbao#3921). Refuse before touching anything.
  for ns_dir in "$DATA_DIR/namespaces" "$LEGACY_DIR/namespaces"; do
    if [ -d "$ns_dir" ] && [ -n "$(find "$ns_dir" -type f | head -n1)" ]; then
      echo "[entrypoint] $DATA_DIR has child namespaces, which OpenBao can't yet migrate off \`file\` storage safely (openbao/openbao#3921). Keep this volume on an image with OpenBao 2.6.x." >&2
      exit 1
    fi
  done

  if ! command -v bao-legacy >/dev/null 2>&1; then
    echo "[entrypoint] $DATA_DIR holds \`file\` storage, which this OpenBao can't read, and no bao-legacy binary is available to migrate it" >&2
    exit 1
  fi
  echo "[entrypoint] migrating \`file\` storage to raft ($(bao-legacy version | head -n1))"

  # Move the file-backend tree aside so the migration's walk only sees storage
  # (not audit.log, ui.db or raft/). Backend entries are directories and
  # `_`-prefixed key files.
  mkdir -p "$LEGACY_DIR"
  for entry in "$DATA_DIR"/* "$DATA_DIR"/_*; do
    [ -e "$entry" ] || continue
    name="${entry##*/}"
    case "$name" in raft | legacy-file | lost+found) continue ;; esac
    if [ -d "$entry" ] || [ "${name#_}" != "$name" ]; then
      mv "$entry" "$LEGACY_DIR/"
    fi
  done

  rm -rf "$RAFT_DIR"
  mkdir -p "$RAFT_DIR"
  cat > /tmp/migrate.hcl <<EOF
storage_source "file" {
  path = "$LEGACY_DIR"
}
storage_destination "raft" {
  path    = "$RAFT_DIR"
  node_id = "openbao-ui"
}
cluster_addr = "http://127.0.0.1:8201"
EOF
  bao-legacy operator migrate -config=/tmp/migrate.hcl
  touch "$MIGRATED_MARKER"
  echo "[entrypoint] migration complete; the old files are kept in $LEGACY_DIR"
}

start_openbao() {
  if [ "${BAO_DEV:-0}" = "1" ]; then
    : "${BAO_DEV_ROOT_TOKEN_ID:?BAO_DEV_ROOT_TOKEN_ID is required when BAO_DEV=1}"
    echo "[entrypoint] starting OpenBao in DEV mode"
    # OpenBao's dev banner can contain the root token and unseal key.
    bao server -dev -dev-no-store-token -dev-listen-address=127.0.0.1:8200 >/dev/null 2>&1 &
  else
    migrate_legacy_file_storage
    mkdir -p "$RAFT_DIR"
    config=/bao/config/openbao.hcl
    if [ -n "${BAO_SEAL_STATIC_KEY:-}" ]; then
      # Auto-unseal: OpenBao reads the key from its environment, so the key
      # never reaches the disk. Without the variable the config is unchanged.
      config=/tmp/openbao.hcl
      {
        cat /bao/config/openbao.hcl
        printf '\nseal "static" {\n  current_key_id = "static-1"\n  current_key    = "env://BAO_SEAL_STATIC_KEY"\n}\n'
      } > "$config"
      echo "[entrypoint] auto-unseal is on (static key from BAO_SEAL_STATIC_KEY)"
    fi
    echo "[entrypoint] starting OpenBao with $config"
    bao server -config="$config" &
  fi
  BAO_PID=$!
  # Keep OpenBao startup credentials out of Next.js's environment.
  unset BAO_SEAL_STATIC_KEY BAO_DEV_ROOT_TOKEN_ID
}

wait_for_openbao() {
  echo "[entrypoint] waiting for OpenBao at ${OPENBAO_ADDR} ..."
  i=0
  # Use Node's built-in fetch for the readiness probe (no wget/curl needed).
  # Require a 2xx (`r.ok`) — a 404/503/etc. means OpenBao isn't actually ready
  # yet, so keep waiting instead of starting Next.js against an erroring server.
  until node -e "fetch('${OPENBAO_ADDR}/v1/sys/seal-status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -gt 60 ]; then
      echo "[entrypoint] OpenBao did not become ready in time" >&2
      exit 1
    fi
    # Bail early if OpenBao crashed.
    if ! kill -0 "$BAO_PID" 2>/dev/null; then
      echo "[entrypoint] OpenBao process exited unexpectedly" >&2
      exit 1
    fi
    sleep 1
  done
  echo "[entrypoint] OpenBao is ready"
}

# --- audit log size cap -------------------------------------------------------
#
# A full disk makes the file audit device fail, and then OpenBao refuses every
# request. Past AUDIT_LOG_MAX_MB the log moves to audit.log.1 (replacing the
# older one) and SIGHUP makes OpenBao reopen a new file: at most two files stay.
AUDIT_LOG="$DATA_DIR/audit.log"
AUDIT_LOG_MAX_MB="${AUDIT_LOG_MAX_MB:-100}"

cap_audit_log() {
  while kill -0 "$BAO_PID" 2>/dev/null; do
    sleep "${AUDIT_LOG_CHECK_SECONDS:-60}"
    size=$(stat -c %s "$AUDIT_LOG" 2>/dev/null) || continue
    [ "$size" -ge "$max_bytes" ] || continue
    # OpenBao keeps writing to the moved file until SIGHUP reopens the path.
    # A failed mv must not end the loop under set -e, and must not send SIGHUP.
    if ! mv -f "$AUDIT_LOG" "$AUDIT_LOG.1"; then
      echo "[entrypoint] audit log rotation failed" >&2
      continue
    fi
    kill -HUP "$BAO_PID"
    echo "[entrypoint] audit log reached $AUDIT_LOG_MAX_MB MB, moved it to audit.log.1"
  done
}

case "$AUDIT_LOG_MAX_MB" in
  # A leading zero reads as octal or fails in ash. The 6-digit limit is a sanity bound.
  '' | *[!0-9]* | 0* | ???????*)
    echo "[entrypoint] AUDIT_LOG_MAX_MB must be a whole number of megabytes from 1 to 999999, without a leading zero" >&2
    exit 1
    ;;
esac
# Computed in the parent shell so an arithmetic error stops the container at start.
max_bytes=$((AUDIT_LOG_MAX_MB * 1024 * 1024))

start_openbao
wait_for_openbao
# Dev mode has no audit device. The loop starts after the seal key left the environment.
if [ "${BAO_DEV:-0}" != "1" ]; then
  cap_audit_log &
fi

echo "[entrypoint] starting Next.js on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}"
exec node server.js
