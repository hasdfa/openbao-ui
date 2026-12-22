---
title: Auto-unseal with a static key
description: Set BAO_SEAL_STATIC_KEY so the combined image unseals OpenBao by itself after a restart, and how to move an existing instance to it.
---

Without a seal key, OpenBao starts sealed after every restart and waits for someone to enter the unseal keys. With `BAO_SEAL_STATIC_KEY` set, the combined image unseals OpenBao by itself.

This works with the image's own entrypoint only. With the Helm chart, put a `seal` block in the chart's OpenBao config.

## Create a key

```bash
openssl rand -base64 32
```

The output is the value of `BAO_SEAL_STATIC_KEY`.

## Use it

Pass the variable to the container.

```bash
export BAO_SEAL_STATIC_KEY="$(cat /path/to/seal.key)"
docker run -d --init --name openbao-ui \
  -e BAO_SEAL_STATIC_KEY \
  -p 127.0.0.1:3000:3000 \
  -v openbao-data:/bao/file \
  ghcr.io/hasdfa/openbao-ui:0.2.0-openbao-2.7.3
```

With Compose, put it in `.env` or your shell. The Compose file passes it through.

When the variable is set, the entrypoint adds this block to OpenBao's configuration:

```hcl
seal "static" {
  current_key_id = "static-1"
  current_key    = "env://BAO_SEAL_STATIC_KEY"
}
```

OpenBao reads the key from its environment. The key is never written to disk, and the entrypoint removes it from the environment before starting the UI, so the UI process does not have it. The log shows `auto-unseal is on (static key from BAO_SEAL_STATIC_KEY)`.

## On a fresh instance

Initialize as usual. In compatibility transport, use the login page. OpenBao hands out recovery key shares and the initial root token. Save both before you continue to sign in.

Recovery keys do not unseal anything. The static key does that. Recovery keys authorize a few sensitive operations, such as generating a new root token.

## On an instance that already uses unseal keys

The first start with the variable puts OpenBao into seal migration. It stays sealed until you send the old unseal keys once more, with the `migrate` flag.

```bash
curl -X PUT -d '{"key": "<unseal key>", "migrate": true}' \
  http://localhost:3000/v1/sys/unseal
```

Repeat for each required key share. This example uses the UI port in compatibility transport. In hardened transport, send it to OpenBao directly:

```sh
docker exec -it <container> bao operator unseal -migrate -address=http://127.0.0.1:8200
```

When the migration finishes, the seal type is `static`. The old unseal keys become recovery keys. From then on the instance unseals itself.

## Keep the key safe

:::danger[If you lose the key, you lose the data]
The static key is the only thing that can unseal the storage. Keep a copy offline. If it is lost, the data can only come back from a backup taken with a key you still have.
:::

- Anyone with the key and a copy of the volume can read every secret. Treat the key like the secrets it protects, and keep it somewhere other than the volume.
- Do not remove the variable later. Once the seal is `static`, OpenBao does not start without it.
- The key reaches the container as an environment variable. Anyone who can inspect the container's configuration on the host can read it.

## Check it

```bash
curl -s http://localhost:3000/v1/sys/seal-status
```

Look for `type` set to `static` and `sealed` set to `false`. Then restart the container and check again. The repository tests this path on every build with `docker/test-static-seal.sh`.
