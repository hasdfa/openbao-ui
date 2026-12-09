#!/usr/bin/env bash
# Audit log cap test for AUDIT_LOG_MAX_MB: past the limit the log moves to
# audit.log.1, OpenBao keeps auditing into a new file, and no third file grows.
#
#   docker/test-audit-cap.sh <image>
set -euo pipefail

IMAGE="${1:?usage: $0 <image>}"
NAME="bao-audit-cap-test-$$"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

json() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
fail() { echo "$1" >&2; docker logs "$NAME" 2>&1 | tail -30 >&2; exit 1; }
run() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --init --cap-drop=ALL --security-opt=no-new-privileges:true --pids-limit=256 \
    --name "$NAME" -p "127.0.0.1:${PORT:-}:3000" -v "$NAME:/bao/file" "$@" "$IMAGE" >/dev/null
}
audit_files() { docker exec "$NAME" sh -c 'ls /bao/file | grep -c "^audit\.log"'; }
size() { docker exec "$NAME" stat -c %s "/bao/file/$1"; }

echo "--- invalid AUDIT_LOG_MAX_MB stops the container"
# 010 is octal in ash. 9999999 is above the 6-digit sanity bound.
for bad in ten 010 9999999; do
  run -e AUDIT_LOG_MAX_MB="$bad"
  for _ in $(seq 30); do [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = false ] && break; sleep 1; done
  [ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" != 0 ] || fail "the container must exit on the limit $bad"
  echo "ok: the container refused $bad"
done

echo "--- AUDIT_LOG_MAX_MB=1 with the static seal: the log rotates and auditing goes on"
run -e AUDIT_LOG_MAX_MB=1 -e AUDIT_LOG_CHECK_SECONDS=1 -e BAO_SEAL_STATIC_KEY="$(openssl rand -base64 32)"
A="http://$(docker port "$NAME" 3000/tcp)/v1"
for _ in $(seq 90); do curl -sf -o /dev/null "$A/sys/seal-status" && break; sleep 1; done
# The static seal unseals itself, so there is no unseal call.
init="$(curl -sf -X PUT -d '{"recovery_shares":1,"recovery_threshold":1}' "$A/sys/init")" || fail "init failed"
H="X-Vault-Token: $(echo "$init" | json 'd["root_token"]')"
for _ in $(seq 30); do curl -sf -o /dev/null -H "$H" "$A/sys/leader" && break; sleep 1; done
curl -sf -o /dev/null -H "$H" -X POST -d '{"type":"kv","options":{"version":"2"}}' "$A/sys/mounts/kv"
sleep 1

# The audit log keeps field names in clear and HMACs the values: each write adds about 75 KB.
# OpenBao refuses JSON bodies with more than about 1000 strings.
BODY="$(python3 -c "import json;print(json.dumps({'data':{f'field{i:05d}':'v' for i in range(400)}}))")"
for _ in $(seq 30); do curl -sf -o /dev/null -H "$H" -X POST -d "$BODY" "$A/kv/data/big" && break; sleep 1; done
write_until_files() {
  for _ in $(seq 60); do
    curl -sf -o /dev/null -H "$H" -X POST -d "$BODY" "$A/kv/data/big"
    [ "$(audit_files)" -ge "$1" ] && [ "$(size audit.log)" -lt 1048576 ] && return 0
    sleep 1
  done
  fail "the audit log did not rotate"
}

write_until_files 2
first="$(size audit.log.1)"
curl -sf -o /dev/null -H "$H" "$A/kv/data/after-rotation" || true
sleep 1
docker exec "$NAME" grep -q "kv/data/after-rotation" /bao/file/audit.log || fail "OpenBao did not reopen audit.log after the rotation"
echo "ok: rotated at $first bytes, new requests go to the new audit.log"

# A second rotation replaces audit.log.1 instead of adding a file.
for _ in $(seq 60); do
  curl -sf -o /dev/null -H "$H" -X POST -d "$BODY" "$A/kv/data/big"
  ! docker exec "$NAME" grep -q "kv/data/after-rotation" /bao/file/audit.log && break
  sleep 1
done
docker exec "$NAME" grep -q "kv/data/after-rotation" /bao/file/audit.log.1 || fail "the second rotation did not happen"
# Retry: the reopen can race with the file count.
for _ in $(seq 5); do [ "$(audit_files)" = 2 ] && break; sleep 1; done
[ "$(audit_files)" = 2 ] || fail "expected audit.log and audit.log.1 only"
curl -sf -o /dev/null -H "$H" "$A/sys/leader" || fail "OpenBao stopped answering after the rotations"
status="$(curl -sf "$A/sys/seal-status")" || fail "seal-status failed after the rotations"
[ "$(echo "$status" | json 'd["sealed"]')" = False ] || fail "OpenBao is sealed after the rotations"
[ "$(echo "$status" | json 'd["type"]')" = static ] || fail "the seal type is not static"
echo "ok: the second rotation replaced audit.log.1, two files stay"
echo "--- audit cap test passed"
