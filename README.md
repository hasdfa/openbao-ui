# OpenBao UI

A modern, simple UI for [OpenBao](https://openbao.org) — Infisical-style UX,
built with **Next.js**, **Tailwind CSS**, and **[coss ui](https://coss.com/ui/docs)**
(copy-paste components on Base UI). The UI and OpenBao ship in a **single Docker
image**.

## Screenshots

Grant a team read access to the **payments** project in staging and production.
The access builder previews the OpenBao policy before you save it.

![Selecting staging, production, and the payments folder, then saving the reader role](docs/screenshots/walkthrough.gif)

Choose **AppRole** in the integration guide to see the setup commands and a
Node.js example for reading `payments/config` in production.

![Configuring the production AppRole guide and opening its Node.js example](docs/screenshots/app-identity.gif)

|  |  |
| --- | --- |
| ![OpenBao status and system details](docs/screenshots/overview.png)<br/>**Overview** — seal status, version, and engine counts | ![Projects across development, production, and staging](docs/screenshots/secrets.png)<br/>**Secrets** — projects by environment |
| ![Policy preview for the payments reader role](docs/screenshots/grant-access.png)<br/>**Grant access** — preview a scoped policy | ![Demo team member and assigned role](docs/screenshots/team.png)<br/>**Team** — members and their roles |
| ![AppRole setup commands for payments](docs/screenshots/guides-app-identity.png)<br/>**Guides** — connect a service with AppRole | ![Production configuration and its two versions](docs/screenshots/secret-detail.png)<br/>**Secret detail** — fields and version history |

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

**Changing stored settings and records:** their shapes are Zod schemas in
`lib/schemas/`, one file each. `lib/config-store.ts` pairs a schema with its
storage name (`configList("role-templates", roleTemplate)`) and validates every
read and write. Changing the shape of records already saved needs a migration.

**Changing the UI database schema:** add the next numbered file to
`lib/migrations/`, list it in `index.ts` there, and update the table types in
`lib/db.ts`. One migration serves SQLite, PostgreSQL and MySQL; branch on the
dialect inside it only where they differ. The UI applies pending migrations when
it opens the database. Set `UI_STORE_TEST_URLS` to run
`tests/unit/db-external.test.ts` against real PostgreSQL or MySQL.

### Architecture detail: client data flow

Interactive pages use **TanStack Query** against an **authenticated BFF proxy**
(`/ui2/api/bao/<path>`). The proxy injects the httpOnly token and the
`X-Vault-Namespace` header server-side, so the token is never exposed to client
JS while the UI still gets live, cacheable reads/writes.

Signing out clears the browser session. Tokens and their children keep their OpenBao lifetimes. To invalidate a token tree, explicitly revoke it in OpenBao.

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

#### Hardened transport

The same image supports two deployment modes. The default, `compatibility`,
serves the raw OpenBao API at `/v1`, Classic UI at `/ui`, and the browser
initialize/unseal wizard. CLI and application guides use the UI origin.

To restrict the UI listener to the application, set these container variables:

```dotenv
OPENBAO_UI_TRANSPORT=hardened
OPENBAO_UI_PUBLIC_URL=https://ui.example.com
OPENBAO_UI_API_URL=https://api.example.com
```

Restart the container or roll the pod. No rebuild is needed. Requests to
`/v1` and `/ui` on the UI port return 404. The login page still discovers
public auth methods and supports token, userpass, LDAP, AppRole and OIDC.
`OPENBAO_UI_PUBLIC_URL` pins the OIDC callback origin and is required for
hardened OIDC. `OPENBAO_UI_API_URL` is the client-reachable OpenBao origin
shown in integration guides. Provide that listener or private ingress
separately. The bundled Docker listener binds to loopback. For off-container
clients, mount an OpenBao configuration with a private TLS listener and restrict
its exposure to the intended client network. If the API URL is unset, the
guides ask for the operator's endpoint.

For a new instance using the image's bundled loopback listener, initialize and
unseal from a trusted terminal. Keep the keys and initial root token in secure
operator storage. Run the unseal command for each required share:

```sh
docker exec -it <container> bao operator init -address=http://127.0.0.1:8200
docker exec -it <container> bao operator unseal -address=http://127.0.0.1:8200
```

#### Auto-unseal with a static key

Without a seal key, OpenBao starts sealed after every restart and waits for the
unseal keys. Set `BAO_SEAL_STATIC_KEY` in the Compose environment or pass
`-e BAO_SEAL_STATIC_KEY` to `docker run` to make it unseal itself:

```bash
openssl rand -base64 32   # the value of BAO_SEAL_STATIC_KEY
```

- The entrypoint adds a `seal "static"` block that reads the key from the
  environment. The key never reaches the disk.
- On a fresh static-seal instance in compatibility mode, initialize from the
  login page. Save the recovery key shares and initial root token before
  continuing to sign in. The static key handles unsealing.
- On an instance that already uses unseal keys, the first start with the
  variable enters seal migration. Send the unseal keys once with
  `"migrate": true` (`PUT /v1/sys/unseal`). They become recovery keys.
- Keep a copy of the key offline. If you lose it, the data can only come back
  from a backup. If you remove the variable later, OpenBao does not start.
- The variable works with this image's own entrypoint only. With the Helm chart,
  put the seal block in the chart's config.

#### Audit log size

The image declares a `file` audit device at `/bao/file/audit.log`. If the disk
fills up, the device fails and OpenBao refuses every request. The entrypoint
checks the file every minute. `AUDIT_LOG_MAX_MB` is a whole number of megabytes
from 1 to 999999, without a leading zero. Other values stop the container at
start. Past `AUDIT_LOG_MAX_MB` (default `100`) the entrypoint moves
the file to `audit.log.1`, replacing the older copy, and sends `SIGHUP` so that
OpenBao opens a new `audit.log`. At most two files stay, so plan for twice the
limit on the data volume. Copy `audit.log.1` off the volume if you must keep
older entries. The cap works with this image's own entrypoint only.

#### Back up the UI database

The UI keeps labels, roles and settings in `ui.db`, outside OpenBao's storage, so
a Raft snapshot does not include it. `POST /ui2/api/ui-db/export` returns a
consistent copy of the file. It accepts a token in `X-Vault-Token` or the
session cookie. The token must belong to the root namespace and have `read` on
`sys/storage/raft/snapshot`, the same grant that a snapshot backup job needs.

```bash
curl -sf -X POST -H "X-Vault-Token: $BAO_TOKEN" -o ui.db https://<host>/ui2/api/ui-db/export
```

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

The UI reaches OpenBao at `http://127.0.0.1:8200`. For HA, local standbys
must be able to forward requests internally to the active node over the cluster
listener. Alternatively, set `OPENBAO_ADDR` to an active-only API Service
(for example `https://openbao-active:8200` when the Helm release has registered
the active pod through OpenBao Kubernetes service registration and the certificate
covers that name). Verify its endpoints
follow leadership during failover and its certificate chain is trusted by Node.
An HTTP standby redirect on a BFF call produces a 502 and an operator hint in
the UI process log. The BFF never replays credentials at a redirect destination. If the chart's listener uses
TLS, set `OPENBAO_ADDR` in `server.extraEnvironmentVars` to match. The UI keeps
its database at `/openbao/data/ui.db` on the chart's data volume (override with
`UI_DB_PATH`). For the audit-log viewer, point `AUDIT_LOG_PATH` at the file of
a `file` audit device declared in the chart's config.

To enable hardened transport in the chart, add:

```yaml
server:
  extraEnvironmentVars:
    OPENBAO_UI_TRANSPORT: hardened
    OPENBAO_UI_PUBLIC_URL: https://ui.example.com
    OPENBAO_UI_API_URL: https://api.example.com
```

This setting applies to port 3000. The chart controls exposure of its native
OpenBao listener on port 8200 through its Service, Ingress and network policies.
Use that listener for CLI clients. For bootstrap, use `kubectl exec -it <pod>
-- bao operator init` and `kubectl exec -it <pod> -- bao operator unseal`
with `BAO_ADDR` and TLS settings appropriate for the chart.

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

Set `OPENBAO_UI_PUBLIC_URL=https://bao.example.com` when TLS terminates at a
proxy or the proxy rewrites Host. This pins the origin for OIDC and CSRF checks
and supplies the callback origin to the Google/OIDC setup wizard. Production
uses HTTPS (HTTP is accepted for loopback fixtures). Without an override,
compatibility mode uses the first host and scheme in `X-Forwarded-Host` and
`X-Forwarded-Proto`, falling back to Host and the request scheme. The ingress
must allow-list public hosts, overwrite client-supplied forwarding headers
and restrict direct access to the UI listener. Browser writes must match the complete public
origin, including any non-default port. Register the resulting `/ui2/api/auth/oidc/callback` URL
with OpenBao and your identity provider.

### Versioning & releases (tag parity with OpenBao)

The published image embeds a specific OpenBao version. Its tags name that
version, and UI releases add the UI version:

| Our image (`ghcr.io/hasdfa/openbao-ui`) | Embedded OpenBao | UI | Moves? |
| --- | --- | --- | --- |
| `:0.2.0-openbao-2.7.3` | `2.7.3` | release `v0.2.0` | never |
| `:2.7.3`, `:2.7`, `:2` | `2.7.3` | last `main` build that published it | yes |
| `:latest` | from the last `main` build that published it | that build | yes |
| `:sha-<commit>` | the commit's pin | that commit | on a rebuild |

Pin a `<ui>-openbao-<version>` tag (or a digest) in production. The OpenBao-only
tags follow `main`, so a UI change can land under a tag you already deployed.
Between a sync publishing a new OpenBao and its pin PR merging, a push to `main`
moves `:latest` and any rolling tag both versions share back to the pin.
`:sha-<commit>` names the source commit; a rerun rebuilds it, so pin a digest
for the exact artifact.

- **`.openbao-version`** records the release version and **`.openbao-image`**
  records its upstream digest. Both Dockerfiles default to that digest.
  Override a local build with `--build-arg OPENBAO_VERSION=<x.y.z>` to select
  an upstream tag or `--build-arg OPENBAO_IMAGE=<ref>` to specify the full
  image reference.
- A manual publish can specify `openbao_version` to resolve that release's
  upstream digest, or also supply `openbao_image` as an explicit digest
  reference. Publish checks the candidate's embedded version before tagging
  and pushing the tested image.
- Weekly sync publishes a tested `openbao-ui:<version>` image and opens a PR
  for its upstream pin. If repository settings restrict Actions from opening
  PRs, the run summary links to the prepared branch so a maintainer can open
  the PR. A retry verifies and reuses the branch. Pushes to `main` also
  publish `:latest` and the current version tags. A manual sync must run from
  the default branch.
- A UI release starts from a `vX.Y.Z` git tag that matches `package.json`.
  It publishes only `:X.Y.Z-openbao-<pin>` and the UI-only `:X.Y.Z`. A rerun
  skips a tag that already exists from the same commit, so it can finish a
  partial release. It fails if every requested tag exists, an existing tag
  comes from another commit, or a registry lookup fails. To build the same
  release for another OpenBao version, dispatch **Publish image** on the release tag with
  `openbao_version`. A non-release build older than the pin publishes only its
  exact `:<version>` tag. Off the default branch, only a build of the pin
  publishes, and only as `:sha-<commit>`.
- GHCR creates a new package as private. After the first push of
  `openbao-ui-standalone`, make it public in the package settings and check
  that an anonymous `docker pull` works.

## UI only, with an existing OpenBao

`ghcr.io/hasdfa/openbao-ui-standalone` runs only the UI and contains no OpenBao
binary. Point `OPENBAO_ADDR` at your OpenBao API. The container exits if it is
unset.

```bash
docker run -d --init --name openbao-ui -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:<version>
```

- The UI keeps its own settings (labels, branding) in `/data/ui.db`.
  Mount a volume there. OpenBao's data stays on your server.
- This image runs in **raw mode** by default; see below.

### External database instead of `ui.db`

To run the UI without a writable volume, set `UI_DB_URL` to a PostgreSQL or
MySQL/MariaDB database. The UI then keeps its settings there and never opens
`ui.db`:

```bash
docker run -d --init --name openbao-ui -p 127.0.0.1:3000:3000 --read-only \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -e UI_DB_URL='postgres://openbao_ui:<password>@db.internal:5432/openbao_ui?sslmode=require' \
  ghcr.io/hasdfa/openbao-ui-standalone:<version>
```

- Schemes: `postgres://` or `postgresql://`, and `mysql://` or `mariadb://`.
  Driver options go in the URL query string.
- On connect the UI applies its pending schema migrations. It creates
  `openbao_ui_labels`, `openbao_ui_config`, `openbao_ui_migrations` and
  `openbao_ui_migrations_lock`, so its user needs the right to create and alter
  tables. On PostgreSQL, the right to create in its schema is enough (tables go
  to the first schema on its `search_path`). It can share a database with other
  applications.
- Nothing is copied from an existing `ui.db`. Back the database up with its own
  tools: `POST /ui2/api/ui-db/export` answers 409 while `UI_DB_URL` is set.
- If the database is unreachable, settings pages report that UI storage is
  unavailable and the UI retries on the next request. Browsing and editing
  secrets keeps working.

### Raw and managed mode

`OPENBAO_UI_INVASIVE_MODE` decides how much of its own structure the UI lays
over OpenBao.

| | `managed` | `raw` |
| --- | --- | --- |
| Default in | the single image, `pnpm dev` | the UI-only image |
| Secrets page | projects across KV environments | every engine by its mount path |
| KV browser | project and environment switchers, other environments side by side | the path: mount / folder / … / secret |
| Structure and Compare (across environments) | yes | off |
| Projects, Grant access, role templates | yes | off |
| Project credentials (AppRoles the UI names and tracks) | yes | off |
| Google sign-in wizard, getting-started checklist | yes | off |
| Browsing and editing secrets, policies, auth methods, tokens | yes | yes |

Raw mode is not read-only. It removes the features that create policies,
groups, AppRoles or auth mounts under names the UI chooses, and the Secrets
page no longer reads KV mounts as environments and folders as projects. Their
API routes answer 404 and their pages say they are unavailable. The KV browser
shows each secret at its OpenBao path, mount / folder / … / secret, and reads
nothing from other mounts. Structure and Compare, which read every KV mount as
an environment, are off.

**Upgrading a UI-only deployment:** earlier versions of this image behaved as
`managed`. If you use projects, Team roles or project credentials there, set
`-e OPENBAO_UI_INVASIVE_MODE=managed` before upgrading. Nothing is deleted in
raw mode: the policies, groups and AppRoles stay in OpenBao and their records
stay in `ui.db`, so switching back restores those pages.
- Tags: `:X.Y.Z` for a UI release (never overwritten), `:latest` from `main`,
  and `:sha-<commit>` for any non-release build of the pinned OpenBao.
- For a private CA, mount the CA bundle and set `NODE_EXTRA_CA_CERTS` to its path.
- Compatibility and hardened transport work as described above. In compatibility mode
  the UI proxies `/v1` and `/ui` to `OPENBAO_ADDR`.
- The audit-log viewer reads a local file. Mount the file written by your
  `file` audit device and set `AUDIT_LOG_PATH` to its path, or the page reports
  no audit log.
- To build it locally: `docker build --target ui -t openbao-ui-standalone .`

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
