---
title: Next to an existing OpenBao
description: Run the UI-only image beside an OpenBao you already operate, with Docker, Docker Compose or Kubernetes.
---

The UI-only image, `ghcr.io/hasdfa/openbao-ui-standalone`, adds the UI to an OpenBao that is already running. It works with the official OpenBao image, a package install, a Helm release, or a server someone else operates. Nothing about how OpenBao runs has to change.

It needs almost nothing: 39 MiB of memory when idle, and it worked under a 96 MiB limit in our [measurements](/openbao-ui/self-hosting/requirements/).

## What you need

- The address of the OpenBao API, reachable from the UI container. For an HA cluster, an address that reaches the active node.
- A token or an auth method to sign in with. The UI has no credentials of its own.
- A small volume for `/data`, to keep the UI's settings, or an [external database](/openbao-ui/self-hosting/external-database/).

## Docker

```bash
docker run -d --init --name openbao-ui \
  --restart unless-stopped \
  --read-only --tmpfs /tmp \
  -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=https://openbao.internal:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

Open <http://localhost:3000> and sign in.

If OpenBao runs in another container on the same host, put both on one Docker network and use the container name:

```bash
docker network create openbao
docker network connect openbao <your-openbao-container>
docker run -d --init --name openbao-ui --network openbao \
  -p 127.0.0.1:3000:3000 \
  -e OPENBAO_ADDR=http://<your-openbao-container>:8200 \
  -v openbao-ui-data:/data \
  ghcr.io/hasdfa/openbao-ui-standalone:latest
```

## Docker Compose

Add the UI as a service next to OpenBao. This example uses the official OpenBao image.

```yaml
services:
  openbao:
    image: quay.io/openbao/openbao:2.7.3
    # ... your existing OpenBao service: command, config, volumes

  openbao-ui:
    image: ghcr.io/hasdfa/openbao-ui-standalone:latest
    init: true
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      OPENBAO_ADDR: http://openbao:8200
    volumes:
      - openbao-ui-data:/data
    depends_on:
      - openbao

volumes:
  openbao-ui-data:
```

### A complete example to try

This runs the official image in dev mode with the UI beside it. It keeps no secrets when it stops.

```yaml
services:
  openbao:
    image: quay.io/openbao/openbao:2.7.3
    command: server -dev
    environment:
      BAO_DEV_ROOT_TOKEN_ID: local-dev-token
      BAO_DEV_LISTEN_ADDRESS: 0.0.0.0:8200

  openbao-ui:
    image: ghcr.io/hasdfa/openbao-ui-standalone:latest
    init: true
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      OPENBAO_ADDR: http://openbao:8200
    depends_on:
      - openbao
```

Sign in at <http://localhost:3000> with the token `local-dev-token`.

## Kubernetes

Run the UI as its own Deployment and point it at the OpenBao Service. The manifest below assumes a Helm release named `openbao` in the same namespace.

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: openbao-ui-data
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 100Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: openbao-ui
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: openbao-ui
  template:
    metadata:
      labels:
        app: openbao-ui
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
      containers:
        - name: openbao-ui
          image: ghcr.io/hasdfa/openbao-ui-standalone:latest
          ports:
            - name: http
              containerPort: 3000
          env:
            - name: OPENBAO_ADDR
              value: http://openbao-active:8200
            - name: OPENBAO_UI_PUBLIC_URL
              value: https://bao.example.com
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          resources:
            requests:
              memory: 64Mi
              cpu: 50m
            limits:
              memory: 256Mi
          readinessProbe:
            httpGet:
              path: /ui2/login
              port: http
          livenessProbe:
            tcpSocket:
              port: http
          volumeMounts:
            - name: data
              mountPath: /data
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: data
          persistentVolumeClaim:
            claimName: openbao-ui-data
        - name: tmp
          emptyDir: {}
---
apiVersion: v1
kind: Service
metadata:
  name: openbao-ui
spec:
  selector:
    app: openbao-ui
  ports:
    - name: http
      port: 3000
      targetPort: http
```

Notes on the manifest:

- One replica with the `Recreate` strategy. `ui.db` is a SQLite file on a `ReadWriteOnce` volume, so two pods must not hold it at once. With an [external database](/openbao-ui/self-hosting/external-database/) you can drop the volume and this limit.
- `openbao-active` is the chart's Service for the active pod. With a single OpenBao pod, `http://openbao:8200` works too.
- `/tmp` is an `emptyDir` because the root filesystem is read-only and the [database export](/openbao-ui/operations/backup/) needs a place to write.
- Put an Ingress or Gateway with HTTPS in front of the `openbao-ui` Service, and set `OPENBAO_UI_PUBLIC_URL` to that address.

## After it is running

- The image starts in raw mode and shows OpenBao as it is. For projects, Team roles and project credentials, set `OPENBAO_UI_INVASIVE_MODE=managed`. See [Managed and raw mode](/openbao-ui/modes/managed-and-raw/).
- Your OpenBao already has its own address, so consider `OPENBAO_UI_TRANSPORT=hardened`. The UI port then serves only the UI. See [Transport](/openbao-ui/modes/transport/).
- If OpenBao's certificate comes from a private CA, mount the bundle and set `NODE_EXTRA_CA_CERTS`. See [UI-only image](/openbao-ui/images/ui-only/#openbao-with-a-private-ca).
- The audit log viewer needs the audit file mounted into the UI container. See [Audit log](/openbao-ui/operations/audit-log/#the-viewer-in-the-ui).
- OpenBao's backups do not include the UI's `ui.db`. See [Back up and restore](/openbao-ui/operations/backup/).
