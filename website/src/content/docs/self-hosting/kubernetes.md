---
title: Kubernetes with the Helm chart
description: Use the combined image as a drop-in replacement in the official OpenBao Helm chart, so the UI runs in the same pod as OpenBao.
---

The official [OpenBao Helm chart](https://github.com/openbao/openbao-helm) starts its server container with `/usr/local/bin/docker-entrypoint.sh bao server -config=...`. The combined image ships a script at that path. So you can swap the chart's image for this one, and the UI starts on port 3000 beside OpenBao in the same pod.

OpenBao runs exactly as the chart configures it: its config, storage, probes and signals. The image's own `entrypoint.sh`, `openbao.hcl` and `BAO_DEV` are not used.

To keep the chart's stock OpenBao image and run the UI as a separate Deployment, see [Next to an existing OpenBao](/openbao-ui/self-hosting/existing-openbao/#kubernetes).

## Values

```yaml
server:
  image:
    registry: ghcr.io
    repository: hasdfa/openbao-ui
    tag: 0.2.0-openbao-2.7.3   # a release tag; see Image tags and versions
  extraPorts:
    - name: ui
      containerPort: 3000
  service:
    extraPorts:
      - name: ui
        port: 3000
        targetPort: 3000
```

```bash
helm repo add openbao https://openbao.github.io/openbao-helm
helm install openbao openbao/openbao -f values.yaml
```

The chart builds the image name as `registry/repository:tag`, and `registry` defaults to `quay.io`. Set all three. Checked against chart version 0.30.9.

Pick an image tag whose OpenBao version matches what your chart release expects. The part after `-openbao-` is the embedded OpenBao version. [Image tags and versions](/openbao-ui/reference/image-tags/) lists the tags.

## Reach the UI

The UI is on port 3000 of the chart's Services. For a first look:

```bash
kubectl port-forward svc/openbao 3000:3000
```

Then open <http://localhost:3000>.

For real use, route an Ingress or Gateway to port 3000 over HTTPS and set `OPENBAO_UI_PUBLIC_URL` to the public address:

```yaml
server:
  extraEnvironmentVars:
    OPENBAO_UI_PUBLIC_URL: https://bao.example.com
```

The ingress must overwrite forwarded host and scheme headers from clients. See [Behind a reverse proxy](/openbao-ui/self-hosting/reverse-proxy/).

## Initialize and unseal

Use the chart's usual procedure:

```bash
kubectl exec -it openbao-0 -- bao operator init
kubectl exec -it openbao-0 -- bao operator unseal
```

Set `BAO_ADDR` and the TLS options to match your chart's listener. In compatibility transport the UI's login page can also initialize and unseal a fresh instance.

## How the UI finds OpenBao

By default the UI calls `http://127.0.0.1:8200`, the OpenBao in its own pod.

If the chart's listener uses TLS, tell the UI:

```yaml
server:
  extraEnvironmentVars:
    OPENBAO_ADDR: https://127.0.0.1:8200
```

The certificate must be valid for the name in `OPENBAO_ADDR` and trusted by Node. For a private CA, mount the CA bundle and set `NODE_EXTRA_CA_CERTS` to its path.

## High availability

With several OpenBao pods, each pod runs its own UI. Two things need attention.

### Requests must reach the active node

A UI talking to a standby in its own pod works only if standbys forward requests to the active node over the cluster listener. Otherwise set `OPENBAO_ADDR` to a Service that selects only the active pod, for example `https://openbao-active:8200`. That Service follows leadership when OpenBao's Kubernetes service registration labels the active pod. Check that its endpoints move during a failover and that the certificate covers the name.

The UI does not follow HTTP redirects from OpenBao, so it never sends your token to an address it was redirected to. A standby that answers with a redirect produces a `502` in the UI and a hint in the UI's log.

### Each pod has its own UI database

`ui.db` is on each pod's own data volume. Environment names, branding, role templates and the records of access roles saved through one pod are not visible through another. Route UI traffic to the active pod's Service, and expect the new active pod to show its own copy after a failover. [Back up `ui.db`](/openbao-ui/operations/backup/) so you can restore it where it is needed.

To give every pod the same data, point them all at one [external database](/openbao-ui/self-hosting/external-database/) with `UI_DB_URL`.

## Where the UI keeps its data

When `/openbao/data` exists, the UI keeps its database at `/openbao/data/ui.db`, on the chart's data volume. Override it with `UI_DB_PATH`.

## The audit log viewer

The viewer reads a file inside the pod. Declare a `file` audit device in the chart's OpenBao config, then point the UI at the same file:

```yaml
server:
  extraEnvironmentVars:
    AUDIT_LOG_PATH: /openbao/audit/audit.log
```

The image's audit log size cap does not run in the Helm setup. Rotate the file with your own tooling.

## Hardened transport

```yaml
server:
  extraEnvironmentVars:
    OPENBAO_UI_TRANSPORT: hardened
    OPENBAO_UI_PUBLIC_URL: https://ui.example.com
    OPENBAO_UI_API_URL: https://api.example.com
```

This applies to port 3000. The chart still controls who can reach OpenBao's own listener on port 8200 through its Service, Ingress and network policies. CLI clients and apps use that listener. See [Transport](/openbao-ui/modes/transport/).

## Auto-unseal

`BAO_SEAL_STATIC_KEY` is handled by the image's own entrypoint, which the chart does not run. Put a `seal` block in the chart's OpenBao config instead.

## Resources

The pod now holds two processes. A starting point, based on the [measurements](/openbao-ui/self-hosting/requirements/) for a small instance:

```yaml
server:
  resources:
    requests:
      memory: 256Mi
      cpu: 100m
    limits:
      memory: 512Mi
```

Raise the memory as OpenBao's data and traffic grow.
