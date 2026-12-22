---
title: Requirements
description: Measured memory, CPU and disk use of both images, the smallest limits that worked, and where OpenBao UI can be hosted.
---

OpenBao UI needs very little. The UI-only image idles at 39 MiB of memory and no measurable CPU. The combined image, with OpenBao inside, idles at 68 MiB.

## Recommended minimum

These figures leave headroom over what we measured.

| | Memory | CPU | Disk |
| --- | --- | --- | --- |
| UI-only image | 256 MiB | 0.25 core | About 310 MB for the image. A few megabytes for `/data`. |
| Combined image | 512 MiB | 0.5 core | About 840 MB for the image. 1 GB or more for `/bao/file`. |

A VM with 1 vCPU and 1 GB of memory runs the combined image with room left for the operating system and a reverse proxy. The UI-only image fits beside an existing OpenBao on a machine of that size.

The figures cover a small instance with a few users. The UI's memory use does not depend on how many secrets you have. OpenBao's does: it grows with stored data, active leases and request rate, so give the combined image more memory as your instance grows.

## What we measured

Measured on 22 December 2026 with `docker stats`, using images built from the repository at commit `674f7e8` with OpenBao 2.7.3. The peak is the container's cgroup `memory.peak`. The host was a 16-core x86-64 VM running Debian 13, Linux 6.12 and Docker 29.8.

The workload was one headless Chromium browser that signed in with a token and loaded ten pages two or three times: Overview, Secrets, Access, Tokens, Auth methods, Operations, Audit log, Settings, Server and Guides. OpenBao held three KV v2 environments with twelve secrets.

### UI-only image

| State | Memory | CPU |
| --- | --- | --- |
| Started, idle | 39 MiB | 0.0% |
| Peak while signing in and loading 20 pages | 110 MiB | Bursts of about a third of one core |
| One minute later | 54 MiB | 0.0% |

The stock OpenBao 2.7.3 container next to it, in dev mode, used 103 to 115 MiB during the session and 35 MiB a minute later.

### Combined image

| State | Memory | CPU |
| --- | --- | --- |
| Started on a fresh volume, sealed | 52 MiB | 0.6% of one core |
| Initialized and unsealed, idle | 68 MiB | 1 to 2% of one core |
| Peak while signing in and loading 20 pages | 177 MiB | Bursts of 30 to 60% of one core |
| One minute later | 97 MiB | 1.5% of one core |

A longer session of 30 page loads peaked at 191 MiB.

### How low the limits can go

We reran the 30-page session with hard memory limits and no swap.

| Image | Memory limit | CPU limit | Result | Peak memory |
| --- | --- | --- | --- | --- |
| UI-only | 128 MiB | 0.25 | Worked | 96 MiB |
| UI-only | 96 MiB | 0.25 | Worked | 85 MiB |
| UI-only | 64 MiB | 0.25 | Killed for running out of memory | |
| Combined | 256 MiB | 0.5 | Worked | 144 MiB |
| Combined | 192 MiB | 0.5 | Worked | 118 MiB |
| Combined | 128 MiB | 0.5 | Worked | 110 MiB |
| Combined | 96 MiB | 0.5 | Killed for running out of memory | |

The peak drops as the limit drops because Node sizes its heap to the memory it is given.

A tight CPU limit makes pages slower without breaking anything. The 30 page loads took 34 seconds with no limit, 52 to 60 seconds at half a core, and about 70 seconds at a quarter of a core. Each load includes a half-second wait for the network to go quiet. The server was ready 3 to 7 seconds after the container started.

### Disk

| Item | Size |
| --- | --- |
| Combined image, compressed download | 218 MiB |
| Combined image, on disk | 838 MB. The two OpenBao binaries take 361 MB of that and Node 124 MB. |
| UI-only image, compressed download | 73 MiB |
| UI-only image, on disk | 307 MB |
| `ui.db`, new | 4 KB. An export of it is 20 KB. |
| OpenBao Raft storage with twelve secrets | 228 KB |
| Audit log after about 110 page loads | 6.9 MB |

The audit log is what fills a small disk. The combined image caps it at `AUDIT_LOG_MAX_MB`, 100 MB by default, and keeps one older file, so plan for twice the cap. See [Audit log](/openbao-ui/operations/audit-log/).

## Where it can run

The images need a `linux/amd64` host with a container runtime. They run the same way on:

- A VPS or a physical server with Docker.
- A home server or NAS with an x86-64 CPU.
- Kubernetes. See [Kubernetes with the Helm chart](/openbao-ui/self-hosting/kubernetes/).
- A container platform, as long as it gives you a long-running container and either a persistent volume or an [external database](/openbao-ui/self-hosting/external-database/).

On arm64 hosts, [build the image from source](/openbao-ui/project/development/#build-the-images). The base images the Dockerfile pins are published for arm64 too. We have not tested an arm64 build.

OpenBao UI does not fit serverless or edge platforms that run code per request. It is a long-running Node server.

## Run one instance

Run a single replica of the UI unless you have a reason not to. Two things are local to each instance:

- `ui.db` is a SQLite file. Two instances with separate volumes each have their own names, branding and role definitions. An [external database](/openbao-ui/self-hosting/external-database/) lets them share.
- Sign-in throttling is counted per process.

## Network

| Direction | What |
| --- | --- |
| In | Port 3000, HTTP. Put HTTPS in front with a [reverse proxy](/openbao-ui/self-hosting/reverse-proxy/). |
| Out, UI-only image | The OpenBao API at `OPENBAO_ADDR`. |
| Out, combined image | Nothing. OpenBao is on loopback in the same container. |

The UI makes no other outbound calls and sends no telemetry. With OIDC sign-in, OpenBao itself contacts your identity provider.
