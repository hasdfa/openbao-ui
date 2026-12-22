---
title: Back up and restore
description: Back up the UI database with POST /ui2/api/ui-db/export, take a Raft snapshot of OpenBao, and restore both.
---

There are two things to back up, and they are stored separately.

| What | Contains | How |
| --- | --- | --- |
| OpenBao's storage | Secrets, policies, auth methods, identities | A Raft snapshot |
| The UI database, `ui.db` | Names and colors of environments and projects, login branding, role templates, records of access roles and project credentials | `POST /ui2/api/ui-db/export` |

A Raft snapshot does not include `ui.db`. Back up both, at the same time if you can.

If you use an [external database](/openbao-ui/self-hosting/external-database/), there is no `ui.db`. Back that database up with its own tools.

## Back up the UI database

:::note
The export route was added after release 0.1.0. It is in `latest` and other images built from `main`. On `0.1.0`, stop the container and copy the `ui.db` file from the volume.
:::

`POST /ui2/api/ui-db/export` returns one consistent copy of the SQLite file, safe to take while the UI is in use.

```bash
curl -sf -X POST \
  -H "X-Vault-Token: $BAO_TOKEN" \
  -o ui.db \
  https://bao.example.com/ui2/api/ui-db/export
```

### Who may call it

The token must:

- Belong to the root namespace. `ui.db` holds metadata for every namespace.
- Have `read` on `sys/storage/raft/snapshot`.

That is the same permission a Raft snapshot needs, so one backup token can do both. A policy for it:

```hcl
path "sys/storage/raft/snapshot" {
  capabilities = ["read"]
}
```

Send the token in the `X-Vault-Token` header. A signed-in browser session also works, from the same site.

### Answers

| Status | Meaning |
| --- | --- |
| `200` | The body is the database. `Content-Type: application/vnd.sqlite3`. |
| `401` | No token, or OpenBao rejected the token. |
| `403` | The token is from a child namespace, or lacks `read` on `sys/storage/raft/snapshot`. Also a cross-site request without a token header. |
| `502` | The UI could not reach OpenBao to check the permission. |
| `503` | The UI could not write the copy. Usually `/tmp` is not writable. |

The UI writes the copy to its temporary directory before sending it. With a read-only root filesystem, mount a writable `/tmp`.

### What is in the file

`ui.db` holds no secret values. It does record names: mounts, project paths, policy and role names, and the definitions of the credentials the UI issued. An AppRole `secret_id` is never stored. Treat the file as internal, not public.

## Back up OpenBao

Use OpenBao's own snapshot. In compatibility transport, the UI port carries the API:

```bash
export BAO_ADDR=https://bao.example.com
export BAO_TOKEN=<backup token>
bao operator raft snapshot save openbao.snap
```

Or with curl:

```bash
curl -sf -H "X-Vault-Token: $BAO_TOKEN" \
  -o openbao.snap \
  https://bao.example.com/v1/sys/storage/raft/snapshot
```

In hardened transport, use OpenBao's own address in place of the UI's.

A snapshot is encrypted with the instance's keys. Restoring it needs the same unseal keys or the same static seal key. Back those up separately.

## A backup script

```bash
#!/bin/sh
set -eu
day="$(date +%F)"
host="https://bao.example.com"

curl -sf -H "X-Vault-Token: $BAO_TOKEN" \
  -o "openbao-$day.snap" "$host/v1/sys/storage/raft/snapshot"
curl -sf -X POST -H "X-Vault-Token: $BAO_TOKEN" \
  -o "ui-$day.db" "$host/ui2/api/ui-db/export"
```

## Restore the UI database

1. Stop the container.
2. Put the exported file at the UI's database path, and remove the `ui.db-wal` and `ui.db-shm` files beside it if they exist.
3. Make sure the UI's user owns the file.
4. Start the container.

| Image | Database path | Owner |
| --- | --- | --- |
| Combined | `/bao/file/ui.db` | uid 100, gid 101 |
| Combined, under the Helm chart | `/openbao/data/ui.db` | The chart's OpenBao user |
| UI-only | `/data/ui.db` | uid 10001, gid 10001 |

For the combined image with a named volume:

```bash
docker stop openbao-ui
docker run --rm -v openbao-data:/bao/file -v "$PWD":/backup alpine sh -c \
  'rm -f /bao/file/ui.db-wal /bao/file/ui.db-shm \
   && cp /backup/ui.db /bao/file/ui.db \
   && chown 100:101 /bao/file/ui.db'
docker start openbao-ui
```

## Restore OpenBao

```bash
bao operator raft snapshot restore openbao.snap
```

Restore into an unsealed instance that uses the same seal keys as the one the snapshot came from.

In managed mode, restore `ui.db` from the same moment. Its records name policies, groups and AppRoles that live in OpenBao. If the two are from different times, the UI can list a role that OpenBao no longer has, or miss one that it does.

## The automatic pre-migration copy

When a new UI version changes the database schema, it first writes a copy beside the database, named after the change, such as `ui.db.pre-0002_adopt_legacy_sqlite_tables.bak`. There is one such file per change, however often a failed one is retried. If a migration fails, the UI rolls it back, and tries again on the next request.

An older UI version cannot read a database that a newer one has changed. To go back, stop the UI and restore that copy as `ui.db`. An external database gets no automatic copy, so back it up before you upgrade.
