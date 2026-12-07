#!/usr/bin/env bash
# Usage: ghcr-tag-state.sh ghcr.io/<owner>/<name>:<tag>
# Prints "present" or "missing". Any other registry answer is an error, so a
# lookup failure never reads as permission to publish. Needs GH_TOKEN and GH_ACTOR.
set -euo pipefail
ref="${1:?usage: $0 ghcr.io/<owner>/<name>:<tag>}"
repo="${ref#ghcr.io/}"; tag="${repo##*:}"; repo="${repo%:*}"
token="$(curl -fsS -u "${GH_ACTOR}:${GH_TOKEN}" \
  "https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull" | jq -er .token)"
code="$(curl -sS -o /dev/null -w '%{http_code}' -I \
  -H "Authorization: Bearer ${token}" \
  -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json' \
  "https://ghcr.io/v2/${repo}/manifests/${tag}")"
case "$code" in
  200) echo present ;;
  404) echo missing ;;
  *) echo "::error::GHCR answered HTTP ${code} for ${ref}" >&2; exit 1 ;;
esac
