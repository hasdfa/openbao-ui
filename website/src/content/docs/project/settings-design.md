---
title: "Design: Settings section"
description: The original plan for the Settings section, what has been built from it, and the backlog that remains.
---

:::note[Status]
The Settings section is built: Profile, Preferences, Namespaces, Server with CORS and logging, Login customization, Password policies and About. This page keeps the original plan and the backlog found while building it.
:::

The plan below was written when Settings was the last placeholder in the sidebar. It is grounded in OpenBao endpoints verified against a live instance, and reuses existing patterns: tabbed sections like Access and Operations, capability-aware navigation, Disclosure, typed confirm and toasts.

## What belongs in Settings

| Area | Source or endpoint | Verified |
| --- | --- | --- |
| Profile (the current token) | `GET auth/token/lookup-self`: accessor, display_name, policies, entity_id, ttl, expire_time, meta, path | Yes, rich data |
| Preferences (UI, client-side) | localStorage and cookies: theme, default namespace, pinned mounts | Not applicable, client only |
| Namespaces | `LIST/GET/POST/DELETE sys/namespaces[/:path]`, open source in OpenBao | Yes: create returns 200, list returns `key_info` |
| Server info | `GET sys/config/state/sanitized`: version, cluster, storage, listeners, lease TTLs, HA | Yes, full config |
| CORS | `GET/POST/DELETE sys/config/cors`: enabled, allowed_origins, allowed_headers | Yes, editable |
| About | App version, `sys/seal-status` for the OpenBao version, brand, links | Yes |

Probed and not available in this build, so skipped: `sys/config/ui/custom-messages` returns 404 "unsupported path". The global quota config at `sys/quotas/config` exists, and fits better beside the rate-limit quotas already under Operations.

## Proposed layout

`/ui2/settings` with tabs:

1. Profile. The signed-in token at a glance: display name, policies as badges, accessor with a copy button, entity id, issue and expiry time with TTL, orphan flag, metadata. Actions: Renew when the token is renewable, reusing `/ui2/api/auth/renew`, and Sign out. Mostly read-only. Lead with name and policies, and keep raw fields behind a Disclosure.
2. Preferences. Client-side, with no API. Theme (Light, Dark, System, extending the two-way toggle), default namespace, pinned mounts for the switcher and command palette, and "Reset local preferences". Stored in localStorage. The namespace switcher reads the default.
3. Namespaces. A list with `key_info` metadata. Create with a path and optional `custom_metadata`. Delete with typed confirm, because it wipes everything in the namespace. This complements the namespace switcher, which only switches. Gated on `can("sys/namespaces")`.
4. Server. The sanitized config, read-only, as a labeled table: version, cluster name, storage type, listeners, default and max lease TTL, HA. Plus an editable CORS card: enable, allowed origins, allowed headers. Gated on `can("sys/config/state/sanitized")` and `can("sys/config/cors")`.
5. About. The OpenBao version from seal-status, the app version, the brand logo, and links to the OpenBao docs, the repository and `SECURITY.md`.

## Implementation

- `app/(app)/settings/layout.tsx` is a tabbed shell, a copy of the Access and Operations layout, with a capability-aware tab list.
- Pages: `settings/page.tsx` for Profile, then `preferences/`, `namespaces/`, `server/` and `about/`.
- Hooks in `lib/settings.ts`: `useTokenSelf` (BFF `auth/token/lookup-self`), `useNamespaces`, `useCreateNamespace`, `useDeleteNamespace`, `useSanitizedConfig`, `useCorsConfig` and `useSetCorsConfig`. All go through the existing `baoFetch` BFF proxy, with `meta.success` and `meta.silentError` for toasts.
- Reused: `useCan` for gating, `Disclosure`, `ConfirmDialog`, `CopyButton`, `useTheme` extended to three-way, `useNamespace` and `Logo`.
- Three-way theme: extend `components/theme.tsx` to support `system` with a matchMedia listener, alongside light and dark. The header toggle stays. The explicit choice lives in Preferences.
- Enable the Settings item in the sidebar and add Settings entries to the command palette.

## Verification

- Profile: sign in and confirm the token fields render. Renew updates the TTL.
- Namespaces: create `team-a`. It appears in the list and in the switcher. Delete it.
- Server: the sanitized config renders. Turn CORS on with an origin and read it back.
- Preferences: the theme persists across a reload. The default namespace is applied.
- Extend the Playwright smoke suite with a Settings tab check. Build and lint.

## Open question

Theme scope: three-way (Light, Dark, System) in Preferences, or keep only the simple toggle? The plan assumes three-way.

## Suggested phasing

The work is small enough for one pass. If split:

- A: Profile, About, and enabling the sidebar item.
- B: Namespace management.
- C: Server with CORS, and Preferences with the three-way theme.

## Built so far

- Profile, Preferences, Namespaces, Server with CORS, and About.
- A preferences engine in `lib/preferences.tsx`, wired into the app: reveal secrets by default, default editor (KV or raw JSON), toast duration, audit refresh interval.
- A Password policies tab on `sys/policies/password`, with create, edit, delete and a generate preview.
- A Logging card on the Server tab on `sys/loggers`, for the runtime log level.

## Backlog

Found during API and UX research. Ranked, and limited to what open-source OpenBao supports.

1. Mount tuning (`sys/mounts/:path/tune`): per-engine description, lease TTLs, listing visibility, audit-non-hmac keys, and per-auth `user_lockout_config`.
2. A locked users dashboard with unlock (`sys/locked-users`).
3. Quota config (`sys/quotas/config`): rate-limit response headers, audit logging and exempt paths. This complements the rate-limit quotas under Operations.
4. UI custom headers (`sys/config/ui/headers`), which complement CORS.
5. OIDC provider, where OpenBao acts as the identity provider (`identity/oidc/*`): providers, keys, clients, scopes.
6. A tools page (`sys/tools/random`, `sys/tools/hash`, `sys/wrapping/*`).
7. Key rotation config (`sys/rotate/keyring/config`) with `sys/key-status`, and Raft autopilot config and state (`sys/storage/raft/autopilot/*`, Raft only).

Out of scope because open-source OpenBao does not have them: replication, control groups, Sentinel RGP and EGP, client-count config, UI custom messages, namespace API lock, plugin container runtimes.

Client-side preferences worth adding later: a TTL warning threshold, typed-confirm strictness for all deletes, table density, date and time format, pinned or favorite mounts in the command palette, and reduced motion.
