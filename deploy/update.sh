#!/usr/bin/env bash
# Redeploys Starfall on the server. Run as root (sudo); the deploy workflow runs it through the `deploy` user's
# forced command (deploy/starfall-deploy).
#
#   sudo /opt/starfall/deploy/update.sh <commit sha>   run the image CI pushed for that commit (also how to roll back)
#   sudo /opt/starfall/deploy/update.sh                build the latest main here instead (no registry needed)
#
# The checkout is moved to the same commit first, so compose.yaml and the Caddyfile match the image. The running server
# lets online matches finish before it restarts (DRAIN_MINUTES, compose.yaml), so this can take that long. It carries on
# if the SSH connection drops, and a second run waits for the first. To restart without waiting, from deploy/:
#   sudo docker compose kill -s SIGINT starfall
#
# Everything runs inside main(), so bash has read the whole script before `git reset` rewrites this file.
set -euo pipefail

main() {
  local sha="${1:-}"
  cd "$(dirname "$(readlink -f "$0")")/.."
  # A dropped SSH session must not stop this half way (the old server stopped, the new one never started).
  trap '' HUP PIPE
  exec 9>/var/lock/starfall-deploy.lock
  flock 9
  [ -f deploy/.env ] || { echo "deploy/.env is missing (it holds DOMAIN); see docs/DEPLOY.md" >&2; exit 1; }

  if [ -n "$sha" ]; then
    [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "expected a full 40-character commit sha, got: $sha" >&2; exit 2; }
    git fetch --depth 1 origin "$sha"
    git reset --hard FETCH_HEAD
    set_env STARFALL_TAG "$sha"
    cd deploy
    # Every deploy pulls a newly tagged image, and a plain `image prune` never removes tagged ones, so they would fill
    # the disk. Remove all images no container uses (the running one stays) to make room before pulling. Older versions
    # are still in the registry for a rollback.
    docker image prune -af >/dev/null
    docker compose pull starfall
    up --no-build
  else
    git fetch --depth 1 origin main
    git reset --hard FETCH_HEAD
    set_env STARFALL_TAG latest
    APP_VERSION="$(sh deploy/version.sh)"; export APP_VERSION
    cd deploy
    up --build
  fi
  docker image prune -f >/dev/null

  # Wait for the new container to answer /healthz (up to about 60 s).
  for _ in $(seq 1 30); do
    if docker compose exec -T starfall node -e "fetch('http://localhost:8080/healthz').then(r=>r.json()).then(j=>{console.log(JSON.stringify(j));process.exit(j.ok?0:1)}).catch(()=>process.exit(1))" 2>/dev/null; then
      echo "deployed $(git rev-parse --short HEAD) (image tag ${sha:-built locally})"
      return 0
    fi
    sleep 2
  done
  echo "the new container did not answer /healthz; recent logs:" >&2
  docker compose logs --tail 50 starfall >&2
  exit 1
}

# `docker compose up -d`, which waits while the old server drains. Its output goes to a file first: writing to a
# connection that has dropped would end compose in the middle of the restart.
up() {
  local log status=0
  log="$(mktemp)"
  echo "restarting; online matches in progress are allowed to finish first" || true
  docker compose up -d "$@" >"$log" 2>&1 || status=$?
  cat "$log" || true
  rm -f "$log"
  return "$status"
}

# Sets KEY=value in deploy/.env (replacing the line, or adding it).
set_env() {
  local key="$1" value="$2" file=deploy/.env
  if grep -q "^${key}=" "$file"; then sed -i "s|^${key}=.*|${key}=${value}|" "$file"; else printf '%s=%s\n' "$key" "$value" >> "$file"; fi
}

main "$@"; exit
