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

### From 0.1.0 to 0.2.0

- **The UI database changes format.** On first use the UI moves the rows of `ui.db` into new tables and leaves a copy beside it, `ui.db.pre-0002_adopt_legacy_sqlite_tables.bak`. Version 0.1.0 cannot read the new file. To go back, stop the UI and restore that copy as `ui.db`.
- **The UI-only image starts in raw mode.** See the next section before you upgrade.
- **The combined image caps the audit log**, except under the Helm chart. Past 100 MB it moves `audit.log` to `audit.log.1` and replaces the older copy. If you must keep every entry, copy them off the volume or raise `AUDIT_LOG_MAX_MB`. See [Audit log](/openbao-ui/operations/audit-log/).
- **Sync your access roles.** In 0.1.0, people with a scoped access role saw an empty project list. The fix is in the policy, so open Access, Team and select **Sync** on each role you made earlier. It needs OpenBao 2.4 or newer.
- **Rotate project credentials once more.** In 0.1.0, rotating a credential left its older SecretIDs valid. A rotation in 0.2.0 destroys all of them, including those left behind earlier.

### The UI-only image now defaults to raw mode

In `openbao-ui-standalone:0.1.0` the UI always behaved as managed. Version 0.2.0 defaults to raw.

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
