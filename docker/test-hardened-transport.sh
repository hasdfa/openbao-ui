#!/usr/bin/env bash
# Run the production browser and route checks on the same image tested in compatibility mode.
set -euo pipefail
image="${1:?usage: $0 <image>}"
name="bao-transport-test-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
# Exercise the native entrypoint used by the OpenBao Helm chart.
docker run -d --init --name "$name" --entrypoint /usr/local/bin/docker-entrypoint.sh -p 127.0.0.1::3000 \
  -e BAO_DEV_ROOT_TOKEN_ID=transport-fixture \
  -e OPENBAO_UI_TRANSPORT=hardened -e OPENBAO_UI_API_URL=https://api.fixture.invalid \
  "$image" bao server -dev -dev-listen-address=127.0.0.1:8200 >/dev/null
export E2E_BASE_URL="http://$(docker port "$name" 3000/tcp)"
curl --retry 60 --retry-delay 1 --retry-all-errors --fail --silent \
  "$E2E_BASE_URL/ui2/api/auth/methods" -o /dev/null
E2E_TOKEN=transport-fixture E2E_TRANSPORT=hardened pnpm e2e e2e/auth-transport.spec.ts e2e/google-domains.spec.ts
