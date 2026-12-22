---
title: Security model
description: How OpenBao UI handles tokens, authorization, CSRF, sign-in throttling and OIDC, and how to harden a deployment.
---

OpenBao UI is a thin server in front of OpenBao. It holds no secrets itself. OpenBao remains the source of truth and the place where every operation is authorized.

## Tokens

- After sign-in, the OpenBao token is stored in an httpOnly cookie. JavaScript in the page cannot read it, which limits what an XSS bug could steal.
- The cookie is named `__Host-bao_token` in production. It is `Secure`, `SameSite=Lax`, with `Path=/`. Set `BAO_COOKIE_NAME` to use another name.
- Every authenticated call goes through the UI's proxy at `/ui2/api/bao/*`, which adds the token on the server. The browser never sends the token itself.
- Signing out clears the cookie. It does not revoke the token. The token and its children live until their OpenBao TTL ends or someone revokes them.
- When the UI looks up or renews your own token, the response it passes to the browser contains metadata only, not the token. When you create a new token on purpose, the new token is shown to you.

## Authorization

OpenBao enforces all authorization. The UI's proxy forwards your token and has no privilege of its own.

The UI hides or disables actions your token cannot perform. That is a convenience built on `sys/internal/ui/resultant-acl`. It is not a security boundary. A limited token cannot do anything through the UI that the API would reject.

The UI's own metadata routes add two checks:

- Reading names and role definitions needs a valid token, and for another namespace, access to that namespace.
- Changing them needs a token with `create`, `update` or `sudo` on `sys/mounts` in that namespace. Changing login branding needs the same in the root namespace.
- Login branding is readable without a token, because the sign-in page shows it.

## Cross-site requests

- `SameSite=Lax` already keeps the session cookie off cross-site POST and fetch requests.
- On top of that, routes that change state reject cross-site requests: everything under `/ui2/api/auth/` and every non-GET request to `/ui2/api/bao/`. They check `Origin` and `Sec-Fetch-Site`.
- A write that carries the cookie must have an `Origin` header or same-origin fetch metadata. An `Origin` must match the UI's scheme, host and port exactly.

This is why `OPENBAO_UI_PUBLIC_URL` matters behind a proxy. See [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/).

## The proxy

- It forwards only to paths under `/v1/`. Path segments of `.` or `..` are rejected, so a crafted path cannot escape that prefix.
- It sends OpenBao only `X-Vault-Token`, `X-Vault-Namespace` and `Content-Type`. Other client headers are dropped.
- It checks the session with OpenBao before forwarding anything.
- Request bodies are capped at 2 MiB and responses at 4 MiB. Sign-in and discovery calls cap JSON responses at 1 MiB.
- Calls to OpenBao time out after 10 seconds.
- It does not follow redirects from OpenBao. An HA setup needs an address for the active node, or standbys that forward requests.

## Transport

Compatibility transport puts the full OpenBao API and stock UI on the UI port. Hardened transport removes both. In either one, the login page's discovery endpoint reads only the auth mounts OpenBao lists publicly, and returns their path, type and description.

OpenBao's own listener has its own network policy. Hardened transport does not change who can reach it. See [Transport](/openbao-ui/modes/transport/).

## Response headers

- Pages get a Content Security Policy with a per-request script nonce. It allows HTTPS images, for login branding, and inline styles. It denies framing, plugins and base URL overrides.
- Every response has `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- Pages are sent with `Cache-Control: private, no-store`.

## Sign-in throttling

Each server process limits sign-in attempts to ten per minute per identity. A successful sign-in releases its slot.

| Method | What counts as one identity |
| --- | --- |
| Token | A digest of the token |
| Userpass, LDAP, AppRole | Namespace, mount and login name |
| OIDC with a work email | Mount and normalized email. Twenty starts per minute. |
| Generic OIDC | Nothing. There is no identity until the provider signs the user in. |

Each limiter remembers at most 4,096 hashed identities.

These limits are per process and per identity. They do not bound anonymous traffic, attempts spread over many identities, or requests across replicas. Add rate limits at your ingress for `/ui2/api/auth/login` and `/ui2/api/auth/oidc/start`, keyed on a client address set by a proxy you trust.

## OIDC

- Each OIDC start stores its nonce, mount and namespace in an httpOnly cookie that lasts five minutes and is tied to the authorization state.
- The server refuses a new start when the request already carries eight pending sign-in cookies.
- Each callback uses up its own cookie. OpenBao validates the nonce and the authorization code in the namespace where the sign-in started.
- Register the UI's callback URL, `/ui2/api/auth/oidc/callback` on your public origin, with the provider.
- Google role mappings use the configured namespace and mount. A mapping without a namespace applies to root. To use a mapping made by an older Google wizard in a child namespace, save it again there.

## Harden the deployment

### Network

- Serve the UI over HTTPS through a reverse proxy. Set `OPENBAO_UI_PUBLIC_URL` to the canonical origin.
- Keep port 3000 on loopback or a private network. The Compose file publishes it on `127.0.0.1`.
- In the combined image, OpenBao's listener stays on container loopback.

### Container

The Compose file in the repository applies all of these. Do the same with `docker run` or Kubernetes.

| Setting | Combined image | UI-only image |
| --- | --- | --- |
| User | uid 100, gid 101, non-root | uid 10001, gid 10001, non-root |
| Init process | Required: `--init` or `init: true` | Recommended |
| Linux capabilities | Drop all | Drop all |
| `no-new-privileges` | Yes | Yes |
| Read-only root filesystem | Yes, with a writable `/tmp` | Yes, with a writable `/tmp` for the database export |
| Writable paths | `/bao/file`, `/tmp` | `/data`, `/tmp` |
| Process limit | 256 is enough | 256 is enough |

In Kubernetes, set `runAsNonRoot: true` and `readOnlyRootFilesystem: true`, and mount an `emptyDir` at `/tmp`.

Neither image ships npm, yarn, corepack or apk. The application files are owned by root, so the runtime user cannot modify them.

### Secrets around the container

- The unseal keys, recovery keys and initial root token are yours to store. The UI does not keep them.
- `BAO_SEAL_STATIC_KEY` unseals the storage. Keep it apart from the volume. See [Auto-unseal](/openbao-ui/operations/auto-unseal/#keep-the-key-safe).
- Dev mode needs an explicit root token and keeps storage in memory. Keep it on loopback.
