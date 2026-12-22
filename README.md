# OpenBao UI

A modern UI for [OpenBao](https://openbao.org). OpenBao stays the source of truth: an environment is a KV mount, a project is a folder across those mounts, and access is an ACL policy with an identity group.

**Documentation: <https://hasdfa.github.io/openbao-ui/>**

![Granting a team read access to the payments project in staging and production](website/src/assets/screenshots/walkthrough.gif)

It ships as two Docker images:

| Image | Contains | Use it when |
| --- | --- | --- |
| `ghcr.io/hasdfa/openbao-ui` | The UI and OpenBao | You want one container, or a drop-in image for the OpenBao Helm chart |
| `ghcr.io/hasdfa/openbao-ui-standalone` | The UI only | You already run OpenBao |

## Quick start

Try it with a throwaway OpenBao. Nothing is saved.

```bash
docker run --rm --init -p 127.0.0.1:3000:3000 \
  -e BAO_DEV=1 -e BAO_DEV_ROOT_TOKEN_ID=local-dev-token \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

Open <http://localhost:3000> and sign in with the token `local-dev-token`.

Keep your data by mounting a volume. On first start the login page walks you through initializing and unsealing OpenBao.

```bash
docker run -d --init --name openbao-ui -p 127.0.0.1:3000:3000 \
  -v openbao-data:/bao/file \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

Next to an OpenBao you already run:

```bash
docker run -d --init --name openbao-ui -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:0.2.0
```

## Where to read more

| Topic | Page |
| --- | --- |
| What it does, with screenshots | [What OpenBao UI is](https://hasdfa.github.io/openbao-ui/start/overview/) |
| Which image to pick | [Choose an image](https://hasdfa.github.io/openbao-ui/images/) |
| Memory, CPU and disk, measured | [Requirements](https://hasdfa.github.io/openbao-ui/self-hosting/requirements/) |
| Docker, Compose, Kubernetes, reverse proxy | [Self-hosting](https://hasdfa.github.io/openbao-ui/self-hosting/docker/) |
| Compatibility and hardened transport | [Transport](https://hasdfa.github.io/openbao-ui/modes/transport/) |
| Managed and raw mode | [Managed and raw mode](https://hasdfa.github.io/openbao-ui/modes/managed-and-raw/) |
| Every environment variable | [Configuration](https://hasdfa.github.io/openbao-ui/reference/configuration/) |
| Auto-unseal, audit log, backup, upgrade | [Operations](https://hasdfa.github.io/openbao-ui/operations/initialize-and-unseal/) |
| Tags and what to pin | [Image tags and versions](https://hasdfa.github.io/openbao-ui/reference/image-tags/) |
| Security model | [Security model](https://hasdfa.github.io/openbao-ui/operations/security/) and [SECURITY.md](SECURITY.md) |

For AI agents, the whole site is one text file: <https://hasdfa.github.io/openbao-ui/llms-full.txt>.

## Development

```bash
pnpm mock:bao    # a mock OpenBao on :8200, token "root"
pnpm install
pnpm dev         # http://localhost:3000
```

See [Develop locally](https://hasdfa.github.io/openbao-ui/project/development/) for tests and image builds. The docs are in [`website/`](website/); [AGENTS.md](AGENTS.md) says when they must be updated.

The project is young and under active development. Issues and pull requests are welcome.
