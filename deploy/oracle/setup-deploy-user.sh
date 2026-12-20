#!/usr/bin/env bash
# One-time setup on the server for continuous deployment (docs/DEPLOY.md "Continuous deployment").
#
#   sudo /opt/starfall/deploy/oracle/setup-deploy-user.sh "<public key line>" [host]
#
# <public key line>: the PUBLIC half of the key pair whose private half goes in the DEPLOY_SSH_KEY secret
#                    (one line starting with ssh-ed25519). Never pass the private key here.
# [host]:            the name the workflow connects to, as in DEPLOY_HOST (default: this VM's public IP).
#
# Creates the `deploy` user (no password, key login only), lets its key run nothing but
# /usr/local/bin/starfall-deploy (which only accepts "deploy <sha>"), allows exactly deploy/update.sh through sudo,
# and prints the line for the DEPLOY_KNOWN_HOSTS secret. Safe to run again (it replaces the key).
set -euo pipefail

key="${1:-}"
host="${2:-}"
here="$(dirname "$(readlink -f "$0")")"

[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
if [[ ! "$key" =~ ^(ssh-ed25519|ecdsa-sha2-nistp[0-9]+|ssh-rsa)\ [A-Za-z0-9+/=]+(\ .*)?$ ]]; then
  echo "the first argument must be one public key line, e.g. \"ssh-ed25519 AAAA... github-deploy\"" >&2
  exit 1
fi

id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
passwd -l deploy >/dev/null

install -o root -g root -m 0755 "$here/starfall-deploy" /usr/local/bin/starfall-deploy

rule='deploy ALL=(root) NOPASSWD: /opt/starfall/deploy/update.sh'
tmp="$(mktemp)"
printf '%s\n' "$rule" > "$tmp"
visudo -cf "$tmp" >/dev/null
install -o root -g root -m 0440 "$tmp" /etc/sudoers.d/starfall-deploy
rm -f "$tmp"

install -o deploy -g deploy -m 0700 -d /home/deploy/.ssh
printf 'restrict,command="/usr/local/bin/starfall-deploy" %s\n' "$key" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 0600 /home/deploy/.ssh/authorized_keys

[ -n "$host" ] || host="$(curl -fsS --retry 3 https://api.ipify.org)"
echo
echo "Done. Put these lines in the DEPLOY_KNOWN_HOSTS secret (and DEPLOY_HOST=$host):"
echo
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [ -f "$f" ] && printf '%s %s\n' "$host" "$(cut -d' ' -f1,2 "$f")"
done
