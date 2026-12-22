---
title: Initialize and unseal
description: Bring a fresh OpenBao into service from the browser or the CLI, and what to expect after every restart.
---

A new OpenBao is uninitialized and sealed. Initializing creates the encryption keys and the first root token. Unsealing loads the keys into memory so OpenBao can read its storage. Until both are done, nobody can sign in.

This page is about the combined image. With the UI-only image, your OpenBao is already initialized by whoever runs it.

## In the browser

In compatibility transport, open `/ui2/login` on a fresh instance. The page detects the state and walks you through it:

1. Initialize. Choose the number of key shares and the threshold.
2. Save the unseal keys and the initial root token. OpenBao shows them once and cannot show them again.
3. Unseal by entering the required number of keys.
4. Sign in with the root token.

Store the keys and the root token in a password manager or other secure operator storage, apart from the server.

## From the CLI

In hardened transport the browser flow is off. Run the commands inside the container:

```sh
docker exec -it <container> bao operator init -address=http://127.0.0.1:8200
docker exec -it <container> bao operator unseal -address=http://127.0.0.1:8200
```

Run the unseal command once per required key share.

With the Helm chart:

```sh
kubectl exec -it <pod> -- bao operator init
kubectl exec -it <pod> -- bao operator unseal
```

Set `BAO_ADDR` and the TLS options to match the chart's listener.

In compatibility transport the CLI also works from outside the container, through the UI port:

```sh
export BAO_ADDR=http://localhost:3000
bao operator init
```

## After every restart

OpenBao starts sealed each time the container starts. The login page shows the unseal step again, and the UI is unusable until someone enters the keys.

To avoid that, set `BAO_SEAL_STATIC_KEY`. OpenBao then unseals itself. See [Auto-unseal with a static key](/openbao-ui/operations/auto-unseal/).

## After the first sign-in

The root token can do everything and never expires. Use it to set things up, then stop using it:

1. Enable an auth method for people, such as userpass, LDAP or OIDC, under Access.
2. Give yourself an admin policy through that method.
3. Sign in that way, and revoke the root token.

For applications, create a scoped machine identity. See [Give your app an identity](/openbao-ui/guides/app-identity/).

## Dev mode needs none of this

With `BAO_DEV=1`, OpenBao starts initialized and unsealed, and the value of `BAO_DEV_ROOT_TOKEN_ID` is the root token. Nothing is stored.
