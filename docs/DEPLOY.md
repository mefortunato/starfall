# Deploying Starfall (one Node host)

One Node process serves the built client, the `/healthz` and `/feedback` endpoints and the game WebSocket (`/ws`). There
is no database. Nothing here deploys anything by itself: pick a host, then follow the recipe.

## Build and run

```bash
npm ci
npm run build          # writes dist/
PORT=8080 npm start    # node server/index.js --prod
```

Needs Node 20 or newer. Check it is up: `curl http://localhost:8080/healthz`.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Port to listen on |
| `WORLD_SEED` | 20261204 | Map of the first match (each later match uses the next seed) |
| `TEAM_SIZE` | 5 | Soldiers per team (bots fill empty seats) |
| `BOT_SKILL` | 0.5 | 0 to 1 |
| `ECONOMY` | gathered | `gathered` (ore seams, workers, lower passive income) or `classic` (passive income only) |
| `CONSTRUCTION` | sites | `sites` (workers build what the commander places) or `auto` (structures build themselves; forced with `ECONOMY=classic`) |
| `DISABLE_ONLINE` | off | `1` refuses online joins with a clear message; the menu shows "Online is off, play solo". Solo play is unaffected (it runs in the browser) |
| `MAX_PLAYERS` | 20 | People in the match; the next person is told the server is full |
| `MAX_CONNECTIONS` | 40 | Open sockets, joined or not |
| `MSG_RATE` / `MSG_BURST` | 60 / 120 | Messages per second a socket may send (a client sends about 20) and the burst; extra messages are dropped, a socket that keeps flooding is closed |
| `MAX_MESSAGE_BYTES` | 8192 | Largest message; bigger ones close the socket |
| `TRUST_PROXY` | off | `1` reads the client address from `X-Forwarded-For` (set it only behind your own proxy, which must append the real address). Addresses are used for in-memory rate limits only and are never logged or stored |
| `FEEDBACK_DIR` | `./data` | Where `feedback.jsonl` is written (see `docs/FEEDBACK.md`) |
| `DISABLE_FEEDBACK` | off | `1` switches `POST /feedback` off |

Other limits (per-address connections, connection rate, rotation sizes, shutdown wait) are in `server/limits-data.js`.
The server runs one shared match at a time, so "max concurrent matches" is 1; more capacity means more processes behind
a proxy, each with its own URL.

## Health, logs, shutdown

- `GET /healthz` returns JSON (`ok`, `version`, `online`, `connections`, `players`, `maxPlayers`, `full`, `matches`) and
  status 503 while shutting down. It contains nothing about players.
- Logs are JSON lines on stdout: `start`, `stop`, `match_start`, `match_end`, `connections`, `refused`, `feedback`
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

(The image has not been built in CI yet; if a build fails on a missing file, copy what the error names.)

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
