---
title: External database
description: Keep the UI's own settings in PostgreSQL, MySQL or MariaDB instead of a SQLite file, so the UI container needs no volume.
---

By default the UI keeps its settings in a SQLite file, `ui.db`. Set `UI_DB_URL` and it keeps them in PostgreSQL, MySQL or MariaDB instead. The UI then never opens `ui.db` and needs no volume.

This covers the UI's own data only: friendly names, login branding, role templates and records of access roles and project credentials. Your secrets stay in OpenBao. `UI_DB_URL` does not change where OpenBao stores anything.

:::note
`UI_DB_URL` was added after release 0.1.0. It is in `latest` and other images built from `main`.
:::

## When to use it

- The container must be stateless, or your platform has no persistent volumes.
- You want more than one UI instance to share the same names, branding and role records.
- You already run and back up a database server.

Otherwise keep SQLite. It needs no setup.

## Set it up

Create a database and a user for the UI. For PostgreSQL:

```sql
CREATE ROLE openbao_ui LOGIN PASSWORD '<password>';
CREATE DATABASE openbao_ui OWNER openbao_ui;
```

Then start the UI with the URL:

```bash
docker run -d --init --name openbao-ui \
  --read-only --tmpfs /tmp \
  -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -e UI_DB_URL='postgres://openbao_ui:<password>@db.internal:5432/openbao_ui?sslmode=verify-full' \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

The URL contains a password. In Kubernetes, take it from a Secret.

## URL format

| Database | Scheme | Example |
| --- | --- | --- |
| PostgreSQL | `postgres://` or `postgresql://` | `postgres://user:password@host:5432/database` |
| MySQL | `mysql://` | `mysql://user:password@host:3306/database` |
| MariaDB | `mariadb://` or `mysql://` | `mariadb://user:password@host:3306/database` |

Percent-encode special characters in the password: `@` becomes `%40`, `/` becomes `%2F`.

Driver options go in the query string. For TLS with a verified certificate:

- PostgreSQL: `?sslmode=verify-full`
- MySQL and MariaDB: `?ssl={}`

If the certificate comes from a private CA, also set `NODE_EXTRA_CA_CERTS`. See [Configuration](/openbao-ui/reference/configuration/#from-nodejs).

MySQL 8 may refuse a password sign-in over a connection without TLS. Use TLS. On a private network you trust, `?allowPublicKeyRetrieval=true` allows it without.

We test against PostgreSQL 17, MySQL 8.4 and MariaDB 11.

## What the UI creates

On its first request to the database the UI creates four tables: `openbao_ui_labels`, `openbao_ui_config`, `openbao_ui_migrations` and `openbao_ui_migrations_lock`. The prefix lets them share a database with another application.

The user needs the right to create and alter tables, now and on later upgrades. On PostgreSQL, `USAGE` and `CREATE` on one schema is enough. The tables go to the first schema on the user's `search_path`.

New versions apply their schema changes by themselves. A lock keeps two instances from doing it at once.

## Moving from `ui.db`

The UI does not copy an existing `ui.db` into the external database. It starts empty. In managed mode, that means it no longer lists the access roles and project credentials it created. The policies, groups and AppRoles stay in OpenBao and keep working.

`ui.db` itself is not touched. Remove `UI_DB_URL` to go back to it.

## Backup

Back up the database with its own tools, such as `pg_dump` or `mysqldump`. `POST /ui2/api/ui-db/export` answers `409` while `UI_DB_URL` is set.

## If the database is down

Requests for the UI's settings answer `503`, and the UI tries again on the next request. Browsing and editing secrets keeps working. OIDC sign-in needs the stored domain rules, so it is unavailable until the database is back.
