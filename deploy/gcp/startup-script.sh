#!/usr/bin/env bash
# Starfall on a Google Compute Engine VM (Ubuntu 24.04; made for the Always Free e2-micro, works on any size).
# Paste this whole file as the VM's startup script: Create instance -> Advanced -> Management -> Automation ->
# Startup script (metadata key `startup-script`). Steps: docs/DEPLOY.md "Google Cloud (e2-micro)".
#
# It runs as root on every boot and only does what is missing: swap, Docker, the checkout, deploy/.env, and then
# `docker compose up`. Progress: `sudo journalctl -u google-startup-scripts -f`, or /var/log/starfall-setup.log.
#
# Domain: set an instance metadata entry `starfall-domain` (e.g. starfall.example.com, whose DNS A record points at
# the VM's external IP) and reboot or rerun this script. Without it the server uses <ip-with-dashes>.sslip.io.
set -euo pipefail
exec > >(tee -a /var/log/starfall-setup.log) 2>&1
echo "=== starfall setup $(date -Is)"

REPO="https://github.com/mefortunato/starfall.git"
DIR=/opt/starfall
MD=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H "Metadata-Flavor: Google" "$MD/$1" 2>/dev/null || true; }

# 1 GB of RAM is too little to build the client; 2 GB of swap lets a local build finish (slowly) if the published
# image cannot be pulled, and keeps the server alive through memory spikes.
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null; }
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq docker.io git >/dev/null
  # Ubuntu names the Compose v2 plugin docker-compose-v2; Debian ships it as docker-compose.
  apt-get install -y -qq docker-compose-v2 >/dev/null 2>&1 || apt-get install -y -qq docker-compose >/dev/null
fi
docker compose version >/dev/null 2>&1 || { echo "docker compose (v2) is not available on this image; use Ubuntu 24.04" >&2; exit 1; }
systemctl enable --now docker >/dev/null

if [ ! -d "$DIR/.git" ]; then git clone --depth 1 "$REPO" "$DIR"; fi

domain="$(md instance/attributes/starfall-domain)"
if [ -z "$domain" ]; then
  ip="$(md instance/network-interfaces/0/access-configs/0/external-ip)"
  [ -n "$ip" ] || ip="$(curl -fsS --retry 5 https://api.ipify.org)"
  domain="${ip//./-}.sslip.io"
fi
env="$DIR/deploy/.env"
touch "$env" && chmod 600 "$env"
if grep -q '^DOMAIN=' "$env"; then sed -i "s|^DOMAIN=.*|DOMAIN=$domain|" "$env"; else echo "DOMAIN=$domain" >> "$env"; fi
grep -q '^MAX_MATCHES=' "$env" || echo "MAX_MATCHES=2" >> "$env"   # an e2-micro holds about two matches

cd "$DIR/deploy"
# Run the image CI published (fast); if it cannot be pulled for this CPU, build it here (10-20 minutes on an e2-micro).
if docker compose pull starfall; then docker compose up -d --no-build; else docker compose up -d --build; fi
echo "Starfall is starting at https://$domain"
echo DONE
