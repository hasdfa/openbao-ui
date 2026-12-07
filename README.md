# OpenBao UI

A modern, simple UI for [OpenBao](https://openbao.org) — Infisical-style UX,
built with **Next.js**, **Tailwind CSS**, and **[coss ui](https://coss.com/ui/docs)**
(copy-paste components on Base UI). The UI and OpenBao ship in a **single Docker
image**.

## Screenshots

Create a **shareable, project-scoped access group** across an environment group —
with a live preview of the exact OpenBao policy it generates:

![Creating a shareable access group](docs/screenshots/walkthrough.gif)

Give your service an **app identity (AppRole)** so it gets a short-lived, scoped
token in production — the guide is wired to your environment and secret path:

![App identity (AppRole) setup](docs/screenshots/app-identity.gif)

|  |  |
| --- | --- |
| ![Overview](docs/screenshots/overview.png)<br/>**Overview** — seal status, token policies, engines | ![Secrets & environment groups](docs/screenshots/secrets.png)<br/>**Secrets** — environments, colors & shareable env groups |
| ![Scoped access builder](docs/screenshots/grant-access.png)<br/>**Grant access** — env group × project × level → policy + group | ![Team](docs/screenshots/team.png)<br/>**Team** — scoped roles + member assignment |
| ![App identity guide](docs/screenshots/guides-app-identity.png)<br/>**Guides** — app identity (AppRole) setup + snippets | ![Secret detail](docs/screenshots/secret-detail.png)<br/>**Secret** — KV value view |

## Architecture

Next.js is the single front door (a BFF), and OpenBao runs alongside it inside
the same image, reachable only on loopback:

```
                 ┌───────────────────────── single Docker image ─────────────────────────┐
   browser  ───► │  Next.js (:3000)                                                         │
                 │   ├── /ui2/*      → React pages (coss ui — this app)                      │
                 │   ├── /ui2/api/*  → BFF route handlers (auth, session)                    │
                 │   ├── /ui/*       → rewrite/proxy ─────────►  OpenBao stock UI            │
                 │   └── /v1/*       → rewrite/proxy ─────────►  OpenBao (127.0.0.1:8200)    │
                 └──────────────────────────────────────────────────────────────────────────┘
```

- **`/ui2/*`** — this application's pages (served under `basePath: /ui2`). The
  root `/` redirects here.
- **`/ui2/api/*`** — custom API routes. Login validates credentials against
  OpenBao server-side and stores the token in an **httpOnly cookie** — it never
  reaches client JS.
- **`/ui/*`** — OpenBao's own **stock UI**, proxied through untouched so both
  UIs coexist (`ui = true` in `docker/openbao.hcl`; auto-on in dev mode). A
  **Classic UI** link in the sidebar points here.
- **`/v1/*`** — transparently proxied to the embedded OpenBao
  (`next.config.ts` → `rewrites()`).

Only port **3000** is exposed; OpenBao stays internal.

## Local development

Run OpenBao (or the bundled mock) and the UI separately:

```bash
# 1. Backend (one terminal) — real OpenBao …
bao server -dev -dev-root-token-id=root        # listens on :8200
#    … or the dependency-free mock (in-memory KV v2, no install needed):
pnpm mock:bao                                   # listens on :8200, token: root

# 2. UI (another terminal)
pnpm install
pnpm dev                                        # http://localhost:3000
```

Open <http://localhost:3000> → you'll be redirected to `/ui2/login`. Sign in with
the **Token** method using `root`. The Overview page shows live seal status, your
token's policies, and the enabled secret engines; **Secrets** lets you browse KV
engines, create/edit secrets, view version history, and roll back — all fetched
through the proxy, proving the frontend ↔ backend wiring end to end.

Config via env (see `.env.example`): `OPENBAO_ADDR`, `BAO_COOKIE_NAME`, and the
optional `OPENBAO_UI_PUBLIC_URL` ([behind a reverse proxy](#behind-a-reverse-proxy)).

### Architecture detail: client data flow

Interactive pages use **TanStack Query** against an **authenticated BFF proxy**
(`/ui2/api/bao/<path>`). The proxy injects the httpOnly token and the
`X-Vault-Namespace` header server-side, so the token is never exposed to client
JS while the UI still gets live, cacheable reads/writes.

## Single image (UI + OpenBao)

The image starts OpenBao in persistent single-node Raft mode. With the default
Compose file, the UI listens on host loopback and Docker stores state in the
named `openbao-data` volume.

```bash
docker compose up --build
```

On a fresh volume, open <http://localhost:3000/ui2/login> to initialize OpenBao,
save the keys, and unseal it. For production, put an HTTPS reverse proxy in front
of the loopback listener and set `OPENBAO_UI_PUBLIC_URL` to the public origin.

#### Development with Docker

The separate dev Compose file selects `BAO_DEV=1`. Set a development-only
token and use it to sign in at <http://localhost:3000>. Dev mode starts
auto-unsealed and loses its OpenBao state when the container stops.

```bash
BAO_DEV_ROOT_TOKEN_ID=local-dev-token docker compose -f docker-compose.dev.yml up --build
```

For `docker run`, pass `--init -p 127.0.0.1:3000:3000 -e BAO_DEV=1` and
`-e BAO_DEV_ROOT_TOKEN_ID` with the token exported in your shell. For persistent
mode with `docker run`, mount your storage volume at `/bao/file`. See the
[deployment security guide](docs/deployment-security.md) for reusing a volume.

#### Auto-unseal with a static key

Without a seal key, OpenBao starts sealed after every restart and waits for the
unseal keys. Set `BAO_SEAL_STATIC_KEY` in the Compose environment or pass
`-e BAO_SEAL_STATIC_KEY` to `docker run` to make it unseal itself:

```bash
openssl rand -base64 32   # the value of BAO_SEAL_STATIC_KEY
```

- The entrypoint adds a `seal "static"` block that reads the key from the
  environment. The key never reaches the disk.
- On an instance that already uses unseal keys, the first start with the
  variable enters seal migration. Send the unseal keys once with
  `"migrate": true` (`PUT /v1/sys/unseal`). They become recovery keys.
- Keep a copy of the key offline. If you lose it, the data can only come back
  from a backup. If you remove the variable later, OpenBao does not start.
- The variable works with this image's own entrypoint only. With the Helm chart,
  put the seal block in the chart's config.

#### With the OpenBao Helm chart

The chart starts the server with `/usr/local/bin/docker-entrypoint.sh bao server
-config=...`, the stock image's entrypoint. This image ships a drop-in at that
path: OpenBao runs exactly as the chart configures it (its config, storage,
probes and signals; `BAO_DEV` and `docker/openbao.hcl` are not used), and the UI
starts beside it on port 3000. Set the image and expose the UI port:

```yaml
server:
  image:
    repository: ghcr.io/<owner>/openbao-ui
    tag: <tag>
  extraPorts:
    - name: ui
      containerPort: 3000
  service:
    extraPorts:
      - name: ui
        port: 3000
        targetPort: 3000
```

The UI reaches OpenBao at `http://127.0.0.1:8200`. If the chart's listener uses
TLS, set `OPENBAO_ADDR` in `server.extraEnvironmentVars` to match. The UI keeps
its database at `/openbao/data/ui.db` on the chart's data volume (override with
`UI_DB_PATH`). For the audit-log viewer, point `AUDIT_LOG_PATH` at the file of
a `file` audit device declared in the chart's config.

#### Upgrading a volume from `file` storage

Images before OpenBao 2.7 used the `file` storage backend, which 2.7 removed.
On first boot this image migrates such a volume to raft by itself (using a
bundled OpenBao 2.6.3 that can still read `file`), then starts normally:

- Unseal with the **same keys** as before; the root token and all data carry over.
- The old data is moved to `/bao/file/legacy-file/` and kept as a rollback
  copy. To roll back to an older image, move its contents back to `/bao/file/`
  first; otherwise the older image sees an empty, uninitialized vault.
- Volumes with **child namespaces** are refused and left untouched: OpenBao
  can't yet migrate those correctly and they fail from the second boot
  ([openbao/openbao#3921](https://github.com/openbao/openbao/issues/3921)).
  Keep them on an image with OpenBao 2.6.x for now.

`docker/test-storage-migration.sh <image>` replays this upgrade; CI runs it on
every build.

### Behind a reverse proxy

The app derives its **public origin** (used for the OIDC `redirect_uri` and the
post-login redirect) from each request's `Host` / `X-Forwarded-Host` +
`X-Forwarded-Proto` headers. That works out of the box when your proxy forwards
those headers.

If your proxy/load balancer **rewrites or drops** them — symptom: "Sign in with
Google" fails with *"OpenBao returned no authorization URL…"* pointing at an
unexpected host like `0.0.0.0:3000` — set the public URL explicitly:

```bash
docker run … -e OPENBAO_UI_PUBLIC_URL=https://bao.example.com openbao-ui
```

This pins the origin to that exact value regardless of request headers. It is
also echoed to the OIDC setup wizard, so the role's `allowed_redirect_uris` is
registered with the **same** URL the login flow sends — keep this value in sync
with the redirect URI registered in your Google/OIDC provider. Only the origin
(`scheme://host[:port]`) is used; any path is ignored.

### Versioning & releases (tag parity with OpenBao)

The published image embeds a specific OpenBao version and is **tagged to match
it**, so picking a tag picks the OpenBao inside:

| Our image (`ghcr.io/hasdfa/openbao-ui`) | Embedded OpenBao |
| --- | --- |
| `:2.7.3`, `:2.7`, `:2` | `quay.io/openbao/openbao:2.7.3` |
| `:latest` | newest released OpenBao |
| `:sha-<commit>` | immutable, per-commit |

- **`.openbao-version`** records the release version and **`.openbao-image`**
  records its upstream digest. Both Dockerfiles default to that digest.
  Override a local build with `--build-arg OPENBAO_VERSION=<x.y.z>` to select
  an upstream tag or `--build-arg OPENBAO_IMAGE=<ref>` to specify the full
  image reference.
- A manual publish can specify `openbao_version` to resolve that release's
  upstream digest, or also supply `openbao_image` as an explicit digest
  reference. Publish checks the candidate's embedded version before tagging
  and pushing the tested image.
- **Auto-release:** `.github/workflows/sync-openbao.yml` runs weekly — when
  OpenBao cuts a new release it publishes a matching `openbao-ui:<version>`
  image and opens a PR bumping the pin. So **every new OpenBao release gets a
  matching UI image automatically.** `publish.yml` also ships on every push to
  `main` (re-publishing `:latest` + the current version tags).

## coss ui

Components live in `components/ui/*`. The coss registry is configured in
`components.json` (`@coss`), so real coss/Base-UI components can be pulled in via
the shadcn CLI as the UI grows:

```bash
npx shadcn@latest add @coss/<component>
```

## Features

A full management UI, not just a viewer — everything below is implemented and
talks to OpenBao live through the proxy:

**Secrets**
- KV **v2 and v1** — browse, create, and edit, with **version history,
  one-click rollback**, and soft-delete / destroy
- **Environments** — friendly names, colors, and shareable **env groups** layered
  on your KV mounts; create or disable an environment right from the UI
- A folder lists **every field and value** of its secrets in one table — masked
  until revealed, filterable by field name, **editable in place** (staged, then
  saved as a new version) — with other **environments side by side** as columns
- **Compare** a secret path across environments side by side
- Dashboards for **Transit, PKI, SSH, Database, and Cubbyhole**

**Access**
- **Team** — members (identity entities), role templates, and **scoped access
  roles**: grant an env group + project at a chosen level with a **live preview of the
  exact policy**, materialized as a real OpenBao policy + identity group
- **Auth methods** — enable/configure userpass, LDAP, AppRole, and a guided
  **Google (OIDC) sign-in wizard**
- **Identity** (entities & groups), **policies & capabilities**, **tokens**,
  **leases**, and **MFA**

**Operations**
- Seal status / health, **quotas**, **plugins**, and an **audit log** viewer
- Built-in **initialize → save keys → unseal** bootstrap flow for fresh instances

**Settings**
- Login customization / branding, server config, password policies, preferences,
  and **multi-namespace** switching

Plus a command palette, dark mode, copy-paste **integration guides** for your
app, and a first-run onboarding checklist.

> Early but real, and actively developed. Feedback, issues, and PRs are very
> welcome.
