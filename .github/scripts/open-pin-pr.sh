#!/usr/bin/env bash
set -euo pipefail

fail() { echo "::error::$*" >&2; exit 1; }
image_pattern='^quay\.io/openbao/openbao@sha256:[a-f0-9]{64}$'
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$IMAGE" =~ $image_pattern ]] || fail "Invalid release pin"

current=$(<.openbao-version)
if [[ "$current" == "$VERSION" ]]; then
  [[ "$(<.openbao-image)" == "$IMAGE" ]] || fail "The published digest differs from the current pin for $VERSION"
  exit 0
fi
if [[ "$(printf '%s\n' "$current" "$VERSION" | sort -V | tail -1)" != "$VERSION" ]]; then
  echo "The default branch already pins a newer release ($current)."
  exit 0
fi

write_pins() {
  local image=$1 file fallback="ARG OPENBAO_IMAGE=quay.io/openbao/openbao:\${OPENBAO_VERSION:-${VERSION}@${1##*@}}"
  printf '%s\n' "$VERSION" > .openbao-version
  printf '%s\n' "$image" > .openbao-image
  for file in Dockerfile docker/Dockerfile.runtime; do
    sed -i "s|^ARG OPENBAO_IMAGE=.*|$fallback|" "$file"
    grep -Fxq "$fallback" "$file" || fail "Missing OpenBao image argument in $file"
  done
}

branch="chore/openbao-$VERSION"
remote="refs/remotes/origin/$branch"
if git show-ref --verify --quiet "$remote"; then
  # Reconstruct the old pin change to verify everything on the existing branch.
  prior_image=$(git show "$remote:.openbao-image")
  [[ "$prior_image" =~ $image_pattern ]] || fail "Invalid digest on $branch"
  git switch --detach "$(git merge-base HEAD "$remote")"
  write_pins "$prior_image"
  git diff --quiet "$remote" -- || fail "$branch contains changes beyond the expected pin update"
  git restore -- .openbao-version .openbao-image Dockerfile docker/Dockerfile.runtime
  git switch --detach "$remote"
fi

write_pins "$IMAGE"
if ! git diff --quiet; then
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git add -- .openbao-version .openbao-image Dockerfile docker/Dockerfile.runtime
  git commit -m "chore: bump OpenBao to $VERSION"
  git push origin "HEAD:refs/heads/$branch"
fi

verified=$(git rev-parse HEAD)
verify_remote() {
  local ref
  ref=$(git ls-remote --exit-code origin "refs/heads/$branch")
  [[ "${ref%%$'\t'*}" == "$verified" ]] || fail "$branch moved after verification; retry the sync"
}
existing=$(gh api --method GET "repos/$GITHUB_REPOSITORY/pulls" -f state=open -f "base=$DEFAULT_BRANCH" \
  -f "head=${GITHUB_REPOSITORY%/*}:$branch" --jq '.[] | [.head.sha, .html_url] | @tsv')
if [[ -n "$existing" ]]; then
  [[ "${existing%%$'\t'*}" == "$verified" ]] || fail "The pin PR head changed; retry the sync"
  verify_remote
  echo "Pin PR is open at $verified: ${existing#*$'\t'}"
elif result=$(gh pr create --base "$DEFAULT_BRANCH" --head "$branch" --title "chore: bump OpenBao to $VERSION" \
    --body "Records the upstream image \`$IMAGE\` tested and published for OpenBao $VERSION." 2>&1); then
  verify_remote
  echo "$result ($verified)"
elif [[ "$result" == *"GitHub Actions is not permitted to create or approve pull requests"* ]]; then
  verify_remote
  compare="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/compare/$DEFAULT_BRANCH...$branch?expand=1"
  echo "::warning::The image is published. A maintainer must open the pin PR: $compare"
  printf 'OpenBao %s was published. [Open the pin PR](%s) for verified commit `%s`.\n' "$VERSION" "$compare" "$verified" >> "$GITHUB_STEP_SUMMARY"
else
  fail "$result"
fi
