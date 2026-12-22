---
title: Configuration
description: Every environment variable OpenBao UI reads, with its default and meaning, plus the Docker build arguments.
---

OpenBao UI is configured with environment variables. They are read when the container starts, so a change needs a restart. Nothing needs a rebuild.

This page lists every variable the code reads: the UI server (`app/`, `lib/`, `proxy.ts`) and the image entrypoints (`docker/`).

## UI server

These apply to both images.

| Variable | Default | Meaning |
| --- | --- | --- |
| `OPENBAO_ADDR` | `http://127.0.0.1:8200` | Address of the OpenBao API, as seen from the UI server. Never sent to the browser. The UI-only image has no default and exits without it. |
| `OPENBAO_UI_TRANSPORT` | `compatibility` | `compatibility` also serves `/v1` and `/ui` on the UI port. `hardened` serves only the UI. Any other value is an error. See [Transport](/openbao-ui/modes/transport/). |
| `OPENBAO_UI_INVASIVE_MODE` | `managed`. The UI-only image sets `raw`. | `managed` turns on projects, role templates, Grant access and project credentials. `raw` shows OpenBao as it is. Any other value is an error. See [Managed and raw mode](/openbao-ui/modes/managed-and-raw/). |
| `OPENBAO_UI_PUBLIC_URL` | unset | The address people use in the browser, such as `https://bao.example.com`. Pins the origin for CSRF checks and OIDC callbacks. Must be HTTPS in production; HTTP is accepted for `localhost`, `127.0.0.1` and `[::1]`. Required for OIDC in hardened transport. See [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/). |
| `OPENBAO_UI_API_URL` | unset | The OpenBao address clients should use, shown in integration guides in hardened transport. Must be a bare HTTP or HTTPS origin: no path, query or credentials. It is display only and creates no listener. |
| `UI_DB_PATH` | `/bao/file/ui.db` | Path of the UI's SQLite database. The UI-only image sets `/data/ui.db`. Under the Helm chart it becomes `/openbao/data/ui.db` when that directory exists. `pnpm dev` uses `.data/ui.db`. |
| `UI_DB_URL` | unset | A PostgreSQL, MySQL or MariaDB URL. When set, the UI keeps its data there and ignores `UI_DB_PATH`. Contains a password, so treat it as a secret. See [External database](/openbao-ui/self-hosting/external-database/). |
| `AUDIT_LOG_PATH` | `/bao/file/audit.log` | The file the audit log viewer reads. See [Audit log](/openbao-ui/operations/audit-log/#the-viewer-in-the-ui). |
| `BAO_COOKIE_NAME` | `__Host-bao_token` in production, `bao_token` in development | Name of the session cookie. |

### Set by the images

You rarely change these.

| Variable | Value in the images | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `production` | Makes the session cookie `Secure` with the `__Host-` prefix, and requires HTTPS in `OPENBAO_UI_PUBLIC_URL`. |
| `PORT` | `3000` | The port the UI listens on inside the container. |
| `HOSTNAME` | `0.0.0.0` | The interface the UI binds to. The entrypoints force this, because Kubernetes sets `HOSTNAME` to the pod name. |
| `NEXT_TELEMETRY_DISABLED` | `1` | Turns off Next.js telemetry. |

### From Node.js

| Variable | Meaning |
| --- | --- |
| `NODE_EXTRA_CA_CERTS` | Path to a PEM bundle of extra CA certificates. Use it when OpenBao's TLS certificate comes from a private CA. |

## Combined image

Read by `docker/entrypoint.sh`. They have no effect in the UI-only image, or when the Helm chart starts the container.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BAO_DEV` | `0` | `1` starts OpenBao in dev mode: in memory, unsealed, no audit log. For local use only. |
| `BAO_DEV_ROOT_TOKEN_ID` | unset | The root token for dev mode. Required when `BAO_DEV=1`. |
| `BAO_SEAL_STATIC_KEY` | unset | A base64 key of 32 bytes. When set, OpenBao unseals itself with a static seal. See [Auto-unseal](/openbao-ui/operations/auto-unseal/). |
| `AUDIT_LOG_MAX_MB` | `100` | Size at which the audit log is rotated. A whole number from 1 to 999999 with no leading zero. Anything else stops the container at start. See [Audit log](/openbao-ui/operations/audit-log/). |
| `AUDIT_LOG_CHECK_SECONDS` | `60` | How often the entrypoint checks the audit log's size. It exists for the image's tests. Leave it alone. |

`BAO_DEV_ROOT_TOKEN_ID` and `BAO_SEAL_STATIC_KEY` are removed from the environment before the UI process starts.

## Defaults by image

| | Combined | Combined, under the Helm chart | UI-only |
| --- | --- | --- | --- |
| `OPENBAO_ADDR` | `http://127.0.0.1:8200` | `http://127.0.0.1:8200` | Required |
| `OPENBAO_UI_TRANSPORT` | `compatibility` | `compatibility` | `compatibility` |
| `OPENBAO_UI_INVASIVE_MODE` | `managed` | `managed` | `raw` |
| `UI_DB_PATH` | `/bao/file/ui.db` | `/openbao/data/ui.db` | `/data/ui.db` |
| `AUDIT_LOG_PATH` | `/bao/file/audit.log` | `/bao/file/audit.log`, which does not exist there. Set it. | `/bao/file/audit.log`, which does not exist there. Set it. |
| Audit log cap | On | Off | Off |
| Static seal variable | Honored | Ignored | Ignored |

## Build arguments

For `docker build`. See [Develop locally](/openbao-ui/project/development/#build-the-images).

| Argument | Default | Meaning |
| --- | --- | --- |
| `OPENBAO_VERSION` | unset | An upstream OpenBao tag to embed, such as `2.7.3`. |
| `OPENBAO_IMAGE` | The digest in `.openbao-image` | A full OpenBao image reference. Overrides `OPENBAO_VERSION`. |
| `LEGACY_OPENBAO_VERSION`, `LEGACY_OPENBAO_IMAGE` | OpenBao 2.6.3 | The OpenBao that performs the one-time `file` storage migration. |
| `NODE_IMAGE` | `node:22-alpine`, pinned by digest | The Node base image. |
| `NEXT_PUBLIC_BUILD_REVISION` | unset | A commit SHA shown on Settings, About. Set at build time. |

## Development

| Variable | Used by | Meaning |
| --- | --- | --- |
| `PORT` | `pnpm mock:bao` | Port of the mock OpenBao. Default `8200`. |
| `ROOT_TOKEN` | `pnpm mock:bao` | Token the mock accepts. Default `root`. |

`.env.example` in the repository is a starting point for local development.
