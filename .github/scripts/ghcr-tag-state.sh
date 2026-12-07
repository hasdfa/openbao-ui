#!/usr/bin/env bash
# Usage: ghcr-tag-state.sh ghcr.io/<owner>/<name>:<tag> <expected-revision>
# Prints "present" or "missing". Any other registry answer is an error, so a
# lookup failure never reads as permission to publish. A present tag must carry
# org.opencontainers.image.revision=<expected-revision> on every platform.
# Needs GH_TOKEN and GH_ACTOR.
set -euo pipefail
ref="${1:?usage: $0 ghcr.io/<owner>/<name>:<tag> <expected-revision>}"
expected="${2:?usage: $0 ghcr.io/<owner>/<name>:<tag> <expected-revision>}"
repo="${ref#ghcr.io/}"; tag="${repo##*:}"; repo="${repo%:*}"
accept='application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json'
token="$(curl -fsS -u "${GH_ACTOR}:${GH_TOKEN}" \
  "https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull" | jq -er .token)"
registry() { curl -fsSL -H "Authorization: Bearer ${token}" -H "Accept: ${accept}" "https://ghcr.io/v2/${repo}/$1"; }

code="$(curl -sS -o /dev/null -w '%{http_code}' -I \
  -H "Authorization: Bearer ${token}" -H "Accept: ${accept}" \
  "https://ghcr.io/v2/${repo}/manifests/${tag}")"
case "$code" in
  200) ;;
  404) echo missing; exit 0 ;;
  *) echo "::error::GHCR answered HTTP ${code} for ${ref}" >&2; exit 1 ;;
esac

manifest="$(registry "manifests/${tag}")"
# An index (multi-platform or with attestations) points at per-platform manifests;
# every runnable one must match.
if jq -e 'has("manifests")' <<<"$manifest" >/dev/null; then
  digests="$(jq -r '.manifests[] | select(.platform.os != "unknown") | .digest' <<<"$manifest")"
else
  digests="${tag}"
fi
[ -n "$digests" ] || { echo "::error::${ref} has no runnable manifest" >&2; exit 1; }
for digest in $digests; do
  config="$(registry "manifests/${digest}" | jq -er .config.digest)"
  revision="$(registry "blobs/${config}" | jq -r '.config.Labels["org.opencontainers.image.revision"] // ""')"
  if [ "$revision" != "$expected" ]; then
    echo "::error::${ref} exists from revision '${revision}', not ${expected}" >&2; exit 1
  fi
done
echo present
