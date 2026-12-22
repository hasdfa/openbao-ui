---
title: Image tags and versions
description: Which image tags exist, which ones move, what to pin in production, and how releases are published.
---

Each combined image embeds one OpenBao version. Its tags name that version, and UI releases add the UI version.

## Combined image: `ghcr.io/hasdfa/openbao-ui`

| Tag | Embedded OpenBao | UI | Moves? |
| --- | --- | --- | --- |
| `0.1.0-openbao-2.7.3` | 2.7.3 | Release `v0.1.0` | Never |
| `2.7.3`, `2.7`, `2` | 2.7.3 | The last `main` build that published it | Yes |
| `latest` | From the last `main` build that published it | That build | Yes |
| `sha-<12 characters>` | The commit's pinned version | That commit | Only on a rebuild of that commit |

The general forms are `<ui version>-openbao-<openbao version>`, `<openbao version>`, and `sha-<first 12 characters of the commit>`.

## UI-only image: `ghcr.io/hasdfa/openbao-ui-standalone`

| Tag | UI | Moves? |
| --- | --- | --- |
| `0.1.0` | Release `v0.1.0` | Never |
| `latest` | The last `main` build | Yes |
| `sha-<12 characters>` | That commit | Only on a rebuild of that commit |

This image embeds no OpenBao, so its tags carry only the UI version.

## What to pin

Pin a release tag in production: `<ui>-openbao-<version>` for the combined image, `<ui>` for the UI-only image. Those are never overwritten.

For the exact same bytes every time, pin a digest:

```bash
docker pull ghcr.io/hasdfa/openbao-ui:0.1.0-openbao-2.7.3
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/hasdfa/openbao-ui:0.1.0-openbao-2.7.3
```

Know what the moving tags do before you rely on them:

- The OpenBao-only tags (`2.7.3`, `2.7`, `2`) follow `main`. A UI change can land under a tag you already deployed.
- `latest` follows `main` too. Between the weekly sync publishing a new OpenBao version and its pin being merged, a push to `main` can move `latest` and the shared rolling tags back to the pinned version.
- `sha-<commit>` names a source commit. A rerun of the build rebuilds it, so the digest can change.

:::note[Release 0.1.0 is older than parts of this site]
Raw mode, the audit log size cap and the UI database export were added after `v0.1.0`. Until the next release, they are in `latest`, the OpenBao-version tags and `sha-<commit>` tags only. The examples on this site use `latest` for that reason. See [Upgrade](/openbao-ui/operations/upgrade/#features-newer-than-release-010).
:::

## Platform

Both images are published for `linux/amd64`. For other architectures, [build from source](/openbao-ui/project/development/#build-the-images).

## Which OpenBao a tag contains

The image carries labels:

```bash
docker inspect --format '{{index .Config.Labels "org.openbao.version"}}' ghcr.io/hasdfa/openbao-ui:latest
```

`org.opencontainers.image.revision` holds the source commit. The UI's About page under Settings shows the same commit.

## How versions are chosen

Two files in the repository pin the OpenBao that `main` embeds:

- `.openbao-version` holds the version, such as `2.7.3`.
- `.openbao-image` holds the upstream image digest for it.

Both Dockerfiles default to that digest.

## How images are published

Three things publish images. All of them build the app, test the candidate image, and push the image that passed. If the registry rejects a push, the workflow tries again, up to four times in all, waiting 10, 20 and 30 seconds. Then the run fails.

### A push to `main`

Publishes the combined image as `<openbao version>`, `<major>.<minor>`, `<major>`, `latest` and `sha-<commit>`, and the UI-only image as `latest` and `sha-<commit>`.

### The weekly sync

Every Monday a workflow checks for a new OpenBao release. When there is one, it publishes a tested `openbao-ui:<version>` image and opens a pull request that updates the pin. If repository settings stop Actions from opening pull requests, the run summary links to the prepared branch so a maintainer can open it.

### A UI release

A release starts from a git tag `vX.Y.Z` that matches the version in `package.json`. It publishes only `X.Y.Z-openbao-<pin>` for the combined image and `X.Y.Z` for the UI-only image.

- A rerun skips a tag that already exists from the same commit, so it can finish a partial release.
- It fails if every requested tag already exists, if an existing tag comes from another commit, or if a registry lookup fails. Release tags are never overwritten.
- To build the same release for another OpenBao version, run the **Publish image** workflow on the release tag with the `openbao_version` input.

### Other cases

- A build for an OpenBao version older than the pin publishes only its exact `<version>` tag, so no rolling tag moves backward.
- Off the default branch, only a build of the pinned version publishes, and only as `sha-<commit>`.
- A manual publish can name `openbao_version`, and optionally `openbao_image` as a digest reference. The workflow checks the candidate's embedded version before tagging.
- A manual sync must run from the default branch.

## Tests every published image passes

Before a combined image is pushed, the workflow runs the browser test suite against it, then checks hardened transport, the `file` storage migration, auto-unseal with a static key, and the audit log size cap. The UI-only image is tested against a separate stock OpenBao container, in raw and in managed mode.
