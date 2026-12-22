---
title: Quick start
description: Run OpenBao UI with one command. First a throwaway instance, then one that keeps its data.
---

You need Docker on a `linux/amd64` machine. The published images are built for that platform only. Docker Desktop on Apple Silicon runs them under emulation. On other arm64 hosts, [build the image yourself](/openbao-ui/project/development/#build-the-images).

## Try it

This starts OpenBao in dev mode with the UI in front of it. Nothing is saved. When the container stops, the secrets are gone.

```bash
docker run --rm --init -p 127.0.0.1:3000:3000 \
  -e BAO_DEV=1 \
  -e BAO_DEV_ROOT_TOKEN_ID=local-dev-token \
  ghcr.io/hasdfa/openbao-ui:latest
```

Open <http://localhost:3000>. You land on the sign-in page. Choose the Token method and enter `local-dev-token`.

Dev mode is for a look around. It starts unsealed, keeps everything in memory, and has no audit log.

## Keep your data

Drop the dev variables and mount a volume at `/bao/file`. OpenBao then runs with persistent Raft storage.

```bash
docker run -d --init --name openbao-ui \
  -p 127.0.0.1:3000:3000 \
  -v openbao-data:/bao/file \
  ghcr.io/hasdfa/openbao-ui:latest
```

Open <http://localhost:3000/ui2/login>. On a fresh volume the page walks you through three steps:

1. Initialize OpenBao.
2. Save the unseal keys and the initial root token somewhere safe. They are shown once.
3. Unseal, then sign in with the root token.

After a restart OpenBao is sealed again and asks for the unseal keys. To make it unseal by itself, see [Auto-unseal with a static key](/openbao-ui/operations/auto-unseal/).

:::caution[Plain HTTP works on localhost only]
The session cookie is marked `Secure`. Browsers accept it over plain HTTP for `localhost`, and refuse it for any other host name. To reach the UI from another machine, put it [behind an HTTPS reverse proxy](/openbao-ui/self-hosting/reverse-proxy/).
:::

## You already run OpenBao

Use the UI-only image and point it at your server.

```bash
docker run -d --init --name openbao-ui \
  -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

Sign in with any token or auth method your OpenBao accepts. This image starts in [raw mode](/openbao-ui/modes/managed-and-raw/), so it creates nothing in OpenBao that you did not name yourself. More in [Next to an existing OpenBao](/openbao-ui/self-hosting/existing-openbao/).

The commands on this site use the `latest` tag so they match what the pages describe. For production, [pin a tag that never moves](/openbao-ui/reference/image-tags/).

## Next steps

- [Requirements](/openbao-ui/self-hosting/requirements/): how little memory and CPU this needs, measured.
- [Docker Compose](/openbao-ui/self-hosting/docker-compose/): the same setup as a file you can keep in git.
- [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/): HTTPS and a public host name.
- [Configuration](/openbao-ui/reference/configuration/): every environment variable.
