---
title: Roadmap
description: The product direction for OpenBao UI, feature domain by feature domain, with the status of each phase.
---

:::note[Status]
Phases 0 to 6 are built. Phase 7 is partly built: the comparison view and the audit log viewer exist, and approval workflows are [designed but not built](/openbao-ui/project/approval-workflows/). Section 5 records the original plan. The code today does not use react-hook-form, zod, CodeMirror or a generated OpenAPI client.
:::

OpenBao UI is a web UI for [OpenBao](https://openbao.org) with clean, fast UX and progressive disclosure. It mirrors OpenBao's own primitives: namespaces, mounts and engines, paths, policies. It does not invent a separate workspace or environment model.

On this page 🔴 marks a destructive operation that needs a confirm dialog, and 🟢 marks a read-only one.

## 1. Design principles

1. Mirror the primitives, polish the experience. Show real OpenBao objects (namespace, mount, path, policy, role, lease) with friendly names and good affordances. There is no hidden model for users to reverse-engineer.
2. Purpose-built dashboards per engine, in place of one generic key and tree browser. KV, Transit, PKI, SSH and Database each get a screen tuned to their workflow.
3. Scope is always obvious through switchers (see section 2). The user can tell at a glance which namespace, which engine or mount, and which path they are in.
4. Capability-aware UI. Hide or disable what the token cannot do, using `sys/internal/ui/resultant-acl` and `sys/capabilities-self`. Never show a button that will return 403.
5. Guardrails on destructive actions. Every 🔴 operation (seal, rekey, rotate, revoke, destroy, delete, Raft restore) gets a typed-confirm dialog.
6. OpenAPI as the source of truth. `sys/internal/specs/openapi` is accurate for the target build. Use it to generate types and drive config forms.

## 2. Information architecture and switchers

Because the UI mirrors primitives, navigation is built around three nested scope selectors. Where each switcher lives is the core UX decision.

```text
┌ Namespace ▾ ────────────────────────────── (global, top-left; X-Vault-Namespace)
│
├─ Overview                 system status / health
├─ Secrets        ── Engine ▾ (mount switcher) ── /path/breadcrumbs ──
│     KV · Transit · PKI · SSH · Databases · LDAP · K8s · TOTP …
├─ Access
│     Auth methods · Identity · Policies · Tokens & Leases
└─ Operations
      Seal/Unseal · Rekey/Rotate · Raft · Audit · Quotas · Plugins · Config
```

| Switcher | Where it lives | Scope it sets | Backed by |
| --- | --- | --- | --- |
| Namespace | Global, top-left of the app shell, like an organization switcher. It persists across the whole UI and sets `X-Vault-Namespace` on every call. | The tenant and isolation boundary, with its own mounts, policies, identities and tokens. | `sys/namespaces`, `sys/internal/ui/namespaces` |
| Engine or mount | Inside a section, for example a left rail or header dropdown in Secrets or Auth methods. | Which mounted engine you are working on. | `sys/internal/ui/mounts`, `sys/mounts`, `sys/auth` |
| Path and breadcrumbs | An in-page breadcrumb and tree inside a KV engine. | The folder within the engine. | KV `metadata/` LIST |

Conveniences that make this work without setup:

- A per-user default namespace and pinned mounts, stored in the browser.
- A command palette to jump to any namespace, engine, path or action.
- Namespace and engine shown in the breadcrumb, so deep links are unambiguous.

A mapping note for people coming from Infisical: a namespace is roughly an organization or project scope, a mount is a typed project, and a KV path is a folder. OpenBao has no native "environment". Teams usually model environments as namespaces or as separate mounts, so the namespace and mount switchers already cover it.

## 3. Feature domains

Each domain lists its coverage (the main `/v1/` paths), the UX approach, and implementation notes.

### A. Foundation and app shell

Phase 1, extending phase 0.

- Coverage: all login methods (`auth/userpass`, `approle`, `ldap`, `jwt/oidc`, `kubernetes`, `cert`, `radius`, `kerberos`, and token); the namespace switcher; the session and token bar (`auth/token/lookup-self`, `renew-self`, logout 🔴).
- UX: login with method tabs; an OIDC redirect and callback flow; a TTL countdown; capability-aware navigation; a command palette; dark mode; toasts; onboarding for empty states.
- Implementation: one BFF route handler per login method; the namespace header added by the proxy; TanStack Query for caching and invalidation; an httpOnly token cookie.

### B. KV secrets

Phase 2. Built deep first.

- Coverage: KV v2 (`:mount/data`, `metadata`, `subkeys`, `delete`, `undelete`, `destroy` 🔴, CAS), KV v1, and Cubbyhole (`cubbyhole/`).
- UX: a path and folder tree with breadcrumbs; masked values with show and hide; inline edit; a version sidebar per secret with diff and rollback, since KV v2 stores versions natively; tags and comments through `custom_metadata`; search; copy; `.env` import and export; one-time secret sharing through response wrapping (`sys/wrapping/wrap`).
- Implementation: dynamic routes at `/ui2/secrets/[mount]/[...path]`; a JSON editor; client-side version diff; soft delete and destroy clearly told apart.

### C. Other secrets engines

Phase 5. Typed dashboards.

- Transit (KMS): list and create keys, `rotate` 🔴; dialogs for encrypt, decrypt, sign, verify and datakey; guarded `export` and `backup` 🔴. Paths: `transit/keys`, `transit/encrypt|decrypt|sign|verify`.
- PKI: issuers and CAs, roles, `issue` and `sign`, the certificate list, `revoke` 🔴, CRL, ACME config, `tidy`. Paths: `pki/issuers`, `pki/roles`, `pki/issue/:role`, `pki/certs`.
- SSH: CA config, roles, `sign` and `issue`, the public key. Paths: `ssh/config/ca`, `ssh/sign/:role`.
- Database, LDAP, Kubernetes, TOTP, RabbitMQ: connections, dynamic and static roles, generating credentials, `rotate-root` and `rotate-role` 🔴. These are lease-backed.
- UX: a wizard to enable an engine (`sys/mounts`) with per-type config forms, schema-driven from OpenAPI where possible. A consistent "configure, then use" flow.

### D. Access: auth methods

Phase 4.

- Coverage: `sys/auth` enable, disable 🔴 and tune, plus per-method config: userpass users, AppRole roles with role-id and secret-id, LDAP, OIDC roles, Kubernetes, cert, RADIUS.
- UX: a three-step wizard (create a role, configure auth, issue a token or secret-id) as the template for OpenBao's CLI-heavy setup.

### E. Access: identity and MFA

Phase 4.

- Coverage: entities, entity aliases, internal and external groups, group aliases, membership, `merge` 🔴, lookup. Login MFA (TOTP, Duo, Okta, PingID), which is open source in OpenBao, through `identity/mfa/...` and login enforcement. OIDC provider, where OpenBao acts as an identity provider, comes later.

### F. Access: policies and authorization

Phase 3.

- Coverage: ACL policies (`sys/policies/acl`), password policies, a capabilities tester (`sys/capabilities`), a resultant-ACL viewer.
- UX: an HCL editor with syntax checking; a tester for "what can token X do on path Y?".

### G. Access: tokens and leases

Phase 3.

- Coverage: token roles; create, lookup by accessor, `revoke` 🔴; a lease browser with `sys/leases/lookup`, `renew`, `revoke`, `revoke-prefix` and `revoke-force` 🔴, and a count.

### H. Operations and admin

Phase 6.

- Coverage: a status dashboard 🟢 from `sys/health`, `seal-status`, `leader`, `ha-status`, Raft `configuration` and `autopilot/state`, `version-history`, `host-info`, `metrics` and activity counters. A first-run init wizard with seal, unseal and `step-down` 🔴. Multi-step rekey, rotate and generate-root 🔴. Audit devices and, with a log store, a filterable audit log table. Raft snapshots (download, `restore` 🔴) and peers. Rate-limit and lease-count quotas. The plugin catalog. CORS and UI config. Locked users.

### I. Cross-cutting

- Typed-confirm dialogs for all 🔴 operations; capability gating everywhere; consistent display of OpenBao's `errors[]`; toasts; keyboard navigation; dark mode; tools (`sys/tools/random|hash`) and a wrapped-token utility.
- Inline progressive disclosure (`components/ui/disclosure.tsx`). Views are simple by default and reveal advanced, rare or dangerous detail on demand. It is applied to the Overview page (system details), the KV secret detail (version history and danger zone) and the Identity detail (IDs and aliases). New screens should follow the same pattern.
- Toasts (`lib/toast.ts` and `components/toaster.tsx`). App-wide success and error feedback is wired once into the TanStack `MutationCache`. Every mutation reports errors automatically. An action sets `meta.success` for a confirmation, and a form with inline errors opts out with `meta.silentError`.

## 4. What OpenBao has and does not have

Relied on:

- Namespaces are open source in OpenBao, so the namespace switcher is a first-class feature.
- Login and identity MFA are open source (TOTP, Duo, Okta, PingID).

Not present, so no UI is built for them: Control Groups, Sentinel EGP and RGP, DR and performance replication, Transform and FPE, the KMIP and KMS secrets engines, and cloud IAM auth methods such as AWS, Azure and GCP. The database plugin set is smaller, for example Valkey and not Redis.

## 5. Implementation approach

This section is the original plan. See the status note at the top for what differs today.

- Architecture: Next.js App Router as a BFF. An httpOnly token cookie. The namespace passed as a header by the proxy. `/v1/*` proxied to OpenBao. `/ui2/api/*` for aggregation and custom flows such as the OIDC callback.
- Data: TanStack Query for caching, optimistic updates and invalidation per mount and path.
- Forms: react-hook-form and zod. Schema-driven engine and auth config forms from `sys/internal/specs/openapi` where feasible.
- UI kit: coss ui (Base UI and Tailwind) for tables, dialogs, tabs and the command palette. CodeMirror for HCL and JSON editing.
- Routing: route groups per domain, and dynamic routes per mount (`/ui2/secrets/[mount]/[...path]`, `/ui2/access/auth/[mount]`).
- Types: a typed OpenBao client generated from OpenAPI, to keep paths and parameters accurate.

## 6. Phased plan

| Phase | Status | Theme | Domains | Deliverables |
| --- | --- | --- | --- | --- |
| 0 | Built | Infrastructure, login, status | | Next.js BFF, single image, token and userpass login, Overview |
| 1 | Built | Foundation | A | Namespace switcher, BFF proxy, login methods (token, userpass, LDAP, AppRole, OIDC), capability-aware navigation, command palette, dark mode, session and TTL bar with renew |
| 2 | Built | KV | B | KV v2 browse and edit, versions and rollback, masked values, soft delete and destroy, create dialog, Cubbyhole |
| 3 | Built | Authorization | F, G | ACL HCL editor, capabilities tester, token create, list and revoke, lease browser |
| 4 | Built | Access management | D, E | Auth methods: enable, disable, per-method config (userpass, AppRole and LDAP by hand; JWT/OIDC, Kubernetes and cert through a generic field-spec engine) and tune. Identity entities and groups. MFA: TOTP methods and login enforcements |
| 5 | Built | Engines | C | Dashboards dispatched by engine type: Transit (encrypt, decrypt, rotate), PKI (root, roles, issue), SSH (CA, roles, sign), Database (connections, roles, generate credentials) |
| 6 | Built | Operations | H | Bootstrap (init wizard and unseal flow before login), status dashboard (seal, HA, leader, key term, storage), rotate key and seal, audit listing (read-only, since OpenBao manages devices declaratively), rate-limit quotas, plugin catalog. Deferred: rekey, generate-root, Raft snapshots |
| 7 | Partly built | Differentiators | | Comparison across environments and the audit log viewer are built. Approval workflows are [designed](/openbao-ui/project/approval-workflows/) and need a stateful control plane. Secret sync and integrations are future work |

## 7. Deferred and open questions

- Approval workflows (PR-style change requests, multi-step access requests) need a control-plane layer above OpenBao's stateless model. The [design](/openbao-ui/project/approval-workflows/) is written. The build waits on product decisions.
- The audit log viewer reads the tail of the audit file. A filterable history would need a queryable log store behind the audit devices.
- Rekey, generate-root and Raft snapshots in the UI are deferred.
- Secret sync and integrations are future work.
- Whether to ship an OpenAPI-generated client or keep hand-written typed wrappers.
