# Deployment security

Run the combined image behind an HTTPS reverse proxy. Allow-list public hosts,
overwrite client-supplied forwarded host and scheme headers, and restrict
direct access to the UI listener. Set `OPENBAO_UI_PUBLIC_URL` to the canonical
origin, such as `https://bao.example.com`. Keep that origin in sync with your
OIDC provider's redirect allow-list. Apply shared ingress limits to
`/ui2/api/auth/login` and `/ui2/api/auth/oidc/start` using a client address
established by a trusted proxy. Generic OIDC starts have no local user identity
until the provider authenticates the user.

The production Compose file publishes port 3000 on host loopback. The image
runs as the non-root `bao` user (uid 100, gid 101). Compose enables an init
process, drops Linux capabilities, sets `no-new-privileges`, limits the
container's processes, and mounts the root filesystem read-only with a tmpfs at
`/tmp`. Writes to `/tmp` are temporary; persistent data lives in `/bao/file`. The embedded OpenBao
listener on port 8200 stays on container loopback.

Neither runtime image ships npm, yarn, corepack or apk, and the application
files are owned by root, so the runtime user can't modify them. The UI-only
image runs as uid 10001 and writes only to `/data`. In Kubernetes, set
`runAsNonRoot: true` and `readOnlyRootFilesystem: true`. The combined image
also needs a writable `/tmp` volume (`emptyDir`).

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
