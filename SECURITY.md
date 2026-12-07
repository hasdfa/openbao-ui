# Security model

This UI is a thin BFF in front of OpenBao. It holds no secrets itself; OpenBao
remains the source of truth and the enforcement point for every operation.

## Token handling
- The OpenBao token is stored in an **httpOnly** cookie (`__Host-bao_token` by default in production), so it is
  never readable by client-side JavaScript (mitigates token theft via XSS).
- Upgrading from the previous production default requires a fresh sign-in.
  An explicit `BAO_COOKIE_NAME` remains supported.
- Credentials minted during UI sign-in use a separate httpOnly cookie. Logout
  attempts to revoke those tokens and clears the local session even if OpenBao
  is unavailable. Pasted credentials remain valid after logout.
- The cookie is `SameSite=lax`, `secure` in production, `path=/`.
- All authenticated calls go through the BFF proxy (`/ui2/api/bao/*`), which
  injects the token server-side. The browser never sends the token directly.

## Authorization
- OpenBao enforces all authz. The BFF proxy is **no more privileged than the
  user's own token** — it simply forwards the user's token.
- The UI is capability-aware (`sys/internal/ui/resultant-acl`) for affordances
  only; it is not a security boundary. A limited token cannot perform actions
  the API would reject regardless of what the UI shows.

## CSRF
- `SameSite=lax` already blocks the session cookie on cross-site POST/fetch.
- Defense-in-depth: state-changing BFF routes (`/ui2/api/auth/*`, non-GET
  `/ui2/api/bao/*`) reject cross-site requests via an Origin / `Sec-Fetch-Site`
  same-origin check (`lib/csrf.ts`). Cookie-backed writes require Origin or
  same-origin fetch metadata. An Origin must match scheme, host and port.

## Proxy hardening
- The proxy is strictly scoped under `/v1/`; path segments of `.`/`..` are
  rejected so a crafted path cannot escape the prefix.
- Only `X-Vault-Token`, `X-Vault-Namespace`, and `Content-Type` are forwarded
  upstream — arbitrary client headers are not proxied.
- The authenticated proxy validates the session with OpenBao before forwarding,
  caps requests at 2 MiB and responses at 4 MiB, and uses a 10-second upstream
  timeout. Auth and discovery calls bound JSON responses to 1 MiB.
- Compatibility mode fronts the native OpenBao API and Classic UI. Hardened
  mode removes both routes from the UI port. The login discovery endpoint
  reads only publicly listed auth mounts and returns path, type and description.
  The native listener has its own network policy.

## Response headers

Dynamic app documents receive a per-request script nonce shared by Next's
hydration scripts and the theme initializer. CSP permits HTTPS branding images
and inline styles and denies framing, plugins and base URL overrides. Global
headers include `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and
`Referrer-Policy: no-referrer`.

## Sign-in throttling

Each server process limits concurrent or failed credential attempts to ten per
minute. Token attempts use a credential digest. Password and AppRole attempts
use namespace, mount and login identity. Successful attempts release their slot.
OIDC allows twenty starts per minute per mount and normalized work email
(or per mount for flows without email). Each limiter retains at most 4,096
hashed identities. Use ingress rate limiting for source-IP limits across
credentials or multiple replicas.

## OIDC
- The OIDC login uses a server-generated `client_nonce` (httpOnly cookie) and
  the provider-returned `state`; the callback validates both. The provider must
  allow-list this app's callback URL.

## Deployment notes
- Run behind TLS. The combined image defaults to persistent Raft storage.
  OpenBao listens only on container loopback and Compose binds Next.js to host
  loopback.
- Dev mode (`BAO_DEV=1`) requires an explicit development-only root token and
  uses in-memory storage. Keep it on loopback.
- See the [deployment security guide](docs/deployment-security.md) for
  reverse-proxy and storage configuration.
