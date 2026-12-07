#!/usr/bin/env bash
# Run the UI-only image against a separate stock OpenBao container.
set -euo pipefail
image="${1:?usage: $0 <ui-image> <openbao-image>}"
openbao_image="${2:?usage: $0 <ui-image> <openbao-image>}"
id="ui-only-test-$$"
token=ui-only-fixture
cleanup() {
  docker rm -f "$id-guard" "$id-ui" "$id-bao" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  docker volume rm "$id" >/dev/null 2>&1 || true
}
trap cleanup EXIT

status=0
out="$(timeout 30 docker run --name "$id-guard" "$image" 2>&1)" || status=$?
if [ "$status" -eq 0 ] || [ "$status" -eq 124 ]; then
  echo "::error::The UI-only image kept running without OPENBAO_ADDR"; exit 1
fi
if [[ "$out" != *"set OPENBAO_ADDR"* ]]; then
  echo "::error::Expected the OPENBAO_ADDR guard to stop the container, got: $out"; exit 1
fi

docker network create "$id" >/dev/null
docker run -d --name "$id-bao" --network "$id" --network-alias bao \
  -e BAO_DEV_ROOT_TOKEN_ID="$token" -e BAO_DEV_LISTEN_ADDRESS=0.0.0.0:8200 \
  "$openbao_image" server -dev >/dev/null
docker run -d --init --name "$id-ui" --network "$id" -p 127.0.0.1::3000 \
  --read-only -v "$id:/data" -e OPENBAO_ADDR=http://bao:8200 "$image" >/dev/null

export E2E_BASE_URL="http://$(docker port "$id-ui" 3000/tcp)"
curl --retry 60 --retry-delay 1 --retry-all-errors --fail --silent \
  "$E2E_BASE_URL/v1/sys/seal-status" -o /dev/null
E2E_TOKEN="$token" E2E_TRANSPORT=compatibility pnpm e2e e2e/smoke.spec.ts
