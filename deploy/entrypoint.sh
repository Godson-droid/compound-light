#!/bin/bash
set -u
cd /app
export FIBER_SECRET_KEY_PASSWORD="${FIBER_SECRET_KEY_PASSWORD:-compound-light-disposable-testnet}"
export PORT="${PORT:-7860}"
mkdir -p run evidence nodes
python3 deploy/bootstrap.py setup
for n in hub flat-a flat-b flat-c; do
  ./fnn/fnn -d nodes/$n -c nodes/$n/config.yml >> run/$n.log 2>&1 &
done
node server/server.mjs >> run/server.log 2>&1 &
SERVER_PID=$!
python3 deploy/bootstrap.py channels >> run/bootstrap.log 2>&1 &
wait $SERVER_PID
