# Roadmap

## Handoff (for a fresh session)

The coordinating session rewrites this note at the end of every phase, so a new session can continue from it alone.
Read it, then `CLAUDE.md`, `docs/AGENTS.md` and the plan files it names.

> **Update 2026-12-11 (latest, read this first): Phase 4 (Vault Uplink) is complete:** P4.1 vault system, P4.2 client, P4.3 AI
> (`commander-vault.js`, `bot-vault.js`; AI-only sims build a Vault per team and bank items, `npm run check` fails if they do not). P4.3
> also fixed a P4.1 bug: with construction sites on (the default) a finished Vault never became usable. Noticed, not fixed:
> `match.placementContext().structures` is a one-shot Map iterator, so `CommanderAI.place()` (one ctx, many `canPlace` calls) only
> sees the structures on its first try (later tries see no territory or collisions); worth a small package with a balance check. Next:
> Phase 5 (accounts, stash, outcomes: P5.3 uses `match.vault.list(team)`), Phase 6, R0.1, Track V.
>
> **Update 2026-12-10:** everything below is merged and pushed on `claude/roadmap-orchestrator` (1072 tests,
> `npm run check` green): vision beacons B.1-B.3, redeploy R.1 (DESIGN 17.14), N.6 complete (N6a gathering, N6b workers, N6c
> construction sites, N6d rebalance/Ore Depot/menu options), Phase 3 complete (P3.1-P3.6 fields, windows, outposts, bonuses, AI,
> client polish), persistent HP bars and the team window (N.11), and the deploy-screen package (spawn highlight on the map, weapon
> special-attack text, sticky services buttons). Usage rules back in force (50% five-hour, 80% weekly; the five-hour limit cut an
> agent off at 06:50 UTC reset). Known smoke flakes (each passes alone, rerun with `--only`): `vision-fog` (an "outside vision"
> enemy is sometimes visible; flaky on pushed HEAD too), `gathering` (cast ends before the fast-forward; about 2 in 3 alone on one
> branch), `commands`/`commands-phone`, `sprint-key`, `minimap`, `recall-beacon`, `online-reconnect`, `locker`, `profession-picker`.
> Worth a diagnosis package: `vision-fog` and `gathering` flakes. Next candidates: R0.1 movement (M.2, blocks the first public
> release), a human playtest of the new economy/fields/fog numbers, Phase 4-6 (vault, accounts, workshop), Track V visuals; refresh
> stale rows in the Track V and P2.4/P2.7 tables first. Open owner questions remain in the B.3 update below.
>
> **Update (after B.3):** vision beacons B.1, B.2 and B.3 are all merged (893 tests; `npm run check` green; full smoke only flaked
> `commands-phone`/`sprint-key` under load, both pass alone). Open vision questions for the owner: numbers (radii, beacon cost), whether
> trees and shrubs should hide beacons (needs tree placement in shared code), hide enemy tech in the `team` message, commander camera
> reveal, line-of-sight vision, small leaks (camp/nest welcome state, `alienwake`, `petdel`), fog in the solo sandbox
> (`VISION.sandbox`), scout survival (most trips fail), the fragile N.9 bot-recall check (seed 7 gets 1 recall), and the minimap
> red fighting-target ring was not confirmed visually. Item 9 (redeploy) is the next feature. Weekly usage was 78% of the 80% cap
> (resets Sat 2026-12-12 07:00 UTC): check `list_events` rate limits before starting agents.
>
> **Last updated 2026-12-08 (evening), after N.10d, R0.5, N.5d, L.1, K.1 and the commander/recall/attribute fixes merged and pushed
> (852 tests, 27+ smoke scenarios, `npm run check` and a full `npm run smoke` green at `dbc9c50`). In flight: L.2 (`wp/L.2-tickspikes`,
> tick-spike profiling and client auto-reconnect; told to commit and report; merge when it reports). Usage at last check: five-hour 73%
> (hit the stop line; window resets 04:00 UTC), weekly 66% (cap 80%); be economical: Sonnet, tight prompts, at most two agents at a
> time, Opus only for AI/bot packages. Smoke flakes (`minimap`, `sprint-key`, `recall-beacon`) appear when agents load the machine:
> rerun with `--only <name>` when it is quiet before changing code.** Start from `docs/COORDINATOR_PROMPT.md`. Integration branch:
> `claude/roadmap-orchestrator`.
>
> **Owner said (2026-12-08): movement is good for now (R0.1 closed). Do next, in this order:**
> A. **Home screen restyle** (item 5 below): one Sonnet agent, `wp/H.2-homestyle`; smoke `menu*` and `onboarding*` screenshots, phone layout.
> B. **Vision beacons** (item 8 below), as one design package first (Opus: DESIGN 17.13 plus `shared/game/vision-data.js`, `systems/vision.js`,
>    welcome/event contract, tests, no client), merge, then the client half (Sonnet: fog on minimap and top-down view, beacon item, placement,
>    enemy-visible rules) and the AI half (Opus: bots and the AI commander obey the same fog, place and hunt beacons). Do not send hidden data
>    to clients that must not see it (filter in the server, not in the client).
>
> **Next, in order:**
> 1. ~~R0.1~~ movement accepted by the owner for now (M.2ef only if the owner asks again).
> 2. **Small leftovers from this phase:** (done 2026-12-08: L.1 commander marking, AI commander marks, locker key Alt+L; K.1 command key tap/hold; commander Z/C strafe; recall beacon reset after use; attribute bars removed) a field channel for the locker (DESIGN 17.12 "optional later"), core tick spikes of 30-165 ms outside the systems
>    (profile match core and bots; p95 is 14-16 ms), no client auto-reconnect, the solo-melee smoke flake (did not reproduce),
>    perf on a mid-range laptop and a stranger-proof online run (need a human).
> 3. **Tuning after human play:** N.5c-f, race-body pass in `races.js` (Graven 225 hp vs Kestrel 135 hp skews every pair; Graven
>    Ravager +17 and Deadeye +22 above the niche band), bot disengage-to-recall, pet-focused balance measure, bot focus-mark chance
>    (0.35, 51 of 70 marks expired unkilled) and mid-fight obedience, locker traffic (bots find little gear at budget 0; capacity 12,
>    reserve timeout 240 s), Deadeye auto-focus never fired in the seed 7 sim.
> 4. Smaller: footsteps surface-aware, audio sliders on the title screen, a human listening pass on audio (never listened to), chat
>    rate tuning, field-commander bots never got the free team slot, Terran sprint (62% flight at 340 steps/min), QA and re-score
>    (last avg 1.65 vs bar 2.3).
> 5. **Home screen restyle (owner note 2026-12-08):** the neon look was replaced by the grassland look in the game, so the home/title
>    screen (menu, onboarding, loadout entry, `client/index.html` and its CSS) should be restyled to match (grass greens, earth tones,
>    the V.2c palette); check the phone layout and the smoke `menu*`/`onboarding*` screenshots.
> 6. **N.6 done** (DESIGN 17.7): N6a soldier gathering, N6b hired workers, N6c construction sites and N6d rebalance (branch `wp/N6d-rebalance`: gathered passive income 1.2/1.0 flux/s with a 560 start, Ore Depot, menu options Economy/Construction plus server `ECONOMY`/`CONSTRUCTION`, AI ore plan, escorted camp seams, repairs cost flux, Mender on sites counts as a builder, sites claim no territory; sim seeds 3/7/11 end in 25.6/26.1/26.1 min with gathering about 40-50% of income). Owner questions: make `gathered` the default online too (it is now), and numbers after human play. **Phase 3:** P3.1-P3.4 and P3.6 are done; P3.5 (proper tower models, banners, icons, cues) is done too.
> 9. ~~**Redeploy at any spawn point**~~ **R.1 done (branch `wp/R.1-redeploy`, DESIGN §17.14; `systems/redeploy.js`, `redeploy-data.js`, `bot-redeploy.js`, client `systems/redeploy.js`, Alt+E / E at a relay, message `rdp`; sim prints a `redeploy (R.1)` line, the AI commander already built relays). Original request (2026-12-08):** `Match.spawnPoints(team)` and `p.spawnAt` already let a dead soldier pick a complete
>    spawn structure (stronghold or Field Relay). Add: a living soldier who walks into a spawn structure (stronghold or relay, a short
>    channel, not in combat, like the services screen) can **redeploy**: choose any valid spawn point of their team and respawn there (the
>    stronghold from a relay, a relay from the stronghold, or between relays), keeping or re-choosing the loadout and with the normal
>    respawn timer rules decided in a short design note (cost, delay, cooldown to stop abuse). The commander's build bar already places Field
>    Relays: make sure relays are enterable and show up in the choice, and that the AI commander builds them and bots redeploy through them (every
>    mechanic works for bots). Touches `match.js` spawn hooks, `systems/services.js`, client deploy sheet; tests `tests/redeploy.test.js`, sim line,
>    smoke scenario.
> 7. ~~**Race attribute bars**~~ **done:** removed; the race picker shows health, speed, jump and regeneration bars plus the perk line.
> 8. **Vision beacons / fog of war (owner note 2026-12-08, design first, needs the owner's go-ahead on numbers):** the commander must not see the whole
>    map. Everyone (soldiers and commander) sees the terrain and the general shape of the map, but player indicators, minimap dots and
>    events (fights, structures going up, camps and nests changing, marks and commands from others) show only inside the range of one of the team's
>    own **scout beacons**. A beacon is an item a soldier places on the map (a carried consumable like the Recall Beacon); it reveals map
>    and events to the team in a radius; the enemy can destroy it, so play is about hiding it in trees, shrubs and folds of ground (small, low
>    signature, shown to the enemy only when they come near or see it). Open points: radius, hp, cost and carry limit, whether strongholds,
>    turrets and teammates give their own vision, what the commander sees with no beacon, bots and the AI commander placing and hunting beacons
>    (the AI must obey the same fog), snapshot size (send only revealed data), minimap and top-down rendering. Draft it as DESIGN 17.13, then split into a system
>    (`systems/vision.js`), client half, AI half.
>
> **As built this phase:** N.10d focus marks (Alt+Q, chevron and ring, bot weight 45, Kestrel Deadeye `tricks.followFocus`, audio cues
> `command`/`ping`; DESIGN 17.10). R0.5: `onLeave(p)` hook, lost-connection returns to the menu, `stability-*` tests, smoke
> `online-reconnect`. N.5d Team Locker (`systems/locker.js`, `locker-data.js`, `bot-locker.js`, client `systems/locker.js`; found items only,
> services range, commander reserves by soldier or profession and sets rule anyone/reserved, oldest unreserved item expires, AI
> commander reserves by role and releases after 240 s; smoke `locker`, `locker-phone`, `locker-commander`).
>
> **Open measured misses (N.5c):** a camp without Lure is still 70% solo-clear; flank nest early 45% / mid 35% (targets 10-25% /
> at least 60%): tune now or after human play?
>
> **Open owner questions:** pets follow only the fighting target (C.2 left them on the aim target)? Restore Graven
> Deadeye/Dronewright mismatch warnings with retuned numbers (only Kestrel Aegis is flagged)? Lumen Lifewright Renewal is +25%
> (spec said 15%): ok? N.6 questions in DESIGN 17.7 (classic/gathered match option, soldiers build sites or workers only, carried
> ore drops on death, flux-only economy). Release 0 decisions: licence (MIT "The Starfall contributors" chosen by an agent),
> CC0 licence files for the MakeHuman race models, host/domain/TLS (max concurrent matches is 1), trim
> `docs/reference/movement-camera-combat.md` (allowlisted mention of another game).
>
> **Owner decisions in force (recent):** Kestrel model kept, lore says long springy legs; F-keys stay; Service Blade ok for now;
> face assist never turns the camera while right mouse is held; default command permission everyone; Kestrel Deadeye is the
> auto-focus pair; command audio cues come with the audio package; Team Locker is the item-sharing model; camp kills give no
> alien XP; home nests early-game solo-able, flank nests hard early and easier mid game, centre lair a team activity; abilities use
> the aim target and fall back to the fighting target, double-click engages, a manual aim stays until cleared; no release-timing
> pressure. When smoke fails once, rerun with `--only <name>` to see which scenario before changing code. After synergy numbers
> change run `node tools/pairing-table.mjs --write`.
>
> **(Older note below, kept for reference.)**
> **State of `claude/roadmap-orchestrator`** (all merged, `npm run check` 580 tests, smoke passes, pushed):
> Phases 0, 1, 2, C; Track V.1-V.2 plus visual steps 1, 2a-2e, V.3 (green Vey), V.4 (characters), V.5 (combat VFX); Phase N except N.6: professions
> N.1a-e (data, system, picker, pets, client pets, bot role AI), melee/ranged N.2a, bot kiting N.2b, auto-attack N.3,
> stronghold services N.4, Brood camps N.5 and bot camp hunting N.5b, Lure and one-soldier camps and nests N.5c, stamina and sprint N.7; B.1, B.2 (smoke flake), B.3
> (combat pace and 1v2); M.1 (movement and animation feel). Bug fixes: Hive Tyrant dormancy sent to client (`alienwake`),
> loadout weapons locked/refused with a reason.
>
> **Owner decisions in force:** combat is slow and strategic (B.3); sprint is hold-Shift, costs stamina (N.7), no walk
> gait; Vey are green; camps are the item source; the camp boss reflects damage while its small mobs live.
>
> **Next, in order** (~~C.2 aim vs fighting target~~ **done**, branch `wp/C.2-targets`, DESIGN 16.8; owner has not re-ordered the rest; the Release 0 gate list below says what must land before the first public deploy):
> 1. **M.2 race models and movement review** (owner: movement looks very unnatural; diagnosis first, Opus, then fixes).
> 2. ~~**Hotbar per profession + free starter melee + smart default loadout + permanent combat toggle buttons/keys**~~ **done (H.1,
>    branch `wp/H.1-hotbar`; see the note under the follow-ups).**
> 3. **N.8 race x profession synergies** (DESIGN 17.8, owner decisions recorded, build N.8a/b/c), then **N.9 Recall Beacon** (DESIGN 17.9), then **N.10 communication, commands, field commanders, focus marks** (DESIGN 17.10).
> 4. Rest of the visual upgrade: UI polish (HUD, menus, mobile, **U.1 minimap redesign**), audio (synthesized WebAudio, no paid generation), QA and
>    re-score (last scored avg 1.65 at step 2c; bar 2.3; `artifacts/game-progress.md`, `artifacts/art-direction.md`,
>    skills in `.claude/skills/`).
> 5. **N.6 resource economy and workers** (DESIGN 17.7): needs a short design pass and the owner's go-ahead first; do not
>    start it unattended. It changes construction from automatic to requiring action.
> 3. Phase 3 (Control Fields) after the visuals.
>
> **Balance and bug follow-ups (small packages, from agent reports):**
> - **H.1 done (hotbar package, owner notes of 2026-12-06 below are all implemented):** hotbar layout saved per (player, profession) in
>   `starfall.hotbar.<player>.<profession>` (old per-style saves migrate; `basic.persist`/`basic.autotarget` dropped; own-profession
>   actions no longer freed before the action list arrives, which was the real reset after death); free Service Blade (`blade`,
>   cost 0, melee); `shared/game/default-loadout.js` (match spawn, HUD, bots; Aegis never the pistol; last pick remembered per
>   profession, `loadout` message `auto`); permanent HUD buttons Attack/Persist/Closest (`client/src/combat-toggles.js`; C.2 made them Combat/Chain, Q/U) with keys
>   Q, J, U. Tests: `actionbar-layout`, `default-loadout`. Still open: F1-F6 and F10 default to function keys (alternates
>   not added); the Armory/loadout screen lists the blade like any primary; the blade's numbers (1.8 s, 22-32) want a balance pass.
> - ~~**Hotbar resets (owner note 2026-12-06, UX, do soon):**~~ done, see above. after a death, when the loadout opens, the action bar seems
>   to change, so a player who ordered actions by hand has to redo it. Likely causes in `client/src/actionbar.js`:
>   the layout is saved per soldier *style* (primary weapon; `loadLayout(name, style)`), so a different weapon loads a
>   different layout, and `fillDefaults` runs again on each load and may refill emptied slots. Fix direction: one
>   layout that survives deaths and loadout changes; never move or refill actions the player placed (also keep
>   deliberately emptied slots empty); only fill slots that were never touched, and only append new actions to free
>   slots. **Owner direction: remember the layout per profession per player** (play style and weapon types are
>   consistent within a class), not per weapon: key `loadLayout`/`saveLayout` by (player name, profession) instead of
>   style, so switching weapon within a profession keeps the layout, and migrate existing per-style saves into the
>   profession they were made with. Per-weapon layouts only as an opt-in, since it brings the same annoyance. Needs a test in
>   `tests/actionbar-layout.test.js` (die, change weapon, re-open loadout: layout unchanged).
> - ~~**Free starter melee weapon and smart defaults**~~ done (owner note 2026-12-06, do with the hotbar fix; both touch the
>   loadout/deploy flow):** today the only free weapon is the Pulse Pistol (`cost: 0`, always in `makeArsenal`); Arc Blade
>   (80, needs an Armory) and Breaker are gated, so a player who wants melee cannot start with it. Add a free,
>   always-available melee weapon (e.g. a plain "Service Blade", `cost: 0`, no `req`, balanced below Arc Blade, in
>   `WEAPONS`/`melee-data.js`; bots can use it too) selectable from the first loadout. Then choose the default
>   primary smartly at match start and at every respawn: the player's last choice if still valid (tech, flux, budget);
>   otherwise by profession (Aegis, designed as a melee profession, must never default to the pistol: starter melee or
>   its best available melee weapon, pistol only as a secondary; other professions keep a ranged default); never fall
>   back to a weapon the profession is penalised for when a better free one exists. Keep the choice in the same
>   per-player, per-profession memory as the hotbar layout. Tests: `tests/default-loadout.test.js` (Aegis start and
>   respawn, tech-limited respawn, remembered choice); an AI-only sim should show melee bots starting melee.
> - ~~**Check melee vs an Aegis foe**~~ **done (N.8c):** the shared sim shows real Arc Blade damage on every Aegis (each race, Graven
>   Immovable included), about x0.65 per hit in Iron Stance, never zero (`tests/aegis-melee.test.js`). The smoke reading was an
>   artifact: `meleeHits` counted every bot's swings and the foe's pinned 5000 hp could be reset by a stats refresh. `solo-melee`
>   now counts only the soldier's own blade damage on its foe.
> - ~~**Stray red arc**~~ done (F.1, `wp/F.1-faceassist`: it was the damage-direction indicator `#dmg-dir` (hud.js `hurt`), a 260 px circle's top edge pinned to the screen centre; now a 70 degree arc on a 150 px ring centred on the soldier, `client/src/damage-dir.js`, `tests/damage-dir.test.js`). Still open: F1-F6 and F10 default to function keys (alternates
>   not added); the Armory/loadout screen lists the blade like any primary; the blade's numbers (1.8 s, 22-32) want a balance pass.
> - ~~**Hotbar resets (owner note 2026-12-06, UX, do soon):**~~ done, see above. after a death, when the loadout opens, the action bar seems
>   to change, so a player who ordered actions by hand has to redo it. Likely causes in `client/src/actionbar.js`:
>   the layout is saved per soldier *style* (primary weapon; `loadLayout(name, style)`), so a different weapon loads a
>   different layout, and `fillDefaults` runs again on each load and may refill emptied slots. Fix direction: one
>   layout that survives deaths and loadout changes; never move or refill actions the player placed (also keep
>   deliberately emptied slots empty); only fill slots that were never touched, and only append new actions to free
>   slots. **Owner direction: remember the layout per profession per player** (play style and weapon types are
>   consistent within a class), not per weapon: key `loadLayout`/`saveLayout` by (player name, profession) instead of
>   style, so switching weapon within a profession keeps the layout, and migrate existing per-style saves into the
>   profession they were made with. Per-weapon layouts only as an opt-in, since it brings the same annoyance. Needs a test in
>   `tests/actionbar-layout.test.js` (die, change weapon, re-open loadout: layout unchanged).
> - ~~**Free starter melee weapon and smart defaults**~~ done (owner note 2026-12-06, do with the hotbar fix; both touch the
>   loadout/deploy flow):** today the only free weapon is the Pulse Pistol (`cost: 0`, always in `makeArsenal`); Arc Blade
>   (80, needs an Armory) and Breaker are gated, so a player who wants melee cannot start with it. Add a free,
>   always-available melee weapon (e.g. a plain "Service Blade", `cost: 0`, no `req`, balanced below Arc Blade, in
>   `WEAPONS`/`melee-data.js`; bots can use it too) selectable from the first loadout. Then choose the default
>   primary smartly at match start and at every respawn: the player's last choice if still valid (tech, flux, budget);
>   otherwise by profession (Aegis, designed as a melee profession, must never default to the pistol: starter melee or
>   its best available melee weapon, pistol only as a secondary; other professions keep a ranged default); never fall
>   back to a weapon the profession is penalised for when a better free one exists. Keep the choice in the same
>   per-player, per-profession memory as the hotbar layout. Tests: `tests/default-loadout.test.js` (Aegis start and
>   respawn, tech-limited respawn, remembered choice); an AI-only sim should show melee bots starting melee.
> - ~~**Combat face assist**~~ done (F.1: `client/src/face-assist.js`, hooked in `controls.js`, tunables in `controls-data.js`, option in the key-bindings screen, `tests/face-assist.test.js`; also stops while the left button orbits). Original note: (owner note 2026-12-06; decision: while right mouse is held for camera look the assist must NOT turn the camera; otherwise the camera eases back toward the target about every second, so right-click is the look-around tool in combat):** in combat, automatically turn the character toward the actively
>   targeted enemy about once a second, so running is directed at an enemy that circles. Proposal: a soft assist in the
>   soldier's rig (`client/src/controls.js` / `camera-rig.js`, tunables in `controls-data.js`: `faceAssist` on/off in the
>   settings (default on), `faceAssistEvery` 1 s, `faceAssistEase` 0.25 s, only while a target is set and in combat
>   (attacking or damaged within a few seconds), only when the target is in line of sight, skipped while the player
>   steers with the mouse or holds a turn key, never past a max step per pulse, never in the commander view). The
>   turn is the client's look direction as today (the server already trusts the reported yaw), so no protocol change.
>   Needs an option so players who dislike it can switch it off, and a test of the pure turn step
>   (`tests/face-assist.test.js`). Do it after M.2 (same camera and rig files) or fold it into M.2 step 2.
> - ~~**Permanent combat toggle buttons and key bindings**~~ done (owner note 2026-12-06, hotbar package): Persistent
>   auto-attack, Auto-target closest and Auto-attack (the Q action) become three separate, always-visible HUD buttons
>   beside the action bar, not hotbar actions: they take no slot, cannot be removed or reordered away, show their on/off
>   state (and cooldown-free active glow), and work by click, touch and key. Add remappable key bindings in
>   `client/src/keybinds.js` for Persistent auto-attack and Auto-target closest (defaults chosen next to Q, no clash with
>   existing keys; Q stays the auto-attack toggle), shown in the Keys panel and the README, so they can be flipped
>   quickly mid-fight. Remove `basic.persist` and `basic.autotarget` from the action book/default layouts (migrate saved
>   layouts: drop them without disturbing other slots), keep the options in the settings panel in sync, and have the
>   buttons read and write `game.autoAttack` (`systems/auto-attack.js`) so state stays one source. Mobile: the same three
>   buttons, sized for touch. Test: layout migration keeps the player's other slots and positions; key toggles flip the
>   state; the buttons exist at every quality preset.
> - **Key defaults rule (owner, done 2026-12-06):** defaults use only letters, digits, modifiers, F-keys and standard
>   special characters; never numpad, Home/End/PageUp/PageDown, NumLock, Insert. Autorun is now Y, reset camera H; saved
>   old defaults migrate. New bindings must follow this (a test enforces it). Open: F1-F6 (self/teammates) and F10
>   (key bindings) still default to function keys; give them letter/number alternates if the owner wants no F-keys.
> - Resurrection almost never happens (respawn wait 8 s vs a 5 s cast): retune.
> - A lone melee Aegis can down a stronghold in about 40 s: cap melee damage to structures.
> - Race mix: Kestrel speed does not help in a stand-up fight, so Graven wins race duels; Arc Blade 0% vs cover in
>   1v2; pistol Lifewright and carbine Aegis 0% in 1v2 (`node tools/duel.mjs --quick --only 1v2`).
> - Aliens and pets were not slowed in B.3 (about 14% faster relative to soldiers).
> - Cooldown pass for weapon specials and perk actions after the 1.5x clock.
> - Bot camp parties often fall apart (fewer than 2 members left); bots flee reflecting bosses 170-200 times a match;
>   ranged stall seconds are high (600-900 per match); self-formed parties (human commander) are untested in sims.
> - Anti-cheat for sprint is a leaky bucket (5 m slack); stamina gear modifiers are not built (profession/race only).
> - Dormant Tyrant has no nameplate label; Beastcaller/Dronewright stat text; pet click-pick untested end to end.
> - Landing and turn-in-place still re-step the feet (M.1); camera clips into the stronghold; mobile commander Low is
>   181 calls (target 150); outposts V.2d are not yet used as bot waypoints.
> - Smoke flakes: one unidentified single-scenario failure appeared once after the N.7 merge and passed on rerun;
>   if smoke fails, rerun once and look at which scenario before changing anything.
> - Doc debts: ARCHITECTURE entries for `render-budget.js`, `actor-lod.js`, `look-data.js`, `map.outposts`.
>
> **Contracts:** `docs/contracts/` (inventory, aliens, perks-escalation, combat). Combat controls: DESIGN 16.
>
> **How to work:** worktree sub-agents branch `wp/<ID>` from `claude/roadmap-orchestrator`; check the branch really has
> their commits before merging (merge with `--no-ff`); `npm run check` and `npm run smoke -- --port <unique>` after each
> merge; push only `claude/roadmap-orchestrator`; a PR to `main` only when the owner asks. Sonnet for sub-agents, Opus
> only for AI/bot packages. Agents may hit real 429 limits: resume them with `SendMessage`. Conflicts usually occur in
> `docs/ROADMAP.md`, `client/src/systems/index.js` and `tools/sim.mjs`: keep both sides.
>
> **Usage rules (owner):** never go past 75% of the 5-hour window or 80% of the weekly window. Start no new sub-agents at
> >= 50% five-hour; at >= 75% five-hour or >= 80% weekly pause, let agents commit, and schedule a restart with
> `send_later` after the reset. Read usage with `list_events` (kinds `["rate_limit_event"]`) on your own session.
> Last known weekly usage about 55-60% on 2026-12-06 and rising about 10 points every few hours of heavy agent work.
> Keep turns short and trim command output with `tail`.


How the mechanics in `docs/DESIGN.md` get built, step by step, and how the work splits into packages that
sub-agents can take in parallel (`docs/AGENTS.md` says how to run them). Update the **Status** column in the same
PR that changes it.

Status values: `todo`, `in progress (branch)`, `review`, `done`, `blocked (why)`.

## Release 0: first public deployment (owner asked 2026-12-06; gate list)

Goal: a deliberately unstable "pre-alpha" that strangers can open, understand and finish a match in; a living project with
rolling releases. Estimate: closed testers about 1-2 weeks of sessions after the gates, open link 3-4 weeks. Gates, in order:

| Gate | Needs | Status |
|---|---|---|
| R0.1 | **M.2** race models and movement fixed (tester-visible first impression) | todo |
| R0.2 | **Hotbar package**: per-profession layout, free starter melee, smart default loadout, permanent combat toggles | done (H.1) |
| R0.3 | **U.1** minimap: own marker and facing readable | done |
| R0.4 | **Onboarding and minimal UI pass**: first-run control hints or short tutorial, settings, basic mobile check | done (`client/src/onboarding*.js`: 6 soldier / 4 commander tips once, How to play panel, version label; smoke `onboarding*`) |
| R0.5 | **QA and stability**: online disconnect/rejoin/server restart, the solo-melee smoke flake investigated, perf on a mid-range laptop | mostly done (wp/R0.5-stability, 828 tests): `onLeave(p)` system hook clears per-player state (services, comms, focus-mark, pets, professions), `server/app.js` rejoin loop guarded, client returns to the menu with "Connection lost" instead of hanging, tests `stability-*`, smoke `online-reconnect`, sim prints tick p95 (14-16 ms, 0.7% of ticks over 30 ms). Left: laptop perf (human), the solo-melee flake (did not reproduce), core tick spikes 30-165 ms outside systems (profile match core and bots), no auto-reconnect |
| R0.6 | **Legal and ops**: original-IP check of all content, repo and asset licence, privacy-light server log | done (branch `wp/R0.678-ops`: `tools/ip-check.mjs` + `tests/ip-check.test.js`, MIT `LICENSE`, `docs/ASSETS.md`, `server/log.js`, Privacy in README). Owner: confirm MIT and the MakeHuman CC0 pack notes |
| R0.7 | **Hosting and ops**: one Node host serving client and `ws`, version shown in the UI, max concurrent matches, a switch that falls back to solo, deploy script | done (`server/app.js` module + `config.js` + `limits-data.js`: caps, rate and size limits, `refused` message, `/healthz`, `DISABLE_ONLINE=1`, clean shutdown; `Dockerfile`, `Procfile`, `docs/DEPLOY.md`; `tests/server-limits.test.js`). The server runs one shared match, so max matches is 1. Owner: host, domain, TLS |
| R0.8 | **Feedback loop**: in-game "report a bug or idea" button (version, seed, recent console errors, no personal data), public issue tracker, changelog, release notes template | done (`client/src/feedback*.js`, `server/feedback.js`, `docs/FEEDBACK.md`, `.github/ISSUE_TEMPLATE/`, `CHANGELOG.md`, `docs/RELEASE_NOTES_TEMPLATE.md`; `tests/feedback.test.js`; smoke `feedback`, `feedback-phone`) |
| R0.9 | **Minimum audio**: weapon, hit and UI sounds (can ship just after the first deploy) | done (all synthesized with WebAudio: `client/src/sfx-data.js` recipes + pure voice cap / rate limiter / footstep logic, `sfx.js` engine with positional panning, per-preset voice caps and ambient bed, `systems/audio.js` footsteps, jump/land, low-hp, death/respawn, structure complete; master / effects / ambient sliders and mute in the key-bindings screen, saved in `starfall.audio`; `playCue('command' \| 'ping')` hook for N.10c; `tests/sfx-data.test.js`; smoke `audio`) |

Deliberately not gates: N.8, N.9, N.10, N.6, Phase 3, remaining visual polish and the 2.3 re-score; these follow tester
feedback. Release plan: Stage 0 private link (5-15 testers, success = a stranger finishes a match); Stage 1 public
pre-alpha with a visible version label and resets on deploy; Stage 2 weekly rolling releases with notes asking for feedback
on one or two things at a time. AI fills empty seats so thin player counts still give a match.

## How phases work

- Phases are introduced **in order**. Each phase ends with a **gate**: `npm run check` and `npm run smoke` pass,
  an AI-only `npm run sim` shows the new mechanic being used, the phase's acceptance checks hold, and the result is
  merged to `main`. The game must be playable at the end of every phase.
- Inside a phase, packages marked with the same **wave** run in parallel. A later wave starts when the packages it
  depends on are merged into the phase's integration branch.
- Each phase ships behind its system registration. If a phase has to be pulled, remove its line from
  `shared/game/systems/index.js` and `client/src/systems/index.js`.
- **Track V** (visuals) is independent of the mechanics and can run alongside any phase.
- A package's **owns** list is the set of files it may create or change freely. Anything else is a **touch**: a
  small, listed edit to a shared file. Two packages in the same wave must never own the same file.

## Phase 0: foundations (done)

| ID | Package | Status |
|---|---|---|
| P0.1 | RTS/FPS match: strongholds, structures, tech, weapons, bots, AI commander, solo + online | done |
| P0.2 | System hooks in Match and Game (`shared/game/systems`, `client/src/systems`), overtime moved to a system | done |
| P0.3 | Tooling: `npm test`, `npm run sim`, `npm run smoke`, `npm run check`; docs for agents | done |

## Phase 1: items in a match (DESIGN §3–5, §10)

Goal: soldiers and commanders equip gear that changes how they play; gear drops from kills and crates; bots use it.
No persistence yet: every match draws gear from the **Sandbox Armory** (solo) or starts empty (online, as "Fresh").

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P1.1 | 1 | **Item catalog and rolls.** Bases, tiers, traits, rolls from a seeded RNG, gear rating, `statsFor(equipment)` → stat multipliers. Pure functions, no Match. | `shared/game/items.js`, `shared/game/items-data.js`, `tests/items.test.js` | — | — | done |
| P1.2 | 1 | **Stat hook.** Add `playerStats(p)` hook; physics (speed, jump), arsenal (fire rate, reload, magazine), spawn (max hp) and damage (dealt/taken multipliers) read the combined stats. Default = no change. | `tests/stats.test.js` | `match.js`, `physics.js`, `arsenal.js`, `systems/index.js` doc | — | done |
| P1.3 | 2 | **Inventory system.** Equipment slots + 6-slot pack per player; loot crates (world items) with `pickup`/`drop`/`equip` messages; backpack crate on death holding found items; equipping only at spawn points or while dead; feeds stats through `playerStats`. | `shared/game/systems/inventory.js`, `tests/inventory.test.js` | `systems/index.js` (register) | P1.1, P1.2 | done |
| P1.4 | 2 | **Programs and utilities.** Active abilities (cloak, blink, wall, scan, turret jack, overdrive, field beacon) and utilities (stim, mine, decoy, flare, repair kit): `program`/`utility` messages, cooldowns, effects. | `shared/game/systems/abilities.js`, `tests/abilities.test.js` | `systems/index.js` | P1.1 | done |
| P1.5 | 2 | **Commander modules.** Four module slots; effects on costs, build time, turret range, income, powers. | `shared/game/systems/modules.js`, `tests/modules.test.js` | `systems/index.js`; may need `teamIncome`/cost hooks in `match.js` (coordinate with P1.2) | P1.1 | done |
| P1.4b | 3 | **Weapon mods and remaining item effects.** Burst, slug, pellets, pierce, overcharge, cluster, chain heal, sticky; headshot, self-explosive damage, steady spread, swap speed, no-sprint, repair, healer return. | `shared/game/systems/weapon-mods.js`, `tests/weapon-mods.test.js` | `match.js` (fire/heal hooks), `arsenal.js` | P1.3, P1.4 | done |
| P1.6 | 2 | **Loot sources.** Drop tables for kills, supply crates on a timer in contested areas; budgets per match setting. | `shared/game/systems/loot.js`, `shared/game/loot-data.js`, `tests/loot.test.js` | `systems/index.js` | P1.1 | done |
| P1.7 | 2 | **Client: inventory and loot.** Inventory panel (I), pickup prompt (F), crate models, program key (E), utility slot, item tooltips with traits, commander module panel. | `client/src/systems/inventory.js`, `client/src/systems/inventory.css`, `client/src/items-view.js` | `client/src/systems/index.js`; `fps.js` key binding only if no hook exists | P1.1 (catalog), message formats from P1.3/P1.4 | done |
| P1.8 | 2 | **Sandbox Armory.** Menu screen: choose budget, equip any item/tier/traits; sent in `join` as `gear`; match honours it for solo only. | `client/src/armory.js`, `client/src/armory.css` | `client/index.html` (one button + container), `main.js` (open it, add gear to join) | P1.1 | done |
| P1.9 | 3 | **Bots and AI commander use gear.** Generated gear per style and budget; bots pick up loot they pass, use programs and utilities; AI commander picks modules. | `shared/game/bot-gear.js`, `tests/bot-gear.test.js` | `bots.js`, `commander.js` | P1.3–P1.6 | done |
| P1.10 | 3 | **Balance pass.** Run sims across seeds and budgets; tune `items-data.js`/`loot-data.js` so full gear ≈ +25% strength and match length stays 20–30 min. | `*-data.js` | — | all above | done |

**Follow-ups found while building** (assign to P1.4 or a small hook package before the gate):
- Item effects still open: `swapSpeed` (weapon switching has no delay to shorten); `lootSpeed`; alien and field effects
  (P2/P3). Overcharge charges by time since the rail was ready (no hold input); sticky grenades are exact on the server but
  the client still draws them bouncing (needs a small client half); `noSprint` and spread changes are client-enforced for
  people, like all spread today.
- Found items vanish when a player leaves or switches to commander (no hook on `removePlayer`, silent kills skip `onKill`).
- Balance after P1.10 (9 sims, seeds 7/11/3 × budgets 0/8/24): matches end in 20.6–27.2 min (median ~21.5); Fresh
  rating gap at most 2.2; generated Unlimited kit ≈ +32% (mean), but lucky on-style rolls still reach +100%.
  Next balance step: flatten the tier curve in `items-data.js` (Aegis, Forward Doctrine, Iron Curtain, Salvage at
  Relic) with the matching test expectations; generated gear sits ~2 under budget (`planTiers` rounding).
- Ability gaps: scan reveals once (not for 6 s), walls are not in the nav grid, commander strikes don't damage entities.
- P1.9 (done): bots get style gear up to the budget, loot crates, use every program/utility; the AI commander seat
  holds generated modules. Sim report prints gear lines.
- Client: hp bars should use `maxHp` from structure entries; build menu could show the team's module `costs`; draw
  Lingering Surge zones and split-strike markers (`modules` message, `power.strikes`).
- `extraCharges` is already applied by the inventory system (utility charges and +1 grenade); P1.4 must not add it again.

**Acceptance:** in solo with a Veteran sandbox loadout, gear visibly changes play (e.g. Burst Converter, Blink);
loot drops and can be picked up; a dead player's backpack can be looted; bots equip and pick up gear; AI-only matches
still end within 35 minutes.

## Phase 2: aliens and perks (DESIGN §7)

Contracts: wave 1 `docs/contracts/aliens.md`; wave 2 `docs/contracts/perks-escalation.md`.

Goal: neutral alien nests, team-wide alien XP, commander perk cards, and escalation replacing overtime.

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P2.1 | 1 | **Alien simulation.** Alien entities (Skitter, Spitter, Carapace, Broodmother) with HP, attacks and a simple brain using `NavGrid`; damage to and from players and structures; aliens in `snap.sys.aliens`. | `shared/game/systems/aliens.js`, `shared/game/aliens-data.js`, `shared/game/alien-brain.js`, `tests/aliens.test.js` | `systems/index.js`; `match.trace` hit test may need an alien hook | — | done |
| P2.2 | 1 | **Nests on the map.** Mirrored nest sites in `generateMap` (home/flank/centre lair), flattened ground, regrowth timers. | `shared/game/nests.js`, `tests/nests.test.js` | `map.js` (add `nests` to the map object) | — | done |
| P2.3 | 1 | **Client: alien rendering.** Models (procedural, or Blender → glTF), animations, death effects, nest visuals, minimap markers. | `client/src/systems/aliens.js`, `client/src/aliens-view.js` | `client/src/systems/index.js` | snapshot format from P2.1 (agree first) | done |
| P2.4 | 2 | **XP and perks.** Team alien XP with catch-up, 10 levels, perk cards in 4 branches with capstones, `perk` message, 20 s auto-pick; perk effects through existing hooks. | `shared/game/systems/perks.js`, `shared/game/perks-data.js`, `tests/perks.test.js` | `systems/index.js` | P2.1 | in progress (wp/P2.4-perks) |
| P2.5 | 2 | **Escalation.** Threat levels, alien scaling, raids at threat 5, Hive Surge at 7 (sets `match.lateGame`); **remove** `systems/overtime.js` and the OT clock in `hud.js`. | `shared/game/systems/escalation.js`, `tests/escalation.test.js` | `systems/index.js`, `hud.js` (clock) | P2.1, P2.2 | done |
| P2.6 | 2 | **Hive Tyrant.** Centre-lair boss: wakes at threat 4, slam and summon attacks, guaranteed loot. | `shared/game/tyrant.js` | `aliens-data.js` | P2.1, P2.2 | done |
| P2.7 | 2 | **Client: perks and XP.** XP bar, level-up card picker for the commander, team notice of picks, threat-level display. | `client/src/systems/perks.js`, `.css` | `client/src/systems/index.js` | P2.4 message format | in progress (wp/P2.7-perks-ui) |
| P2.8 | 3 | **AI for aliens** (folded into C.5). Bots hunt nests when idle and defend against raids; AI commander scores perk cards and sends hunting parties. | — | `bots.js`, `commander.js` | P2.1–P2.5 | todo |

**Follow-ups found while building:**
- Bots ignore aliens (they target players and decoys only): P2.8 makes them hunt and defend.
- Turrets miss a Skitter hugging them at ~2 m (shots pass over a low target under a high muzzle).
- Aliens don't target walls or decoys; Spitter acid doesn't hurt other aliens; alien flow fields share the 24-entry nav
  cache with bots (eviction not measured).
- The Tyrant has its own brain (tyrant.js, via a per-type BRAINS table). `match.aliens.spawn(type, x, z, { march })` exists for P2.5 raids
  but is untested.

**Acceptance:** AI-only sims show both teams levelling and picking perks; raids hit the field leader at threat 5;
every match ends by ~30 min without overtime.

## Phase C: tab-target combat (DESIGN §16) — next, before Track V and P2.8

Contract: `docs/contracts/combat.md`.

Goal: soldiers target (Tab/click), auto-attack, and play through an action bar; hits are stat rolls. Bots, turrets and
aliens use the same rules. P2.8 (bots hunt aliens) is folded into C.5 so the AI is written once, on the new combat.

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| C.1 | 1 | **Combat core.** Server-owned targets (`target`), auto-attack loop (`attack`), hit/crit rolls (AR vs DEF, cover, movement, size), weapon combat data (interval, damage range, AR), `hit` events, turrets and aliens on rolls; remove the `fire` path. Minimal client and bot glue so the game stays playable (Tab targets nearest enemy, Q toggles attack, `shot` visuals). | `shared/game/combat.js`, `shared/game/combat-data.js`, `tests/combat.test.js` | `match.js`, `data.js`, `arsenal.js`, `stats.js`, `systems/weapon-mods.js` + `abilities.js` (adapt hooks), `bots.js` (minimal), `fps.js`/`game.js` (minimal) | — | done (wp/C.1-combat-core; mods' pierce/headshot deferred to C.2) |
| C.2 | 2 | **Action system.** Action registry, global cooldown, casts, `action` message; weapon specials; programs/utilities as actions; gear-granted actions and mods modifying specials. | `shared/game/actions.js`, `shared/game/actions-data.js`, `tests/actions.test.js` | `systems/abilities.js`, `systems/weapon-mods.js`, `items-data.js` (action fields) | C.1 | done (wp/C.2-actions; bots use actions from C.5) |
| C.3 | 2 | **Personal perks.** Per-match personal XP, four lines, passives and perk actions (through C.2's registry). | `shared/game/systems/personal-perks.js`, `shared/game/personal-perks-data.js`, `tests/personal-perks.test.js` | `systems/index.js` | C.1 (C.2 contract) | done |
| C.4 | 2 | **Client: movement, camera, targeting and action bar.** MMO controls per DESIGN §16.1 (right-button mouse-look with A/D strafe, left-button orbit, both buttons run, wheel zoom 1st↔3rd, Z/C strafe, Q auto-attack, E interact (replaces F pickup), Num Lock autorun; action slots 1–9 + R/F/V/B/G, each bindable to any action/perk/usable item, with a key-binding screen saved per player), Tab/click targeting with highlight, target frame, auto-attack toggle, action bar with cooldowns, floating combat text, combat log; remove FPS aiming. | `client/src/targeting.js`, `client/src/actionbar.js`, `client/src/combat-text.js`, CSS | `fps.js`, `game.js`, `hud.js` (remove old weapon UI) | C.1, C.2 contract | done |
| C.5 | 3 | **Bots and AI on the new combat (+ P2.8).** Target choice, actions and perk lines per style; hunt nests, defend raids; AI commander scores perk cards. Opus. | — | `bots.js`, `commander.js`, `bot-gear.js` | C.1–C.3 | done |
| C.6 | 3 | **Balance.** From C.5's sims: personal XP far too fast (everyone hits level 10; alien kills dominate); bots should buy perk lines by style (`pperks.score` style bias: medics never reach Revive); raids always hit the alien-level leader so one team does all raid defence; team 1 wins most seeds (map/commander bias?); AI commanders bank 1–3k flux late; match length sensitive to breach-style structure weights. (Also: Medic heal-range passive needs a `weaponRange` hook in combat.js; field captures should call `match.pperks.addXp`.) AR/DEF/damage so matches stay 20–30 min and gear stays ≈ +25%; time-to-kill targets. | `*-data.js` | — | all above | done (wp/C.6-balance) |

C.6 balance results (16 seeds, no gear budget): matches end in 21-36 min (median ~25), team 0 wins 9 / team 1 wins 7 (the earlier
"team 1 wins" was chance: no tick-order or map bias found, the map is point-symmetric); personal levels end around 6-8
(avg ~7); Revive, Triage and Charge Placement all fire; raids are spread (a team is raided at most twice in a row); AI
commanders spend banked flux (flux stays low late); budget 24 matches end in 21-32 min. Soldier-vs-soldier damage is scaled
by `COMBAT.pvpDamage` (0.22) and turret-vs-soldier by `COMBAT.turretPlayerDamage` (0.5): a pistol duel takes ~9 s (carbine ~5, rail ~7).
Still open: a few seeds run past 30 min (seed 1: 36 min) because strongholds get healed and shielded; one team can farm the
lair (alien-hunt level 10 on seed 5); Medic heal-range passive still needs a `weaponRange` hook; field captures should call `match.pperks.addXp`.

## After the visual upgrade: movement and animation feel (owner: visuals first)

| ID | Package | Status |
|---|---|---|
| M.1 | **Movement and animation feel.** CC0 locomotion clips (e.g. Quaternius' animation library) retargeted to the characters: idle, walk, run, strafe, backpedal, jump, land, attack; speed/direction-blended locomotion with foot-synced playback (no sliding); acceleration and deceleration curves, smoothed turning, landing weight; upper body aims at the target while legs follow movement; better interpolation of other players. Tuned against `docs/reference/movement-camera-combat.md`; verified with motion captures, not stills. Uses the threejs-gameplay-systems game-feel guide. | done: foot-locked procedural locomotion (planted-foot slide ratio 0.7-1.3 -> 0.02-0.06), direction-aware legs, camera follow lag, snapshot interpolation; `artifacts/stepM1/report.md`. Clip retargeting not done. |

## Phase N: owner notes (2026-12-05) — professions, melee/ranged, auto-attack, stronghold (DESIGN §17)

Added to the plan by the owner; not started. Order: B.1 first (it is a bug check), then N.3 and N.4 (small and
independent), then N.1/N.2 (professions and melee/ranged, which change combat), after the visual upgrade and M.1 unless
the owner moves them up. Every mechanic must also work for bots (CLAUDE.md), with an AI-only `npm run sim` exercising it.
Note: P3.3 "Outposts" (control-field outposts) is a different thing from the abandoned outposts of V.2d.

| ID | Package | Status |
|---|---|---|
| B.1 | **Loadout weapon not usable in play (owner report, maybe user error).** Reproduce: pick a weapon in the Armory/loadout, deploy, check it is equipped, shown on the action bar and fires/attacks (tech gates, weapon slot vs held weapon, brought-gear budget). Fix or document. Test in `tests/loadout-weapon.test.js`. | todo |
| N.1 | **Professions** (§17.1). `shared/game/professions-data.js` + a `professions` system: choose at join (locked for the match), role passives and actions on the C.2 action bar (tank aggro/mitigation, healer, support buffs/debuffs, damage roles, **pet professions** with a pet entity: cap, AI, commands, snapshot data), profession picker UI, bots/AI commander choose by style. Reconcile with personal perk lines (§16.5). Likely split: N.1a data + sim, N.1b pets, N.1c client picker/HUD, N.1d AI. | N.1a review (wp/N.1a-professions: 7 professions, 17 actions, stats and attack hooks, bots via `PROFESSION_AI`); N.1b review (wp/N.1b-pets: `pets` system, Ridgeback beast and Wisp drone, modes and orders, snapshot, client models; bots do not summon yet; mouse-picking pets and a pet-mode action-bar button still todo); N.1c review (wp/N.1c-picker: menu picker, HUD badge, target frame and scoreboard names, own action-book section); N.1d review (wp/N.1d-profession-ai: role AI for every profession in `bot-roles.js` / `bots-roles-data.js`, bots summon and command pets, a healer and a tank per squad and one pet bot per team, services trips, recall home on defend; sim prints per-role usage); N.1e review (wp/N.1e-client-pets: generic `targets()` targeting so pets are Tab/click/frame/ring targets, pet-mode badge on the Command action that cycles the mode on click, picker and toast wording) |
| N.2 | **Melee and ranged mix** (§17.2). Melee weapon kit and actions; ranged weapons cannot fire while moving (`COMBAT.rangedSettle`); profession advantages via the stat hook (tank better at melee); aliens and bots follow the same rules; AI uses melee vs ranged by role and kites. | N.2a review (wp/N.2a-melee-ranged): ranged settle (soldiers, bots, spitters, specials; drone exempt), Arc Blade and Breaker with swing visuals, Lunge and Stagger actions with stun, Aegis melee / Deadeye ranged bonuses, bots stand to shoot and some take melee; N.2b review (wp/N.5b-bot-camps-kiting): bots kite melee foes they can outrun (run towards partial cover, then stand to settle and shoot; `BOT_KITE`), a stall detector makes a ranged bot that moves without firing stand and shoot, hurt melee fighters draw the pistol on ranged foes they cannot close on; still open: melee for pets/aliens beyond today's, ranged-only actions |
| B.3 | **Combat pacing and 1v2 balance** (owner note 2026-12-06, DESIGN §16.7). Slower fights (1v1 with starting weapons 20-30 s), slower movement, and skill able to beat numbers in small skirmishes. `tools/duel.mjs` measures it; `tests/duel-balance.test.js`. | done (merged): intervals, reloads, settle and GCD x1.5, soldier hp x1.6, movement -12.5%, cover DEF 12, Lifewright heals cut, economy per kill +30%, new `COMBAT.outnumbered` (+10 DEF per extra attacker). Measured: pistol duel 10 s to 26 s, carbine 7 to 27; scripted player beats a naive pair 23% (pistol) / 38% (carbine) / 80% (rail Deadeye), was 3% / 0%; sims end at 26.6 / 26.3 min (seeds 7 / 11) |
| N.7 | **Stamina and sprint** (owner note 2026-12-06). Two gears: free jog (8.5 m/s) and hold-Shift sprint (13 m/s) that drains a 100-point meter (20/s; refill 12/s after 1 s; no start below 15%; auto-stop at 0); the slow walk gait is gone; the Hold/Toggle option is now the sprint key mode. `stamina-data.js` (profession and race modifiers: Aegis, Deadeye, Herald, Ravager, Kestrel, Graven), pure step `shared/game/stamina.js` shared by the match and the client prediction, system `systems/stamina.js` (honours `sp`, speed clamp via the new `moveCheck` hook, bots through `canSprint`), client half with the HUD bar. Bots and sim covered (`npm run sim` prints a stamina line). `tests/stamina.test.js`, smoke scenario `walk-key` now `sprint-key`. | done (merged) |
| N.3 | **Auto-attack modes** (§17.3). Persistent auto-attack across Tab and target death; auto-target-closest option; settings UI and action-bar toggle; intent flags in the sim so bots can use them. Tests for tab/kill continuity. | done (merged) |
| N.4 | **Stronghold services** (§17.4). Enter the stronghold to open the loadout/inventory UI safely; near-stronghold auto-heal that turns off with enemies in proximity (data in `data.js`); bots return to heal and re-equip. | done: system `services` (screen, validated swaps, auto-heal, heal indicator; data in `services-data.js`); the bot half (return to heal / re-equip via `match.services.requestSwap`) review in N.1d (wp/N.1d-profession-ai) |
| N.5 | **Brood camps** (§17.5). Small groups of Vey around one boss, a seeded map feature and the item source of the open land: **the boss reflects a high share of damage while its small mobs live, falling to zero as they die** (owner note), small mobs drop cheap (Tier 1, rarely 2) items, the camp boss has a chance at a higher tier (Tier 3, rarely 4). `camps-data.js`, `systems/camps.js`, client markers, bots hunt camps (Opus for the bot/AI part), `tests/camps.test.js`, an AI-only sim counter. Distinct from nests (existing loot) and from abandoned outposts (V.2d), which camps can be placed around. | done (merged): `camps-data.js`, `systems/camps.js`, client markers and reflect aura; 8 camps (4 mirrored pairs, half around outposts) with a Brood Warden and a ring of 4 to 8 mobs, reflect 60% x alive/start through the new `modifyEntityDamage` hook, loot by tier, respawn 7 min; N.5b and N.2b done (merged): `bot-camps.js` + `bots-camps-data.js`: AI commander camp parties (and self-formed ones under a human commander) pull mobs one at a time from a stand point, clear the ring, never hit a boss above 5% reflect, kill the boss by the camp and loot the crates; every bot skips reflecting bosses and runs from one on it, non-hunters walk round camps; sim bot camps line |
| V.2e | **Structure and prop kits** (art direction step 4). V.2e-a: faction structure kits for all 20 models, shared trim/wear shader (`structure-trim.js`), `Builder.chamfer`, presets `trimDetail`/`kitDetail`, `tests/structures-look.test.js`. V.2e-b: authored crates and well, outpost ruin look, seeded instanced flora and rocks, pond reeds, paved stronghold pad, presets `floraRadius`/`floraDensity`/`floraCommanderRadius`/`pondReeds`, `tests/props-look.test.js`. | done (merged; `artifacts/step2e-structures/`, `artifacts/step2e-props/`). Left: Aurex glass reads near-black (no IBL), static banners, trim stretches during the construction rise, mobile commander Low 161 calls (target 150), mobile meadow entropy 5.06 (target 5.4), spiky near tufts, Unbound pad dark from above, mobile structure shot not captured |
| C.2 | **Aim target vs fighting target** (owner note 2026-12-06, DESIGN §16.8; decisions: abilities use the aim and fall back to the fighting target, double-click engages, a manual aim stays until cleared). `p.engaged` and a combat intent message in the shared sim; Q = toggle/switch combat; persistent auto-attack removed, auto-target becomes the Chain setting; two permanent HUD buttons (Combat Q, Chain U), J default removed, settings migration; target marks (red ring and Engaged chip vs white brackets); face assist and N.9 use the fighting target; bots use engaged plus chain. Opus (combat and bots). Tests `tests/engage.test.js`, `tests/target-slots.test.js`; AI-only sim reports engages, switches and chains. | done (wp/C.2-targets: `combat.engage/disengage/engagedOf/inCombat`, `combat` message with `attack` as an alias, chain via `AUTO_ATTACK.priority`, `ENGAGE.hurtWindow` 5 s and `snap.me[6]`; client `target-slots.js`, Combat/Chain buttons, ring + Engaged chip + brackets, frame fight chip; bots engage with chain on; sim seed 7 26.4 min, engages 568, switches 1021, chains 125; `--expect-end` now also needs engages and chains; smoke `engage-switch`. The face assist and N.9 read `engagedOf` / `inCombat`, not built here) |
| N.5c | **Lure and one-soldier camps and nests** (owner notes 2026-12-06, DESIGN §17.11-17.12). A free early action that pulls one Vey mob at range (45 m, ~10 s cooldown) from a camp, a home nest or a flank nest (same rules; no effect on bosses, the centre lair, anything of the other team, soldiers or structures); nest call-for-help gated to pack members within 12 m of the fight (not removed); camp kills give 0 alien XP; nest kills give boosted alien XP (flank above home) and little item loot, flank nests keep better item tiers; home nests early-game solo-able, flank nests hard early (10-25% solo at threat 1-2) and >= 60% by mid game, centre lair stays a team job. Bots use Lure; the AI commander sends one bot to a camp and one to a nest. Depends on C.2 (acts on the aim target). Opus (bots). Tests `tests/camp-lure.test.js`, `tests/nest-call.test.js`; sim reports solo clear rates per nest/camp kind and phase. | done (wp/N.5c-lure, review): `systems/lure.js` (`basic.lure`, numbers in `CAMPS.lure`), camp assist and evade rules, Warden eased to 1100 hp / 4.8 m/s; gated nest calls with short pack aggro and flank toughness (`NESTS.aggro/call/scale`); `alienXp` hook (camps 0, nests `axpMul` home 1.6 / flank 2.4 / lair 1.15) and token per-kind nest loot (`systems/nest-rewards.js`); bots lure from a stand that sees the mob, fight it out, kite the Warden, solo camp parties at threat 1-2 and one-bot home nest hunts; client tether VFX, "Lured" plate line, toasts; `tools/solo-clear.mjs` and sim lure/nests lines; tests `camp-lure`, `nest-call`. Measured solo rates in DESIGN §17.11 as-built: camp with Lure (70%) and home nest (70%) meet their targets; camp without Lure (70%, target < 30%) and the flank split (early 45%, mid 35%; targets 10-25% / >= 60%) do not (N.5c-f) |
| N.5c-f | **Follow-ups from N.5c measurement.** (1) Camp without Lure clears too often (target < 30%): the bots' pre-Lure long-range pull already isolates mobs and Tier-1 ring mobs die before they arrive; decide with human play whether the ring needs more danger (data `CAMPS`), knowing it also lowers the Lure rate. (2) Flank nests: mid-game gear adds little against Vey (items mostly raise player-versus-player stats), so early (45%) is above 10-25% and mid (35%) below 60%; a gear-versus-Vey stat or a phase-aware flank scale would separate them. (3) The AI-only sim rarely forms camp parties, so camp Lures mostly show in `tools/solo-clear.mjs`. | todo |
| N.5d | **Team Locker** (DESIGN §17.12): stronghold service to send looted items to a team locker and take them in the loadout window; commander reservations and rules; bot use; messages `lockerput`/`lockertake`/`lockerstate`; cap and overflow; short design check against the inventory rules first. Tests `tests/locker.test.js`. | done (wp/N.5d-locker; see the Handoff note) |
| N.8 | **Race x profession synergies** (owner note 2026-12-06, DESIGN §17.8). `synergies-data.js` (core pairs always on, niche hidden conditional tricks, Terran small flat bonus), applied through `playerStats` and action parameters; picker marks core fits and shows every pairing's effects in numbers; bots pick race by profession; sim table of win rate per pair; `tests/synergies.test.js`; duel/sim balance pass. Split: N.8a data + rules + tests, N.8b picker/stat sheet UI (effects in numbers), N.8c bots and balance (Opus). Owner decisions recorded in §17.8 (Lumen Lifewright core, Kestrel Lifewright niche rapid healer, synergies visible in numbers); the picker warns on clear mismatches via flagged table entries; nothing open. **N.8a done** (branch `wp/N.8a-synergies`: `synergies-data.js`, `synergies.js`, `actionParam` hook, welcome `sys.professions.syn`, `tests/synergies.test.js`); **N.8b done** (branch `wp/N.8b-picker`: Pairing panel in the menu under the race with tier badge Natural fit / Specialist / Balanced, the numbers and a warning line for mismatches; the same panel behind the in-match profession badge (click it), reading `welcome.sys.professions.syn`; the action bar's cast, cooldown and range text and the Rend range greying read the pairing via `client/src/action-effective.js`; README pairing tables generated by `tools/pairing-table.mjs`; `tests/pairing-ui.test.js`; smoke `profession-picker` and `pairing-mobile`); **N.8c done** (branch `wp/N.8c-balance`: `BOT_RACE` in `bots-roles-data.js` and `pickBotRace` (60% natural fit, 25% specialist, Terran or any race the rest, seeded); `tools/pair-balance.mjs` squad mirror table and `--matches` full-match table; synergy balance pass; only Kestrel Aegis stays flagged `mismatch`; `tricks.recallInCombat` on Lumen Herald read by `recall-data.js`; bot Recall Beacon reserve 600 / use below 95% hp from 55 m; `tests/pair-balance.test.js`, `tests/aegis-melee.test.js`). | done |
| V.4 | **Character readability** (art direction step 5). Faction armour tint and accents (Aurex pale plate, gold/cyan; Unbound scrap, rust/ember), preset rim light, Low contact blobs, 0.16 s hit flash, 1 s death dissolve, Vey silhouettes (flat Skitter, squat Spitter, ember Tyrant core). Look-only; `tests/actor-look.test.js`. | done (merged; `artifacts/step4-characters/`). Left: pets pass (`systems/pets.js`), Vey rim light, a `game.js` hook for faction/hp (actor-look has its own rAF loop), Aurex dark robes stay graphite, mobile Low blob pass |
| V.5 | **Combat VFX.** Pooled GPU-driven VFX (5 instanced meshes): muzzle flash with anticipation, team-colour tracers, impact kinds, explosions with shockwave and scorch, melee arcs, heal motes, action pulses by id, Tyrant slam telegraph, structure smoke/fire below 60/30% hp, camp reflect aura; 8 `vfx*` PRESETS; `tests/vfx.test.js`. | done (merged; `artifacts/step5-vfx/`). Left: structure smoke/fire not confirmed visible at close range, only the Tyrant slam has a real wind-up (server sends `alienatk` at impact), shield `ability` messages not hooked, own third-person muzzle flash sits at the eye (`game.js`) |
| M.2 | **Race models and movement review** (owner note 2026-12-06: movement still looks very unnatural; the owner does not know the fix). Review first, then fix; runs right after V.4 merges (same files: `character.js`, `humanmodel.js`, `locomotion.js`, `anim-data.js`, `camera-rig.js`). Step 1, diagnosis (Opus, no code changes except capture tools): record unpaused motion captures (60 fps frame sequences, third person and others' view) of each race (Terran, Graven, Lumen, Kestrel) idle, jog, sprint, strafe, backpedal, turn, jump, land, melee swing, ranged settle, hit, death; measure what reads wrong (limb proportions and rig scale per race, stride length vs speed, hip/torso sway and counter-rotation, arm swing and weapon carry, head look, foot plant and ankle roll, acceleration and stop curves, jump arc and landing weight, other players' snapshot interpolation and extrapolation, camera follow) against `docs/reference/movement-camera-combat.md` and real locomotion references; write `artifacts/stepM2/diagnosis.md` ranking causes with evidence, and a fix plan with options (more procedural polish vs CC0 clips retargeted, e.g. Quaternius, vs proportion/rig changes) and cost. Step 2, fixes by the ranked plan, split by file ownership, verified with before/after motion captures and the foot-slide metric, with the owner shown the captures. Owner note (2026-12-06, in-game running): **both legs move in unison, as if the character is constantly leaping, not running**: the legs must alternate (opposite phase, half a cycle apart, one planted while the other swings); check `locomotion.js` leg phase per side, the foot-lock logic and mirrored/duplicated phase for the run gait, and that the recording's own frame rate is not hiding it (verify with a frame-by-frame capture, not by eye). Owner evidence: screen recording of the race picker's run preview (Terran, 2026-12-06), frames in `artifacts/stepM2/owner-capture-picker-run.png`: the "run" reads as walking in place with tiny steps, feet barely leave the ground, arms hang straight with almost no swing, no forward lean, no torso counter-rotation or bob, and the figure keeps turning on the turntable while "running"; the picker only animates a walk (speed 6) 2.5 s of every 8 s (`racepicker.js`), so also review that preview (show a real jog and sprint on demand, with the same locomotion code the game uses). Race-specific gaits (Graven heavy and wide, Lumen light and floaty at gravity 0.7, Kestrel long bounding stride) belong here. | in progress: M.2a-f and M.3a-d done, M.3e-f remaining (see below). **M.2d done (branch `wp/M.2d-picker`)**: picker preview has Auto/Idle/Jog/Sprint/Slow buttons at real race speeds, eased starts and stops, camera-orbit turntable only when idle, 3/4 side camera, scrolling treadmill belt; `client/src/racepicker-data.js`, `tests/racepicker-preview.test.js`. |
| M.2a | **Gait clock** (from `artifacts/stepM2/diagnosis.md`). One phase per character in `client/src/locomotion.js`: the right leg is exactly half a cycle after the left (lift-off 180 deg +- 10, step rhythm >= 0.9), per-speed duty factor (`GAIT.cycle`/`duty`: walk 0.58-0.65 with double support, run 0.33 -> 0.19 with flight), feet still pinned (M.1), no forced step that locks both legs together, standing starts and gear changes start the clock from the lagging foot, an over-stretched foot speeds the clock up for both legs. `tests/gait-phase.test.js`. Before/after sheets and numbers: `artifacts/stepM2/after/`. | done (branch `wp/M.2abc-gait`) |
| M.2b | **Stance, swing, bounce, cadence.** Stance length capped per speed (`GAIT.stance`, shortens the cycle rather than sagging the pelvis), heel rise at push-off, early heel kick and a knee drive (`liftSkew`, lift 0.33-0.38 m at jog/sprint), run pelvis bob about 6 cm (low through the stance, high in flight; walk vault 6 cm), crouch <= 4.5 % of the leg, cadence x sqrt(leg / REF_LEG) so Graven and Lumen step slower than the Terran. Cadence at jog/sprint is still 250-340 steps/min because the game's run speeds (8.5 / 13 m/s) are far above a human's; flight is 0.35-0.65. Per-race gaits remain M.2e. | done (branch `wp/M.2abc-gait`) |
| M.2c | **Arms and torso.** Arms from the gait clock, each with the opposite leg, exactly 180 deg apart: shoulder 25-45 deg forward / 20-30 back (forward swing shrinks with torso lean, `armTotalMax`, so the hands stay below the shoulders), elbow about 90 deg, chest counter-rotation 0.9 of the pelvis yaw. Capture tool reports `handAboveShoulderM`. | done (branch `wp/M.2abc-gait`) |
| M.2e | **Per-race gaits** (`RACE_GAIT` in `client/src/anim-data.js`; `locomotion.js` only gained the optional per-race `duty` offset, applied above walking speed). Graven heavy and planted (cycle x1.12, duty +0.04, bob x1.4, roll x1.8, crouch x1.3, upright), Lumen light and quick (cycle x0.93, duty -0.01, arms x1.1, soft knees), Kestrel bounding (stride, lift x1.05, lean x1.25, bob x1.2, duty -0.01), Terran the baseline. The arm pose was rewritten after looking at the sheets: it read as a boxing guard (elbow always forward and high, little back swing). Now the elbow closes in front and opens behind (`LOCO.elbowSwing` 0.6), shoulder back swing up to about 40 deg, forward swing 25-30 deg, so the hand passes the hip behind and stays below the shoulder (`handAboveShoulderM` -0.03 to -0.14). Run bob table lowered (Terran about 5.6 cm). `tests/gait-phase.test.js` loosened only for the arm back swing (cap 0.6 -> 0.8 rad, Terran/Kestrel band 15-32 -> 15-45 deg) and the flight cap (0.65 -> 0.68, Kestrel sprint). Sheets: `artifacts/stepM2/after-ef/`. | done (branch `wp/M.2ef-races`) |
| M.2f | **Models.** (1) Lumen coat: `tools/characters/fix_coat_weights.py` (numpy only, no Blender) blends the left and right leg skin weights across the centre band of the skirt, so the coat follows both legs and no longer stretches into a sheet (re-run it after rebuilding `lumen.glb`); a small slit at the front of the thigh and the light inside of the rear panel remain. (2) Built-in fallback rig: limb order is now left first (leg 0 and arm 0 at +x) like the glTF models and the solver (arms swapped with the legs so each arm still pairs with the opposite leg), `tests/rig-sides.test.js`. (3) Kestrel reverse-jointed legs: not changed, owner decision pending; options and cost in `artifacts/stepM2/kestrel-legs.md`. | done except the Kestrel decision (branch `wp/M.2ef-races`) |
| M.3a | **Remote input** (M.2 step 2, `artifacts/stepM2/diagnosis.md`). Remote bodies and bots are stamped with the server's snapshot time mapped onto the local clock (`ServerClock` in `client/src/interp.js`, one-line hook in `game.js onSnap`) instead of their arrival time; the delay in use changes at a limited rate, the base delay is 130 ms, and the in-page Match of a solo game catches up at most 2 ticks per timer callback (`planSoloTicks` in `net.js`, `INTERP` in `anim-data.js`). Speed estimate of a steady 8.5 m/s jog for other players: sd 1.7-4.5 -> 0.05-0.07 m/s (solo and online model); their hand swing and bob now match the local body (ratio 1.00). `tests/interp-clock.test.js`, numbers and sheet in `artifacts/stepM2/v3/`. | done (branch `wp/M3-motion`) |
| M.3b | **Visual velocity and transitions.** The gait is drawn for a visual velocity that follows the measured one with its own limits (`LOCO.visAccel` 150, `visDecel` 14 m/s^2): a stop from a jog or sprint takes 2-4 steps and leans back 4-8 deg (was 0-2 steps, 3 deg); a hard-braking lean target; pivot steps for turning on the spot for every race (feet keep their own yaw, new `legs[i].yaw` in the pose, the pelvis turns only while a foot swings: 90 deg = 3 steps, 180 deg = 4); long frames are run as several short steps; the solver uses the rig's real pelvis pivot and rest leg splay (`dimsFromRest`: `hipsX/hipsZ/hipFwd/abdRest`), so a pinned ankle no longer drifts when the pelvis turns: turn slide 0.66-1.12 m -> 0.07-0.09 m. Real bot streams (`tests/fixtures/bot-streams.json`, `tools/bot-stream-fixture.mjs`): running step-interval CV 0.11-0.22 (was 1.1-5.7 over whole streams including pauses). Hitch frames: step CV 0.23 -> 0.10-0.13, phase sd 50 -> 27-32 deg. `tests/locomotion-transitions.test.js`. | done (branch `wp/M3-motion`) |
| M.3c | **Arms and carry.** The weapon is placed at the right hand each frame (`Character.setWeapon` / `placeWeapon`, gun-to-hand 0 m; `game.setGun` uses it, my own third-person body is armed too) and points along the aim pitch; the right arm holds a carry pose (little swing), the free arm swings from behind the hip to in front of the chest (hand travel 0.49-0.51 m Terran/Kestrel at jog and sprint, behind the chest in the back swing, 0.7-0.8 m on the taller Graven and Lumen), keeps swinging when strafing (0.36 m) and backpedalling (0.2 m); aim pitch lifts the weapon arm and tilts head (50 %) and torso (15 %). Still reads wrong: the gun model is large (x1.5), the left hand does not support it, backpedal arms are small. `tests/locomotion-arms.test.js`. | done (branch `wp/M3-motion`) |
| M.3d | **Actions** (client visuals only). `client/src/action-anim.js` (pure curves plus an `ActionLayer` per `Character`) and `action-anim-data.js` (all numbers); `Character.swing / recoil / flinch / die / revive`, hooks in `game.js` (`drawAttack`, `drawSwing`, `onActEvent`, `hurt`, `onSnap` hp drop, `onDie`). (1) Melee: wind-up, strike and recover on the weapon arm, torso lean and chest turn (backhand every second swing), duration = weapon interval (`WEAPON_COMBAT`) x 0.25 clamped 0.3-1.0 s; styles slash (blade, arcblade), heavy (breaker), lunge (`melee.dash`) and stagger (`melee.stagger`, from the `act` message); the old `swingGun` is gone. (2) Ranged: each shot kicks a damped spring (arm, torso, weapon tip, head), per-weapon kick, stacking to a cap. (3) Flinch: amplitude from the hp drop / max hp (local: the `hurt` message with its `from`; others: snapshot hp drop plus the attacker position of the last `shot`), pushed away from the attacker, additive on arms, torso and head, legs untouched. (4) Death: falls away from the last attacker (else the killer's body, else onto the back); legs buckle, accelerating topple about the feet with a small rebound, then holds; per-race timing (`DEATH.races`, Graven slow and heavy, Lumen floaty, Kestrel quick). Gait looks untouched (A/B). Tests `tests/action-anim.test.js`; captures `node tools/motion-capture.mjs --scenarios melee,heavy,lunge,stagger,ranged,recoilheavy,hit,death,deathback,deathside`, sheets before/after in `artifacts/stepM2/v3/actions-before/` and `actions-after/`. Left: the weapon is not held with the free hand; a sword model swings through the body on the heavy blow. | done (branch `wp/M3d-actions`) |
| M.3f | **Lumen/Graven models** from the diagnosis. | todo |
| M.3e | **Gait presets: Sprinter (A) vs Runner (B).** Previews built, **owner to choose** (default stays A until then). Data only in `anim-data.js` (`GAIT_RUNNER`, `RACE_GAIT_RUNNER`; `GAIT.slip` is the controlled foot slide, `tune.land` the landing offset); physics, speeds and shared rules untouched. The race picker shows the chosen race in both looks side by side (labels Sprinter / Runner, Idle/Jog/Sprint/Stop-go/Slow, click a label to use that look); setting `starfall.gait` (`gait-look.js`), also a "Running look" select under Controls > Movement options. Browser capture numbers in `artifacts/stepM2/v3/gaits.txt`, sheets `gaits-<race>.png`; `tools/gait-metrics.mjs`, `motion-capture.mjs --gait`, `tests/gait-presets.test.js`. Terran jog: flight 52 % -> 30 %, both soles up 40 % -> 26 %, slide 0.9 % -> 5.6 %, cadence 300 -> 369 spm. Cost: 5-10 % foot slide and a higher cadence (Terran sprint 436 spm). When chosen, make the winner the default and drop the other, or keep the setting. | built, awaiting owner's choice (branch `wp/M3e-gaits`) |
| N.9 | **Recall Beacon** consumable (owner note 2026-12-06, DESIGN §17.9): 6 s channel back to the stronghold, refused in combat, cancelled by damage, expensive (about 180 flux, Nano Lab tier) in the loadout window; one race x profession exception may use it in combat (proposed Lumen Herald, via the N.8 table). `recall-data.js`, `systems/recall.js` + client half, loadout entry, bots, `tests/recall.test.js`. Best after N.8a (needs the synergy flag) and the loadout/hotbar package. | done (wp/N.9-recall: `recall-data.js` RECALL {cost 180, req nanolab, channel 6 s, combatWindow 8 s, minDistance 30 m, cancelOnMove false, refund 50%, `combatPairs ['lumen.herald']` with `pairTricks` channel 9 s / damageBelow 12}, pure `recall.js`, `systems/recall.js` (`match.recall`; bought via `recall { op: 'want' }` in the loadout extras or at the services, one charge per life, action `item.recall` on the C.2 registry, cast bar, arrival beside the stronghold); client `systems/recall.js` (loadout entry through the new generic `loadoutExtras` hook in `hud.loadoutShop`, ring + column + sounds); bots buy with 250 spare credits (`BOT_RECALL.buy`) and `thinkRecall` uses it far from home when called home, on a services trip or hurt and out of combat; sim prints a recall line and `--expect-end` needs a bot arrival; tests `tests/recall.test.js`; smoke `recall-beacon`. The Herald flag is `RECALL.combatPairs`, to move into the N.8 table when it lands) |
| N.10 | **Team communication, orders, field commanders and focus marks** (owner note 2026-12-06, DESIGN §17.10). Bots and the AI commander announce intentions in team chat and answer each other; a fixed set of commands (attack, defend, rally, retreat, hold, follow, focus, need) that humans, field commanders and AI can emit; obedience chance and priority/lock rules to avoid conflicts; the commander appoints field commanders and sets who may command (everyone / field commanders / nobody); visual focus marks that follow an enemy, and one unique race x profession pair that auto re-targets to the mark (proposed Kestrel Deadeye). Split N.10a rules + server, N.10b call-outs and bot/AI half (Opus), N.10c client, N.10d focus marks. N.10d needs N.8a. | N.10a done (data, pure rules, server system, tests; wp/N.10a-commands); N.10b done (bot and AI-commander call-outs in team chat with `kind` tags, bots answer and obey/decline commands, bot calls, direct commands, AI commander's clearcamp/clearnest and order commands, commander commands mirrored into `team.order`; wp/N.10b-botcomms); N.10c done (client UI: hold-`;` quick menu, `/phrases`, minimap ping, world and minimap markers, toast and log line, command-bar panel for field commanders and permission, chat filter, typed target ids fix; smoke `commands`, `commands-phone`, `commands-commander`; wp/N.10c-commandui); N.10d done (focus marks: server state, bot weight and marking, Kestrel Deadeye `followFocus`, chevron/ring/minimap blip, Alt+Q, audio cues `command`/`ping`; smoke `focus-mark`; wp/N.10d-focusmarks; left: commander command-bar marking, AI commander marks) |
| U.1 | **Minimap redesign** (owner note 2026-12-06: hard to see yourself and which way you face). Make the player marker large and high-contrast (own colour, outline, pulse on spawn), with a clear facing cone/arrow that tracks camera yaw; keep teammates, enemies, structures, camps and focus marks readable and distinct from it. Option to rotate the map with the player (north-up toggle), zoom levels, scale for mobile. Look-only plus HUD; bots unaffected. Test the marker maths (yaw to arrow angle) in `tests/minimap.test.js`; smoke screenshot of the map. Files: `client/src/hud.js` minimap code (and `commander.js` for the commander map), new `client/src/minimap.js` if it helps. Fold into UI polish (step 4). | done: own cyan arrow with halo, spawn pulse and a field-of-view cone that follows camera yaw, drawn above the system overlays; fixed vs turn-with-you map (**M**), 3 zoom steps (**O**), buttons on the map corners, options saved in localStorage, marker size scales for small (phone) maps, rim arrow to the base. Maths in `client/src/minimap.js` (+ `minimap-data.js`), `tests/minimap.test.js`, smoke scenarios `minimap` and `minimap-mobile`. Below 1440px wide the map sits above the action bar row so it does not touch the combat buttons. |
| V.3 | **Vey recolour: purple to green** (§17.6, `artifacts/art-direction.md`). `COL`, mound, rib, nest glow and the LOD `pip` in `client/src/aliens-view.js` and `alien` entries in the art direction palette; keep legibility on grass (darker saturated greens, pale bone, warm accents). Look-only. Best done together with the V.2e/character readability steps. | done (merged; branch `wp/V.3-green-vey`; numbers and screenshots in `artifacts/stepV3/`) |
| N.6 | **Resource economy and workers** (§17.7). Soldier resource gathering (nodes, carry, delivery, risk) as a strategic role; commander hires autonomous workers and commands them directly (gather, build, repair); **construction changes from automatic to requiring a worker or builder action** (construction sites). Large and cross-cutting: split into R.1 nodes/carrying/delivery, R.2 workers (entity, AI, orders, hire UI), R.3 construction sites and builder actions (incl. the AI commander), R.4 rebalance and bots. Design proposal written in DESIGN 17.7 (match option classic/gathered, R.1-R.4 order); The owner approved building the proposal. **N6a done** (branch `wp/N6a-nodes`, soldier gathering: seeded ore seams, the Gather action, carry, drop on death, delivery at the stronghold, bot gather jobs, `economy` match option; DESIGN 17.7 as-built note). **N6b done** (branch `wp/N6b-workers`, hired Haulers: `systems/workers.js`, `workers-data.js`, hire and orders in the commander view, auto-gather and delivery, flee reflex, killable by enemies and Vey, fog-aware, the AI commander keeps 2 gathering; DESIGN 17.7 as-built note). **N6c done** (branch `wp/N6c-sites`, construction sites: a placed structure is a site that only workers (or soldiers holding the Build action at half rate) advance, diminishing past 3 builders, repair, 50% refund on cancel, stalled sites shown, `settings.construction` `'sites'|'auto'`, pre-built opening base, the AI commander hires first and waits on builders, bots help; DESIGN 17.7 as-built note). **N6d done** (branch `wp/N6d-rebalance`, rebalance and bots: passive income in a gathered economy 1.2/s stronghold and 1.0/s extractor (`economy-data.js` INCOME; `classic` keeps 2 and 1.6) with a 560 start; the **Ore Depot / Scrap Cache** (80 flux, near a seam, no territory, max 3, key 0) as a forward drop-off for soldiers, workers and bots; Economy and Construction toggles on the title screen and `ECONOMY` / `CONSTRUCTION` server settings; at least 2 gather volunteers per team, escorted gathering at cleared camp seams, the AI commander's ore plan (worker target by flux and depots, depots beside far seams, gatherers off contested seams); Terran pairings gather in 3.2 s (N.8 table); repairs cost 0.02 flux/hp; a Mender on a site counts as a builder; unfinished sites claim no territory; sim `economy (N.6d)` and `depots (N.6d)` lines, `--expect-end` needs a depot delivery; tests `economy-balance`, `depot`; smoke `economy-depot`; DESIGN 17.7 as-built note). | done |
| N.11 | **Health bars and team window** (owner requests). A persistent thin hp bar over every visible character (soldiers of both teams and bots, pets, hired hands, Vey; my own soldier in third person), fading past a distance, low-hp tint, team colours; the aim and the fighting target get a big framed plate (name, numbers, chevron, white "Target" / red pulsing "Engaged", the minimap's colours) that replaces the old name plates; the pets', workers' and Vey 3D bars hide while it is on. A client-only team window (right edge) lists every teammate with profession and race, hp bar and numbers, down and unseen states, sort (join order / lowest hp), collapse, click a name to aim it (normal `target` validation), rows of the aim and fight lit, `Alt+H` aims the next lowest-hp teammate. Options (Display section of the key screen, `starfall.hpbars` / `starfall.teamwindow`), default on. | `client/src/hpbars*.js`, `hpbars.css`, `team-window-*.js`, `systems/team-window.*`, `tests/hpbars.test.js`, `tests/team-window.test.js` | `targeting.js` (plates replaced), `keybinds.js`, `controls.js`, `systems/{pets,workers,aliens}.js` (hide the 3D bar), `smoke.mjs` | done (branch `wp/HP-bars`; enemy hp is in the snapshot `ps` rows, only the max is guessed from race and the most seen; no protocol change; smoke `hpbars`, `hpbars-phone`, `team-window`, `team-window-phone`) |
| U.2 | **Deploy screen: spawn map, weapon specials, sticky services buttons** (owner requests). (1) Picking, hovering or focusing a "Deploy at" option marks that spawn point (stronghold or Field Relay, numbered when a name repeats) on a round map in the deploy sheet and on the minimap while you are dead: a gold pulsing ring with a label, the sheet's map pans and zooms to it (1.8x), clicking a spawn point on that map picks it, and the marker is gone after deploying (a rim arrow when the minimap is zoomed or turned away). (2) Each weapon card in the loadout (primary, mender, grenades; also the services screen) has a "Specials: ..." line, an info button (touch) and a detail panel under the extras that follows hover, focus or the pinned weapon: name, effect, numbers, cost, cooldown, cast (with how it breaks), range and what your race x profession pairing changes (cooldown, cast, range, profession attack bonuses, settle time); all text is built from the action records, the status table, `MELEE` and the pairing data, so a balance pass shows at once. (3) Stronghold services: the title, the Apply, Gear, Close and Locker buttons and the cost line are a header that stays put; only the weapon list scrolls under it (desktop and phone). Client only. Pure helpers in `client/src/special-info.js` and `client/src/deploy-map.js` (texts and numbers in `special-info-data.js`, `deploy-map-data.js`), DOM in `client/src/deploy-ui.js`, tests `tests/deploy-ui.test.js`, smoke scenarios `deploy-map`, `loadout-specials`, `services-sticky` (each with a `-phone` variant). On phones the Control Fields list is hidden while the deploy sheet is open (it covered the map). | done |

## Phase 3: Control Fields (DESIGN §8)

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P3.1 | 1 | **Fields on the map.** 3/5 mirrored field sites with tower, zone and 3 pads; types from the seed. | `shared/game/fields-map.js`, `tests/fields-map.test.js` | `map.js` | — | done (branch `wp/P3a-fields`; also touched `match.js` (the `fields` setting), `systems/camps.js` (camps keep clear of fields), `bots.js` (one goal hook) and `tests/actions.test.js` (open ground without fields); DESIGN §8 as-built note) |
| P3.2 | 2 | **Capture windows.** Window schedule, announcements, capture progress by soldiers in zone, contesting, extension, flips; overrun until the field's nest is cleared (uses P2 if present, else skip). | `shared/game/systems/fields.js`, `shared/game/fields-data.js`, `tests/fields.test.js` | `systems/index.js` | P3.1 | done (branch `wp/P3a-fields`; opening window announced from 1:30, every field neutral and claimable at 3:00 because nests are not on fields yet; minimal bot answer in `bot-fields.js` + `FIELD_AI`; client half `client/src/systems/fields.js` with window list, capture bar, tower beams, zone rings and minimap markers, smoke scenario `fields`; the AI commander's planning is P3.6) |
| P3.3 | 2 | **Outposts.** Pads accept a subset of structures for the holder; field relay spawn; outpost collapse on flip. Needs `canPlace` and `spawnPoints` hooks. | `tests/outposts.test.js` | `rules.js`, `match.js` (hooks) | P3.1 | done (branch `wp/P3b-outposts`: `field-pads.js` (the pad rule, `ctx.pads` in `canPlace`, snap, one structure per pad, one relay per field), `systems/field-outposts.js` (spawn-point hook, collapse on flip with credits to the capturers, Forward relay in 5 s), reduce hook `spawnPoints`, the AI commander's `buildOutpost`, client pads and ghost snap, smoke scenario `outposts`; test file is `tests/field-outposts.test.js` because `outposts.test.js` is V.2d's; DESIGN §8 as-built note) |
| P3.4 | 3 | **Bonuses.** Field-type bonuses with diminishing returns, majority perk card, Bulwark on strongholds (and stronghold HP rebalance), dominance and supply caches, bounties. | `shared/game/systems/dominance.js` | `data.js` (stronghold hp, bulwark), `systems/index.js` | P3.2 (+ P1.6 caches, P2.4 perk card if present) | done (branch `wp/P3b-outposts`: `systems/dominance.js` and `fields-data.js` BONUSES/BULWARK/DOMINANCE; Flux, Forward, Salvage (+ cache at capture), Hive, Uplink at weights 100/100/80/60/50 %, majority perk card, Bulwark (30%, halved by a majority, stripped by all; stronghold hp x0.75 kept in the data module, not `data.js`; sim seeds 7 / 11 end at 21.4 / 24.4 min), dominance points and supply caches, flip bounty, `dom` message and HUD lines; not built: Hive nest regrow (no nests on fields), contribution score (absent)) |
| P3.5 | 2 | **Client: fields.** Tower models with owner beams, zone rings, capture bar and window timer HUD, minimap markers, announcements. | `client/src/systems/fields.js`, `.css`, `client/src/fields-view.js` | `client/src/systems/index.js` | P3.2 message format | done (branch `wp/P3d-fieldsview`: `client/src/fields-view.js` + `fields-view-data.js`, banners, type icons, `field.*` cues, commander list moved; DESIGN §8 as-built P3.5, `tests/fields-view.test.js`, smoke `fields`, `fields-phone`, `fields-commander`) |
| P3.6 | 3 | **AI for fields.** AI commander plans around windows (waves at opening windows, defends held fields); bots hold zones spread out. | `shared/game/commander-fields.js`, `tests/fields-ai.test.js` | `bots.js`, `commander.js` | P3.2–P3.4 | done (branch `wp/P3c-fieldai`: field scores by type, majority / all / bounty / keeping a majority, distance and remembered enemies; the next window's field predicted from public data; a committed wave stages short of the field and attacks in as it opens, with marks, strikes on seen clumps and surges on its holders; a field guard for held fields under attack; pad spending capped (6 live, 4 builds per hold, 60 s after a loss, none under attack; numbers in `fields-data.js` FIELD_PLAN and OUTPOSTS.ai); `commander.js` only got small hooks, `bots.js` nothing; `FIELD_AI.maxDist` 340 to 400; sim `field AI` line; DESIGN §8 as-built note) |

**Acceptance:** windows open on schedule and both AI teams contest them; holding all fields strips Bulwark; match
length stays 20–30 min.

## Phase 4: Vault Uplink (DESIGN §6)

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P4.1 | 1 | **Vault.** New structure (both factions' names), team-shared capacity, `bank`/`withdraw` with a 4 s channel, spill on destruction, alerts. | `shared/game/systems/vault.js`, `tests/vault.test.js` | `data.js` (structure entry), `systems/index.js` | P1.3 | done (wp/P4.1-vault). As built: `vault-data.js`, `systems/vault.js` (`match.vault`), `STRUCTURES.vault` (Vault Uplink / Stash Drop, 250 flux, 24 s, 1200 hp, `max 1` + `unique`, so a pad vault counts toward the one per team; added to `OUTPOSTS.types`; NOT in `BUILD_MENU`, P4.2 adds it with the model/key). Capacity `ceil(soldiers x 0.6)` + module `vaultSlots` + perk `vaultSlots` (Deep Pockets no longer a stub); module `uplinkCost` added to the build cost. `bank {uid}` / `withdraw {id}` / `vcancel`, 4 s channel with the C.2 `cast` id `vault`; pack or equipped items, withdraw own only; damage, move, stun, cast, leaving range or death breaks it. Destroy/demolish/pad collapse spills one crate per item (seeded). Team `alert` on damage (every 10 s), `note` on bank/withdraw; vault messages are own-team only plus a `filterMessage` guard. `rules.js` got the `unique` check; `client/src/structures.js` falls back to the depot model for an unknown type. Left: client (P4.2), AI (P4.3: no bot or AI commander builds or banks yet, so `npm run sim` does not exercise it), outcome use of `match.vault.list(team)` (P5.3); a leaver's banked items stay with `by` = their player id |
| P4.2 | 1 | **Client: vault.** Building model, banking UI and progress, contents list. | `client/src/systems/vault.js`, `.css` | `structures.js` (model), `client/src/systems/index.js` | P4.1 format | done (wp/P4.2-vault-client). As built: `systems/vault.js` + `vault.css`, pure logic in `client/src/vault-view-logic.js`, texts and the build key in `vault-view-data.js`, `tests/vault-view.test.js`. Models for both factions in `structures.js` (strongbox + uplink dish / welded box under a tarp). `vault` is now the 11th `BUILD_MENU` entry (no digit: key `-`, `BUILD_EXTRA_KEYS`). Soldier prompt and sheet (bank own pack/equipped items, withdraw own items, capacity, 4 s channel bar in the sheet and the action bar's cast bar, Cancel / Esc = `vcancel`); E (interact) opens it unless a crate, services, seam, build or redeploy prompt owns E there, so a new `vault` binding (Alt+V) always works. Commander gets a `Vault (n/cap)` button in the module panel (read-only contents). Hooks: `game.js` forwards `cast` to `vaultUi.onCast`; `keybinds.js` got the `vault` command. Smoke: `vault`, `vault-phone`, `vault-commander` |
| P4.3 | 2 | **AI for vault.** AI commander builds it; bots bank their best found items when nearby. | `shared/game/commander-vault.js`, `shared/game/bot-vault.js`, `tests/vault-ai.test.js` | `bots.js`, `commander.js` | P4.1 | done (wp/P4.3-vault-ai). As built: AI_VAULT / BOT_VAULT in `vault-data.js`. The AI commander places one Vault after build step 10 and 150 s, saving up for it up to 45 s (one-line `vaultSaving` hook in `buildSomething`), at the first valid spot of a fixed sweep beside the stronghold (22-38 m, out of the line of attack, no enemy its team sees near; own placement context because `match.placementContext` hands out a one-shot iterator), else on a held field's free pad; rebuilt 60 s after a loss; `ai.stats.vault` { placed, pads, lost, built }. Bots within 60 m of their finished Vault, calm (no fight to start, not attacked, not hurt for 6 s, no enemy seen near), not on a trip/build/loot/party/command/ore run, walk up and use the real `match.vault.bank` / `withdraw` 4 s channel: most valuable spare find first (pack items it would not equip; from 12 min or the late game also equipped finds rating 3+), at most `ceil(cap / team soldiers)` each; withdraw own items that improve its gear before 12 min. Never while the Vault took damage in 12 s or an enemy is seen within 30 m of it (an open channel is cancelled). Hooks: `bots.js` (think call, goal, stand still while channelling, walk right up), `commander.js` (think cadence + saving hook), `bot-redeploy.js` (no redeploy during a vault job). Fix: `systems/vault.js` treated a Vault finished as an N.6c construction site (flag `site` stays set) as unfinished, so with sites on no Vault was ever usable. Sim: per-minute and final `vault (P4.3)` line, and `--expect-end` fails when no Vault is built or no bot banks; seeds 7/3/11/5: both teams build (3.4-12.3 min), 4-6 items banked per match, no withdraws seen (bots rarely carry a banked item that beats their gear). Left: withdraws are rare in AI matches; the AI never demolishes or defends the Vault specially; vault crates after a spill are picked by the normal loot AI only |

## Phase 5: accounts, stash and match outcomes (DESIGN §2, §5, §9, §13)

Server-side only for rewards; solo never persists.

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P5.1 | 1 | **Accounts and storage.** Storage interface (`server/storage/`: Turso/libSQL in production, local SQLite via `node:sqlite` in dev and tests, versioned migrations), accounts (scrypt passwords, hashed session tokens, rate limits), stash and catalyst tables, HTTP JSON API (`/api/register`, `/api/login`, `/api/logout`, `/api/me`, `/api/stash` read-only), session token on WebSocket `join`. See `docs/DEPLOY.md`. | `server/config.js`, `server/account-data.js`, `server/storage/`, `server/auth.js`, `server/ratelimit.js`, `server/stash.js`, `server/api.js`, `tests/storage.test.js`, `tests/accounts.test.js`, `tests/accounts-app.test.js` | `server/app.js` (mount API, token on join), `server/config.js` (db settings) | — | done (on `wp/P5.1-accounts`; unmerged) |
| P5.2 | 1 | **Multiple matches and settings.** Server holds many Matches with settings (budget, size, skill, fields, pressure); lobby list; join by id; empty-match cleanup; reconnect grace. | `server/lobby.js`, `server/lobby-data.js`, `tests/lobby.test.js` | `server/app.js`, `server/config.js`, `server/limits-data.js` | — | done (`wp/P5.2-lobby`; unmerged): many Matches per process, settings validated and wired, `lobby` protocol and `GET /api/matches`, caps, seats, GC, fair tick scheduler; `MAX_MATCHES` now 4. Reconnect grace = a created match stays 60 s empty |
| P5.3 | 2 | **Outcomes.** Match gets brought gear on join (budget-checked by the server); `onEnd` result → draft (`draft` messages, contribution order, timer) → write kept/lost/banked/picked items. Leaving = loss. | `shared/game/systems/draft.js`, `server/outcome.js`, `tests/draft.test.js` | `server/lobby.js` | P5.1, P5.2, P1.3, P4.1 | todo |
| P5.4 | 2 | **Client: account and lobby.** Login/register, match browser with settings, create match, pre-deploy stash screen with the budget, draft screen. | `client/src/account.js`, `client/src/lobby.js`, `client/src/predeploy.js`, `client/src/systems/draft.js`, CSS | `client/index.html`, `main.js` | P5.1, P5.2 API | partly done (`wp/P5.4-client`, unmerged): account panel (sign in / register / sign out, session token on `join` and `lobby`, "guests only" without a database), match browser (`/api/matches` polled every 3 s, join by id, create form with the validated settings, `lobby` `err` texts), read-only pre-deploy screen (budget and `/api/stash`); data in `client/src/lobby-data.js`, `lobby.css`; tests `tests/lobby-client.test.js`; smoke `lobby-guest`, `account` (+ `-phone`). The draft screen and brought-gear choice wait for P5.3 (`client/src/systems/draft.js`) |

## Phase 6: workshop (DESIGN §11)

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P6.1 | 1 | **Feats and catalysts.** Track feats in a match system; award catalysts (online only, cap per match) through `onEnd`. | `shared/game/systems/feats.js`, `shared/game/feats-data.js`, `tests/feats.test.js` | `server/outcome.js` | P5.3 | todo |
| P6.2 | 1 | **Workshop API.** Merge, fuse, reroll, salvage as server transactions. | `server/workshop.js`, `shared/game/workshop.js` (pure rules), `tests/workshop.test.js` | `server/api.js` | P5.1 | todo |
| P6.3 | 2 | **Client: workshop.** Stash grid, merge/fuse/reroll/salvage screens with previews. | `client/src/workshop.js`, CSS | `main.js`, `index.html` | P6.2 | todo |

## Track U: HUD layout and movable windows (owner request 2026-12-11; planned, not started; DESIGN §17.15)

Why: the HUD grew one panel at a time and every panel picked its own corner with fixed pixel offsets. Overlaps keep appearing (Control Fields list vs target frame, vs chat, vs combat log; log vs hotbar), and each fix moved the problem. Do this as one package, after the current phase, not as more one-off CSS patches.

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| U.1 | 1 | **Layout audit and anchor regions.** Measure every HUD element at 5 viewport sizes (1920x1080, 1280x720, 1000x700, 800x600, phone landscape and portrait) with a script that fails on any overlap; replace per-panel pixel offsets with named regions (see DESIGN §17.15). | `client/src/hud-layout.js`, `client/src/hud-layout.css`, `tools/hud-overlap.mjs`, `tests/hud-layout.test.js` | each system's CSS (positions only) | none | todo |
| U.2 | 2 | **Movable windows.** Drag by the title bar, optional resize, snap to region edges, clamp to the viewport, per-window collapse; positions saved per profile (`starfall.hudlayout`, per viewport class); "Reset layout" in Controls and a long-press/gear unlock on phones. | `client/src/hud-windows.js`, CSS | `team-window.js`, `fields.js`, `combat-text.js` (log), chat, minimap | U.1 | todo |
| U.3 | 2 | **Smoke guard.** A smoke scenario opens every optional window at once (log, team, fields, chat, services) and asserts no overlaps and none clipped by the viewport, desktop and phone; part of `npm run smoke`. | `tools/smoke.mjs` | | U.1 | todo |

## Track V: visual quality (independent)

Renderer and art upgrades that don't change rules. Can run beside any phase; touches only client files. Measure frame
time on a low-end device (a Chromebook) before and after each step, and keep a quality setting so weak GPUs stay
playable.

| ID | Package | Owns / touches | Status |
|---|---|---|---|
| V.1 | **Quality settings and frame budget.** Low/Medium/High presets (pixel ratio, shadows, draw distance, effects); FPS counter (F3); auto-detect. | `client/src/quality.js`; `main.js`, `world.js` | done |
| V.2 | **Post-processing.** Bloom for emissives, SMAA/FXAA, colour grading LUT, vignette; tied to quality presets. | `client/src/post.js`; `game.js` render call | done |
| V.3 | **Lighting.** Image-based lighting (CC0 HDRI from Poly Haven), cascaded shadow maps, better fog/atmosphere. | `client/src/sky.js`, `client/src/lighting.js` | todo |
| V.4 | **Terrain materials.** Splatted PBR textures (CC0 from ambientCG / Poly Haven) per biome with triplanar mapping on slopes; detail normals. | `client/src/world.js`, `client/src/terrain-material.js`, `client/public/textures/` | todo |
| V.5 | **Structure and weapon art.** Blender-authored glTF models (or textured upgrades of the kit) for buildings, guns and crates. | `client/public/models/`, `structures.js`, `viewmodel.js`, `tools/` | todo |
| V.6 | **Effects.** GPU particles for muzzle flashes, impacts, explosions, dust; decals. | `client/src/effects.js`, `client/src/particles.js` | todo |
| V.7 | **WebGPU renderer.** three.js `WebGPURenderer` with automatic WebGL 2 fallback, once V.2–V.4 are in (ports materials and post to TSL nodes). | renderer setup in `main.js`, material modules | todo |
