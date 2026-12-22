---
title: HTTP routes
description: The paths OpenBao UI serves on port 3000, including the routes meant for scripts and probes.
---

Everything is on one port, 3000 by default.

## Top-level paths

| Path | Serves | Hardened transport |
| --- | --- | --- |
| `/` | A redirect to `/ui2` | Same |
| `/ui2/*` | The UI's pages. Without a session they redirect to `/ui2/login`. | Same |
| `/ui2/api/*` | The UI's own API | Same |
| `/v1/*` | The OpenBao API, proxied unchanged to `OPENBAO_ADDR` | `404` |
| `/ui`, `/ui/*` | OpenBao's stock UI, proxied unchanged | `404` |

## Routes for scripts and probes

| Route | Use |
| --- | --- |
| `GET /ui2/login` | Answers `200` once the UI is up. Good for a readiness probe. |
| `POST /ui2/api/ui-db/export` | Downloads a copy of the UI database. Send `X-Vault-Token`. See [Back up and restore](/openbao-ui/operations/backup/). |
| `GET /v1/sys/health`, `GET /v1/sys/seal-status` | OpenBao's own status, through the UI port. Compatibility transport only. |
| `GET /v1/sys/storage/raft/snapshot` | An OpenBao Raft snapshot. Compatibility transport only. |
| `GET /ui2/api/auth/oidc/callback` | The OIDC redirect URL to register with your identity provider. |

Any OpenBao API call works under `/v1` in compatibility transport, with the usual `X-Vault-Token` and `X-Vault-Namespace` headers. Set `BAO_ADDR` to the UI's address and the `bao` CLI works too.

## The UI's own API

The browser uses these. They are listed so you can recognize them in logs and write ingress rules. Apart from the export route, treat them as internal: they can change between versions.

### Sign-in and session

| Route | Purpose |
| --- | --- |
| `GET /ui2/api/auth/methods` | Lists the auth mounts OpenBao shows publicly, for the login page. No session needed. |
| `POST /ui2/api/auth/login` | Signs in with a token, userpass, LDAP or AppRole. Sets the session cookie. Throttled. |
| `POST /ui2/api/auth/oidc/start` | Starts an OIDC sign-in. Throttled. |
| `GET /ui2/api/auth/oidc/callback` | Finishes an OIDC sign-in. |
| `GET /ui2/api/auth/session` | Returns the signed-in token's display name, policies and TTL, or `401`. |
| `POST /ui2/api/auth/renew` | Renews the session token. |
| `POST /ui2/api/auth/logout` | Clears the session cookie. Does not revoke the token. |

Rate-limit `login` and `oidc/start` at your ingress. See [Security model](/openbao-ui/operations/security/#sign-in-throttling).

### Authenticated proxy

| Route | Purpose |
| --- | --- |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE /ui2/api/bao/<path>` | Forwards to `OPENBAO_ADDR/v1/<path>` with the token from the session cookie. Requires a session. |

OpenBao's `LIST` is sent as `GET` with `?list=true`.

### UI metadata

These read and write the UI database: `ui.db`, or the [external database](/openbao-ui/self-hosting/external-database/). Reading needs a session. Writing needs a token that can manage mounts, except for the checklist progress.

| Route | Stores | Raw mode |
| --- | --- | --- |
| `GET`, `PUT /ui2/api/labels` | Names, colors and groups for namespaces, environments and projects | Available |
| `GET`, `PUT /ui2/api/ui-config` | Login page branding. `GET` is public, because the login page needs it. | Available |
| `GET`, `PUT /ui2/api/role-templates` | Role templates | `404` |
| `GET`, `PUT /ui2/api/access-roles` | Records of access roles | `404` |
| `GET`, `PUT /ui2/api/project-credentials` | Records of project credentials. Never a `secret_id`. | `404` |
| `GET`, `PUT /ui2/api/onboarding` | Progress of the getting-started checklist | `404` |

### Operations

| Route | Purpose |
| --- | --- |
| `GET /ui2/api/audit` | The most recent entries from the audit log file. Requires `read`, `list` or `sudo` on `sys/audit`. |
| `POST /ui2/api/ui-db/export` | A consistent copy of `ui.db`. Requires a root-namespace token with `read` on `sys/storage/raft/snapshot`. Answers `409` when `UI_DB_URL` is set. |

## Errors you may see

| Status | From | Meaning |
| --- | --- | --- |
| `401` | `/ui2/api/*` | No session, or the token is no longer valid. |
| `403`, `cross-site request blocked` | Write routes | The request's origin does not match the UI's address. Check `OPENBAO_UI_PUBLIC_URL`. |
| `404`, `not available in raw mode` | Managed-only routes | The UI runs in raw mode. |
| `404` | `/v1`, `/ui` | Hardened transport is on. |
| `413` | `/ui2/api/bao/*` | The request body is over 2 MiB. |
| `429` | Sign-in routes | Too many attempts. Try again in a minute. |
| `502` | Any proxied call | The UI could not get a usable answer from OpenBao: unreachable, timed out after 10 seconds, redirected, or a response over 4 MiB. |
