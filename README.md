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

Open `/?at=aurex-prime` or `/?at=cinderhold` to make planetfall inside a city, and `/gallery.html` to browse every city asset (and both whole cities) with an orbit camera.

## Factions and cities

The wilds are procedural, but the two faction capitals are authored and sit in the same place on every seed. Players travel between them; a light column in the faction's colour marks each city from across the map, and the HUD shows the distance and direction to each one.

| | **Aurex Prime** | **Cinderhold** |
|---|---|---|
| Faction | Aurex Consortium: the megacorp that holds the K-7 charter | The Unbound: colonists who walked out on it |
| Look | White panels, blue glass, gold trim, cyan light; strict grid inside an octagonal wall | Rust, salvage, shipping containers, tarps, firelight and string lights, grown organically inside a scrap barricade |
| Centrepiece | The Aurex Core HQ tower with a halo crown, a reflecting-pool plaza and holo-emblems | The Wreck: a crashed Aurex ore hauler turned town hall, with a bonfire market in front |
| Assets | Spire towers (3 crowns), hab blocks, landing pads + shuttles, gates with scanners, wall, skybridges, holo billboards, patrol drones, pylons, lamps, planters | Container homes, scrap shacks, market stalls, watchtowers with searchlights, wind turbines, barricades, salvage dishes, bonfires, burn barrels, banners, murals, string lights |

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
           src/character.js Low-poly explorer model + procedural walk cycle
           src/cities/  kit.js (Builder: merges static parts per material, glows, animators),
                        aurex.js / unbound.js (faction assets + city layouts), index.js (placement, beacons)
           src/gallery.js Asset gallery page (gallery.html)
shared/    cities.js    Faction and city definitions (position, radius, spawn point)
```

- **Cities flatten the terrain on both sides.** `Terrain.heightAt` eases the ground to each city's plateau height, so the server's movement checks match what players see. City assets are built on the client from a fixed seed, so every player sees the same layout.
- **Assets are functions** that draw into a `Builder` in local space (`b.at(x, y, z, rotY, () => watchtower(b))`). Static geometry is merged per material, so a whole city costs a couple of hundred draw calls; moving parts (rotors, holograms, drones, flames, cloth) are separate objects with an animate callback.

- **The world is never sent over the network.** The server sends one seed. Client and server run the same deterministic `Terrain` code, so every player sees identical hills, crystals and landmarks. The server uses the same heights to check movement.
- **Three biomes** blend into each other: Rust Wastes (dunes, rock spires), Verdigris Flats (stepped mesas, glowing crystals) and Shardspine Highlands (ridged mountains with frosted peaks). There are also low basins of acid sea and rare glowing obelisks to use as landmarks.
- **Networking:** JSON over WebSocket at 20 Hz. Each client moves itself for instant response and reports its position. The server checks each step against a speed limit and the terrain, and sends a correction if it's invalid. The server broadcasts snapshots of all players, and clients draw other players about 120 ms in the past, blending between snapshots so movement looks smooth.

## Next steps

- Fully server-authoritative movement (clients send inputs; client-side prediction with reconciliation)
- Day/night cycle, weather (dust storms), sound
- Collision with props and city buildings (players currently walk through walls); minimap and compass
- Faction choice at login, spawn at your faction's capital, faction-coloured gear
- Building interiors, NPCs (vendors, guards), travel services between cities
- NPC creatures, combat, health/energy
- Persistence (accounts, positions, inventory) in SQLite/Postgres
- Area-of-interest filtering so each player only receives nearby players (needed for large player counts)
