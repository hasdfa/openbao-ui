---
title: Combined image
description: What is inside ghcr.io/hasdfa/openbao-ui, how it starts OpenBao and the UI, and where it keeps data.
---

`ghcr.io/hasdfa/openbao-ui` runs OpenBao and the UI in one container. The UI listens on port 3000. OpenBao listens on `127.0.0.1:8200` inside the container and is not published.

```bash
docker run -d --init --name openbao-ui \
  -p 127.0.0.1:3000:3000 \
  -v openbao-data:/bao/file \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

Run it with `--init`, or `init: true` in Compose. The container holds two long-running processes, and an init process as PID 1 forwards signals and reaps children.

## What is inside

| Part | Path | Purpose |
| --- | --- | --- |
| Node.js 22 on Alpine | `/usr/local/bin/node` | Runs the UI |
| The UI | `/app` | A Next.js standalone build |
| OpenBao | `/usr/local/bin/bao` | The version named in the image tag |
| OpenBao 2.6.3 | `/usr/local/bin/bao-legacy` | Used once, to migrate volumes that still hold `file` storage. See [Upgrade](/openbao-ui/operations/upgrade/). |
| OpenBao config | `/bao/config/openbao.hcl` | Single-node Raft, loopback listener, file audit device |
| Entrypoint | `/usr/local/bin/entrypoint.sh` | Starts OpenBao, waits for it, then starts the UI |
| Helm entrypoint | `/usr/local/bin/docker-entrypoint.sh` | Used when the official Helm chart starts the container |

## What the entrypoint does

In order:

1. Checks `AUDIT_LOG_MAX_MB`. An invalid value stops the container.
2. If the volume holds `file` storage from an image before OpenBao 2.7, migrates it to Raft.
3. Starts OpenBao with `/bao/config/openbao.hcl`. With `BAO_SEAL_STATIC_KEY` set, it adds a static seal block first.
4. Waits up to 60 seconds for OpenBao to answer `/v1/sys/seal-status`.
5. Starts a loop that keeps the audit log under its [size cap](/openbao-ui/operations/audit-log/).
6. Starts the UI.

`BAO_SEAL_STATIC_KEY` and `BAO_DEV_ROOT_TOKEN_ID` are removed from the environment before the UI starts, so the UI process never holds them.

## The built-in OpenBao configuration

```hcl
ui = true

storage "raft" {
  path    = "/bao/file/raft"
  node_id = "openbao-ui"
}

listener "tcp" {
  address     = "127.0.0.1:8200"
  tls_disable = true
}

api_addr     = "http://127.0.0.1:8200"
cluster_addr = "http://127.0.0.1:8201"

audit "file" "file" {
  options {
    file_path = "/bao/file/audit.log"
  }
}
```

This is one Raft node that never joins others. For a multi-node cluster, use the [Helm chart](/openbao-ui/self-hosting/kubernetes/), which brings its own configuration.

Because the listener is on loopback, nothing outside the container can reach OpenBao directly. In compatibility transport, clients use the UI port: `http://<host>:3000/v1/...`. In hardened transport that path is off, so you mount your own OpenBao configuration with a private TLS listener for clients. See [Transport](/openbao-ui/modes/transport/).

## Data

Everything persistent is under `/bao/file`. Mount one volume there.

| Path | Content |
| --- | --- |
| `/bao/file/raft/` | OpenBao's storage |
| `/bao/file/audit.log`, `audit.log.1` | The audit log and its previous file |
| `/bao/file/ui.db` | The UI's metadata. SQLite also keeps `ui.db-wal` and `ui.db-shm` beside it. |
| `/bao/file/legacy-file/` | Present only after a `file` storage migration. The old data, kept for rollback. |

The volume must be writable by uid 100. The entrypoint also writes temporary files to `/tmp`, so a read-only root filesystem needs a writable `/tmp`.

## Dev mode

`BAO_DEV=1` starts OpenBao with `bao server -dev` instead of the configuration above. It requires `BAO_DEV_ROOT_TOKEN_ID`, which becomes the root token.

- OpenBao starts initialized and unsealed.
- Storage is in memory. Stopping the container loses every secret.
- There is no audit device and no audit log cap.
- OpenBao's startup banner is discarded, because it can contain the root token and unseal key.

Use dev mode on your own machine only.

## With the Helm chart

The official OpenBao Helm chart starts its container with `/usr/local/bin/docker-entrypoint.sh bao server -config=...`. This image has a script at that path. It starts the UI in the background and then runs the OpenBao command the chart gave it as the main process.

In that setup the chart is in charge. `entrypoint.sh`, `openbao.hcl`, `BAO_DEV`, `BAO_SEAL_STATIC_KEY` and `AUDIT_LOG_MAX_MB` are not used. See [Kubernetes with the Helm chart](/openbao-ui/self-hosting/kubernetes/).

## Environment variables

The variables that apply only to this image are `BAO_DEV`, `BAO_DEV_ROOT_TOKEN_ID`, `BAO_SEAL_STATIC_KEY` and `AUDIT_LOG_MAX_MB`. All of them, plus the ones shared with the UI-only image, are in [Configuration](/openbao-ui/reference/configuration/).
