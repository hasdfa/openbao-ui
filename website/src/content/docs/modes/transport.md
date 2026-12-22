---
title: "Transport: compatibility and hardened"
description: OPENBAO_UI_TRANSPORT decides whether the UI port also serves the OpenBao API and the stock UI.
---

`OPENBAO_UI_TRANSPORT` controls what port 3000 serves besides the UI itself.

| Value | Port 3000 serves |
| --- | --- |
| `compatibility` (default in both images) | The UI, the OpenBao API at `/v1`, and OpenBao's stock UI at `/ui` |
| `hardened` | The UI only |

Any other value is an error. Pages then answer `500` and the log says `OPENBAO_UI_TRANSPORT must be compatibility or hardened`.

## What changes

| | `compatibility` | `hardened` |
| --- | --- | --- |
| `/v1/*` on the UI port | Proxied to OpenBao | `404` |
| `/ui/*` on the UI port | Proxied to OpenBao's stock UI | `404` |
| "Classic UI" link in the sidebar | Shown | Hidden |
| Initialize and unseal in the browser | Yes | No. Use the `bao` CLI. |
| Sign-in with token, userpass, LDAP, AppRole | Yes | Yes |
| Sign-in with OIDC | Yes | Yes, and `OPENBAO_UI_PUBLIC_URL` is required |
| Address shown in integration guides | The UI's own origin | `OPENBAO_UI_API_URL` |
| `X-Forwarded-Host` and `X-Forwarded-Proto` | Used when `OPENBAO_UI_PUBLIC_URL` is unset | Ignored |

Everything under `/ui2` works the same in both. The login page still discovers which auth methods to offer, because that goes through the UI's own API.

## When to use compatibility

Compatibility is the simple setup. One port gives you the UI, the API for the CLI and your apps, and the stock UI as a fallback.

```bash
export BAO_ADDR=https://bao.example.com   # the UI's address
bao status
```

It suits a single container on a private network or behind a reverse proxy you trust.

The cost is that the full OpenBao API is reachable by anyone who can reach the UI. OpenBao still requires a token for almost everything, but unauthenticated endpoints such as `sys/init` and `sys/unseal` are exposed too.

## When to use hardened

Use hardened when the UI should be the only thing on its port. This is the usual choice when:

- OpenBao already has its own address for clients, as with the UI-only image or the Helm chart.
- The UI is reachable from a wider network than the API should be.
- You want initialization and unsealing to happen from a terminal, not a browser.

## Turn on hardened transport

Set three variables and restart the container. No rebuild is needed.

```dotenv
OPENBAO_UI_TRANSPORT=hardened
OPENBAO_UI_PUBLIC_URL=https://ui.example.com
OPENBAO_UI_API_URL=https://api.example.com
```

`OPENBAO_UI_PUBLIC_URL` is the address people type into the browser. In hardened transport the UI ignores forwarded headers, so behind a TLS-terminating proxy it cannot work out its own public address. Set this variable so that sign-in, write requests and OIDC callbacks are checked against the right origin.

`OPENBAO_UI_API_URL` is the OpenBao address your apps and CLI should use. The UI only displays it in the integration guides. It does not create that listener or route traffic to it. If you leave it unset, the guides tell the reader to ask the operator for the address.

### Clients need their own way to OpenBao

With `/v1` gone from the UI port, the CLI and your apps need another route.

- UI-only image: they use the address OpenBao already has.
- Helm chart: they use the chart's own Service on port 8200.
- Combined image with its own entrypoint: the built-in listener is on container loopback. Mount an OpenBao configuration that adds a private TLS listener, and expose it only to the network your clients are on.

### Initialize and unseal from a terminal

In hardened transport the login page does not offer the bootstrap flow. For the combined image, run the commands inside the container:

```sh
docker exec -it <container> bao operator init -address=http://127.0.0.1:8200
docker exec -it <container> bao operator unseal -address=http://127.0.0.1:8200
```

Run the unseal command once for each required key share. Keep the keys and the initial root token in secure operator storage. More in [Initialize and unseal](/openbao-ui/operations/initialize-and-unseal/).

## With Compose

The repository's `docker-compose.yml` reads the three variables from your shell or an `.env` file:

```dotenv
OPENBAO_UI_TRANSPORT=hardened
OPENBAO_UI_PUBLIC_URL=https://ui.example.com
OPENBAO_UI_API_URL=https://api.example.com
```

## With the Helm chart

```yaml
server:
  extraEnvironmentVars:
    OPENBAO_UI_TRANSPORT: hardened
    OPENBAO_UI_PUBLIC_URL: https://ui.example.com
    OPENBAO_UI_API_URL: https://api.example.com
```

The setting applies to port 3000 only. The chart controls who can reach OpenBao's own listener on port 8200 through its Service, Ingress and network policies.
