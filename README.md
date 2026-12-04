# Starfall

A browser-based multiplayer sci-fi exploration game. Players make planetfall on frontier world K-7 and explore one shared, procedurally generated landscape together.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000, hot reload for the client
```

Open the page in several browser tabs, or on several machines on your network, to see each other.

Production:

```bash
npm run build
npm start            # serves dist/ and the game server on one port
```

Environment variables: `PORT` (default 3000) and `WORLD_SEED` (pick a new number for a new planet).

## Races

Pick a race on the login screen. Each has its own model, gait and movement profile; all four have the same total of attribute points.

| Race | Focus | Look | Movement |
|---|---|---|---|
| Terran | Balanced | Baseline human colonist in field fatigues and a light plate carrier | Baseline |
| Graven | Strength | Hunched, heavily muscled gene-forged giant in an industrial exo-frame | −8% speed, −12% jump, heavy rolling walk |
| Lumen | Intelligence | Tall, gaunt researcher with an enlarged cranium, temple implants and a long coat | −3% speed, slow fall |
| Kestrel | Agility | Wiry scout with gene-modded reverse-jointed legs and a respirator mask | +12% speed, +25% jump, springy sprint |

Open `/models.html` to see all four side by side (buttons for idle/walk/run/jump; `?focus=graven&dist=4.5` for a close-up).

## Controls

| Input | Action |
|---|---|
| Click | Capture mouse to look around |
| WASD / arrows | Move (camera-relative) |
| Shift | Sprint |
| Space | Jump |
| Mouse wheel | Zoom camera |
| Enter | Chat (Enter to send, Esc to cancel) |

## How it works

```
shared/    terrain.js   Seeded noise → height, biome and color for any (x, z)
           constants.js Speeds, tick rate, sea level: used by both sides
server/    index.js     HTTP + WebSocket server; players, snapshots, chat, movement checks
client/    src/main.js  Renderer, input, local player, remote player interpolation, HUD/chat
           src/world.js Streams terrain chunks + crystals/spires/obelisks around the player
           src/sky.js   Dusk sky shader, stars, ringed gas giant
           races.js     Race definitions: stats, speed/jump/gravity modifiers (client + server)
           src/character.js Race models (smooth organic geometry built in code, merged per joint) on a shared joint rig + procedural gaits
           src/racepicker.js Login-screen race cards, stat bars and turntable preview
           src/models.js    Model viewer page (models.html)
```

- **The world is never sent over the network.** The server sends one seed. Client and server run the same deterministic `Terrain` code, so every player sees identical hills, crystals and landmarks. The server uses the same heights to check movement.
- **Three biomes** blend into each other: Rust Wastes (dunes, rock spires), Verdigris Flats (stepped mesas, glowing crystals) and Shardspine Highlands (ridged mountains with frosted peaks). There are also low basins of acid sea and rare glowing obelisks to use as landmarks.
- **Networking:** JSON over WebSocket at 20 Hz. Each client moves itself for instant response and reports its position. The server checks each step against a speed limit and the terrain, and sends a correction if it's invalid. The server broadcasts snapshots of all players, and clients draw other players about 120 ms in the past, blending between snapshots so movement looks smooth.

## Next steps

- Fully server-authoritative movement (clients send inputs; client-side prediction with reconciliation)
- Day/night cycle, weather (dust storms), sound
- Collision with props; minimap and compass
- NPC creatures, combat, health/energy
- Persistence (accounts, positions, inventory) in SQLite/Postgres
- Area-of-interest filtering so each player only receives nearby players (needed for large player counts)
