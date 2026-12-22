---
title: Choose an image
description: The two Docker images, what each contains, and when to pick which.
---

OpenBao UI ships as two images on GitHub Container Registry. Both are public and built for `linux/amd64`.

| | Combined image | UI-only image |
| --- | --- | --- |
| Name | `ghcr.io/hasdfa/openbao-ui` | `ghcr.io/hasdfa/openbao-ui-standalone` |
| Contains | The UI and the OpenBao server | The UI |
| OpenBao | Starts inside the container, on loopback | You run it. Set `OPENBAO_ADDR`. |
| Default [invasive mode](/openbao-ui/modes/managed-and-raw/) | `managed` | `raw` |
| Default [transport](/openbao-ui/modes/transport/) | `compatibility` | `compatibility` |
| Runs as | uid 100, gid 101 (`bao`) | uid 10001, gid 10001 |
| Data directory | `/bao/file`: OpenBao storage, audit log, `ui.db` | `/data`: `ui.db` |
| Download size | about 218 MiB | about 73 MiB |
| Size on disk | about 840 MB | about 310 MB |
| Idle memory, measured | 68 MiB | 39 MiB |
| Release tag | `<ui>-openbao-<openbao>`, such as `0.2.0-openbao-2.7.3` | `<ui>`, such as `0.2.0` |

Memory figures come from [Requirements](/openbao-ui/self-hosting/requirements/).

## Pick the combined image when

- You are starting fresh and want one container to run.
- A single OpenBao node is enough for you.
- You deploy with the official OpenBao Helm chart and want the UI in the same pod. The image is a drop-in replacement for the stock OpenBao image in that chart.

Read [Combined image](/openbao-ui/images/combined/).

## Pick the UI-only image when

- You already run OpenBao: the official image, a package, a Helm release, or a cluster someone else operates.
- You do not want to change how OpenBao is started, stored or upgraded.
- You want the UI in a separate container with its own resource limits and its own release schedule.

Read [UI-only image](/openbao-ui/images/ui-only/).

## What is the same in both

- The UI itself. Same pages, same features, same environment variables.
- Port 3000.
- No package managers at runtime. npm, yarn, corepack and apk are removed, and the application files belong to root so the runtime user cannot change them.
- Both honor `OPENBAO_UI_TRANSPORT` and `OPENBAO_UI_INVASIVE_MODE`. Only the default for invasive mode differs.

## Switching later

Moving between the images converts no data. Move OpenBao's own data with a Raft snapshot. To keep your friendly names and roles, [export `ui.db`](/openbao-ui/operations/backup/) from the old setup and place it at the new image's `UI_DB_PATH`.
