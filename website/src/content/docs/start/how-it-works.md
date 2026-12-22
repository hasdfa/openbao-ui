---
title: How it works
description: The pieces inside OpenBao UI, the path a request takes, and where each kind of data is stored.
---

OpenBao UI is a Next.js server that sits in front of OpenBao. The browser talks only to that server. The server talks to OpenBao. This pattern is called a backend for frontend, or BFF.

```text
              port 3000
browser ───►  Next.js server
               ├── /ui2/*       the UI's pages
               ├── /ui2/api/*   the UI's own API: sign-in, session, proxy
               ├── /v1/*        ──►  OpenBao API        (compatibility transport only)
               └── /ui/*        ──►  OpenBao stock UI   (compatibility transport only)
                                      │
                                      ▼
                               OpenBao at OPENBAO_ADDR
```

In the combined image, OpenBao runs in the same container and listens on `127.0.0.1:8200`. Only port 3000 is exposed. In the UI-only image, `OPENBAO_ADDR` points at your own server.

## What each path does

| Path | What answers |
| --- | --- |
| `/` | Redirects to `/ui2`. |
| `/ui2/*` | The UI's pages. Without a session cookie, they redirect to `/ui2/login`. |
| `/ui2/api/*` | The UI's own API. Sign-in, sign-out, session, the authenticated proxy, and the UI's metadata. |
| `/v1/*` | The OpenBao API, passed through unchanged. Off in hardened transport. |
| `/ui/*` | OpenBao's stock UI, passed through unchanged. The sidebar links to it as "Classic UI". Off in hardened transport. |

[HTTP routes](/openbao-ui/reference/http-routes/) lists each route in detail.

## Signing in

1. You submit a token, or a username and password, or an AppRole, or you start OIDC.
2. The server checks the credentials with OpenBao.
3. On success, the server stores the OpenBao token in an httpOnly cookie. JavaScript in the page cannot read it.

The cookie expires when the token's TTL does. A token with no TTL, such as a root token, gets a cookie that lasts for the browser session. Signing out clears the cookie. It does not revoke the token: the token and its children keep their OpenBao lifetimes. To end a token early, revoke it in OpenBao.

## Reading and writing secrets

Pages fetch data from `/ui2/api/bao/<path>`. For each request the server:

1. Reads the token from the cookie and checks it with OpenBao.
2. Forwards the request to `OPENBAO_ADDR/v1/<path>`, adding the token and the namespace header.
3. Returns OpenBao's answer.

The server has no token of its own. It can do exactly what the signed-in user can do, and OpenBao enforces that. The UI hides buttons your token cannot use, but that is a convenience. The check that counts happens in OpenBao.

## Where data lives

| Data | Where | Backed up by |
| --- | --- | --- |
| Secrets, policies, auth methods, identities, tokens | OpenBao's storage | A Raft snapshot |
| Friendly names, colors and groups for environments and projects; login page branding; role templates; definitions of access roles and project credentials; onboarding progress | `ui.db`, a SQLite file beside the UI, or an [external database](/openbao-ui/self-hosting/external-database/) | [`POST /ui2/api/ui-db/export`](/openbao-ui/operations/backup/) |
| Personal preferences such as theme | Your browser | Nothing. They are per browser. |

`ui.db` holds no secrets. An AppRole `secret_id` is shown once when it is issued and never stored. A Raft snapshot does not include `ui.db`, so back up both.

## The two switches

Two settings change how much the UI does.

- [Transport](/openbao-ui/modes/transport/) decides whether port 3000 also serves `/v1` and `/ui`.
- [Invasive mode](/openbao-ui/modes/managed-and-raw/) decides whether the UI creates policies, groups and AppRoles under names it chooses.

Both are environment variables. You change them by restarting the container. No rebuild is needed.
