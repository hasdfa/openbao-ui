---
title: Upgrade
description: How to move to a newer image, what happens to your data, and the one-time changes to know about.
---

Upgrading means starting a newer image on the same data volume. The data stays where it is.

## The routine

1. Back up. Take a Raft snapshot and export `ui.db`. See [Back up and restore](/openbao-ui/operations/backup/).
2. Read the notes below for the versions you are crossing.
3. Pull the new tag and recreate the container with the same volume and the same environment.
4. Unseal, unless you use a [static seal key](/openbao-ui/operations/auto-unseal/).
5. Sign in and check the Overview page.

With Docker:

```bash
docker pull ghcr.io/hasdfa/openbao-ui:<new tag>
docker stop -t 20 openbao-ui && docker rm openbao-ui
docker run -d --init --name openbao-ui ... ghcr.io/hasdfa/openbao-ui:<new tag>
```

With Compose, change the tag in `compose.yaml`, then:

```bash
docker compose pull && docker compose up -d
```

Pin a tag that never moves, so an upgrade happens when you decide. See [Image tags and versions](/openbao-ui/reference/image-tags/).

## What upgrades by itself

The UI database: when a new version changes the schema of `ui.db`, it migrates the file on first use. Before it does, it writes a copy beside it, named `ui.db.pre-<change>.bak`. A failed migration is rolled back. To return to the older UI version, [restore that copy](/openbao-ui/operations/backup/#the-automatic-pre-migration-copy).

An [external database](/openbao-ui/self-hosting/external-database/) is migrated the same way, without the copy. Back it up first.

OpenBao's storage: OpenBao handles its own storage upgrades between versions. Read the [OpenBao release notes](https://github.com/openbao/openbao/releases) for the version embedded in the new tag.

## Keep the same volume

The most common upgrade mistake is starting the new container on a new, empty volume. OpenBao then looks fresh and uninitialized. Your data is still in the old volume.

Keep the mount at `/bao/file` for the combined image and `/data` for the UI-only image. With Compose, keep the project name and do not run `docker compose down -v`. More in [Docker Compose](/openbao-ui/self-hosting/docker-compose/#keep-an-existing-volume).

## One-time changes

### Features newer than release 0.1.0

Release `0.1.0` was cut on 7 December 2026. Three things this site describes arrived after it:

- [Raw mode](/openbao-ui/modes/managed-and-raw/) and `OPENBAO_UI_INVASIVE_MODE`
- The [audit log size cap](/openbao-ui/operations/audit-log/) and `AUDIT_LOG_MAX_MB`
- The [UI database export](/openbao-ui/operations/backup/) at `/ui2/api/ui-db/export`

They are in every image built from `main`: `:latest`, the OpenBao-version tags, and `:sha-<commit>`. They are not in `0.1.0-openbao-2.7.3` or in `openbao-ui-standalone:0.1.0`.

### The UI-only image now defaults to raw mode

In `openbao-ui-standalone:0.1.0` the UI always behaved as managed. Newer builds default to raw.

If you use projects, Team roles or project credentials with the UI-only image, set `OPENBAO_UI_INVASIVE_MODE=managed` before you upgrade. Nothing is deleted either way. In raw mode the policies, groups and AppRoles stay in OpenBao and their records stay in `ui.db`, so switching back restores those pages.

### The session cookie was renamed

In production the session cookie is now `__Host-bao_token`. It used to be `bao_token`. After upgrading across that change, everyone signs in once more. If you set `BAO_COOKIE_NAME` yourself, nothing changes.

### Volumes from OpenBao 2.6 or earlier

OpenBao 2.7 removed the `file` storage backend. Older versions of this image used it. The combined image migrates such a volume to Raft by itself on first start, using a bundled OpenBao 2.6.3 that can still read `file`.

What to expect:

- The log reports that it is migrating `file` storage to raft, then `migration complete`.
- You unseal with the same keys as before. The root token and all data carry over. The data is copied while still encrypted.
- The old data is moved to `/bao/file/legacy-file/` and kept as a rollback copy.
- The server does not start until the copy is complete. If the container is interrupted, the next start redoes the copy.

To roll back to an older image, first move the contents of `/bao/file/legacy-file/` back to `/bao/file/`. Otherwise the older image sees an empty, uninitialized instance.

:::caution[Volumes with child namespaces are refused]
If the volume has child namespaces, the entrypoint stops and leaves the volume untouched. OpenBao cannot yet migrate those correctly, and they fail from the second boot ([openbao/openbao#3921](https://github.com/openbao/openbao/issues/3921)). Keep such a volume on an image with OpenBao 2.6.x for now.
:::

Once you are sure you will not roll back, you can delete `/bao/file/legacy-file/` to free the space.

The repository replays this upgrade on every build with `docker/test-storage-migration.sh`.

## Moving to a static seal

Adding `BAO_SEAL_STATIC_KEY` to an instance that uses unseal keys starts a seal migration on the next start. See [Auto-unseal with a static key](/openbao-ui/operations/auto-unseal/#on-an-instance-that-already-uses-unseal-keys).
