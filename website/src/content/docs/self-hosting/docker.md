---
title: Docker
description: Run the combined image with docker run, with persistent storage and the same hardening flags the Compose file uses.
---

This page runs the combined image, which has OpenBao inside. If you already run OpenBao, go to [Next to an existing OpenBao](/openbao-ui/self-hosting/existing-openbao/).

## Run it

```bash
docker run -d --init --name openbao-ui \
  --restart unless-stopped \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --pids-limit 256 \
  --read-only --tmpfs /tmp \
  -p 127.0.0.1:3000:3000 \
  -v openbao-data:/bao/file \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

What the flags do:

| Flag | Why |
| --- | --- |
| `--init` | The container runs OpenBao and the UI. An init process forwards signals to both and reaps them. |
| `--cap-drop ALL`, `--security-opt no-new-privileges:true` | Neither process needs Linux capabilities or privilege escalation. |
| `--pids-limit 256` | Caps the number of processes. |
| `--read-only --tmpfs /tmp` | The root filesystem is read-only. The entrypoint and the database export write temporary files to `/tmp`. |
| `-p 127.0.0.1:3000:3000` | Publishes the UI on the host's loopback only. A reverse proxy on the same host adds HTTPS. |
| `-v openbao-data:/bao/file` | OpenBao's storage, the audit log and `ui.db`. |

The container runs as uid 100, gid 101. A named volume gets the right owner by itself. A bind mount must be writable by that user:

```bash
sudo mkdir -p /srv/openbao && sudo chown 100:101 /srv/openbao
# then: -v /srv/openbao:/bao/file
```

## First start

Open <http://localhost:3000/ui2/login> on the host. On a fresh volume the page offers to initialize OpenBao. Save the unseal keys and the initial root token, unseal, and sign in. [Initialize and unseal](/openbao-ui/operations/initialize-and-unseal/) covers this step and its CLI equivalent.

## Common additions

Add these as `-e` flags.

| Goal | Variable |
| --- | --- |
| Unseal by itself after a restart | `BAO_SEAL_STATIC_KEY`. See [Auto-unseal](/openbao-ui/operations/auto-unseal/). |
| Serve under a public HTTPS name | `OPENBAO_UI_PUBLIC_URL=https://bao.example.com`. See [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/). |
| Serve only the UI on port 3000 | `OPENBAO_UI_TRANSPORT=hardened`. See [Transport](/openbao-ui/modes/transport/). |
| Allow a larger audit log | `AUDIT_LOG_MAX_MB=500`. See [Audit log](/openbao-ui/operations/audit-log/). |

To pass a secret such as the seal key without writing it into your shell history, export it first and name it without a value:

```bash
export BAO_SEAL_STATIC_KEY="$(cat /path/to/seal.key)"
docker run -d --init --name openbao-ui -e BAO_SEAL_STATIC_KEY ...
```

## Limit resources

The limits below leave headroom over the [measured use](/openbao-ui/self-hosting/requirements/).

```bash
docker run -d --init --memory 512m --cpus 0.5 ...
```

## Logs, stop, update

```bash
docker logs -f openbao-ui          # entrypoint, OpenBao and UI output
docker stop -t 20 openbao-ui       # give OpenBao time to shut down cleanly
```

To update, pull the new tag, remove the container and start it again with the same volume. The data stays in `openbao-data`. See [Upgrade](/openbao-ui/operations/upgrade/).

## Dev mode

For a throwaway instance on your own machine:

```bash
docker run --rm --init -p 127.0.0.1:3000:3000 \
  -e BAO_DEV=1 \
  -e BAO_DEV_ROOT_TOKEN_ID=local-dev-token \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

Sign in with the token you set. Dev mode keeps nothing when the container stops.
