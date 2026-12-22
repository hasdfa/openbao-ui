---
title: Docker Compose
description: A Compose file for the combined image, the settings it reads, and the development variant.
---

## A Compose file for the published image

Save this as `compose.yaml`.

```yaml
services:
  openbao-ui:
    image: ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
    init: true
    restart: unless-stopped
    pids_limit: 256
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    read_only: true
    tmpfs:
      - /tmp
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      OPENBAO_UI_TRANSPORT: ${OPENBAO_UI_TRANSPORT:-compatibility}
      OPENBAO_UI_INVASIVE_MODE: ${OPENBAO_UI_INVASIVE_MODE:-managed}
      OPENBAO_UI_PUBLIC_URL: ${OPENBAO_UI_PUBLIC_URL:-}
      OPENBAO_UI_API_URL: ${OPENBAO_UI_API_URL:-}
      BAO_SEAL_STATIC_KEY:
    volumes:
      - openbao-data:/bao/file

volumes:
  openbao-data:
```

```bash
docker compose up -d
```

Open <http://localhost:3000/ui2/login>. On a fresh volume, initialize OpenBao, save the keys and unseal.

The UI is published on the host's loopback. For anything other than local use, put an HTTPS reverse proxy in front and set `OPENBAO_UI_PUBLIC_URL`. See [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/).

## Settings

Compose fills the `${...}` values from your shell or from a `.env` file next to `compose.yaml`.

```dotenv
OPENBAO_UI_PUBLIC_URL=https://bao.example.com
# OPENBAO_UI_TRANSPORT=hardened
# OPENBAO_UI_API_URL=https://api.example.com
# BAO_SEAL_STATIC_KEY=<output of: openssl rand -base64 32>
```

`BAO_SEAL_STATIC_KEY:` with no value means "pass it through if it is set". When it is unset, OpenBao uses ordinary unseal keys.

Keep `.env` out of git if it holds the seal key.

## The Compose file in the repository

The repository's own `docker-compose.yml` is the same file with one difference: it builds the image from source instead of pulling it.

```bash
git clone https://github.com/hasdfa/openbao-ui.git
cd openbao-ui
docker compose up --build
```

## Development variant

`docker-compose.dev.yml` starts OpenBao in dev mode. It needs a development-only root token and keeps no data.

```bash
BAO_DEV_ROOT_TOKEN_ID=local-dev-token docker compose -f docker-compose.dev.yml up --build
```

Sign in at <http://localhost:3000> with that token.

## Keep an existing volume

When you change the image or the Compose file, the data must stay mounted at `/bao/file`. A new, empty volume gives you a fresh, uninitialized OpenBao.

Compose names a volume after the project, which defaults to the directory name. Keep the project name the same, and do not pass `-v` to `docker compose down`, which deletes volumes.

If your data is in a volume with another name, point Compose at it:

```yaml
volumes:
  openbao-data:
    external: true
    name: existing-openbao-volume
```

For a bind mount, keep it at `/bao/file` and make sure uid 100 can write to it. Volumes written by OpenBao 2.6 or earlier are migrated on first start. Read [Upgrade](/openbao-ui/operations/upgrade/#volumes-from-openbao-26-or-earlier) first.

## UI-only with Compose

To run the UI-only image next to an OpenBao service, see [Next to an existing OpenBao](/openbao-ui/self-hosting/existing-openbao/#docker-compose).
