---
title: Develop locally
description: Run the UI from source against a real or mock OpenBao, run the tests, and build the Docker images yourself.
---

The UI is a Next.js app. The repository uses pnpm and Node 22.

## Run from source

You need an OpenBao for the UI to talk to. Use a real one in dev mode, or the mock that ships with the repository.

```bash
# Terminal 1: a backend on port 8200
bao server -dev -dev-root-token-id=root
# or, with nothing to install: an in-memory mock with KV v2
pnpm mock:bao

# Terminal 2: the UI
pnpm install
pnpm dev
```

Open <http://localhost:3000>. You are redirected to `/ui2/login`. Sign in with the Token method and `root`.

`pnpm dev` keeps the UI database in `.data/ui.db` and runs in managed mode. Copy `.env.example` to `.env.local` to change settings. Every variable is described in [Configuration](/openbao-ui/reference/configuration/).

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit tests, Vitest
```

## Change a stored setting or record

Login settings, role templates, access roles, project credentials and checklist progress are stored as JSON. Each has one Zod schema in `lib/schemas/`, which gives both its TypeScript type and its validation.

`lib/config-store.ts` pairs a schema with its storage name and checks every read and write:

```ts
export const roleTemplates = configList("role-templates", roleTemplate);
export const onboardingProgress = configObject("onboarding", onboarding);
```

Use `configList` for a list of items and `configObject` for a single object.

A record that no longer matches its schema answers `503`, and the reason goes to the server log. So a new field must be optional, or come with a migration that updates the records already saved.

## Change the UI database schema

Migrations are numbered files in `lib/migrations/`. One migration serves SQLite, PostgreSQL and MySQL.

1. Add the next numbered file with an `up` function. Branch on the dialect only where the databases differ.
2. List it in `lib/migrations/index.ts`. A test fails if you forget.
3. Update the table types in `lib/db.ts`.

Never edit or rename a migration that has shipped. The UI applies pending ones when it opens the database.

To test against real servers, give `tests/unit/db-external.test.ts` their URLs, separated by spaces:

```bash
UI_STORE_TEST_URLS="postgres://user:password@localhost/ui mysql://user:password@localhost/ui" \
  pnpm vitest run tests/unit/db-external.test.ts
```

## End-to-end tests

The Playwright suite runs against a stack that is already up. The simplest one is the development Compose file:

```bash
BAO_DEV_ROOT_TOKEN_ID=local-dev-token docker compose -f docker-compose.dev.yml up --build
# in another terminal
E2E_TOKEN=local-dev-token pnpm e2e
```

The suites share one OpenBao instance and change its auth and branding configuration, so they run with one worker.

## Build the images

The `Dockerfile` has two final targets.

```bash
# Combined image: the UI and OpenBao
docker build --target runner -t openbao-ui .

# UI-only image
docker build --target ui -t openbao-ui-standalone .
```

Without `--target`, Docker builds the last stage, which is the combined image.

To embed another OpenBao version:

```bash
docker build --target runner --build-arg OPENBAO_VERSION=2.7.4 -t openbao-ui .
```

`OPENBAO_IMAGE` takes a full image reference in place of a version. The default is the digest recorded in `.openbao-image`.

The published images are `linux/amd64`. The base images the Dockerfile pins are also published for arm64, so a build on an arm64 host should produce a native image. We have not tested that.

### Image test scripts

Each script takes the image to test. CI runs all of them on every build.

| Script | Checks |
| --- | --- |
| `docker/test-hardened-transport.sh <image>` | Hardened transport, through the Helm entrypoint |
| `docker/test-storage-migration.sh <image>` | A volume with `file` storage comes up on Raft with its data |
| `docker/test-static-seal.sh <image>` | Seal migration and unsealing by itself with `BAO_SEAL_STATIC_KEY` |
| `docker/test-audit-cap.sh <image>` | The audit log rotates at `AUDIT_LOG_MAX_MB` and OpenBao keeps auditing |
| `docker/test-ui-only.sh <ui image> <openbao image>` | The UI-only image against a separate stock OpenBao |

## Cut a release

1. Set the new version in `package.json`. The About page reads it from there.
2. Update the image tags in `README.md` and in this site. Search for the old version, and for `:latest`.
3. Describe anything an operator must do in [Upgrade](/openbao-ui/operations/upgrade/#one-time-changes).
4. Merge, and wait for CI on `main` to pass.
5. Tag that commit `vX.Y.Z` and push the tag. The workflow tests the images and publishes them. Release tags are never overwritten, so check the commit first.
6. When the images are out, create the GitHub release from the tag.

[Image tags and versions](/openbao-ui/reference/image-tags/#a-ui-release) describes what the workflow publishes.

## UI components

Components live in `components/ui/`. They come from [coss ui](https://coss.com/ui/docs), copy-paste components built on Base UI. The registry is configured in `components.json`, so you can add one with the shadcn CLI:

```bash
pnpm dlx shadcn@latest add @coss/<component>
```

## Product and design direction

`PRODUCT.md` in the repository describes who the UI is for, its voice, and its design principles. The [roadmap](/openbao-ui/project/roadmap/) covers the feature plan.

## The documentation site

This site lives in `website/`. See [Contribute to the docs](/openbao-ui/project/contributing-docs/).
