#!/bin/bash
set -u
cd "$(dirname "$0")/.."
export FIBER_SECRET_KEY_PASSWORD="${FIBER_SECRET_KEY_PASSWORD:-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' 
')}"
export PORT="${PORT:-7860}"
mkdir -p run evidence nodes
export MALLOC_ARENA_MAX=2 TOKIO_WORKER_THREADS=2
export NODE_OPTIONS="--max-old-space-size=32"
python3 deploy/bootstrap.py setup
for n in hub residents; do
  ./fnn/fnn -d nodes/$n -c nodes/$n/config.yml >> run/$n.log 2>&1 &
done
node server/server.mjs >> run/server.log 2>&1 &
SERVER_PID=$!
python3 deploy/bootstrap.py channels >> run/bootstrap.log 2>&1 &
wait $SERVER_PID
