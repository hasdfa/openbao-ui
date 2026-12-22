---
title: Behind a reverse proxy
description: Serve OpenBao UI over HTTPS under a public host name, and what the proxy must do for sign-in and write requests to work.
---

Run OpenBao UI behind a reverse proxy that terminates HTTPS. The container speaks plain HTTP on port 3000, and the session cookie only works over HTTPS for any host other than `localhost`.

## The short version

1. Publish the container on loopback: `-p 127.0.0.1:3000:3000`.
2. Proxy `https://bao.example.com` to `http://127.0.0.1:3000`.
3. Set `OPENBAO_UI_PUBLIC_URL=https://bao.example.com` on the container.

## Why the public URL matters

The UI compares the `Origin` of every write request and sign-in with its own address, and it builds OIDC callback URLs from that address. Behind a proxy it sees `http://127.0.0.1:3000`, which is not what the browser sees.

`OPENBAO_UI_PUBLIC_URL` pins the address. The UI uses its scheme, host and port. It must not contain credentials. In production it must be HTTPS. HTTP is accepted for `localhost`, `127.0.0.1` and `[::1]` only.

Without it, the behavior depends on the [transport](/openbao-ui/modes/transport/):

| Transport | How the UI works out its address |
| --- | --- |
| `compatibility` | The first value of `X-Forwarded-Host` and `X-Forwarded-Proto`, then the `Host` header and the request's own scheme |
| `hardened` | The `Host` header and the request's own scheme. Forwarded headers are ignored. |

Set the variable in both cases. Relying on forwarded headers is safe only when the proxy overwrites whatever the client sent.

The origin must match exactly, including a non-default port. `https://bao.example.com:8443` and `https://bao.example.com` are different origins.

## What the proxy must do

- Accept only the host names you serve.
- Overwrite `X-Forwarded-Host` and `X-Forwarded-Proto` from clients. Never pass them through.
- Be the only way in. Keep port 3000 on loopback or a private network.
- Rate-limit `/ui2/api/auth/login` and `/ui2/api/auth/oidc/start` by client address. The UI throttles sign-in attempts per process, which does not bound anonymous traffic across identities. See [Security model](/openbao-ui/operations/security/#sign-in-throttling).

## Caddy

```text
bao.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

Caddy obtains the certificate and sets the forwarded headers itself.

## nginx

```nginx
server {
    listen 443 ssl;
    server_name bao.example.com;

    ssl_certificate     /etc/ssl/bao.example.com/fullchain.pem;
    ssl_certificate_key /etc/ssl/bao.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-Host  $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For   $remote_addr;
    }
}
```

## OIDC

With OIDC sign-in, register this callback URL with OpenBao's OIDC role and with your identity provider:

```text
https://bao.example.com/ui2/api/auth/oidc/callback
```

Keep `OPENBAO_UI_PUBLIC_URL` and the provider's redirect allow-list in step. In hardened transport, OIDC sign-in refuses to start without the variable.

## Serving under a sub-path

The UI's paths are fixed: its pages are under `/ui2`, and in compatibility transport `/v1` and `/ui` belong to OpenBao. Give the UI its own host name. Do not mount it under a prefix such as `/bao/`.

## Check it

```bash
curl -sI https://bao.example.com/ui2/login | head -n 1   # expect 200
```

Then sign in through the browser. If sign-in answers `403` with `cross-site request blocked`, the address in `OPENBAO_UI_PUBLIC_URL` does not match the one in the browser's address bar.
