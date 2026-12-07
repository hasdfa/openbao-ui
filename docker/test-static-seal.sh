#!/usr/bin/env bash
# Auto-unseal test for BAO_SEAL_STATIC_KEY: an instance that uses unseal keys
# stays as it is without the variable, moves to the static seal with it, and
# then unseals itself on every restart.
#
#   docker/test-static-seal.sh <image>
set -euo pipefail

IMAGE="${1:?usage: $0 <image>}"
NAME="bao-static-seal-test-$$"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

json() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
status() { curl -sf "$A/sys/seal-status" | json "d['$1']"; }
fail() { echo "$1" >&2; docker logs "$NAME" 2>&1 | tail -30 >&2; exit 1; }
wait_up() {
  A="http://$(docker port "$NAME" 3000/tcp)/v1"
  for _ in $(seq 90); do curl -sf -o /dev/null "$A/sys/seal-status" && return 0; sleep 1; done
  fail "OpenBao never came up"
}
wait_unsealed() { for _ in $(seq 30); do [ "$(status sealed 2>/dev/null)" = False ] && return 0; sleep 1; done; fail "$1"; }
start() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --init --cap-drop=ALL --security-opt=no-new-privileges:true --pids-limit=256 \
    --name "$NAME" -p "127.0.0.1:${PORT:-}:3000" -v "$NAME:/bao/file" "$@" "$IMAGE" >/dev/null
  wait_up
}

echo "--- no variable: unseal keys, sealed after a restart"
start
init="$(curl -sf -X PUT -d '{"secret_shares":1,"secret_threshold":1}' "$A/sys/init")"
KEY="$(echo "$init" | json 'd["keys_base64"][0]')"
H="X-Vault-Token: $(echo "$init" | json 'd["root_token"]')"
curl -sf -o /dev/null -X PUT -d "{\"key\":\"$KEY\"}" "$A/sys/unseal"
for _ in $(seq 30); do curl -sf -o /dev/null -H "$H" "$A/sys/leader" && break; sleep 1; done
curl -sf -o /dev/null -H "$H" -X POST -d '{"type":"kv","options":{"version":"2"}}' "$A/sys/mounts/production"
sleep 1
curl -sf -o /dev/null -H "$H" -X POST -d '{"data":{"KEY":"kept"}}' "$A/production/data/app/config"
docker restart -t 20 "$NAME" >/dev/null
wait_up
[ "$(status sealed)" = True ] && [ "$(status type)" = shamir ] || fail "without the variable the instance must stay sealed on shamir"
echo "ok: behavior is unchanged"

echo "--- BAO_SEAL_STATIC_KEY set: seal migration with the unseal key"
start -e "BAO_SEAL_STATIC_KEY=$(openssl rand -base64 32)"
[ "$(status migration)" = True ] || fail "the instance did not enter seal migration"
curl -sf -o /dev/null -X PUT -d "{\"key\":\"$KEY\",\"migrate\":true}" "$A/sys/unseal"
wait_unsealed "seal migration did not finish"
[ "$(status type)" = static ] || fail "the seal type is not static after the migration"
echo "ok: migrated to the static seal"

for boot in 1 2; do
  docker restart -t 20 "$NAME" >/dev/null
  wait_up
  wait_unsealed "restart $boot did not unseal by itself"
  for _ in $(seq 30); do curl -sf -o /dev/null -H "$H" "$A/sys/leader" && break; sleep 1; done
  got="$(curl -sf -H "$H" "$A/production/data/app/config" | json 'd["data"]["data"]["KEY"]')"
  [ "$got" = kept ] || fail "data mismatch after restart $boot: KEY=$got"
  echo "ok: restart $boot unsealed by itself, data intact"
done

# Next.js sets its own process name, so identify it by the Node executable.
if docker exec "$NAME" sh -ec '
  node_path=$(command -v node)
  found=0
  for proc in /proc/[0-9]*; do
    [ "$(readlink "$proc/exe" 2>/dev/null)" = "$node_path" ] || continue
    found=1
    environment=$(tr "\0" "\n" < "$proc/environ")
    if printf "%s\n" "$environment" | grep -q "^BAO_SEAL_STATIC_KEY="; then exit 1; fi
  done
  test "$found" -eq 1
'; then
  echo "ok: the UI process does not have the key"
else
  fail "the UI process has BAO_SEAL_STATIC_KEY in its environment, or it is not running"
fi
echo "--- static seal test passed"
