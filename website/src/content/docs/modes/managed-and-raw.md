---
title: Managed and raw mode
description: OPENBAO_UI_INVASIVE_MODE decides how much of its own structure the UI lays over OpenBao.
---

`OPENBAO_UI_INVASIVE_MODE` decides whether the UI adds its own conventions to OpenBao, or shows OpenBao exactly as it is.

| Value | Meaning | Default in |
| --- | --- | --- |
| `managed` | KV mounts are environments, folders are projects, and the UI creates policies, groups and AppRoles under names it chooses. | The combined image, the Helm setup, `pnpm dev` |
| `raw` | Every engine appears under its mount path. The UI creates nothing you did not name yourself. | The UI-only image |

Any other value is an error. Pages then answer `500` and the log says `OPENBAO_UI_INVASIVE_MODE must be managed or raw`.

The word "invasive" describes how much the UI writes into OpenBao on its own initiative. Managed mode is the invasive one.

## What changes

| | `managed` | `raw` |
| --- | --- | --- |
| Secrets page | Projects across KV environments | Every engine by its mount path |
| KV browser | Project and environment switchers, with other environments side by side | The path: mount / folder / … / secret |
| Structure and Compare across environments | Yes | Off |
| Projects, Grant access, role templates | Yes | Off |
| Team page | Yes | Off |
| Project credentials: AppRoles the UI names and tracks | Yes | Off |
| Google sign-in wizard | Yes | Off |
| Getting-started checklist | Yes | Off |
| Creating a KV mount | "Create environment", with a name and color | "Enable engine" |
| Browsing and editing secrets, policies, auth methods, tokens | Yes | Yes |

## Raw mode is not read-only

You can still create, edit and delete secrets, policies, auth methods and tokens in raw mode. What raw mode removes is the set of features that write objects under names the UI picks:

- ACL policies and identity groups created by Grant access.
- AppRoles created as project credentials.
- The auth mount created by the Google sign-in wizard.

It also stops reading KV mounts as environments and folders as projects. The KV browser shows each secret at its OpenBao path and reads nothing from other mounts.

The pages for the features that are off say so, and their API routes answer `404` with `not available in raw mode`.

## Which one to pick

Pick managed when the UI is how your team organizes secrets. You get one project view across development, staging and production, and access is granted by picking a project and a level.

Pick raw when OpenBao already has a structure made by Terraform, scripts or another team. The UI then works as a viewer and editor, and it will not add objects that your other tooling does not know about.

## Switching

Change the variable and restart the container.

```bash
docker run -d --init \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -e OPENBAO_UI_INVASIVE_MODE=managed \
  -v openbao-ui-data:/data \
  -p 127.0.0.1:3000:3000 \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

Switching deletes nothing. Going from managed to raw leaves the policies, groups and AppRoles in OpenBao and their records in `ui.db`. Going back to managed brings those pages back with the same content.

:::caution[Upgrading an older UI-only deployment]
Raw mode was added after release 0.1.0. The UI-only image `0.1.0` always behaves as `managed`. If you use projects, Team roles or project credentials there, set `OPENBAO_UI_INVASIVE_MODE=managed` before you upgrade.
:::
