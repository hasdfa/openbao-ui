---
title: What OpenBao UI is
description: What the UI does, who it is for, and how its words map to OpenBao's own objects.
---

OpenBao UI is a web interface for [OpenBao](https://openbao.org), the open-source secrets manager. You use it to browse and edit secrets, grant access, and watch the server's health without writing HCL or reaching for the CLI.

It is for platform engineers, SREs and project owners who already think in OpenBao terms: namespaces, mounts, policies, AppRoles.

## OpenBao stays the source of truth

The UI does not keep a second model of your secrets. Everything you see is a real OpenBao object, and everything you change is a normal OpenBao API call made with your own token. OpenBao decides what you may do.

The UI uses three friendlier words. Each maps to one OpenBao object.

| The UI says | OpenBao has | Example |
| --- | --- | --- |
| Environment | A KV mount | The mount `production` |
| Project | A folder with the same name in one or more of those mounts | `production/payments`, `staging/payments` |
| Access role | An ACL policy plus an identity group | A reader role on `payments` in staging and production |

These names apply in [managed mode](/openbao-ui/modes/managed-and-raw/). In raw mode the UI shows mounts and paths exactly as OpenBao names them.

## What you can do with it

### Secrets

- Browse, create and edit secrets in KV v2 and KV v1. KV v2 secrets have version history, rollback, soft delete and destroy.
- Give an environment a name, a color and a group such as `prod`. Create or disable an environment from the UI.
- Open a folder to see every field of its secrets in one table. Values are masked until you reveal them. You can edit in place, then save the changes as a new version.
- Put other environments beside the current one as columns, or compare one secret path across environments.
- Use purpose-built screens for the Transit, PKI, SSH, Database and Cubbyhole engines.

![Projects listed by environment: development, production and staging.](../../../assets/screenshots/secrets.png)

![One secret with its fields and two versions.](../../../assets/screenshots/secret-detail.png)

### Access

- Team: members, role templates, and scoped access roles. Members appear under their login name, such as an LDAP user or an email, and you can search by it. You choose an environment group, a project and a level. The UI shows the exact policy before it saves it as an OpenBao policy and identity group. Someone with a scoped role sees only the projects it covers.
- Auth methods: enable and configure userpass, LDAP and AppRole. Add and edit userpass users, and the roles of AppRole, JWT, OIDC, Kubernetes and certificate methods. A wizard sets up Google sign-in over OIDC.
- Project credentials: AppRoles the UI creates and tracks for a project.
- Identity entities and groups, policies, a capabilities tester, tokens, leases and MFA.

![The access builder previews the policy for a reader role on the payments project.](../../../assets/screenshots/grant-access.png)

![A team member and the role assigned to them.](../../../assets/screenshots/team.png)

### Operations

- Seal status, health, version and engine counts on the Overview page.
- Rate-limit quotas, the plugin catalog, and an audit log viewer.
- On a fresh instance, a browser flow to initialize OpenBao, save the keys and unseal it.

![The Overview page with seal status, version and engine counts.](../../../assets/screenshots/overview.png)

### Settings and the rest

- Login page branding, server configuration, password policies, personal preferences and namespace management.
- A command palette, dark mode, and a getting-started checklist.
- Guides with copy-paste code that reads a secret from your own app. See [Give your app an identity](/openbao-ui/guides/app-identity/).

![The AppRole guide with setup commands and a Node.js example.](../../../assets/screenshots/app-identity.gif)

## How it ships

There are two Docker images. `ghcr.io/hasdfa/openbao-ui` contains OpenBao and the UI. `ghcr.io/hasdfa/openbao-ui-standalone` contains only the UI and connects to an OpenBao you run yourself. [Choose an image](/openbao-ui/images/) explains the difference.

## Status

The project is young and changes often. The current UI version is 0.2.0. Pin an exact image tag in production; [Image tags and versions](/openbao-ui/reference/image-tags/) shows which ones never move.
