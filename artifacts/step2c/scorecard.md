# Step 2c scorecard: grassland look

Branch `wp/V.2c-grassland` from `claude/roadmap-orchestrator` @ a3f92a3. Same five shots as the baseline, desktop 1280x720 and
mobile 390x844, map seed 1001, headless Chromium + SwiftShader, captured at Medium by `node artifacts/step2c/capture.mjs --port N`
(also: `--shots pond` adds a pond shot). Counts are one frame incl. shadow and post passes (`window.starfall.renderStats()`), measured
at every preset for each shot; pixel metrics are the threejs-qa-release algorithm at Medium. Raw numbers: `metrics.json`.
`npm run check` and `npm run smoke` pass (smoke ran clean first time).

## Render budget per preset (calls / triangles)

| shot | Low | Medium | High | entropy | edges | contrast | dominant |
|---|---|---|---|---|---|---|---|
| desktop-soldier-third-person | 164 / 87k | 265 / 238k | 296 / 284k | 4.77 | 0.239 | 205.7 | 0.167 |
| desktop-soldier-combat | 151 / 100k | 284 / 449k | 342 / 488k | 4.69 | 0.233 | 205.7 | 0.183 |
| desktop-base | 109 / 87k | 238 / 257k | 259 / 299k | 5.53 | 0.296 | 203 | 0.195 |
| desktop-aliens-nest | 213 / 106k | 414 / 278k | 281 / 198k | 6.45 | 0.256 | 171.1 | 0.097 |
| desktop-commander | 256 / 121k | 341 / 289k | 431 / 367k | 5.83 | 0.316 | 198.1 | 0.141 |
| mobile-soldier-third-person | 99 / 60k | 179 / 192k | 207 / 301k | 4.87 | 0.29 | 168.7 | 0.219 |
| mobile-soldier-combat | 110 / 86k | 216 / 432k | 148 / 160k | 4.76 | 0.292 | 178 | 0.224 |
| mobile-base | 74 / 64k | 179 / 302k | 195 / 365k | 5.11 | 0.351 | 209.4 | 0.228 |
| mobile-aliens-nest | 139 / 76k | 337 / 217k | 477 / 290k | 7.06 | 0.387 | 188.5 | 0.051 |
| mobile-commander | 181 / 86k | 245 / 220k | 302 / 274k | 5.19 | 0.267 | 183.1 | 0.197 |

Low budget: desktop max 256 calls / 121k tris (limit 300 / 400k); mobile max 181 calls (commander) and 139 (soldier-view max) / 86k
tris. Mobile commander at Low is 181 calls, over the 150-call mobile target (it was 84 before trees and ponds: the commander view
sees the whole map, so every tree LOD mesh, the pond mesh, the sky and the shadowless terrain chunks all draw); every other mobile Low shot
is under 150. Trees and ponds cost 6 + 1 draw calls (+3 shadow-pass calls at Medium/High). Medium/High were not required to meet the
budget. All ten shots keep the sparse-flat thresholds the baseline used except `dominant colour` (all <= 0.23) and entropy on the two
soldier shots (4.7-4.9, below the 5.4 line: the sky and open grass are big smooth areas, which is the intent of an open-field look but is
flagged here honestly).

## Scores (0-3)

| # | Category | Before | Now | Evidence (one line) |
|---|---|---|---|---|
| 1 | Art direction | 1.5 | 2 | One readable grassland identity (muted greens, pale hazy sky, dark Vey pink against green); the Aurex base still sits on a pale grey stone pad (`desktop-base`, `aliens-nest`). |
| 2 | Hero/player | 1.5 | 1.5 | Not in scope: same shared soldier body; sun and sky fill now give a clean cast shadow and rim of light (`soldier-third-person`). |
| 3 | Obstacles/enemies | 2 | 2 | Skitters and nest read better against green but no new telegraphs (`aliens-nest`). |
| 4 | Rewards/interactables | 1 | 1 | Not in scope; supply beams still read as thin pale lines (`commander`). |
| 5 | World/environment | 1 | 2 | Rolling hills with broadleaf/conifer/snag groves, open meadows, boulders and ponds in basins; structures are still boxes (`aliens-nest`, `commander`, pond shot). |
| 6 | Materials/textures | 1 | 1.5 | Terrain blends grass/dirt/rock by slope and height with a detail normal and no stair-stepping; Spire doorway no longer a white slab; structure materials untouched (`base`). |
| 7 | Lighting/render | 1.5 | 2.5 | 45 deg warm sun, sky-blue hemisphere, pale aerial fog layering the hills, procedural clouds, selective bloom (threshold above lit-surface luminance), exposure per preset; ground p5-p95 contrast 170-210 (`commander`, `aliens-nest`). |
| 8 | VFX/motion | 1 | 1 | Not in scope (`soldier-combat`). |
| 9 | UI/HUD | 1 | 1 | Not in scope and not re-scored here; step 2b's mobile fit stands (`mobile-*`). |
| 10 | Performance evidence | 1.5 | 2 | Per-preset counts for all ten shots, Low within budget on 9 of 10 (mobile commander 181 calls vs 150), instanced trees (6 calls) and one-call ponds. |

**Average: 1.65** (16.5 / 10). Before: 1.2. Bar: no category below 2, average >= 2.3.

## Remaining gaps against the bar

- **Base ground and structures** (cat 1, 5, 6): the 95 m stronghold pad is flat pale stone; bases and wells are untouched boxes. Step 4 (kits) should add a grass-edged paved pad, faction silhouettes, trim and wear.
- **Mobile commander Low** is 181 calls: cut by merging the tree LOD meshes into one draw per LOD in commander view or a shorter `treeRadius` for commander on Low.
- Hero, rewards, VFX and UI categories are unchanged (steps 5, 4, 6, 7).
- The third-person camera still clips into the stronghold at spawn (`camera-rig.js`, pre-existing); several soldier shots show a dark slab because of it.
- Pond reeds/rocks at the edge (optional) are not done; trees skip ponds, nothing else reacts to them. Ponds are small (radius 9-18 m) because the shared terrain has shallow basins; deeper basins would need a shared-terrain change.
- Soldier-view entropy is 4.7-4.9: add grass tufts, flowers or a ground decal layer for near-field detail (step 4 flora).

## What docs should change (not edited here)

- `docs/ARCHITECTURE.md`: new client modules `look-data.js`, `terrain-material.js`, `trees.js`/`trees-data.js`, `ponds.js`/`ponds-find.js`/`ponds-data.js`; `Terrain` biomes are now Dry Steppe / Green Meadows / Rolling Foothills with `GRASSLAND` and `GRASSLAND_PALETTE` data in `shared/terrain.js`; no acid sea is drawn (the sea level rules remain in `shared/` but no ground reaches it); new PRESETS fields `exposure`, `cloudOctaves`, `terrainDetail`, `treeRadius`, `treeLodDist`, `treeDensity`, `treeShadows`, `pondStep`, `pondRipple`.
- `docs/ROADMAP.md`: step 2c done (see this scorecard), average 1.65; handoff note: two tests were retuned for the new heights (`tests/actions.test.js` picks the flattest strip instead of an exactly flat one, `tests/escalation.test.js` uses seed 6 because seed 4's AI match now ends before threat 8 on Low pressure).
- `README.md`: no player-visible control or rule changed.
