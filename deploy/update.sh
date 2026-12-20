#!/usr/bin/env bash
# Redeploys Starfall from the latest main: pull, rebuild the image, restart only what changed.
# Run on the server: sudo /opt/starfall/deploy/update.sh
# Players in an online match are disconnected while the game container restarts (about 10 s); solo play is unaffected.
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch --depth 1 origin main
git reset --hard FETCH_HEAD
cd deploy
docker compose up -d --build
docker image prune -f >/dev/null
sleep 5
docker compose exec -T starfall node -e "fetch('http://localhost:8080/healthz').then(r=>r.json()).then(j=>{console.log(JSON.stringify(j));process.exit(j.ok?0:1)}).catch(e=>{console.error(e.message);process.exit(1)})"
