# Security model

This UI is a thin BFF in front of OpenBao. It holds no secrets itself; OpenBao
remains the source of truth and the enforcement point for every operation.

## Token handling
- The OpenBao token is stored in an **httpOnly** cookie (`__Host-bao_token` by default in production), so it is
  never readable by client-side JavaScript (mitigates token theft via XSS).
- Upgrading from the previous production default requires a fresh sign-in.
  An explicit `BAO_COOKIE_NAME` remains supported.
- Sign-in and renewal store one session credential. Logout clears the cookie
  for every auth method. OpenBao TTLs and explicit token revocation control the
  lifetime of both the session credential and any children.
- Token lookup and renewal through the BFF return UI metadata. Explicit token
  creation returns the newly minted credential to the issuing user.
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
  timeout. BFF calls reject upstream HTTP redirects. HA deployments need an
  active-only Service or working standby request forwarding. Auth and discovery calls bound JSON responses to 1 MiB.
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
Email-based OIDC allows twenty starts per minute per mount and normalized work
email. Generic OIDC starts have no local identity bucket. Set ingress quotas on
the OIDC start and login routes using a trusted source IP to bound anonymous
traffic, attempts across identities, and requests across replicas. Each local
limiter retains at most 4,096 hashed identities.

## OIDC
- Each OIDC start stores its client nonce, mount and namespace in a five-minute
  httpOnly cookie keyed by the authorization state. The server declines a start
  when the request already carries eight pending sign-in cookies. Each callback
  consumes its own cookie and OpenBao validates
  the nonce and authorization code in the original namespace. Register the UI
  callback URL with the provider.
- Google role selection uses the configured namespace and mount. Existing
  mappings without a namespace apply to root. To use a mapping created by an
  older Google setup wizard in a child namespace, save it again there.

## Deployment notes
- Run behind TLS. The combined image defaults to persistent Raft storage.
  OpenBao listens only on container loopback and Compose binds Next.js to host
  loopback.
- Dev mode (`BAO_DEV=1`) requires an explicit development-only root token and
  uses in-memory storage. Keep it on loopback.
- See the [documentation site](https://hasdfa.github.io/openbao-ui/operations/security/)
  for hardening, reverse-proxy and storage configuration.
