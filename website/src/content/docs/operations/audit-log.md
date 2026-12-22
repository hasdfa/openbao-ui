---
title: Audit log
description: Where the combined image writes OpenBao's audit log, how its size is capped, and how the viewer in the UI reads it.
---

OpenBao's audit log records every request and response, with secret values hashed. The combined image turns it on for you and keeps its size bounded.

## Where it is

The image's OpenBao configuration declares a `file` audit device that writes to `/bao/file/audit.log`, on the data volume. The device attaches once the instance is unsealed. OpenBao does not allow audit devices to be enabled over the API, so the device is declared in the configuration file.

Dev mode has no audit device.

## The size cap

:::note
The cap was added after release 0.1.0. It is in `latest` and other images built from `main`, and not in `0.1.0-openbao-2.7.3`.
:::

A full disk is dangerous for OpenBao. When the audit device cannot write, OpenBao refuses every request. So the image caps the log.

The entrypoint checks the file once a minute. When it reaches `AUDIT_LOG_MAX_MB`, the entrypoint:

1. Moves `audit.log` to `audit.log.1`, replacing the previous `audit.log.1`.
2. Sends `SIGHUP` to OpenBao, which opens a new `audit.log`.
3. Logs `audit log reached <n> MB, moved it to audit.log.1`.

| Setting | Value |
| --- | --- |
| Variable | `AUDIT_LOG_MAX_MB` |
| Default | `100` |
| Allowed | A whole number from 1 to 999999, with no leading zero |
| Invalid value | The container stops at start with an error |

At most two files exist, so the log uses up to twice the cap. With the default, plan for 200 MB on the data volume.

```bash
docker run -d --init -e AUDIT_LOG_MAX_MB=500 ... ghcr.io/hasdfa/openbao-ui:latest
```

For a sense of scale: in our [measurements](/openbao-ui/self-hosting/requirements/), one person loading about 110 pages produced 6.9 MB of audit log.

### Keeping older entries

Rotation throws away the previous `audit.log.1`. If you must keep the full history, copy `audit.log.1` off the volume on a schedule shorter than the time it takes to fill one file, or ship the log to your logging system.

```bash
docker cp openbao-ui:/bao/file/audit.log.1 ./audit-$(date +%F).log
```

### Where the cap does not apply

The cap is part of the image's own entrypoint. It does not run:

- With the Helm chart, where the chart starts OpenBao. Rotate the file with your own tooling.
- With the UI-only image, where OpenBao is not in the container.
- In dev mode.

## The viewer in the UI

Operations has an audit log page. It reads the file directly from the UI server's disk and shows the most recent entries.

| Detail | Value |
| --- | --- |
| File | `AUDIT_LOG_PATH`, default `/bao/file/audit.log` |
| How much it reads | The last 512 KiB of the file per request |
| Who may see it | A token with `read`, `list` or `sudo` on `sys/audit`. OpenBao checks this. |
| No file at that path | The page says no audit log is available |

In the combined image this works with no setup.

With the Helm chart or the UI-only image, the UI needs to see the file:

1. Make sure OpenBao has a `file` audit device.
2. Mount that file, or its directory, into the UI container. Read-only is enough.
3. Set `AUDIT_LOG_PATH` to the path inside the UI container.

```bash
docker run -d --init \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -e AUDIT_LOG_PATH=/audit/audit.log \
  -v /var/log/openbao:/audit:ro \
  -v openbao-ui-data:/data \
  -p 127.0.0.1:3000:3000 \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

The UI's user, uid 10001 in the UI-only image, must be able to read the file.
