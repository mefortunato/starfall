# Architecture

How the code is organised and how a match runs. Read this before changing the simulation or the protocol.

## Layout

```
shared/                 Runs on both server and client
  terrain.js            Seeded heightfield, biomes, colours; flattens bases/wells ("flats"); lane maps add the cliff relief (opts.lanes: wallDepth, walkable)
  collision.js          Colliders: boxes/cylinders/ramps in a spatial grid, movement resolution, raycasts
  races.js, constants.js  Race stats; tick rate, speeds, limits
  game/
    data.js             Rule numbers: MATCH, TEAMS, STRUCTURES, POWERS, WEAPONS, PROJECTILES
    synergies-data.js / synergies.js Race x profession synergies (N.8a, DESIGN 17.8): the 28-entry table and the pure rules the professions and pets systems apply
    professions-data.js Professions: roles, passives, signature actions, timed effects, bot picks (system systems/professions.js)
    pets-data.js        Pets (N.1b): the beast and the drone, AI and command tunables (system systems/pets.js)
    commander-data.js   AI commander tunables: structure caps (walls 8), opening build order, defence cycle (read by commander.js)
    items.js, items-data.js  Item catalog, seeded rolls, gear rating, statsFor/itemEffects/moduleEffects (pure)
    inventory-data.js   Inventory numbers (pickup range, equip radius, crate lifetimes)
    stats.js            Soldier stats object (multipliers) read by physics, arsenal and damage
    map.js              generateMap(seed): bases, flux wells, flats; mapTerrain(map)
    lanes.js            Lane maps (DESIGN 8.7): generateLanes(map) (keeps, two access gates each, four lanes with a field clearing, pockets, the
                        Confluence hub, lane wells), the cached signed-distance LaneShape (edge, relief, walkable, snap), terrainOpts, onLanes,
                        walkableOn, reservedSites, laneCandidates; numbers in lanes-data.js LANES (system systems/lanes.js)
    rules.js            Tech, territory, placement (canPlace), shields
    match.js            Match: the authoritative simulation (players, combat, structures, economy, snapshots)
    systems/            Pluggable mechanics (hooks into Match); index.js lists them
    physics.js          moveBody(): shared movement (client prediction and bots)
    stamina.js, stamina-data.js  Stamina meter (N.7): the pure step both the match and the client prediction call, and its numbers (system systems/stamina.js)
    economy-data.js, economy.js  Resource economy (N.6a, DESIGN 17.7): ore seam kinds, carry, delivery, drop and depot numbers/texts and the pure rules (seeded generateSeams, gather amounts, regrowth); system systems/gathering.js; N.6d: passive income per mode (INCOME, applied by the gathering system's teamIncome), the Ore Depot (DEPOT; the record is STRUCTURES.depot), the AI commander's ore plan (BOT_ORE, commander.js orePlan) and the menu options (MATCH_OPTIONS, client/src/match-options.js)
    camps-data.js       Brood camps (N.5): site, mix, aggro, leash, reflect and loot numbers; reflectFraction() (system systems/camps.js);
                        the Lure (N.5c): CAMPS.lure, the basic.lure action record, refusal texts (system systems/lure.js;
                        nest call, aggro, axpMul and token loot in nests.js NESTS, system systems/nest-rewards.js)
    melee-data.js       Melee and ranged mix (N.2a): isMelee/isRanged, Lunge and Stagger numbers and records (system systems/melee.js)
    default-loadout.js  Smart default loadout (H.1): chooseDefaultLoadout(profession, tech, credits, last, prefer) for people (match.spawn, hud) and bots; lists in default-loadout-data.js
    units-data.js       The three units each race fields (M.2): UNIT_TIERS (health, speed, price, tech, swings, guard) and UNITS (names per race); systems/units.js puts them on soldiers
    guard-data.js       Guard rules every unit shares; systems/guard.js runs swings and guards, bot-guard.js decides when bots swing and guard
    arsenal.js          Weapons state: attack interval, ammo, reload, projectile stepping
    combat.js           Combat rules (DESIGN 16.9): the marked target, whom a soldier fights (fight/engagedOf/foeOf/inCombat), damage of a landed attack (rating: AR against DEF, crits), the mender, turret hit rolls (match.combat); numbers in combat-data.js
    ray.js              Ray vs terrain, ray vs cylinder
    nav.js              NavGrid: Dijkstra flow fields with structure costs, per team and goal
    bots.js             Bot soldiers: styles, goals, perception, aim, movement intents
    bot-roles.js        Bots' profession role AI (tank/healer/support/damage/pet), services trips, recall, bot composition; numbers in bots-roles-data.js
    bot-redeploy.js     Bots redeploy through Field Relays (R.1); numbers in redeploy-data.js
    bot-gather.js       Bots gather ore for a poor team (N.6a): volunteer roll, job to a seam and home; weights in bots-roles-data.js BOT_GATHER; N.6d: at least 2 volunteers per team, the nearest drop-off (stronghold or depot), rich camp seams with escorts (BOT_GATHER.camp)
    fields-map.js       Control Fields on the map (P3.1): generateFields(map) (3 or 5 mirrored sites with tower, 20 m zone, 3 pads, type), fieldFlats, fieldAt; numbers in fields-data.js (FIELDS, WINDOWS); the camps keep clear of them
    field-pads.js       Building on Control Field pads (P3.3): padRules (the rule canPlace asks through ctx.pads: holder only, snap, one structure per pad, one relay per field, nothing else in the zone); numbers in fields-data.js OUTPOSTS
    bot-fields.js       Bots answer capture windows (P3.2): planFields (who goes where; the AI commander's chosen window gets a bigger share), holdSpot (spread over the zone), fieldBotGoal (Bot.goal hook; the field guard first); numbers in bots-roles-data.js FIELD_AI
    workers-data.js     Hired workers (N.6b, DESIGN 17.7): the Hauler (cost, hp, speed, carry), the cap, hire cooldown, flee reflex, auto-gather rules, Vey contact, the AI commander's hiring (BOT_WORKERS) and the texts; the state and order lists (system systems/workers.js)
    construction-data.js, construction.js  Construction sites (N.6c, DESIGN 17.7; the only construction mode since C.1): builder rates and diminishing returns, repair, refund, the opening base, the Build and Repair action records, the AI commander's planner numbers (BOT_SITES) and bots' (BOT_BUILD), texts; the pure rules (builderRate, edgeDist, standPoint); system systems/construction.js
    production-data.js  Production and the tech tree (DESIGN 17.21): research (building, cost, time, prerequisites, doctrines, effects), Mark II upgrades, queue rules, texts; jobDef/jobsAt/jobName (system systems/production.js)
    warband-data.js     Warband units (DESIGN 17.21): Skimmer, Warden, Siege Crawler, supply sources, orders, movement and leash numbers (system systems/warband.js)
    starfall-data.js    Starfalls (DESIGN 17.21): when, where and how much ore (system systems/starfall.js)
    assault-data.js     Assaults called at an outpost, Deep Scan and Blackout (DESIGN 17.21; system systems/assault.js)
    lodestone-data.js, feint-data.js, wiretap-data.js, laststand-data.js  The four gambits (DESIGN 17.26 to 17.29): numbers, texts, how the AI uses them (systems of the same names; client/src/gambits-data.js has their looks)
    scent-data.js       The brood's scent (DESIGN 17.30): glands, smearing, scrubbing, how the AI uses it (system systems/scent.js; looks in client/src/gambits-data.js)
    bot-errands.js      Bots' errands (17.26, 17.28, 17.30): fetch, carry and rescue a lodestone, plant and cut a wiretap, fetch a gland, smear it, scrub one off
    commander-war.js    The AI commander's war room (DESIGN 17.21): the job plan and saving for it, unit orders, starfall crews, assaults, scan and blackout; numbers in commander-war-data.js WAR
    bot-build.js        Bots help build a stalled own site (N.6c) or repair a badly damaged structure: volunteer roll, job to it, the Build / Repair action; weights in construction-data.js BOT_BUILD
    commander.js        CommanderAI: build order, placement, waves, powers
    commander-fields.js The AI commander and Control Fields (P3.6): field scores, the next window predicted from public data, staged waves and powers at windows, the field guard, pad spending rules; numbers in fields-data.js FIELD_PLAN and OUTPOSTS.ai
client/src/friends.js    The Friends menu page: requests, who is online or in a battle, Join (words in friends-data.js); server/friends.js, GET/POST /api/friends, migration 009
client/src/party.js      Parties on the page (words in party-data.js): the controller that polls /api/party, the Party block of the Friends page, the Play page card; in battle: systems/party.js (`/p`); server/party.js
client/src/profile.js    The Career menu page: your totals, professions and match history, the leaderboards, other players' careers (words in profile-data.js)
shared/game/cosmetics-data.js, cosmetics.js  Cosmetics earned by feats (§11.4): catalogue and unlock rules; store server/cosmetics.js (GET/POST /api/cosmetics, migration 007); look client/src/cosmetic-paint.js, cosmetics-look-data.js; menu client/src/cosmetics-page.js
client/src/account.js   P5.4 account panel: session token in localStorage, /api/register|login|logout|me|status|stash (DOM-free controller + panel); texts and allowed values in lobby-data.js
client/src/shell/       the game-like front end: native.js (title screen, full screen, keyboard), loading.js, menu-audio.js, loadout-figure.js (the soldier on the deploy screen), shell.css and loadout.css
client/src/lobby.js     P5.4 match browser: GET /api/matches polling, join, create form (validateCreate), lobby `err` texts; lobby.css styles it, the account panel and the pre-deploy screen
client/src/predeploy.js P5.4 pre-deploy screen: match, gear budget and the stash with the choice of gear to bring (P5.3: `bring` on the `join`); client/src/systems/draft.js (+ draft-view-logic.js, item-label.js) the draft screen
server/index.js         entry: env, signals; server/app.js is the server (HTTP, /healthz, POST /feedback, GET /api/matches, WebSocket, limits)
server/lobby.js         P5.2 the lobby: many Matches in one process (registry, settings validation, seats, garbage collection, one tick scheduler with a per-pass budget); socket-free, app.js hands it connection objects
server/spectate.js      Spectators of one lobby match (DESIGN §17.23): the delayed tape of a teamless observer (`Match.addObserver`), who is locked out of the seats; client half: client/src/systems/spectate.js (camera, keys, panels), spectate-logic.js (pure), spectate-data.js (numbers, texts, which client systems run)
server/replays.js       The battles the server keeps (DESIGN §17.24): records each match to a gzipped file, keeps finished ones with people, prunes, GET /api/replays
shared/game/replay.js   Recording a match as a spectator sees it, reading the file, playback (createPlayback); numbers in replay-data.js, the balance figures in match-digest.js
client/src/replay-files.js, replay-bar.js, replays-page.js   Replays in the browser: recording solo battles, reading files, the controls on the spectator's card, the menu page; net.js startReplay plays one
client/src/follow-cam.js, systems/team-view.js   The camera behind another player; watching a teammate while down (DESIGN §17.25)
tools/balance.mjs       `npm run balance`: plays, saves and adds up battles of bots (balance-report.mjs is the pure part, record.mjs saves one, also `sim --record DIR`)
server/lobby-data.js    Allowed match settings and defaults (budget, size, bot skill, fields, pressure; the retired economy and construction settings from old clients are accepted and dropped), caps and texts
server/config.js        Environment variables -> config (database URL/token, proxy and CORS settings); never logs secrets
server/account-data.js  Tunables: stash and catalyst caps, username/password rules, scrypt cost, session life, rate limits
server/storage/         Async storage interface: index.js (picks driver, migrates), sqlite.js (node:sqlite), libsql.js
                        (@libsql/client: Turso or local file), migrate.js, migrations/NNN-name.sql
server/auth.js          Register/login/logout/verify: scrypt passwords, hashed session tokens, rate limits (ratelimit.js)
server/stash.js         Stash items and catalysts (server-side writes; GET /api/stash is read-only); addItemsIn / removeItemsIn for code already inside a transaction
server/outcome.js       P5.3 brought gear (checkBring: stash, budget, in-use lock) and result persistence (settle: one transaction per account, idempotent through match_results)
server/career.js        Match history and career stats: record (one row per account and match: left, ended or given up, with the contribution score and deeds; numbers in career-data.js) readProfile, and the leaderboards (readStandings, rankBoard)
server/api.js           HTTP JSON API under /api/ (table below)
                        (server/app.js opens the storage, mounts the API and binds a token on join)
client/
  index.html, style.css Menu and HUD markup/styles
  src/main.js           Renderer, menu, solo/online start, routes messages to Game
  src/net.js            connectOnline() (WebSocket) / startSolo() (in-page Match)
  src/game.js           Game: scene, applies match messages, input, frame loop, interpolation
  src/interp.js         SnapshotBuffer + ServerClock: remote bodies stamped with server time, drawn slightly in the past (M.3a)
  src/locomotion.js     foot-locked gait, visual velocity, pivot steps, arms and carry pose (pure math; tests/locomotion*.test.js)
  src/pairing-view.js   Race x profession pairing text and panel (N.8b): the menu picker panel and the in-match profession badge panel
  src/action-effective.js  The action bar's cast / cooldown / range with the player's pairing applied (N.8b)
  src/fps.js            Soldier: local movement prediction, arsenal mirror, camera hand-off
  src/controls.js, camera-rig.js, keybinds.js, controls-data.js  Soldier input (mouse, keys, remappable bindings), first-person and over-the-shoulder camera, tunables; `shoulder-aim.js` turns the attack ray to the crosshair
  src/gamepad.js, gamepad-logic.js, gamepad-data.js  Controller support: one page-wide loop that turns a gamepad into the bound keys (synthetic key events), pointer clicks and the analog move, look and commander camera; new keys and screens work without code here
  src/swing-assist.js   Mild help on swings (DESIGN 16.9, pure): leans the view toward the enemy a swing was started at; numbers CONTROLS.swingAssist; wired in controls.js
  src/targeting.js, actionbar.js, combat-text.js, pperks-panel.js, combat-ui.css  Target frame of the marked target, its brackets, plates, action bar and book, floating text and log, the personal perk draft picker and XP strip
  src/commander.js      Commander: top-down camera, placement ghost, orders, powers
  src/hud.js            HUD, minimap, shop/respawn sheet, command bar, scoreboard, end screen
  src/hud-layout.js     HUD regions: where every panel stands (data: hud-layout-data.js, logic: hud-layout-logic.js, css: hud-layout.css)
  src/structures.js     Building models per faction (uses cities/kit.js Builder)
  src/effects.js, sfx.js, viewmodel.js  Tracers/explosions, synthesized audio, first-person guns
  src/music-data.js, systems/music.js  Soundtrack: which looped track (public/music/) plays when
  src/systems/          Client halves of match systems; index.js lists them
  src/world.js, sky.js, character.js, humanmodel.js, cities/  Terrain chunks, sky, characters, asset kit
  src/atmosphere.js, look-data.js  Sun, haze and sky colours shared by sky, fog and post (`installAtmosphere(scene)`); the numbers live in look-data.js
  src/grass-field.js, grass-data.js  GPU grass around the soldier camera: one instanced draw per ring (`PRESETS.*.grassRings`), ground read from two scrolling textures
  src/surface-detail.js  Shared TSL surfaces: scanRock, organic, membrane, facade, moulded
  src/landing.js, landing.css  The menu's pages (Play, Soldier, Gear, How to play, What's new, Settings), the first-visit welcome. `main.js` holds the controls and starts matches
  src/changelog.js  Reads `CHANGELOG.md` for the What's new page (sections named "For hosts" are left out)
  src/menu-settings.js  The Settings page: the key-binding screen without a running game
  src/foot-plant.js  Feet that stay on their spot: pins a standing foot, steps after the body when it is left behind, shuffles one foot at a time when standing (q-character.js `plantFeet`)
  src/view-feel.js, view-feel-data.js, jump-assist.js  The weight of the first-person view (stride, landing, lean, sprint view, weapon sway; it never turns the aim) and forgiving jump timing
  src/q-character.js, q-character-data.js  The soldier others see: clips in one gait phase (q-locomotion.js), lean, feet on slopes, both hands on the weapon. Not drawn until body and armour are loaded; `preloadSoldiers` fetches all of it on the menu and main.js starts a match when that is done
  src/soldier-kit.js, soldier-data.js  Bodies, armour pieces and their materials from `models/soldier/*.sfm`; a piece is refitted to each body (made by tools/characters/soldiers/)
  src/blade-moves.js, blade-moves-data.js, blade-fx.js  Authored sword moves for bodies and first person, one set per fighting style; trail, lit edge, ward. Each move is one smooth curve through its poses: hips first, then chest, arm and wrist
  src/blade-arms-data.js, blade-pose.js  The arm joints of every pose, written by `node tools/blade-solve.mjs`: run it after changing a pose (`tests/blade-arms.test.js` fails until then)
  src/work-moves.js, work-look-data.js, work-tools.js, systems/work.js  Soldiers at work: mining (pick), building (arc welder), repairing (Nano Mender), on bodies and in first person; poses, tools, sparks and chips. `node tools/work-view.mjs` draws them as strips
  src/arm-pose.js, hand-wrap.js  What an arm can do: forearm roll, wrist angles and their limits, the elbow that suits a wrist, the collarbone's help; fingers closed round a handle however it slants
  src/retarget.js, hands.js, q-twist.js  Clips onto our skeleton; arm and finger reach; laying turns over the mixer's pose without drift
  src/arsenal.js, arsenal-data.js  Held weapons from `models/arsenal.sfm` (tools/weapons/): paint, tier parts, where each is held, carried and seen. `tools/weapons/grips.py` solves the wrist and finger joints of every hold for every body so no skin enters the weapon (`grips.json`, built into the model file)
  src/q-arms.js  First-person arms: the same body and sleeves, reaching for the weapon's holds
  style.css, src/theme.css  The interface design system: colours, type and surfaces as `--sf-*` / `--hud-*` variables; theme.css loads last and holds the skin, component sheets hold layout
  src/structures.js, structure-trim.js, structure-trim-data.js  Faction structure kits (V.2e-a); applyTrim(material, style) patches hull materials with panel seams, wear, base dirt and edge highlights (no textures); cities/kit.js Builder has chamfer() and a trimEdge attribute
  src/structures-aurex.js, spire-aurex.js, structures-unbound.js  The building models by type (V.16), each within the solids of shared/game/data.js; shared parts in aurex-parts.js / unbound-parts.js, shapes (loft, blade, hoop, corrugated, cog) in build-shapes.js. structures.js picks one and adds health bar, construction, fire
  src/outpost-ruin.js, outpost-ruin-data.js  Ruined look of the abandoned outposts: stone, the landmark per pair, plaza, rafters, ivy; drawn by systems/outposts-view.js with the village kit's houses (roofWear / roofFrames in village-kit-logic.js)
  src/props.js, props-data.js, flora.js, flora-data.js, well-model.js, base-pad.js  Prop kits (V.2e-b): shared geometry/materials, seeded instanced flora and rocks, the well (structures.js re-exports buildWell), the paved stronghold pad (one transparent mesh over the flats)
  src/forest-data.js, forest-plan.js, forest-kit.js, vegetation-logic.js  V.18 forest: the plan says where trees and shrubs stand (seeded, no three.js), the kit loads `forest.bin` / `undergrowth.bin` (scanned plants, built by `tools/vegetation/`) and draws them: near meshes in two levels, then one mesh of cards for every tree of the map. Levels hand over in a short timed dissolve (`ForestKit.view/moveView`), never by distance dithering. If the files fail to load, trees.js, flora.js and ponds.js keep their built-in shapes
  src/ground-map.js, ground-data.js  Canopy cover, tree shade and pond level for the whole arena in one texture, read by the ground and grass shaders
  src/propkit.js, propkit-data.js, propkit-logic.js  Q.10 props kit: loads `public/models/props-kit.glb` (Quaternius Sci-Fi Essentials Kit props, CC0, built by `tools/props/build-essentials-kit.mjs`) once (`startPropKit()` in `main.js`; `?procprops` skips it, a failed load keeps the procedural props) and hands out baked geometry per model (`mesh()` shares it, `merged()` bakes a placement list into one mesh per material). Used by `items-view.js` (loot crates, mines, stim and repair flashes), `effects.js` (grenades in flight), `systems/outposts-view.js` (crates swapped for kit crates scaled into the same box, barrels, extra seeded dressing; rebuilt once if the kit arrives late) and `cities/` (`Builder.kitProp()` / `kitCluster()`: crates, barrels, roof dishes, gate and pad dressing). Pure mapping, scaling and seeded placement in `propkit-logic.js`, all numbers in `propkit-data.js`; presentation only (colliders and hit boxes unchanged)
  src/creatures.js, creature-models-data.js, creature-models-logic.js  Q.7 creature models: loads `public/models/creatures.glb` (Quaternius Ultimate Monsters and Sci-Fi Essentials Kit enemies, CC0, built by `tools/creatures/build-creatures.mjs`) once (`startCreatureKit()` in `main.js`; `?proccreatures` skips it, a failed load keeps the procedural creatures) and hands out `CreatureRig`s: a SkeletonUtils clone with its own AnimationMixer, scaled to the data's height, with cloned materials (tint, hit flash, telegraph glow) and a clip state machine (locomotion at a time scale from the real ground speed, one-shot attacks fitted to our attack time, a held wind-up for the Hive Tyrant's slam, death fitted to the corpse time). Used by `aliens-view.js` / `systems/aliens.js` (Vey, far-away ones are batched static copies of the model) and `systems/pets.js`; swapped in place if the file arrives after the creatures. Mixers are updated by distance (`mixerRate`). Pure mapping and time-scale arithmetic in `creature-models-logic.js`, every number in `creature-models-data.js`; presentation only (hit boxes, hp, damage and attack timing unchanged)
  src/worker-model.js   V.21 the hired Hauler's look: a rig of the creature kit with its pick, welder and ore, or the procedural figure (`systems/workers.js` draws it)
  src/unit-model.js     V.21 the Warband units' looks: a rig of the creature kit per kind and team, with engine flame and lamps, or the procedural machine (`systems/warband.js` draws it)
  src/hive-kit.js, hive-kit-data.js  V.11 Vey hive: loads `public/models/vey-hive.glb` (built by `tools/creatures/build-hive.mjs` from `art/vey-hive/`) once (`startHiveKit()` in `main.js`; `?proccreatures` or a failed load keeps the procedural mound) and gives `buildNest` in `aliens-view.js` a near/far `THREE.LOD` with shared alive and cleared materials
  Own creature models (V.12): `OWN_MODELS` in creature-models-data.js lists files the creature kit loads next to `creatures.glb`; one that fails only costs its own creature. `tools/creatures/build-tyrant.mjs` skins and animates `hive-tyrant.glb` (skeleton, weight regions and clips in `tyrant-rig-data.mjs`; steps shared with the hive in `sculpt-lib.mjs`). The others (V.15) share `build-rigged.mjs`, one rig file each in `tools/creatures/rigs/`; `poses.mjs` draws every clip as a sheet. `HIVE.brood` seats the Broodmother in her hive, matched to `ALIENS.broodmother.perch`
  src/quality.js, render-budget.js, actor-lod.js, look-data.js, trees.js, ponds.js, terrain-material.js  Quality PRESETS (every visual cost is a field: trimDetail, kitDetail, floraRadius, floraDensity, floraCommanderRadius, pondReeds, tree*, pond*), render budget and LOD, grassland look data, instanced trees, ponds, terrain blend shader
  src/actor-look.js, actor-look-data.js  Character readability (V.4): faction armour tint and accents, rim light, hit flash, death dissolve, Low contact blobs, Vey silhouettes (presets rimLight, contactShadow); has its own rAF loop reading window.starfall.game (a game.js hook would be cleaner)
  src/vfx.js, vfx-data.js, vfx-materials.js  Combat VFX (V.5): five pooled instanced meshes (glow, smoke, streaks, rings, decals), GPU-driven, seeded; effects.js keeps its API and binds the game via systems/melee.js (presets vfxDensity, vfxTrails, maxParticles, vfxSmoke, vfxStreaks, vfxDecals, vfxRings, vfxStructureSmoke)
  shared map.outposts   Abandoned outposts (V.2d): seeded ruin sites with colliders; drawn by client/src/systems/outposts-view.js
tests/                  node --test unit tests for shared code
tools/sim.mjs           Headless AI-vs-AI match
tools/solo-clear.mjs    Seeded solo clear rates (N.5c): one bot soldier vs a camp, home nest or flank nest, with and without the Lure
tools/smoke.mjs         Headless-browser smoke test: the scenarios, run in parallel workers by tools/smoke-run.mjs (T.2)
tools/gate.mjs, check-quick.mjs, run-tests.mjs, gate-lib.mjs, gate-weights.json  Merge gate tooling (T.2): see docs/GATES.md
tools/pairing-table.mjs Generates the README pairing tables from synergies-data.js (--write; tests/pairing-ui.test.js checks it is current)
```

## A match

`new Match({ seed, soldiers, skill, log, systems, onEnd, settings })` (settings: `{ sandbox, gearBudget }`) builds the map, terrain, colliders and nav grid, places
both strongholds, creates both AI commanders and fills each team with bots. Then:

- `addClient(send)` → client handle; `message(client, msg)` for everything the client sends; `removeClient(client)`.
- `tick(dt)` at 20 Hz. Order: time → nav refresh → AI commanders (teams without a human commander) →
  structures (build progress, income, turrets) → **system `tick` hooks** → soldiers (respawn, regen, bots think and
  move) → projectiles → orbital strikes → snapshot to every client.
- `finish(winner)` sets `match.over`, broadcasts `end`, calls system `onFinish` hooks and `onEnd(over)`.

The server wraps its Matches (`server/lobby.js`: a default public match plus player-created ones) in WebSockets (`server/app.js`); solo play runs the same class in the page
(`client/src/net.js`), delivering messages through a microtask queue so it behaves like a network.

### Key state

- `match.players: Map<id, p>`: `{ id, name, race, team, role ('soldier'|'commander'), bot (Bot|null), client,
  alive, hp, maxHp, pos, vel, yaw, pitch, anim, arsenal, credits, loadout, kills, deaths, assists, damage,
  damagers, respawnAt, spawnAt, spawnedAt, lastHurt }`
- `match.structures: Map<id, s>`: `{ id, team, type, x, y, z, rot, hp, maxHp, buildTime, progress (0..1), well, solids, target, aim }`
  (`maxHp`/`buildTime` are fixed at placement through the `structureMaxHp`/`buildTime` hooks)
- `match.teams[i]`: `{ id, flux, commander (player id|null), order, tech (Set), ai (CommanderAI), stronghold,
  kills, built, lost, cooldowns }`
- `match.lateGame`: set by a system when the match has to end soon (the Hive Surge, from the escalation system). The AI
  commanders then send every wave and strike at the enemy stronghold.
- `match.entities`: non-player targets owned by systems (walls, decoys): `addEntity`/`removeEntity`/`damageEntity`;
  `trace`, splash (`match.blast`) and turrets see them.
- `match.colliders` (structure solids, `owner` = structure id), `match.nav`, `match.terrain`, `match.map`.

## Systems (the extension point)

A system is a factory `(match) => hooks` listed in `shared/game/systems/index.js`; the full hook list is documented
at the top of that file. Systems own their state, their message types and their data on the wire
(`welcome.sys[id]`, `snap.sys[id]`). `systems/loot.js` is a small example. `systems/inventory.js` publishes `match.inventory` (crates, items,
equip/pickup/drop, charges) for other systems and the AI.

Client halves for the profession work: `systems/professions.js` (profession badge by the hit points and the one-time "You are a ..." toast) and
`systems/pets.js` (pet models, `targets()`, `actionBadge(id)` and `command(order)` which sends `petcmd`). The menu choice is kept in
localStorage `starfall.profession` (a JSON string, read by `main.js` and sent as `join.profession`). Any client system may publish
`targets()` (records `{ id, name, x, y, z, radius, height, hp 0..1, team?, kind?, sub?, owner?, max? }`): `targeting.js` and
`Game.posOf` read them, so Tab, click, the target frame, the ring and plates work for pets and later for workers or camps (no `team`
= hostile to all, `team` = mine is friendly, `owner` = me is left out). A system may also publish `actionBadge(id)` →
`{ text, tip, click }` to put a small clickable badge on an action-bar slot (the pet mode on Beast / Drone Command).

The client half is a factory `(game) => hooks` in `client/src/systems/index.js`: `onWelcome`, `onSnap`, `messages`,
`frame`, `dispose`. A system whose data a spectator may see sets `observe: true` on the match side (its `welcome` and `snapshot` are then also called with a teamless player, `role: 'spectator'`), and its client half is named in `SPECTATOR_SYSTEMS` (`client/src/spectate-data.js`). It builds its own DOM under `#hud` and imports its own CSS.

**P3.3 / P3.4 hooks:** reduce hook `spawnPoints(list, team)` (match.spawnPoints; field-outposts drops a relay on a field the team does not hold), `lootChance(chance, killer, victim)` (loot.js kill drops; Salvage), `visionSources(list, team)` (vision.js; Uplink); `canPlace` takes `ctx.pads` (`match.fieldPads` / `game.fieldPads`, from `placementContext`). `match.dominance.extraCard(team)` is read by perks.js (majority card), `match.perks.addXp(team, xp)` is the bounty's XP.

**System-to-system hooks** (called with `match.hook`, defined by systems): `onAlienKilled(alien, killer, team)` (aliens, P2.1). `onWorkerKilled(worker, killer, team)` (workers, N.6b: a hired worker was killed; killer is an enemy soldier or null). `onSiteFinished(s, work)` (construction, N.6c: a site was finished; work = { worker, soldier } shares of the builders). `onFieldFlip(field, from, to, capturers)` (fields, P3.2; capturers = the new owner's soldiers in the zone): a Control Field changed hands (field-outposts collapses the pad structures, dominance pays bounties). Reduce hook `alienXp(xp, alien, team)` (N.5c): the team alien XP of a kill before catch-up and perks; camps return 0, `systems/nest-rewards.js` multiplies by `NESTS.axpMul[kind]`.

**Hooks that exist today:** `tick`, `onJoin`, `onSpawn`, `onKill`, `onStructureDestroyed`, `onFinish`,
`modifyPlayerDamage`, `modifyStructureDamage`, `modifyEntityDamage` (every hit on an alien, pet or other entity, N.5), `structureCost`, `buildTime`, `structureMaxHp`, `demolishRefund`, `onPlaced(s, cost)` (a commander or the AI placed a structure through `match.build`, N.6c: the construction system makes it a site), 
`teamIncome`, `turretRange`, `powerCost`, `powerCast`, `onPower`, `beforeAttack`, `modifyAttack`, `onAttack`, `turretActive`, `turretTargets`, `onHeal`,
`projectileImpact`, `onExplode`, `filterMessage` (B.1: every broadcast, welcome and snapshot per receiver; return the message, a trimmed copy or null), `canSprint` (bots; called every tick for each living bot), `moveCheck` (a person's movement report; N.7: the stamina system's speed limit), `rangedSettle` (seconds a ranged weapon waits after its user stops, N.2a), `actionParam` (N.8a: an action's `range`, `cast` or `castBreak` per soldier, `(value, p, actionId, key)`; used by the synergies), `playerStats` (reduce over a stats object from `shared/game/stats.js`;
`match.statsOf(p)` / `match.refreshStats(p)`), `messages`, `welcome`, `snapshot`.

**Hooks the roadmap will need** (add each in its own small commit, with a test in `tests/match.test.js`):
`spawnPoints(team)` (extra spawn points such as field relays), `canPlace(ctx, team, type, x, z)` (extra placement
rules such as field pads), `onStructureBuilt(s)`, AI hooks for bots and the commander
(`botGoals(bot)`, `commanderPlan(ai)`), `onLeave(p)` (a person or bot was removed; drop per-player state). On a clean server stop clients get `refused` reason `closed` (close code 1001); on a kill the socket drops; either way the client returns to the menu ("Connection lost"), and the match is not persisted.

## Protocol

JSON objects over WebSocket, `{ t: type, ... }`. Snapshots are per client.

**Client → match**

| t | Fields | Meaning |
|---|---|---|
| join | name, race, team (0/1/null), role, loadout, profession, look?, cosmetics? | Enter the match (first message). `cosmetics` (§11.4): `{ emblem?, marking?, finish? }`, cleaned by `shared/game/cosmetics.js`; online the server replaces whatever the client sent with what the account has earned and chosen; echoed in the roster entry. `profession` (N.1a): an id from `professions-data.js`; locked for the match; unknown or missing = `DEFAULT_PROFESSION`. `look` (Q.4b, optional): `{ body: 'm' \| 'f', helm: <helm id> }`, each field optional; checked against `shared/game/look-data.js` (the helm must be one of the race's `LOOK_HELMS`), anything unknown or missing falls back to the client's seeded `pickLook`; stored on the player and sent to everyone as `look` in the roster entry (welcome `players` and `pj`), only when set; never in snapshots. Bots have none. |
| s | p [x,y,z], r yaw, pi pitch, a anim, sp? | Own movement state (server checks speed/terrain). `sp: 1` (N.7) = the soldier is sprinting (the client's stamina meter allowed it); omit otherwise. The match honours it only while its own meter allows, and clamps the speed to the honoured gear (jog or sprint); a report that moves too fast gets `correct` |
| target | id (string or null) | Mark a target, or clear the mark (DESIGN 16.9; `p<id>` soldier, `s<id>` structure, or an entity's own id: `a<n>`, `d<n>`, `w<n>`). Validated by the match (exists, alive, in select range, not cloaked). It attacks nobody: friendly actions, enemy actions marked `directed`, the mender and pet orders use it when it is in range and in sight |
| shot | o [x,y,z], d [x,y,z], ts | Fire or swing the held weapon along the unit direction `d` from `o` (within 1.5 m of the eye). `ts` = match time of the world the client was looking at (the snapshot time), clamped to at most 0.25 s in the past. Invalid or too-early shots are dropped without an answer; results come as `hit` / `shot` / `proj` events. The `action` message carries `d` (and `ts`) too: an enemy action goes to what the ray hits (melee ones: the nearest enemy in front), `no_target` when that is nobody; a friendly one to the marked friend, else the one the ray hits, else yourself |
| reload, sel | w | Reload; select weapon |
| loadout | unit? (1..3, default 1), primary, mender, grenades, spawn, auto? | Unit and gear to buy on next spawn; spawn structure id. `auto: true` (no pick of the player's): each spawn uses the smart default (default-loadout.js); a pick that is locked or too dear falls back to it too |
| build | type, x, z, rot | Commander: place a structure |
| demolish | id | Commander: remove own structure (a construction site is cancelled and 50% of its price comes back, N.6c) |
| order | kind, x, z, sid | Commander: team order (attack/defend/move/clear) |
| power | kind, x, z | Commander: use a power |
| role | role | Take or leave the commander seat |
| deploy | on (default true) | Dead soldier: deploy as soon as the respawn wait allows (`on: false` cancels). People never auto-deploy; `join` may carry `deploy: true` (tests, tools). |
| petcmd | mode? ('assist'/'guard'/'follow'), cycle?, attack? (true = my target, or a target id), at? [x, z] | Order your pet (N.1b): set or cycle its mode, send it at a target, or guard a ground point. Errors as `err` |
| hire | kind? ('hauler') | Commander (N.6b): hire a worker at the stronghold (costs flux; refusals come back as `err`) |
| wcmd | k ('auto'/'gather'/'goto'/'return'/'hold'/'follow'/'build'/'repair'), ids? (worker numbers; omitted = all), seam? (seam id), x, z, pid? (a soldier of the team), sid? (an own structure: `build` and `repair` are one order, N.6c) | Commander (N.6b): order workers. Only the team's own workers are touched; errors as `err` |
| chat | m, team | Chat. From a spectator (online) always to everybody, whatever `team` says, and rate-limited (`SPECTATE.chatBurst`) |
| view | id (or null) | While down: the teammate whose surroundings your snapshots are cut to (`Match.viewPos`); ignored for the living and for enemies |
| ping | c | Latency probe |

**Match → client**

| t | Meaning |
|---|---|
| welcome | Full state on join: you, seed, players (roster entries `{ id, name, race, team, bot, role, color, alive, prof, pos, yaw, items, look? }`; `prof` = profession id, N.1a; `look` = the player's chosen `{ body?, helm? }`, Q.4b), structures, teams, projectiles, over, sys |
| snap | Every tick: time, ps (players), st (changed structures), aims (turrets), flux, me `[hp, credits, respawn, deploy, id of the enemy I last attacked or null (it fades after `FIGHT.window` s), in combat 0/1 (attacked or hurt lately)]`, sys |
| pj / pl | Player joined (a roster entry, with `prof`) / left |
| role, team | Seat change; team state (commander, order, tech, flux, cooldowns) |
| sadd / sdel | Structure added / removed |
| spawn / die | Soldier spawned / died |
| target | Your mark changed: `id` (or null), `ok`, `reason?` (confirmation, a refusal, or the server cleared it: `dead`, `range`, `cloaked`) |
| hit | One resolved attack, to the attacker and a soldier victim: `a` attacker id, `v` victim id, `r` 1 hit / 2 crit (0 = a turret's miss), `n` amount, `w` weapon; `heal: 1` on a Nano Mender tick (`n` = hp restored). Projectile weapons send it at launch (`n` = the blast's rolled damage). `head: 1` when the ray hit the head (a crit). |
| shot | Broadcast to soldiers within `COMBAT.visualRange` of the attacker (not the attacker): `a`, `v`, `w`, `r`. Draw the tracer and muzzle flash. Turrets send it too (`a` = `s<id>`). Also `e: [x,y,z]`, where the ray ended (`v` is null when it hit nothing). |
| mend, proj, boom, power, push | Combat events and effects (`mend` names the target in `v`: `p<id>` or `s<id>`) |
| hurt / correct | Damage taken (with direction); movement correction |
| chat, sys, note, alert, err | Text: chat, system line, toast, alarm toast, error. `chat` is `{ id, name, color, m, team, kind?, spec? }`: `spec: true` (`id: null`) is a spectator's line, set by the match and shown with a tag; `kind` (N.10b) tags bot and AI-commander lines `callout` / `order` / `ack` for the client's filter (all / orders only / off); people's own chat has no `kind`; the AI commander's lines have `id: null` |
| end | Match over: winner, time, stats |
| petadd / petdel / petmode / petatk | Pets (N.1b): a pet appeared (`id` 'k<n>', `o` owner id, `k` kind index, `x y z`, `hp`) / left (`why`: killed, owner, replaced, left, over; `by` the killer's id) / your pet's mode changed (`id`, `m` mode index, `g` [x, z] guard point) / a pet attacked (`id`, `v` target id, muzzle `x y z`, hit point `tx ty tz`) |
| wk | Workers (N.6b), own team only unless noted: `{ k: 'add', id 'h<n>', x, z, hp }` a worker was hired; `{ k: 'del', id, why: 'killed', by, x, z }` it died (also to a team that sees it); `{ k: 'hp', id, hp }` its hp in percent (at most every 0.5 s); `{ k: 'team', n, cap, cost, at }` the team's worker count, cap, hire price and the time the next hire may happen |
| prod | Production (17.21), own team only: the whole state `{ done: [research ids], q: [[sid, [[job, s left]...]]...], mk: [[sid, max hp]...], rl: [[sid, x, z]...], sup: [used, cap] }`, sent when anything but the time left changed |
| tier | A stronghold tier was reached (17.19 D), to everyone: `{ team, tier }` (2 or 3); welcome.sys.tiers = `[t0, t1]` (systems/tiers.js) |
| wb | Warband (17.21): `{ k: 'add', id 'w<n>', kind, x, z, hp }` own team; `{ k: 'del', id, by, x, z }` and `{ k: 'hp', id, hp }` (percent) own team and a team that sees the unit |
| wbatk | A Warband unit fired (17.21): `{ a: 'w<n>', v: target id, e: [x, y, z] }`, to its team and to a team that sees the shooter or the target. A crawler's hit lands 1.6 s later |
| star | Starfall (17.21), both teams: `{ k: 'warn', at, mid, s: [[x, z]...] }`, `{ k: 'move', s: [[x, z]...] }` (a lodestone drags them, 4 a second), `{ k: 'land', r: [[id 'r<n>', x, z, stock, max]...], until }`, `{ k: 'stock', s: [[id, stock]...] }`, `{ k: 'gone', id }` |
| mst | Assault state (17.21), own team only: `{ ph: 0 none / 1 gathering / 2 under way, x, z, sid, until, n, pct, ready }`, on change and every second while gathering |
| lode | Lodestones (17.26): `{ k: 'st', l: [[id 'l<n>', x, z, live 0/1, carrier id or null, team or null, index of the star it drags or -1]...] }` (an enemy carrier's row is left out unless a star is coming), `{ k: 'boom', x, z, r, hits }` |
| fnt | Feint state (17.27), own team only: `{ ready, n, need, on }`; to the other side `{ seen: 1 }` once it sees through one |
| tap | Wiretaps (17.28). Listeners: `{ k: 'on' / 'off', sid }`, `{ k: 'line', l: { at, k: 'order' / 'build' / 'train' / 'muster', kind?, x?, z?, id?, st? } }`; the tapped team: `{ k: 'found' / 'cut', sid }` |
| stand | Last Stand (17.29): own team `{ k: 'ask', until, pct }`, `{ k: 'done' }`; everyone `{ k: 'up', team, until }` (the shield), `{ k: 'raise', team, id, gone: [ids] }` (what paid for it) |
| breach | The Vey may harm strongholds from now on (7.4): no fields |
| scent | The brood's scent (17.30): `{ k: 'st', g: [[id, x, z, carrier or null, team or null]], m: [[sid, by]] }` (without what the receiver does not know), `{ k: 'raid', at, to: [0/1, 0/1] }` 30 s before a raid, `{ k: 'come' }` |
| dark | A Blackout zone (17.21): `{ x, z, r, until }` |
| site | Construction sites (N.6c), own team only: `{ k: 'st', id, n, stall }` a site's builder count and stalled flag (1 = no builder for 3 s: "needs a builder") changed; `{ k: 'done', id }` it was finished. The site's progress and hp ride the normal `st` rows of the snapshot. `welcome.sys.construction = { on, mode, sites: [[id, n, stall]] }` |
| dash | Melee Lunge (N.2a): `a` attacker id, `f` start `[x, y, z]`, `to` landing `[x, y, z]`; to soldiers near the landing, for the streak |
| pong | Latency reply |
| refused | R0.7: the server will not take this connection: `reason` (`off` online disabled, `closed` shutting down, `full`, `busy`, `rate`) and `m` (text to show). Sent just before the socket closes (code 1013, or 1008 for `rate`, 1001 on shutdown); the client shows `m` and stays on the menu |
| sys.stamina | (N.7, inside `welcome.sys.stamina` / `snap.sys.stamina`, no new message type) welcome: `{ mods, max }` (your profession and race modifiers); snap: your meter as a whole number of points |
| stats | Your soldier's combined stats `s` (sent when they change; client system `stats`) |

**Join may also carry** `token` (a session token from `/api/login`). The server verifies it before the join is processed
and answers `{ t: 'acct', ok, name }` (`ok: false` = unknown or expired token; the player is still admitted as a guest).
The bound account stays on the server connection (`conn.account`); the Match never sees it. Guests (no token, or no
database configured) play as before.

**Server → client (server only, not the Match):**

| t | Fields | Meaning |
|---|---|---|
| acct | ok (bool), name (string or null) | Reply to a `join` or `lobby` message that carried `token` |
| lobby | k `'list'` (`matches`, `max`), `'joined'` (a match row), `'left'` (`id`, `why`: `leave`, `empty`, `ended`, `closed`), `'watching'` (a match row, `delay` s), `'wait'` (`s`: the broadcast has nothing old enough yet), `'hold'` (`s`: a person joined a match that was shown live; the stream stands still until it is that far behind), `'err'` (`code`, `m`, `field?`) | P5.2 answers to `lobby` below |

**Client → server only (never reaches a Match):**

| t | Fields | Meaning |
|---|---|---|
| lobby | op `'list'` (no fields) / `'create'` (`name?`, `settings?`) / `'join'` (`id`) / `'watch'` (`id?`, default the public match; `name?`, for the chat) / `'leave'`, `token?` | P5.2 lobby. A connection is in at most one match. `create` makes a match from validated settings, puts you in it and answers `joined`; `join` answers `joined` or `err`; after `joined` send the ordinary `join` message (name, race, team, role...). A plain `join` with no lobby op still lands in the default public match (the one-click `?online` flow; it sends no `lobby` message). `settings` keys, all optional: `budget` (`fresh` / `skirmish` / `veteran` / `unlimited`), `size` (integer 2-10, soldiers per team), `skill` (`recruit` / `veteran` / `elite`), `fields` (`3` / `5`), `pressure` (`low` / `normal` / `high`), `economy`, `construction`; defaults in `server/lobby-data.js` (skirmish, 5, veteran, 5, normal). An unknown key or value is refused (`err` with `code: 'invalid'`, `field`), never changed. A listing row is `{ id, name, main, settings, players, connected, seats, state ('waiting' / 'playing' / 'ended'), age (s), time (match s), watching (spectators) }`: no addresses, accounts or player names. `err` codes: `invalid`, `busy` (the server holds `MAX_MATCHES` already), `limit` (you already created one), `guest` (accounts required), `rate`, `unknown`, `full`, `closed`, `busyself`, `bad`, and for spectators `watched` (you have seen this game: no seat), `playing` (you have a seat: no watching), `crowded`, `nowatch`. After `watch` the server sends a spectator's stream (DESIGN §17.23): `welcome` with `you: 0` and `spectator: { delay }`, then the match's messages; `snap.flux` is `[team 0, team 1]`, `snap.me` is null, and only systems marked `observe: true` add data. A spectator's messages are ignored except `ping`. Lobby messages have their own rate limit on top of the socket's. Names are text: render with `textContent`. |

**Moderation (server only, never reaches a Match; `server/moderation.js`, numbers in `shared/moderation-data.js`):**

| t | Direction | Meaning |
|---|---|---|
| social | client → server | op `'people'`, `'friend'` (`sid`: ask a signed-in player to be your friend; both signed in), `'report'` (`sid`, `reason`, `note?`) or `'kick'` (`sid`; the match's creator removes at once, others vote). Only from somebody seated in or watching a match; its own rate limit. Muting is client-side only |
| social | server → client | k `'people'` (`you`, `host`, `match: {id, name}`, `people: [{ sid, name, team, spec, host, votes, need, voted, befriend? }]`), `'result'` (`ok`, `m`) |

A removed person gets `lobby { k: 'left', why: 'kicked', m }` and `err` `kicked` on trying to join or watch that match again (by account and address, `MODERATION.banSeconds`). Reports go to `reports.jsonl` in `FEEDBACK_DIR`. Account bans (`server/bans.js`, migration 008) are HTTP only: `/api/admin/*` (listed in `server/api.js`) answers 404 to anyone not in `STARFALL_ADMINS`; a ban ends the account's sessions and removes its connections as a kick does (`lobby.ban`). Invite links are `/?join=<match id>&team=<0|1>` (`client/src/social-logic.js`): an ordinary lobby `join` followed by a `join` naming the team.

**Reserved for planned systems** (claim here before using; see `docs/ROADMAP.md`):

| System | Client → match | Match → client |
|---|---|---|
| lanes (8.7) | — (a person's `s` report that climbs past the cliff foot is refused with `correct`) | none: both sides draw the lane network from the seed and `mapOpts.lanes`. API `match.lanes = { shape, gates(team), hub, stats: { refused } }` (absent on an open map, `settings.lanes = false`); numbers in `shared/game/lanes-data.js` |
| services (N.4) | svc `{ on }`, swap `{ unit?, primary, mender, grenades }` | svc `{ on, why? }` (screen opened / closed: `left`, `dead`, `closed`, `over`), arsenal `{ items, cur, ammo, credits }` (your arsenal was rebuilt by a swap), heal `{ s }` (0 none, 1 healing, 2 blocked by enemies or a recent hit, 3 in range, unhurt; on change only). Errors as `err` |
| locker (N.5d) | lockerput `{ uid }` (a found pack item; soldier alive within the services range of the own stronghold), lockertake `{ id }` (same range; needs a free pack slot; the item arrives as an ordinary found item with its uid, base, tier and traits), lockerres `{ id, to?, prof? }` (commander only: reserve for a soldier of the team by id or for a profession; neither field clears it), lockerrule `{ rule }` (commander only: `anyone` = anyone takes unreserved items and a reserved one only its holder, `reserved` = only reserved items, only by their holder) | lockerstate `{ items: [{ id, item, by, name, res }], rule, cap }` (own team only, on every change; `res` is null, `{ to, name }` or `{ prof }`); welcome.sys.locker (the same without `t`); refusals are `err` with `id: 'locker'`. Only items with `found: true` can be sent (Vault and loadout gear stays personal); a put into a full locker expires the oldest unreserved item (all reserved = refused); per-player rate limit. Numbers in `shared/game/locker-data.js`, rules in `systems/locker.js` (`match.locker`: list, put, take, reserve, setRule, stats), bot and AI-commander use in `bot-locker.js`. Client half `client/src/systems/locker.js` |
| inventory (P1, D.1, G.4) | pickup, drop, equip, program, utility | inv (now with `att`: uids of the owner's attuned found items, and `carry`: `{ uid: whole seconds carried }` of the other found items; re-sent when one becomes attuned), gear `{ id, worn }` (broadcast when a player's or bot's worn armor pieces change; `welcome.sys.inventory.worn` carries initial `{ [id]: worn }`), loot, lootdel, invdrop `{ items: [{ base, tier }] }` (to the victim: what its death dropped) |
| abilities (P1.4) | program, utility (part of the inventory reservation) | ability (optional `id`, `sid`, `to`, `seen`), cooldown; `boom` kind `mine`, `die.w` `'mine'` |
| modules (P1.5) | — | modules (team effects `fx`/`costs`, or a heal `zone`); deepscan `{ team, n: [[x, z, alive]], c: [[x, z, supply]] }` (Deep Scan module: every nest and crate, to the team, on change); `welcome.sys.modules.scan`; `power` gains `strikes` when split |
| combat (DESIGN 16.9) | target (the mark) | target, hit, shot |
| actions (C.2) | action `{ id, target?, at? [x, z] }`, cancel | actions `{ list: [{ id, readyAt, n? }], gcd }` (on change), cast `{ id, until }` / `{ id, until: null, why }`, act `{ a, id, v?, at? }`; errors as `err` with `id`, `code`. The old `program` / `utility` messages stay one release as aliases (no global cooldown) |
| recall (N.9) | recall `{ op: 'want', on }` (loadout entry: buys at the next spawn, or at once at the stronghold services; `on: false` there refunds), the action `item.recall` (C.2 `action` message: starts the channel, or cancels the running one) | recall `{ k: 'state', want, n }` (own state, on change); recall `{ k: 'start' \| 'end' \| 'cancel', id, at: [x, y, z], to?, dur?, why? }` (ring, column and sound, to soldiers within `COMBAT.visualRange` of `at` / `to` and the owner); the channel's own cast bar uses `cast { id: 'item.recall', until }` / `{ id, until: null, why }` (`why`: damage, stun, cast, move, cancel, gone, dead, done); a refusal is an `err` with `id: 'item.recall'`; `note` on an interruption; `correct` on arrival. Numbers in `shared/game/recall-data.js` (`RECALL.combatPairs` is the in-combat exception, to be owned by the N.8 synergy table), rules in `recall.js`, `match.recall` API in `systems/recall.js` |
| gathering (N.6a) | none: the Gather action `item.gather` uses the C.2 `action` message (listed only within `ECONOMY.gather.range` of a seam with stock, while not full; a 4 s cast broken by moving or any damage; errors as `err` with the id) and `cast` | ore `{ k: 'stock', s: [[seam index, stock]] }` (changed seam stocks, every 2 s), `{ k: 'drop', id, x, z, n }` / `{ k: 'drop', id, n }` / `{ k: 'gone', id, why }` (a killed carrier's load; why: taken, expired), `{ k: 'deliver', id, n }` and `{ k: 'lost', n }` (own soldier only); `welcome.sys.gathering = { on, cap, range, seams: [{ id, x, z, kind, side, stock }], drops }`, `snap.sys.gathering` = your carry as a whole number (absent while 0); `stats` carries the full-pack slow. Numbers in `shared/game/economy-data.js`, `match.gathering` API in `systems/gathering.js`. Bigger packs (`PACKS`): client → match `pack` `{}` (only with the stronghold services open), match → client ore `{ k: 'pack', id, level, cap, credits }`; welcome carries your `pack` and `cap` |
| soldierDepot | none: the action `item.depot` uses the C.2 `action` message (`SOLDIER_DEPOT` in `economy-data.js`; system `systems/soldier-depot.js`) | none: the site arrives as any structure; `note` to the buyer and the commander |
| report (17.31) | none | recap `{ rows: [[source, damage]] }` to the person who just died; before `end`, report `{ every, samples: [[s, flux0, flux1, hold0, hold1]], awards, players: [[pid, damage to soldiers, to buildings, healed]], razed }` to all and report `{ mine: [[source, deaths]] }` to each person. `match.report`, client `systems/report.js` |
| work | none: it watches the casts of `item.gather`, `item.build` and `item.repair` | snap.sys.work `[[soldier id, kind (work-data.js WORK: 1 mining, 2 building or repairing), x, z]...]` (middle of the seam, site or damaged structure), absent while nobody works; an enemy's row only while the receiver's team sees them. Repairing with the Mender has no channel: clients read it from `mend` with a structure in `v` |
| workers (N.6b) | hire `{ kind? }`, wcmd `{ k, ids?, seam?, x?, z?, pid? }` (commander only) | wk `{ k: 'add' / 'del' / 'hp' / 'team', ... }`; welcome.sys.workers `{ on, cap, cost, kind, n, at, w: [[num, x, z, state]...], e: [rows], hp: [[num, pct]...] }`; snap.sys.workers `{ w: own team's rows, e: enemy rows the team sees (soldiers: within 240 m) }`, rows are `[num, x, z, state]` only (`state` indexes `WORKER_STATES`: idle, goto, gather, deliver, flee, build, repair); the entity id is `h<num>`; alert to the commander when one dies. System-to-system hook `onWorkerKilled(worker, killer, team)` |
| production (17.21) | prod `{ op: 'queue' / 'cancel' / 'rally', sid, job?, i?, x?, z? }` (commander only); jobs are `train.<kind>`, `tech.<id>`, `mk2` | prod (as above); welcome.sys.production is the same record |
| warband (17.21) | wbc `{ ids: [num], k: 'advance' / 'move' / 'attack' / 'escort' / 'hold', x?, z?, id? }` (commander only) | wb, wbatk; welcome.sys.warband `{ w, e, hp }`, snap.sys.warband `{ w: own rows, e: enemy rows the team sees (soldiers: within 260 m) }`, rows `[num, kind index, x, z, yaw, state]`; absent without units |
| starfall (17.21) | none (Haulers and soldiers use the `wcmd` gather order and the Gather action) | star; welcome.sys.starfall `{ on, r: [rows + until], warn }` |
| assault (17.21) | muster `{ op: 'call' / 'go' / 'cancel', sid? }` (commander only; without a valid sid: the outpost nearest the enemy) | mst, dark; welcome.sys.assault is the mst record plus `dark` |
| lodestone (17.26) | none (the C.2 `action` message: ids `item.lodestone`, `item.lodethrow`) | lode; welcome.sys.lodestone `{ l }` |
| feint (17.27) | feint `{}` (commander only) | fnt; welcome.sys.feint is the fnt record; snap.sys.feint `[[id 'h<n>', x, z, yaw, player id whose run it is, weapon, team, seen through 0/1]...]` (the enemy's only while visible) |
| wiretap (17.28) | tap `{ op: 'lie', kind?, x, z }` (commander only, while a found tap stands); actions `item.wiretap`, `item.wirecut` | tap; welcome.sys.wiretap `{ mine: [sid], found: [sid], lines }` |
| scent (17.30) | none (the C.2 `action` message: ids `item.gland`, `item.smear`, `item.scrub`) | scent; welcome.sys.scent `{ g, m, at, to }` |
| laststand (17.29) | stand `{ id: 'guns' / 'reserves' / 'elite' }` (commander only) | stand; welcome.sys.laststand `{ gone: [[], []], shield: [until, until], ask }` |
| economy (N.6d) | none new: the Ore Depot is placed with `build` `{ type: 'depot' }` (rules.js canPlace: within `DEPOT.seamRange` of a seam, no territory needed; placement context gains `seams`), repairs and the Mender-on-a-site assist are rules only | none new: delivery at a depot is the usual `ore { k: 'deliver' }`; match options `settings.economy` / `settings.construction` come from the menu (solo) or `ECONOMY` / `CONSTRUCTION` (server config) |
| redeploy (R.1) | rdp `{ op: 'go', to: <structure id> }` (start a channel to another own spawn structure), rdp `{ op: 'cancel' }` | rdp `{ k: 'start', to, dur }` / `{ k: 'cancel', why }` / `{ k: 'cd', left }` (own channel and cooldown); rdp `{ k: 'end', id, at: [x, y, z], to: [x, y, z] }` (ring and sound, to soldiers within `COMBAT.visualRange` of either spot and the owner); a refusal is an `err`; `note` on an interruption; `correct` on arrival (`why`: damage, stun, cast, move, cancel, gone, credits, dead, over). Numbers in `shared/game/redeploy-data.js`, `match.redeploy` API in `systems/redeploy.js`, bots in `bot-redeploy.js` |
| fields (P3.1, P3.2) | — | fld `{ k: 'ann', f: [field n], in: s, dur: s, w: 'opening' \| 'field' }` (a window was announced: `in` s until it opens), fld `{ k: 'open', f: [n], left: s, w }`, fld `{ k: 'ext', f: n, left: s }` (a contested window stays open past its end, 30 s at most), fld `{ k: 'close', f: [n], o: owner }`, fld `{ k: 'flip', f: n, o: team, from: old owner (-1 none), n: soldiers who captured }`, fld `{ k: 'next', in: s, w }` (the next window's opening); the match also sends `alert` text for each (with `b: 1`: the client's fields system shows a banner for it, so `game.js` skips the toast and alarm). welcome.sys.fields `{ f: [{ n, id, nm, k ('centre' \| 'flank' \| 'home'), s (side 0 \| 1 \| null), ty (type), x, z, r, t: [tower radius, height], pads: [[x, z, r]] }], o: [owner per field], w: [window row], nx: { in, kind, announced } \| null }`; snapshot sys.fields `{ w: [[n, state (0 announced, 1 open, 2 extended), seconds left, percent, capturing team, contested 0 \| 1, n0, n1]] }` for fields that have a window (omitted when none). Owner -1 = neutral. Towers are solid colliders (`field:<n>`), not structures. System hook `onFieldFlip(field, from, to, capturers)`. P3.4: welcome.sys.fields.dom and the message dom `{ d: [dominance points per team], fx: [{ type: weight } per team] (the held fields' bonus weights, 100/100/80/60/50 % by order held), bw: [Bulwark damage reduction on each team's stronghold], mj: [majority 0 \| 1 per team], cd: [points to the next supply cache per team] }` to everyone, on a flip and on every whole dominance point; a cache is a normal `loot` crate (kind `supply`) plus an `alert`. P3.3: pad structures are ordinary structures (`sadd`/`sdel`; a pad structure stands exactly on a pad centre), `build` refusals are `err` text from `field-pads.js`. API `match.fields` (also `capture(n, team, by)` for tests and tools), `match.fieldOutposts` (systems/field-outposts.js), `match.dominance` (systems/dominance.js) and the capture rules in `systems/fields.js`; numbers in `shared/game/fields-data.js`; the client half is `client/src/systems/fields.js` |
| comms (N.10a, N.10b) | cmd `{ k, x?, z?, id?, to?, call? }` (k: attack, defend, rally, retreat, hold, follow, focus, need, clearcamp, clearnest, gather (x, z optional: the seam there; without them the record marks the nearest own seam); sender alive soldier or the commander; rate limited; checked against the team permission and the priority/lock rules), fcmd `{ op: 'appoint' \| 'revoke' \| 'perm', id?, perm? }` (commander only; perm: everyone \| field \| commander) | cmdinfo `{ k, x, z, id, by, name, role, since, until }` or `{ k: null }` (the team's active command, own team only, on change; `role` may be `ai` for the AI commander, N.10b); cmdinfo `{ ..., to }` to the receiver only for a direct command (N.10b); fcmd `{ perm, fields: [player ids] }` (own team, on change); `err` with `id: 'cmd'` / `'fcmd'` on refusal; welcome.sys.comms `{ perm, fields, active }`. Numbers in `shared/game/comms-data.js`, pure rules in `commands.js`, `match.comms` API in `systems/comms.js`. N.10b: `to` = a teammate soldier's id makes a **direct** command (its own slot per receiver, same priority/lock rules, team slot untouched; not from plain bots); a plain bot's command (or a bot's with `call: true`) is a **call** kept per sender (`match.comms.callOf`), heard by nearby bots, never in the team slot; bot and AI-commander lines go out as team `chat` with `kind`. `mark` is the focus mark row below (N.10d); a valid `focus` cmd also places the sender's mark. N.10c: a target `id` in `cmd` is typed (`p3` soldier, `s12` structure, an entity's own string id such as `a5`; or a plain number with `kind: 'player' \| 'structure' \| 'entity'`); a bare number keeps the old player, entity, structure order for old clients. The record and `cmdinfo` carry `idk` (`player` / `structure` / `entity`) so a client can follow the target. Client half: `client/src/systems/comms.js` (+ `command-ui.js` pure logic, `command-ui-data.js` numbers): tap/hold command key (`commandMenu`, backquote; K.1), `/phrases` in chat, minimap ping, world and minimap markers, `starfall:commandHeard` DOM event on `document` (detail = the record; the audio package listens), command-bar panel, chat filter by `kind` |
| squads (§17.10) | squad `{ n }` (join squad 0 or 1; soldiers only; rate limited) | squad `{ id, n }` (own team, on change); `err` with `id: 'squad'` on refusal; welcome.sys.squads `{ of: [[id, n]] }`. `shared/game/squads-data.js`, `systems/squads.js` (`match.squads`); client `systems/squads.js` and the team window |
| focus (N.10d) | mark `{ id, kind?, squad? }` (`squad: true`: for the sender's squad only; id typed like cmd ids: `p3` enemy soldier, `s12` enemy structure, an alien's string id such as `a5`; or a number with `kind`; `id: null` clears the sender's own mark; sender alive soldier or the commander, under the team command permission; rate limited; refusals as `err` with `id: 'mark'`) | mark `{ id, idk, by, name, role, since, until, sq? }` (a new mark, own team only; with `sq`, that squad only) and mark `{ id: null, by, was, why }` (a mark ended: `expired`, `dead`, `replaced`, `cap`, `cleared`); welcome.sys.focus `{ marks: [...] }`. One mark per marker, 3 per team (oldest dropped), 20 s. Numbers in `shared/game/focus-data.js`, rules in `focus.js`, `match.focus` API in `systems/focus-mark.js` (bots.js perceive calls `match.focus.prefer`). Client half `client/src/systems/focus-marks.js` (chevron, ring, minimap blip, `starfall:focusMark` DOM event, key `markFocus`) |
| vision (B.1) | scout `{ op: 'want', on }` (loadout entry: buys up to the carry at the next spawn, or at once at the stronghold services), the action `item.scout` (C.2 `action` message, optional `at` [x, z] within 3 m; a 1.2 s cast broken by damage) | scout `{ k: 'state', want, n }` (own, on change); vis `{ k: 'add', b: [row] }` / `{ k: 'del', id, why, by? }` (why: destroyed, expired, replaced, left, lost) / `{ k: 'hp', id, hp }`, row `{ id ('v<n>'), team, x, y, z, hp, max, by, until }`, to the own team always and to the enemy while it has found the beacon; welcome.sys.vision `{ on, r: { soldier, pet, beacon, structure: { [type]: m } }, pad, scout: { cost, carry, channel, placeRange, hp, life, perSoldier, perTeam }, beacons: [row], state: { want, n } }`; no snapshot data. **The fog filter** (hook `filterMessage`) trims every snapshot (`ps`, `st`, `aims`, `sys.aliens.a`, `sys.pets.p`: only what the team sees) and event (dropped, trimmed: `die` with `hid: 1` and no weapon, the enemy `team` without `order`; deferred until seen: `camp`, `nest`, `loot`, `sdel` of a known enemy structure; `sadd` / `alienadd` sent when first seen); welcome roster entries of unseen enemies `{ pos: null, alive: false, hid: 1 }`. Refusals `err` with `id: 'item.scout'`. Numbers in `vision-data.js`, rules in `vision.js`, `match.vision` in `systems/vision.js` (DESIGN 17.13); the AI half is the `ai-vision` system, `match.aiVision = { intel, goal, botState, errand, planted, stats }`, and `combat.stats.blind`. **Exploration (U.4):** `disc { loc: [key], sys?: { camps: { camps: [row] }, aliens: { nests: [row] }, fields: { f, o, w }, gathering: { seams: [row] } }, cells?: [n] }` (server to team, when a location is first in vision: keys like `camp:c0`, `nest:n1`, `field:2`, `seam:m3`, `well:4`, `outpost:o1`; `sys` has the rows the owning systems need, `cells` the new explored-grid cells); `welcome.sys.vision.disc = { loc: [key], cells: hex, cell }` (discovered set and explored cells for reconnects; null with the exploration off); welcome rows of camps, nests, fields (`f`, `o`, `w`) and seams (rows carry `i`, the index `ore stock` counts by) hold only discovered locations, remembered ones without live state (camp rows without `n a b r`, field owner -1, seam stock at its maximum); `fld { k: 'own', f, o }` tells a remembered field's holder silently once it is seen again; `camp` / `nest` / `fld` / `ore` events about undiscovered places are dropped, about remembered ones deferred until seen; `snap.sys.fields.w` rows of fields out of vision lose their progress and head counts; the enemy stronghold is not known until seen (`sadd`). Numbers: `VISION.discover` |
| pperks (C.3; Track R draft) | pperk `{ pick: 0..2 }` (take a card of the current offer), pperkReroll `{}` (spend a reroll token) | pperks `{ level, xp, next, owned, offer, queued, rerolls }` to the soldier on a level-up, pick or reroll (XP at most once a second); welcome.sys.pperks the same. Data `personal-perks-data.js`, rules `systems/personal-perks.js` (`match.pperks`), bot scoring `bot-perks.js`; hook added: `petMods(mods, owner)` (pets.js) |
| professions (N.1a) | none (the choice is `join.profession`) | none: roster `prof`; its actions use the C.2 messages (ids `prof.<profession>.<name>`); effects show through `stats`. N.8a: `welcome.sys.professions = { syn: { key, tier, name, text, trick, cost, mismatch, warn } }` is the joining soldier's own race x profession pairing (null fields when absent). The whole table is shared code: the client imports `listSynergies()` / `describeSynergy(race, prof)` from `shared/game/synergies.js` (the picker, N.8b) and the raw data from `synergies-data.js`; the rules (`applyStats`, `cooldownFor`, `actionValue`, `fx`, `petMods`, ...) are pure functions of `{ race, prof }` |
| aim (DESIGN 16.9, 17.17) | shot `{ o, d, ts }`, and `d` / `ts` on `action` (see the tables above) | welcome.sys.aim `{ bonus, rangeMult }`; shots come as `hit` (`head`), `shot` (`e`) and `proj`. Data `shared/game/aim-data.js`, rules `systems/aim.js` (`match.aim`: fire, stats, report). Hook added: `afterMove` |
| melee (N.2a) | none (Lunge and Stagger use the C.2 `action` message: ids `melee.dash`, `melee.stagger`; errors `moving`, `stunned`, `no_room`) | dash; snap.me[5] = 2 while settling; stun shows through `stats` and `note` |
| guard (M.1, M.2; off with `settings.guard: false`) | lag `{ rtt, view }` (seconds, every second: lag compensation), swing `{}` (quick swing), guard `{ on }`; a `shot` with a unit's weapon and the Lunge and Stagger actions also start swings | swing `{ a, k: 'light' \| 'lunge' \| 'heavy', w, s }` (weapon `w`; it lands after `s` seconds), guard `{ a, on }`, clash `{ a, v, r, n, s }` (`r`: hit, guard, held, break, miss, stop; `a`/`v` a soldier, creature or structure), `snap.sys.guard` `[guard up, stagger left]`, `welcome.sys.guard { on }`. Data `units-data.js` (per unit), `guard-data.js` (shared) |
| practice (practice yard, dummy mode only) | practice `{ unit?, primary?, mender?, grenades?, rank?, guard?, gap?, gear?: { eq } }` (only what changed; anything but `guard` and `gap` deploys the soldier afresh) | `welcome.sys.practice` (ring and the setup), `snap.sys.practice` `[dummy id, hp, max hp, last hit, damage in the last 10 s]`. Started with `practiceOptions()`; data `shared/game/practice-data.js`. Solo only |
| duel (M.1, Duel Yard only) | duellevel `{ n: 1..5 }` (rival's level), duelunits `{ me, foe }` (unit 1..3 each), duelextras `{ me, foe }` (`{ prof, rank }` or null each), duelgap `{ n }` (metres apart: 5, 12, 20, 40); all restart the score | duel `{ k: 'ready' \| 'fight' \| 'over', ... }` (round state, score, winner, `units: [mine, rival's]`, `extras`, `gap`, `r` ring radius, `items` my weapons), `welcome.sys.duel` (ring, levels). Started with `yardOptions()`; data `shared/game/duel-data.js`, bots `bot-duel.js` |
| training (T.1, the training match only, DESIGN §17.22) | trainskip `{}` (finish the step at hand) | train `{ i, have, need, done, x?, z? }` (step index, progress, the light to walk to), sent when it changes; welcome.sys.training is the same |
| extras (X.1 to X.5, DESIGN §17.20; off with `settings.extras: false`) | none of its own: the moves are C.2 actions `extra.<profession>.<move>` | swing `k` gains the windups `slam`, `hook`, `vial`, `vault`, `hold`, `wire`; extra `{ k, ... }`: slam, hook, back (Aegis), coat, dose, vial (Lifewright), vault, veil, blood (Ravager), banner, furl, hold, compel (Herald), crouch, pin, cry (beast), wire, unwire, trip (Tripwire: told only to those who can see it), rest (Dead Rest on or off); to one player: rank `{ n }` (a rank opened), ammo `{ r: { weapon: spare rounds } }`. `snap.sys.extras` = `[charge, rank, poison doses on me, s slowed]` when any is above 0; `welcome.sys.extras { on: 1 }`. Data `extras-data.js`, `arms-data.js` (who carries what); modules `shared/game/extras/*.js`; bots `bot-extras.js` |
| pets (N.1b) | petcmd `{ mode?, cycle?, attack?, at? }` (the summon and the Command action also work through the C.2 `action` message) | welcome.sys.pets `{ pets: [row…] }`, snap.sys.pets `{ p: [row…], m? }` with row `[num, ownerId, kindIdx, x, y, z, yaw, hp%, anim, rank]` (anim 0 idle, 1 move, 2 attack, 3 hurt; `m` = your pet's mode index, owner only; pets beyond 220 m left out for soldiers), petadd, petdel, petmode, petatk |
| loot (P1.6) | — | none (uses note); exposes `match.loot` for the AI |
| camps (N.5) | — | welcome.sys.camps `{ camps: [{ id, x, z, side, kind ('open'/'outpost'), n, a, b, r }] }` (n starting mobs, a alive, b boss alien number or 0, r respawn time or null); camp `{ id, n, a, b, r }` on every change (a mob or the boss died, the camp refilled); no snapshot data (the client works out the reflect share with `reflectFraction(a, n)`); the boss is the alien type `warden` (alienadd type 5) |
| lure (N.5c) | the action `basic.lure` (C.2 `action` message on the aim target: a camp mob or a home/flank nest pack member; range and line of sight checked by the action engine) | the engine's `act` (the tether look); lure `{ k: 'pull', v, a, s }` (v alien id, a caster id, s hold seconds: the "Lured" plate), lure `{ k: 'alert', v, a }` (a neighbour noticed), lure `{ k: 'drop', v, a?, why }` (a lured mob walks home: `dead`, `far`, `idle`), all to soldiers within `COMBAT.visualRange` of the mob; a refusal is an `err` with `id: 'basic.lure'` and the reason text (`LURE_TEXT`). Numbers in `camps-data.js` `CAMPS.lure` (and `assist`, `evade`), nest kinds in `nests.js` `NESTS.lure`; rules in `systems/lure.js` (`match.lure`), the forced target in `alien-brain.js` |
| aliens (P2) | — | snap.sys.aliens `{ a: [[idNum,x,y,z,yaw,anim]…] }`; alienadd, aliendel, alienhit, alienatk (kind melee, spit, slam or brood: a birth, no blow), alienwake `{ id }` (the Tyrant woke; welcome rows carry a trailing dormant flag, then the team of a tamed creature or null), nest; `alienadd` carries `m` (team) for a tamed one (systems/tamer.js) |
| retaliation leash (A.5) | — | none: no new message. A nest or camp creature hit from beyond its leash brings its pack after the shooter (the creatures' moves and attacks go out as usual). Numbers in `aliens-data.js` `RETALIATE` and `camps-data.js` `CAMPS.retaliate`; rules in `alien-brain.js` (`retaliate`, `retaliating`), triggered in `systems/aliens.js` hurt, the camp leash and evade skip it in `systems/camps.js` |
| perks (P2.4) | perk | perks (offer or picked), xp |
| escalation (P2.5) | — | threat, breach; welcome.sys.escalation `{ level, next, breachAt }` |
| fields (P3) | — | field |
| vault (P4.1) | bank `{ uid }` (a pack or equipped item; living soldier within `VAULT.range` m of the own finished Vault; starts a 4 s channel), withdraw `{ id }` (own items only; free pack slot needed; same channel), vcancel (cancels the channel) | vault `{ team, k: 'state', up (structure id or 0), cap, slots: { base, module, perk, total }, items: [{ id, item, by, name }] }` (own team only, on every change; the other team never gets it: `filterMessage` drops any `vault` message for another team), welcome.sys.vault (the same without `t`/`team`, plus `channel`, `range`, `cost`); the channel uses the C.2 `cast` message with `id: 'vault'` (`until`, or `until: null` and `why` when it ends or breaks: damage, move, far, stun, cast, gone, full, packFull, item, dead, cancel, done); banks and withdrawals are team `note`s; damage to the Vault is a team `alert { m, x, z }` at most every `alertEvery` s, its destruction an alert too; refusals are `err` with `id: 'vault'`. Destroyed, demolished or collapsed: every item lies around it as one loot crate (spill) and the slots empty. Numbers in `shared/game/vault-data.js`, structure `STRUCTURES.vault` (`unique`: one per team, also counting a field pad), rules in `systems/vault.js` (`match.vault`: structure, cap, slots, free, list, near, canUse, bank, withdraw, cancel, channeling, stats). In `BUILD_MENU` (11th entry, key `-`). Client half `client/src/systems/vault.js` |
| draft (P5.3) | draft `{ pick: <pool id> }` (a winner, on their turn). Online lobby matches with a database only (`settings.draft`; solo has none). The `join` may also carry `bring: [stash item uid]` (P5.3): the SERVER reads the stash, checks ownership, repeats, that no item is already in another running match and the match's gear budget (soldier gear and modules each against the full budget, at most `DRAFT.bring.maxItems`), and hands the match a validated list; a client's own `bring` never reaches the match. A refusal is a lobby `err` with `code: 'bring'` and the reason in `m` (the pre-deploy screen stays open). | draft `{ k: 'start', winner, pool: [{ id, src: 'found' \| 'brought', item }], order: [{ id, name, team, bot, role, score }], turn, left, pick }` (to everyone when the match ends; `left` = seconds to the first turn), draft `{ k: 'turn', turn: player id, left }`, draft `{ k: 'pick', id, name, pool, item, auto }`, draft `{ k: 'done', picks }`; then, from the server after the stash was written, draft `{ k: 'result', saved, why, dropped, won, abandoned, kept: [{ suid, fate, item }], lost: [{ suid, fate, item }], banked: [item], picked: [item] }` to each player (own items only; `saved: false` for guests and failed writes). welcome.sys.draft = the start data plus `phase` and `picks` while a draft runs. Errors as `err` with `id: 'draft'`. Winners draft one item each in contribution order (people first, then bots and the AI commander, whose picks are never stored); 20 s per turn, a timeout or a leaver gets the best item. Brought gear: kept when carried by its owner on the winning team, banked = kept always, lost on a loss (to the pool), dropped or taken = loot, a leaver forfeits it (`forfeit`), a used-up utility is `spent`. Match hook `tickOver(dt)` runs the draft clock after the match ended. Numbers in `shared/game/draft-data.js`, rules in `systems/draft.js` (`match.draft`: phase, done, result(), abandon(), finishNow(), state(), stats, brought(p)), persistence in `server/outcome.js`. Client half `client/src/systems/draft.js` |
| feats (P6.1) | none from the client. The match system `feats` (all matches, solo too) tracks feats per player and bot; only an online match with a database (`settings.draft`) marks them `persist` | feats `{ saved, awards: [{ family, feat \| null, win }], done: [feat id], stored: { family: n } }` from the server, once per account after the stash was written (right after the draft `result`; not sent to guests or in solo). `awards` = catalysts earned (at most 3 from feats plus 1 for winning), `stored` = how many were really added (the stash holds 99 of each family). Feats and numbers in `shared/game/feats-data.js`, rules in `systems/feats.js` (`match.feats`: `result()`, `progress(p)`, `stats`); the draft result carries `feats` for `server/outcome.js`. Client half `client/src/systems/feats.js` |

## HTTP API (accounts and stash, `server/api.js`)

JSON in and out; every response is `Cache-Control: no-store` with security headers. Auth is the `sf_session` cookie
(HttpOnly, SameSite=Strict, Secure on https) or `Authorization: Bearer <token>`. Errors are `{ error, code }`. Without
`STARFALL_DB_URL` everything except `/api/status` returns 503 `accounts_unavailable` and the game is guest-only.

| Method and path | Body | Returns |
|---|---|---|
| GET /api/status | — | `{ accounts }` |
| POST /api/register | `{ username, password }` | 201 `{ account: { id, username }, token, expiresAt }` + cookie; 400 invalid, 409 taken, 429 |
| POST /api/login | `{ username, password }` | `{ account, token, expiresAt }` + cookie; 401 with one generic message, 429 with `Retry-After` |
| POST /api/logout | — | `{ ok }`, clears the cookie, ends that session |
| GET /api/me | — | `{ account }` or 401 |
| GET /api/matches | — | `{ matches: [row...], max, online }`, the lobby listing (same rows as `lobby { k: 'list' }`); public, read-only, no accounts needed, 405 for other methods |
| GET /api/replays | — | `{ replays: [{ id, name, size, time, winner, people, ended, bytes }], on }`: finished battles the server kept, newest first; public |
| GET /api/replays/&lt;id&gt; | — | The replay, `application/gzip`; 404 when it is gone, 429 after too many downloads from one address |
| GET /api/friends | — | `{ friends: [{ username, status: 'match' \| 'online' \| 'offline', match?: { id, name, team } }], incoming: [username], outgoing: [username] }` (401 for guests). Asking also marks you online for 90 s |
| POST /api/friends | `{ op: 'add' \| 'remove', username }` | `add` asks, or accepts their request; `remove` unfriends, declines or cancels. Answers `{ message }` plus the lists; 404 unknown name, 409 full, 429 too many |
| GET /api/party | — | `{ party: { leader, you, members: [{ username, leader, status: 'match' \| 'online' \| 'away', match? }], invited, chat: [{ n, from, m }] } \| null, invites: [leader], battle: { id, name, team, who } \| null }` (401 for guests). The page asks every 2.5 s in a party, else every 10 s |
| POST /api/party | `{ op: 'invite' \| 'accept' \| 'decline' \| 'kick' (`username`) \| 'leave' \| 'say' (`m`) }` | `{ message }` plus the above; 409 refused, 429 too many, 422 unknown op. Friends only; the lobby seats a party's members on one side |
| GET /api/profile[?before=cursor] | — | Your own career (401 for guests): `{ account: { id, username, createdAt }, totals, professions: [{ prof, matches, wins }], matches: [20, newest first], next }`; `next` pages back |
| GET /api/player?name=username[&before=cursor] | — | Another player's career (signed in only; any letter case; 404 for no such name): as /api/profile but `account` has no id |
| GET /api/leaderboard?by=board[&people=others] | — | Signed in only. `by`: wins, winRate, score, kills, captures, healed. `{ by, rows: [{ rank, username, value, matches }], you, minDecided }`; sums are cached for 30 s |
| GET /api/stash | — | `{ cap: 60, catalystCap: 99, items: [{ uid, base, tier, traits }], catalysts: { family: n } }` |

The stash is read-only over HTTP: items and catalysts are written only by server code (`server/stash.js`, used by P5.3
outcomes and P6 workshop), never from client-supplied item data. Bodies over 4 KB are refused (413). Cross-origin
callers must be listed in `STARFALL_CORS_ORIGINS` and use the bearer token.

## HUD layout (Track U, DESIGN §17.15)

The HUD is laid out in named regions, not per-panel pixel offsets. `#hud-layout` (built by `client/src/hud-layout.js`) is a grid of
five containers, each with `pointer-events: none` (panels set their own):

```
top     top     top        top: clock and score, threat badge, perk bar
left    centre  right      left: target frame, then (bottom-aligned) Control Fields list, log, chat
bottom  bottom  right      centre: toasts and banners at the top, prompts at the bottom; right: kill feed, team window, minimap
                           bottom (never shared): action bar or command bar, vitals row, key hints
```

Panels stack by flow inside their region, so two cannot overlap. A column that runs out of room folds its lowest-priority panel
to its title bar, then hides it if it is optional (`planColumn` in `hud-layout-logic.js`, unit-tested; `hud-layout.js` measures and applies
`data-hl="title"` / `data-hl="hide"`; the folded look of each panel is a rule in `hud-layout.css`).

**Rule for new panels:** a panel is one element with a stable id. Add it to `PANELS` in `client/src/hud-layout-data.js` (region, order,
priority, how it gives way) and call `placePanel(el, id)` where it is created (or give it a `sel` when it is in `index.html`). Never give
a panel its own `position`, `top`, `left`, `right`, `bottom` or `transform`; the region reset overrides them. Pop-up panels
that open on demand take the centre column (prompts end). `panelRects()` returns every panel's box by id (the movable windows, U.2,
snap against it). `node tools/hud-overlap.mjs --port 6021` opens every optional window at six viewport sizes in both views and fails on any
intersecting pair or panel clipped by the viewport; run it after touching any HUD panel. The audit core (`tools/hud-audit-lib.mjs`: open every window, measure, find intersecting or clipped boxes; geometry
tested in `tests/hud-audit-lib.test.js`) also backs the `hud-layout` and `hud-layout-phone` smoke scenarios, so `npm run smoke` fails when a new panel overlaps
another or leaves the viewport. A new panel must pass the audit: if it opens on demand, add it to `forceOpen` in the lib so the guard opens it too.

### Movable windows (U.2)

Panels flagged `movable: true` in `hud-layout-data.js` are windows (`client/src/hud-windows.js`; numbers in `hud-windows-data.js`, maths in
`hud-windows-logic.js`). Dragging one calls `floatPanel(id, true)`: it moves to the `.hl-float` layer inside `#hud-layout`, positioned by
`left/right/top/bottom` offsets from the nearest viewport edges, and its region re-flows. Snapping, clamping and overlap resolution are pure
functions (rects in viewport px); the layout is saved in `localStorage` `starfall.hudlayout` as `{ v, classes: { desktop | phone-landscape |
phone-portrait: { <panel id>: { ax, ox, ay, oy, w?, h?, fold? } } } }`. A new movable panel: add `movable: true` to its `PANELS` entry and a `WINDOWS`
entry (title bar selector, size limits, fold). Never make the action bar, vitals, minimap, target frame or modal sheets movable.
`window.starfall.hudWindows` (reset, setUnlocked, handlePoint, rectOf, rects) is for tests; `node tools/hud-overlap.mjs --moved` uses it.

## Testing tools

- `npm test`: unit tests in `tests/` (`tools/run-tests.mjs`: one `node --test` process per file, longest first). Construct a `Match`,
  tick it, assert on state. Pass `systems: [...]` to test a system alone or with a probe system. For "happens within N minutes"
  tests use `runUntil` from `tests/helpers/run.js` so a passing run stops simulating once it has what it asserts.
- `npm run sim`: full AI-only match with a per-minute report of flux, structures, kills and orders. The quickest way
  to see whether a mechanic works for bots and how it changes match length.
- `node tools/hud-overlap.mjs --port 6021`: HUD overlap audit (see HUD layout above); screenshots in `smoke-out/hud/`.
- `npm run smoke`: real client in headless Chromium (solo soldier, solo commander, end screen, online), scenarios dealt over
  `--jobs` worker processes (own ports, own browser, own state dir each). Screenshots land in `smoke-out/`; look at them.
  A new scenario is one `await scenario(browser, 'name', ...)` call in `tools/smoke.mjs` (the runner finds names in the source);
  it must not rely on another scenario having run before it, and must use `stateDir`, not `out`, for scratch files.
- `node tools/move-feel.mjs`: how a soldier's feet behave when starting, stopping, strafing, turning, jumping: slide in numbers, `--out` for picture strips. Run it before and after touching movement or clips.
- `npm run gate` / `npm run check:quick`: the merge gate and the iteration check, see `docs/GATES.md`.
