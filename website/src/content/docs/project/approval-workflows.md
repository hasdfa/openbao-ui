---
title: "Design: approval workflows"
description: A proposed design for change requests and access requests in OpenBao UI. Not built yet.
---

:::caution[Proposed, not built]
Nothing on this page exists in the product. Today the UI applies every change directly. This is the starting point for the feature, kept here so the design is easy to find and discuss.
:::

Approval workflows are the largest remaining item on the [roadmap](/openbao-ui/project/roadmap/) (phase 7). This is a design and not code, because it adds a stateful, multi-user control plane. That is a significant architectural change and should be agreed before building.

## Problem

Two features are missing:

- Change requests: an edit to a protected path needs N approvals before it applies.
- Access requests: time-boxed elevated access, with sign-off.

OpenBao has neither. Its API is stateless and applies a write immediately, authorized only by the caller's token and policies.

To add approvals we need somewhere to hold a pending change, record who approved it, and apply it on merge. OpenBao does not keep that state.

## Goals and non-goals

Goals:

- Propose a KV change without applying it.
- Require N-of-M approval.
- Merge (apply) or reject.
- Keep an audit trail.
- Support time-boxed access requests.

Not in the first version:

- Approvals for every engine. Start with KV v2 writes and deletes.
- Replacing OpenBao policies. Approvals are an additional gate, not authorization.

## Why it needs a control plane

OpenBao cannot store a proposed-but-not-applied secret together with votes. So the design adds a small stateful service with a datastore. It can take two shapes:

1. Extend the BFF. This Next.js app gets stateful route handlers and an embedded database. This is the simplest fit for the single image.
2. A separate sidecar service that the BFF calls. Cleaner separation and scaling, more moving parts.

Recommendation: option 1 for the first version. Add a datastore to the existing BFF, and revisit a sidecar if HA or scale demands it.

### Storage

- SQLite on a mounted volume fits the single image and is fine for a single replica.
- Postgres when running several replicas or HA. Keep the data layer behind a small interface so the backend can be swapped.

## Data model

```text
ChangeRequest {
  id, namespace, mount, path, operation (create|update|delete),
  proposed_data (json, null for delete), cas (int|null),
  author (entity id / oidc sub), justification,
  status (open|approved|rejected|merged|closed),
  approvals [{ approver, decision (approve|reject), at }],
  required_approvals (int), created_at, updated_at
}

AccessRequest {
  id, requester, namespace, path, capabilities[], ttl,
  justification, status (open|approved|rejected|expired),
  approvals[...], granted_token_accessor (nullable), created_at
}

ProtectedPath { namespace, mount, path_glob, required_approvals, reviewers[] }
```

## Flows

### Change request

1. On a path matched by a `ProtectedPath`, the UI replaces "Save" with "Propose change". This stores a `ChangeRequest` with status `open`. Nothing is written to OpenBao yet.
2. Reviewers see it under Access, Requests, in the Pending tab, and approve or reject. When approvals reach `required_approvals`, the status becomes `approved`.
3. Merge applies the change to OpenBao. The apply uses the merger's own token, or the approvers'. OpenBao policy therefore still decides whether the person merging may write. There is no ambient super-token.
4. The merge is recorded in the audit trail and the request is marked `merged`.

### Access request

1. The requester picks a path, capabilities, a duration and a justification.
2. On approval, the system mints a short-lived token with `auth/token/create`, using a policy scoped to the requested path and capabilities and a TTL equal to the duration. It hands the token to the requester and stores the accessor for later revocation or expiry.

## Identity and authentication

Approvals need stable user identities. You cannot approve as "root".

- OIDC, already wired for sign-in, is the identity source. The `sub` or entity id is the actor on requests and approvals.
- `reviewers` reference OpenBao identity entities and groups, so the existing Identity pages manage them.

## Security considerations

- No standing privilege. Never apply an approved change with an ambient admin token. Apply with the actor's token at merge time so OpenBao's authorization holds.
- Self-approval is configurable and off by default. An author cannot approve their own request.
- Break-glass is an explicit, audited bypass that notifies all reviewers.
- The pending `proposed_data` is sensitive. Encrypt it at rest, for example with the Transit engine, so the approvals database never stores plaintext secrets.
- All request and approval actions go through the same CSRF-protected BFF.

## UI surface

The feature reuses existing patterns.

- Access, Requests: Pending and Closed tabs with a table and a detail view, reusing the list-and-detail and typed-confirm patterns.
- Protected paths settings: which globs require approval, and their reviewer sets.
- Inline: when you edit a protected KV secret, the editor's primary action becomes "Propose change" with a diff preview.

## Phased plan

| Phase | Scope |
| --- | --- |
| A. Change requests for KV | Datastore; propose, list, approve, reject and merge; `ProtectedPath` configuration; Requests UI; merge with the actor's token; `proposed_data` encrypted with Transit |
| B. Access requests | Scoped policy, short-lived token minting, expiry |
| C. Polish | Notifications by Slack, email or webhook; break-glass; multi-step sequential approvals |

## Open decisions

These need product input.

1. Storage: SQLite for the single image, or Postgres for HA, in the first version?
2. Identity: require OIDC, or also support a local user table?
3. Merge authorization: the actor's token (recommended), or a constrained service token?
4. Scope of the first version: KV only, or policy and auth method changes too?

Until these are decided and built, the UI applies changes directly.
