# Deployment security

Run the combined image behind an HTTPS reverse proxy. Forward the public host
and scheme from the proxy, and set `OPENBAO_UI_PUBLIC_URL` to the canonical
origin, such as `https://bao.example.com`. Keep that origin in sync with your
OIDC provider's redirect allow-list. Apply login rate limits at the reverse
proxy using a client address established by a trusted proxy.

The production Compose file publishes port 3000 on host loopback. The image
runs as the non-root `bao` user. Compose enables an init process, drops Linux
capabilities, sets `no-new-privileges`, and limits the container's processes.
The embedded OpenBao listener on port 8200 stays on container loopback.

## Keep an existing volume

For an existing deployment, back up its data and keep the same mount at
`/bao/file` when switching images. A new named volume presents a fresh,
uninitialized OpenBao. Keep the same Compose project name so its managed volume
is reused, and leave the volume in place when bringing the stack down.

If the existing deployment already uses a different named volume, point
Compose at it using an override:

```yaml
volumes:
  openbao-data:
    external: true
    name: existing-openbao-volume
```

For an existing bind mount, keep that mount at `/bao/file` and make sure it is
writable by the container's `bao` user. For volumes from OpenBao 2.6 or earlier,
read the [file storage migration notes](../README.md#upgrading-a-volume-from-file-storage)
before starting the new image.
