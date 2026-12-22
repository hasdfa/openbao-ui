---
title: UI-only image
description: What is inside ghcr.io/hasdfa/openbao-ui-standalone and how to connect it to an OpenBao you already run.
---

`ghcr.io/hasdfa/openbao-ui-standalone` contains the UI and no OpenBao binary. You tell it where your OpenBao API is.

```bash
docker run -d --init --name openbao-ui \
  -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

`OPENBAO_ADDR` is required. Without it the container prints `set OPENBAO_ADDR to the OpenBao API address` and exits with code 2.

## What is inside

| Part | Path | Purpose |
| --- | --- | --- |
| Node.js 22 on Alpine | `/usr/local/bin/node` | Runs the UI |
| The UI | `/app` | A Next.js standalone build |
| Data directory | `/data` | Holds `ui.db`, owned by uid 10001 |

The image sets two defaults that differ from the combined image:

| Variable | Value here | Why |
| --- | --- | --- |
| `UI_DB_PATH` | `/data/ui.db` | There is no `/bao/file` in this image. |
| `OPENBAO_UI_INVASIVE_MODE` | `raw` | An OpenBao that already exists is shown as it is. The UI creates nothing under names it picks. |

## Raw mode by default

In raw mode the Secrets page lists every engine by its mount path, and the features that create policies, groups or AppRoles for you are off. Browsing and editing secrets, policies, auth methods and tokens all work.

If you want projects, Team roles and project credentials, set `OPENBAO_UI_INVASIVE_MODE=managed`. [Managed and raw mode](/openbao-ui/modes/managed-and-raw/) lists exactly what changes.

## Data

Mount a volume at `/data`. The UI keeps `ui.db` there: environment names and colors, login page branding, and the definitions of roles and credentials it created in managed mode. Secrets are never stored in it.

To run without a volume and keep the settings, use an [external database](/openbao-ui/self-hosting/external-database/).

With neither, the UI still works, and those settings are lost when the container is removed.

## Running with a read-only root filesystem

The image runs as a numeric non-root user, so Kubernetes can enforce `runAsNonRoot`. It also runs with `--read-only` or `readOnlyRootFilesystem: true`.

Give it a writable `/tmp` in that case. The [database export](/openbao-ui/operations/backup/) writes its copy to `/tmp` first, and returns `503` when it cannot.

```bash
docker run -d --init --read-only --tmpfs /tmp \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  -p 127.0.0.1:3000:3000 \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

## OpenBao with a private CA

The UI verifies OpenBao's TLS certificate with Node's trust store. For a certificate from your own CA, mount the CA bundle and point `NODE_EXTRA_CA_CERTS` at it.

```bash
docker run -d --init \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -e NODE_EXTRA_CA_CERTS=/etc/ssl/openbao-ca.pem \
  -v /path/to/ca.pem:/etc/ssl/openbao-ca.pem:ro \
  -v openbao-ui-data:/data \
  -p 127.0.0.1:3000:3000 \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

## OpenBao in high availability

Point `OPENBAO_ADDR` at an address that always reaches the active node, or make sure standbys forward requests to it. The UI does not follow HTTP redirects from OpenBao, because that would send your token to another address. A redirect shows up as a `502` and a hint in the UI's log.

## The audit log viewer

The viewer under Operations reads a file from the UI container's own disk. In this image there is no such file by default, and the page says no audit log is available.

To use it, mount the file your OpenBao `file` audit device writes, and set `AUDIT_LOG_PATH` to where you mounted it. More in [Audit log](/openbao-ui/operations/audit-log/).

## Transport

Both transports work. In compatibility transport this image proxies `/v1` and `/ui` on port 3000 to `OPENBAO_ADDR`. Since your OpenBao already has its own address for clients, [hardened transport](/openbao-ui/modes/transport/) is often the better fit here.
