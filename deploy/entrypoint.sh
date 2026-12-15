#!/bin/bash
# Compound Light container entrypoint.
# Order matters on Render: bind HTTP on 0.0.0.0:$PORT FIRST so the host
# port scan passes in seconds, then run the slow bootstrap (faucet,
# fnn nodes, channel) in the background. /api/health reports bootstrap
# progress until the channel is ready. All stage logs go to stdout so
# they are visible in the host log stream.
set -u
cd "$(dirname "$0")/.."
export PORT="${PORT:-7860}"
export HOST="${HOST:-0.0.0.0}"
export MALLOC_ARENA_MAX=2 TOKIO_WORKER_THREADS=2
export NODE_OPTIONS="--max-old-space-size=32"
mkdir -p run evidence nodes
# Node keys are encrypted with this password; a fresh random one on
# every entrypoint start makes existing nodes/ undecryptable after a
# restart on the same filesystem. Persist the generated disposable
# password (0600) and reuse it; env override still wins.
if [ -z "${FIBER_SECRET_KEY_PASSWORD:-}" ]; then
  if [ -s run/.fiber-password ]; then
    FIBER_SECRET_KEY_PASSWORD="$(cat run/.fiber-password)"
  else
    FIBER_SECRET_KEY_PASSWORD="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    (umask 077; printf '%s' "$FIBER_SECRET_KEY_PASSWORD" > run/.fiber-password)
  fi
  export FIBER_SECRET_KEY_PASSWORD
fi

echo "[entrypoint] starting HTTP server on ${HOST}:${PORT} (bootstrap runs behind it)"
node server/server.mjs &
SERVER_PID=$!

# Bootstrap supervisor: restart with backoff if it ever exits, so a
# transient faucet/RPC failure self-heals without a redeploy. Own
# process group (setsid) so shutdown reaches bootstrap and its fnn
# children instead of orphaning them.
setsid bash -c '
  delay=5
  while true; do
    python3 deploy/bootstrap.py run
    echo "[entrypoint] bootstrap exited rc=$?, restarting in ${delay}s"
    sleep "$delay"
    delay=$(( delay * 2 )); [ "$delay" -gt 60 ] && delay=60
  done
' &
BOOT_PID=$!

trap 'echo "[entrypoint] shutting down"; kill -TERM -"$BOOT_PID" "$SERVER_PID" 2>/dev/null; wait 2>/dev/null; exit 0' TERM INT

wait "$SERVER_PID"
echo "[entrypoint] HTTP server exited rc=$?, stopping container"
kill -TERM -"$BOOT_PID" 2>/dev/null
exit 1
