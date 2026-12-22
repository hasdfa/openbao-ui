#!/usr/bin/env bash
# Push an image tag, retrying: GHCR sometimes rejects a valid push with
# "unknown blob". A retry sends the same local image, so the content can't change.
#
#   push-image.sh <image:tag>
set -euo pipefail

tag="$1"
attempts=4
for attempt in $(seq 1 "$attempts"); do
  if docker push "$tag"; then
    exit 0
  fi
  if [ "$attempt" -lt "$attempts" ]; then
    echo "::warning::Push of ${tag} failed (attempt ${attempt} of ${attempts}); retrying"
    sleep $((attempt * ${PUSH_RETRY_SECONDS:-10}))
  fi
done
echo "::error::Could not push ${tag} after ${attempts} attempts"
exit 1
