#!/bin/sh
# Drop-in for the stock OpenBao image's entrypoint, which the official Helm
# chart calls as `docker-entrypoint.sh bao server -config=...`. Runs the given
# OpenBao command as the main process (signals, exit code and probes behave as
# with the stock image) and starts the UI on :3000 beside it. The compose
# entrypoint (entrypoint.sh) is not involved: BAO_DEV and openbao.hcl are unused.
set -eu

# Same as the stock entrypoint: OpenBao memory must never land in a core file.
ulimit -c 0

case "${1:-}" in
  -* | server | version) set -- bao "$@" ;;
esac

# Keep the UI's database on the chart's data volume, not the container's disk.
if [ -z "${UI_DB_PATH:-}" ] && [ -d /openbao/data ]; then
  export UI_DB_PATH=/openbao/data/ui.db
fi

# Kubernetes sets HOSTNAME to the pod name, which Next.js would bind to instead
# of every interface (breaking 127.0.0.1 and port-forwards).
(
  unset BAO_SEAL_STATIC_KEY BAO_DEV_ROOT_TOKEN_ID
  export HOSTNAME=0.0.0.0
  exec node /app/server.js
) &

exec "$@"
