# Deploying Starfall (one Node host)

One Node process serves the built client, the `/healthz` and `/feedback` endpoints and the game WebSocket (`/ws`). There
is no database unless you set `STARFALL_DB_URL` (accounts and stash, below); without it everyone plays as a guest. Nothing here deploys anything by itself: pick a host, then follow the recipe. For the cheapest public setup, see [Oracle Cloud (Always Free)](#oracle-cloud-always-free).

## Build and run

```bash
npm ci
npm run build          # writes dist/
PORT=8080 npm start    # node server/index.js --prod
```

Needs Node 20 or newer (22.13 or newer if you use a local SQLite file for accounts; Turso or no database works on 20). Check it is up: `curl http://localhost:8080/healthz`.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Port to listen on |
| `WORLD_SEED` | 20261204 | Map of the first match (each later match uses the next seed) |
| `TEAM_SIZE` | 5 | Soldiers per team (bots fill empty seats) |
| `BOT_SKILL` | 0.5 | 0 to 1 |
| `DISABLE_ONLINE` | off | `1` refuses online joins with a clear message; the menu shows "Online is off, play solo". Solo play is unaffected (it runs in the browser) |
| `MAX_PLAYERS` | 20 | People in the match; the next person is told the server is full |
| `MAX_CONNECTIONS` | 40 | Open sockets, joined or not |
| `MAX_MATCHES` | 4 | Matches held at once, the default public match included (P5.2). A create past it is answered `busy`. Each running match costs about 2 ms of CPU per tick in a 5v5 (50 ms tick period), so 4 fit comfortably on one small core |
| `MATCHES_PER_ADDRESS` | 1 | Live matches one address or account may have created |
| `LOBBY_GUEST_CREATE` | on | `0` requires an account to create a match (guests can still join) |
| `GEAR_BUDGET` | fresh | Gear budget of the default public match: `fresh`, `skirmish`, `veteran`, `unlimited` (created matches pick their own) |
| `ALIEN_PRESSURE` | normal | Alien escalation of the default public match: `low`, `normal`, `high` |
| `EMPTY_CLOSE_SECONDS` | 60 | A created match nobody is connected to closes after this long (also the time to rejoin it) |
| `ENDED_CLOSE_SECONDS` | 30 | A finished created match closes this long after it ended (the end screen). With a database the clock starts when the draft is over and the result is saved, not at the end of the game (P5.3) |
| `TICK_BUDGET_MS` | 40 | One scheduler pass runs matches until this much time has passed; the rest owe their tick to the next pass |
| `MSG_RATE` / `MSG_BURST` | 60 / 120 | Messages per second a socket may send (a client sends about 20) and the burst; extra messages are dropped, a socket that keeps flooding is closed |
| `MAX_MESSAGE_BYTES` | 8192 | Largest message; bigger ones close the socket. For a compressed message the limit applies to its inflated size |
| `WS_COMPRESSION` | on | WebSocket compression (permessage-deflate, `ws` defaults). `0` turns it off. See [Bandwidth and compression](#bandwidth-and-compression) |
| `TRUST_PROXY` | off | `1` reads the client address from `X-Forwarded-For` (set it only behind your own proxy, which must append the real address). Addresses are used for in-memory rate limits only and are never logged or stored |
| `STARFALL_DB_URL` | unset | Unset = **no database**: guests only, accounts disabled. A path or `file:` URL = local SQLite (`node:sqlite`). `libsql://...` or `https://...` = Turso. |
| `STARFALL_DB_TOKEN` | unset | Turso auth token. Secret. Never logged; the log shows only the scheme and host. |
| `STARFALL_DB_DRIVER` | auto | Force `sqlite` or `libsql` (for example `libsql` with a `file:` URL). |
| `STARFALL_COOKIE_SECURE` | auto | `1` / `0` to force the Secure flag on the session cookie. Auto = on when the request is https (`TRUST_PROXY=1` lets `X-Forwarded-Proto` count). |
| `STARFALL_CORS_ORIGINS` | none | Comma-separated origins allowed to call `/api/` from another site (bearer token only, no cookies). Same-origin needs nothing. |
| `STARFALL_MAX_BODY` | 4096 | Largest JSON request body of the account API, in bytes. |
| `FEEDBACK_DIR` | `./data` | Where `feedback.jsonl` is written (see `docs/FEEDBACK.md`) |
| `DISABLE_FEEDBACK` | off | `1` switches `POST /feedback` off |

Other limits (per-address connections, connection rate, rotation sizes, shutdown wait) are in `server/limits-data.js`.
One process holds several matches (P5.2, `server/lobby.js`): the default public match that `?online` joins, plus matches
people create with the lobby protocol, up to `MAX_MATCHES`. They share one timer loop, so more matches slow every match a
little (a pass is capped by `TICK_BUDGET_MS`) instead of starving one; beyond one core, run more processes behind a proxy,
each with its own URL. A match with nobody connected does not tick. `GET /api/matches` lists the matches without
addresses or player names.

## Accounts and the database (P5.1)

Accounts (username and password, no email), sessions and the stash live in a SQL database behind a thin storage layer
(`server/storage/`). Production uses **Turso** (hosted libSQL, `@libsql/client`); development and tests use a local
SQLite file (`node:sqlite`). Both run the same migrations (`server/storage/migrations/NNN-name.sql`, applied in order
and recorded in `schema_version`) and the same queries. The server creates the schema itself on start. Solo play never
uses the database.

### Turso setup (owner steps)

1. Create an account at turso.tech, install the CLI (`curl -sSfL https://get.tur.so/install.sh | bash`), `turso auth login`.
2. `turso db create starfall`.
3. `turso db show starfall --url` gives the URL (`libsql://starfall-<org>.turso.io`).
4. `turso db tokens create starfall` gives the token (shown once; add `--read-only` for backup jobs only).
5. On the host set `STARFALL_DB_URL` to the URL and `STARFALL_DB_TOKEN` to the token, in the host's secret store (never
   the repo). Set `TRUST_PROXY=1` if a proxy sits in front, so rate limits see the real client address.
6. Start the server. The `accounts` log line shows `"enabled":true` and the driver. If the database is unreachable the
   server logs why and keeps running guest-only. To rotate the token, create a new one and restart.

### Local development

```bash
STARFALL_DB_URL=./data/starfall.db npm run dev     # creates the file and schema on first start
```

`data/` and `*.db` are git-ignored. Tests use in-memory and temp-file databases and need no network.

### Backup and export

- Turso: `turso db shell starfall .dump > starfall-backup.sql` exports schema and data as SQL; restore with
  `turso db create starfall-restore --from-dump starfall-backup.sql` (check Turso's current docs for the exact flags;
  paid plans also have point-in-time recovery).
- Local file: copy `starfall.db` with the server stopped, or `sqlite3 data/starfall.db ".backup backup.db"`.
- Backups hold password hashes (scrypt) and hashed session tokens: treat them as sensitive.

### Notes

- Sessions last 30 days, at most 10 per account; expired rows are pruned hourly and on login.
- Login and register rate limits are in memory per process, so several instances each keep their own counts.
- Do not point two processes at one local SQLite file; use Turso for anything beyond a single host.
- scrypt costs are in `server/account-data.js` and stored in each hash, so they can be raised later.
- Match results (P5.3, migration `003-match-results.sql`): with a database, online lobby matches run the end-of-match draft and write
  each signed-in player's result (brought gear lost, banked finds and the drafted pick added) in one transaction per account;
  the `match_results` row (match id + account) makes a repeat harmless. Brought gear is never taken from the stash when a match
  starts, so a crash or a restart loses nothing; items are only locked in memory while a match runs. A shutdown (`SIGTERM`) waits
  for results being written, then closes the database. A match nobody finished, closed because everybody left, counts as a loss
  of unbanked brought gear; a server shutdown does not. No new environment variables (`DRAFT` numbers are in
  `shared/game/draft-data.js`; the draft can hold a finished match for up to `LOBBY.draftMaxSeconds`, 400 s, in `server/lobby-data.js`).
  Failed writes are retried three times, then logged as `outcome` errors (message only) and the player is told it was not saved.

## Bandwidth and compression

Almost all of the server's outbound traffic is snapshots: 20 a second to every connected player. Measured on a 12-minute
5v5 match (one player's stream, `tests/ws-compression.test.js` checks the direction of it):

| | Wire traffic per online player |
|---|---|
| Compression off | about 19 KB/s, 68 MB per player-hour |
| Compression on (default) | about 2.5 KB/s, 9 MB per player-hour (87% less) |

The cost is on the server: about 0.2% of a core per connected player (each socket has its own compressor, so it grows
with players, not matches) and about 250 KB of memory per socket. Latency added is about 0.1 ms a message. Every
browser negotiates it automatically; with a proxy or CDN in front, check that the `/ws` response carries
`Sec-WebSocket-Extensions: permessage-deflate` (browser devtools, Network tab). Turn it off (`WS_COMPRESSION=0`) only if
CPU, not traffic, is what you are short of. Smaller tunings (no context takeover, a smaller window) save far less
(34 MB and 28 MB per player-hour), so the setting is a plain on/off.

## Oracle Cloud (Always Free)

The cheapest public setup: an Always Free Ampere (ARM) VM runs the game and Caddy (HTTPS) from `deploy/compose.yaml`.
`deploy/oracle/cloud-init.yaml` sets the VM up on its first boot, so nothing has to be typed on the server.

### 1. Create the VM (Oracle console)

1. **Compute -> Instances -> Create instance.** Name it `starfall`.
2. **Image and shape:** Image **Canonical Ubuntu 24.04** (not Oracle Linux); shape **Ampere VM.Standard.A1.Flex**,
   2 OCPU and 12 GB is plenty (Always Free allows up to 4 OCPU and 24 GB in total). If the console says "out of
   capacity", try another availability domain or try again later.
3. **Networking:** create a new VCN and public subnet (the defaults) and keep **Assign a public IPv4 address** on.
4. **SSH keys:** upload your public key or let the console generate a pair, and keep the private key.
5. **Show advanced options -> Management -> Paste cloud-init script:** paste all of `deploy/oracle/cloud-init.yaml`.
   For your own domain, fill in the `STARFALL_DOMAIN=""` line first (its DNS A record must already point at the
   VM's IP, so the simplest first deploy leaves it empty and uses the free `sslip.io` name).
6. **Create.**

### 2. Open ports 80 and 443 in the VCN

The cloud-init script opens the VM's own firewall; the VCN's security list is separate and only allows SSH.
**Networking -> Virtual cloud networks -> your VCN -> Security -> Default Security List -> Add Ingress Rules**:

| Source CIDR | Protocol | Destination port | Why |
|---|---|---|---|
| `0.0.0.0/0` | TCP | `80` | Let's Encrypt check and the redirect to HTTPS |
| `0.0.0.0/0` | TCP | `443` | The game (HTTPS and the WebSocket) |
| `0.0.0.0/0` | UDP | `443` | HTTP/3 (optional) |

Port 80 has to be open before the first start finishes, or Caddy retries the certificate until it is.

### 3. Check it

```bash
ssh ubuntu@<public-ip>
sudo tail -f /var/log/starfall-setup.log     # ends with "Starfall is starting at https://..." then DONE
```

Open the address it prints (`https://<ip-with-dashes>.sslip.io` without a domain). `/healthz` answers JSON.
The first build takes about 5-10 minutes. If the log ends in FAILED, run `sudo /root/starfall-setup.sh` to see why;
it is safe to run again.

### Running it

- **Settings:** `/opt/starfall/deploy/.env` holds `DOMAIN` and any variable from the table above (`MAX_PLAYERS`,
  `STARFALL_DB_URL`, `STARFALL_DB_TOKEN`, ...). After editing it: `cd /opt/starfall/deploy && sudo docker compose up -d`.
- **Update:** with continuous deployment (below) every merge to `main` deploys itself. By hand:
  `sudo /opt/starfall/deploy/update.sh <commit sha>` runs CI's image for that commit (also the way to roll back), and
  `sudo /opt/starfall/deploy/update.sh` with no argument builds the latest `main` on the VM. Either restarts and checks
  `/healthz`; an online match in progress is cut off for the ~10 s restart.
- **Logs:** `cd /opt/starfall/deploy && sudo docker compose logs -f starfall` (the JSON lines described below).
- **Feedback reports:** in the `starfall-data` volume (`sudo docker compose exec starfall cat /data/feedback.jsonl`).
- **Your own domain later:** point its A record at the IP, set `DOMAIN=` in `.env`, `sudo docker compose up -d`.
- **Cloudflare in front later:** set its SSL mode to **Full (strict)**. Caddy then sees Cloudflare's address, not the
  player's, so before turning the proxy on add Cloudflare's ranges to Caddy's `trusted_proxies` (see Caddy's docs) or
  rate limits will count all players as a few addresses.
- **Idle reclaim:** Oracle can reclaim an Always Free VM that stays almost idle for 7 days. Upgrading the account to Pay
  As You Go (still $0 inside the free limits) is the usual way to avoid it.

## Google Cloud (e2-micro)

An Always Free `e2-micro` (2 shared vCPUs, about a quarter of one sustained, 1 GB RAM) holds about two matches.
`deploy/gcp/startup-script.sh` sets it up on every boot: 2 GB of swap, Docker, the checkout in `/opt/starfall`,
`deploy/.env`, then `deploy/compose.yaml` (the game behind Caddy). It pulls CI's amd64 image; if none fits it builds
locally (10-20 minutes with swap).

### Create the VM (console)

Compute Engine, VM instances, **Create instance**:

| Section | Setting |
|---|---|
| Region / zone | `us-west1`, `us-central1` or `us-east1` (only these are free), any zone |
| Machine | E2, **e2-micro** |
| OS and storage, **Change** (the boot disk itself) | **Ubuntu 24.04 LTS (x86/64)**, disk type **Standard persistent disk**, **30 GB**. Change the boot disk here; do not add a second disk. The free tier covers 30 GB of standard disk in total, and *Balanced* is billed |
| Networking, Firewall | **Allow HTTP traffic** and **Allow HTTPS traffic** |
| Networking, network interface | External IPv4 **Ephemeral** (promote to static later for a domain) |
| Advanced, Management, Automation, **Startup script** | all of `deploy/gcp/startup-script.sh` |

Progress: the VM's **SSH** button, then `sudo tail -f /var/log/starfall-setup.log` (ends with the address and
`DONE`). The script runs again at every boot and only redoes what is missing, so after fixing something, **Reset** the
VM or run `sudo google_metadata_script_runner startup`.

### Your own domain

1. **VPC network, IP addresses**: promote the VM's external address to **static**. Check Google's current IP address pricing: external IPv4 addresses may be billed, attached or not.
2. Point the domain's A record at it.
3. Once DNS answers with that IP: VM, **Edit**, **Metadata**, add `starfall-domain` = your domain, **Save**, then
   **Reset**. Caddy gets the certificate on the next start.

Continuous deployment works as on any host (below): `deploy/oracle/setup-deploy-user.sh` and `update.sh` are not
Oracle-specific.

## Continuous deployment (GitHub Actions)

Two workflows in `.github/workflows/`:

- **`ci.yml`** runs `npm run check` (unit tests, an AI-only match that must end, the build) on every pull request.
- **`deploy.yml`** runs on every push to `main` (and by hand from the Actions tab): the same check, then it builds the
  image natively for **arm64** (GitHub's ARM runner; Ampere VMs) and **amd64** (the standard runner; e2-micro, Cloud
  Run, most VMs) in parallel, joins them in `ghcr.io/mefortunato/starfall` as `:<commit sha>` and `:latest` (each
  server pulls its own CPU's variant), then connects to the server over SSH and runs `deploy <sha>`. The server moves its checkout to that commit, pulls that image, restarts and checks `/healthz`.

The SSH key can do nothing but that: its `authorized_keys` line forces `/usr/local/bin/starfall-deploy`, which accepts
only `deploy <40-character sha>` and runs `deploy/update.sh` through one sudoers rule. Anyone who can push to `main`
can still deploy any code (that is what continuous deployment means), so protect `main` (below).

Until the secrets exist the deploy job skips itself with a notice; the check and the image still run.

### One-time setup

1. **Let the VM pull the image without a login.** After the first run of the Deploy workflow, open the package
   (GitHub, your profile, **Packages**, `starfall`), then **Package settings**, **Change visibility**, **Public**. The
   repository is public, so this exposes nothing new. (To keep it private instead, run
   `sudo docker login ghcr.io` on the VM with a token that has only `read:packages`.)
2. **Make a deploy key pair on your own machine** (no passphrase, used only for this):

   ```bash
   ssh-keygen -t ed25519 -N "" -C github-deploy -f starfall-deploy
   ```

3. **On the VM**, bring the checkout up to date (it needs the files from this section) and install the `deploy` user
   with the public half of the key:

   ```bash
   cd /opt/starfall && sudo git fetch --depth 1 origin main && sudo git reset --hard FETCH_HEAD
   sudo deploy/oracle/setup-deploy-user.sh "$(cat starfall-deploy.pub)" starfall.example.com   # paste the .pub line
   ```

   The second argument is the name the workflow will connect to: your domain if its A record points at the VM,
   otherwise leave it out and the VM's IP is used. The script prints the lines for `DEPLOY_KNOWN_HOSTS`.
4. **In GitHub**, repository **Settings**, **Environments**, **New environment** `production`, then add three
   **environment secrets**:

   | Secret | Value |
   |---|---|
   | `DEPLOY_HOST` | the same name or IP as in step 3 |
   | `DEPLOY_SSH_KEY` | the whole private key file `starfall-deploy` (from `-----BEGIN` to `END-----`) |
   | `DEPLOY_KNOWN_HOSTS` | the lines step 3 printed (they pin the server's identity, so a look-alike host is refused) |

   Then delete the local `starfall-deploy` files; make a new pair if you ever need it again. The environment can also
   require a reviewer's approval before each deploy (**Required reviewers**), if you want a manual gate.
5. **Protect `main`** (Settings, Branches or Rulesets): require a pull request and the `npm run check` status check
   from CI, so nothing reaches `main`, and so the server, without passing the check.
6. **Try it:** Actions, **Deploy**, **Run workflow**. The last step prints `deployed <sha>` and the `/healthz` JSON.

### Day to day

- Merge a pull request: the Deploy workflow checks, builds, pushes and deploys it, one deploy at a time.
- **Roll back:** `ssh ubuntu@<vm>` and `sudo /opt/starfall/deploy/update.sh <older commit sha>`, or revert the commit
  on `main` and let it deploy. Only commits the Deploy workflow built have an image: `main` from the commit that added
  continuous deployment onward. For anything older, `sudo /opt/starfall/deploy/update.sh` with no argument builds
  the latest `main` on the VM.
- **The VM is reachable on port 22 from anywhere** (GitHub's runners have no fixed addresses). Key-only login is the
  norm; to close the port, put the runner and the VM on a private network (for example Tailscale's GitHub Action) and
  set `DEPLOY_HOST` to the VM's private name.
- A deploy restarts the game container, which ends online matches in progress (solo play is not affected). Draining
  (wait for matches to end before restarting) is not built yet.

## Health, logs, shutdown

- `GET /healthz` returns JSON (`ok`, `version`, `online`, `connections`, `players`, `maxPlayers`, `full`, `matches`, `maxMatches`) and
  status 503 while shutting down. It contains nothing about players.
- Logs are JSON lines on stdout: `start` (includes `compression`), `stop`, `match_start`, `match_end`, `connections`, `refused`, `feedback`
  (result only), `error`. They never hold addresses, names, chat or report text. Let the host (systemd, Docker) keep them.
- `SIGTERM` or `SIGINT` shuts down cleanly: new joins are refused, players are told and disconnected, then the process
  exits (forced after a few seconds).

## Docker

The `Dockerfile` in the repo root builds the client in one stage and runs `server/index.js --prod` in a slim image as the
`node` user, with reports in the `/data` volume.

```bash
docker build -t starfall .
docker run -d --name starfall -p 8080:8080 -v starfall-data:/data --restart unless-stopped starfall
```

(CI builds and pushes it for arm64 on every push to `main`; see [Continuous deployment](#continuous-deployment-github-actions).)

## systemd

`/etc/systemd/system/starfall.service`:

```ini
[Unit]
Description=Starfall game server
After=network.target

[Service]
WorkingDirectory=/opt/starfall
Environment=PORT=8080 FEEDBACK_DIR=/var/lib/starfall TRUST_PROXY=1
ExecStart=/usr/bin/node server/index.js --prod
Restart=on-failure
User=starfall
StateDirectory=starfall
TimeoutStopSec=10

[Install]
WantedBy=multi-user.target
```

`sudo systemctl enable --now starfall`, logs with `journalctl -u starfall`.

## Procfile (Heroku-style hosts)

The repo's `Procfile` is `web: node server/index.js --prod`.

Run `npm run build` in the build step. These hosts give `PORT`; set `TRUST_PROXY=1` and a `FEEDBACK_DIR` on a volume
(or accept that reports vanish on restart and read them from the log's `feedback` lines, which hold no text).

## TLS in front

The game needs `wss://` when the page is `https://`. The client already picks `wss` from the page protocol, so put a
TLS-terminating proxy in front and pass WebSocket upgrades through. Caddy does it in three lines:

```
play.example.com {
    reverse_proxy localhost:8080
}
```

nginx needs the upgrade headers on `/ws`:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-For $remote_addr;   # with TRUST_PROXY=1
    proxy_read_timeout 120s;
}
```

Use `$remote_addr` (not `$proxy_add_x_forwarded_for`) so a client cannot forge the header. Let's Encrypt via Caddy or
certbot handles the certificate.

## Solo fallback

If the host is down or full, players can still play solo: the page is static, so any static host serving `dist/` works
as a fallback, and `DISABLE_ONLINE=1` turns online off on purpose (for example while you restart or watch cost).
