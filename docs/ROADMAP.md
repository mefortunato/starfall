# Roadmap

## Handoff (for a fresh session)

Keep this note short (under about 40 lines): it is read at the start of every session and by every agent. Replace it, don't
append to it; move anything superseded to `docs/ROADMAP-archive.md`. Read a single section with `npm run doc -- <section>`.

**State (2026-12-29, main `567fc8e`, PR #58):** v0.2 is deployed: each merge to `main` runs `npm run check`, builds the image and
deploys it (`.github/workflows/deploy.yml`). Phases 0-6, C and N and Tracks A, G, L, Q and R are built; most finished rows are in the archive.
Since then: melee units and profession extras (Track M), the war room (W), training and landing page (T), spectators and replays (S),
gambits (X), new art and movement (V). `CHANGELOG.md` says what players got.
**How work runs now:** the owner organizes it as threads in one Claude project, one branch and PR per thread. `docs/NEXT-SESSION.md`
and `docs/AGENTS.md` describe the older single-coordinator setup.
**In flight:** new models for all the commander's units (PR #59).

**Needs people (built, not yet judged):** movement (V.19), melee units and profession extras (M.2, X.1), swing assist and race
balance one on one (X.6, X.7), war room balance (W.6), training with beginners (T.3), gambit tuning (Track X), lane widths (L.1),
perk picker and card numbers (R.4), running look (M.3e), frame rate on real GPUs and a Chromebook (V.8, V.16, V.18).
**Not built:** Blitz's instant relay (§7.3).
The Window Intel and Deep Scan modules and the contribution score's captures, field defence, alien kills, healing and repair
are built (2026-12-29); they need a playtest.
**Owner items:** the playtests above. The live server is connected to Turso (owner, 2026-12-29).
**Ask before starting:** anything that changes balance, or a new mechanic.

**Owner decisions in force:** one way to fight, you aim everything and tab only marks (2026-12-23, DESIGN §16.9); first person, with
a third-person wheel zoom (2026-12-28); guns for the Deadeye only; own soldier and weapon models; combat slow and strategic; sprint
is hold-Shift with stamina; Vey are green; camps are the item source; Team Locker shares items; F-keys stay; key defaults use
letters, digits, modifiers, F-keys only; bots draft with people in contribution order; desktop-first (2026-12-14, DESIGN §2).
Older decisions and follow-ups: `docs/ROADMAP-archive.md`.

**Open follow-ups (small, noted 2026-12-14 to 23, not re-measured):** resurrection almost never happens; Graven wins one-on-one bot duels
and Kestrel trails; bot camp parties fall apart.

How the mechanics in `docs/DESIGN.md` get built, step by step, and how the work splits into packages that
sub-agents can take in parallel (`docs/AGENTS.md` says how to run them). Update the **Status** column in the same
PR that changes it.

Status values: `todo`, `in progress (branch)`, `review`, `done`, `blocked (why)`.


Finished phases (0, 1, 3, 4, 5, 6, C, Track U, movement feel) and the old handoff notes are in `docs/ROADMAP-archive.md`.

## Cosmetics earned by feats (owner request 2026-12-29; DESIGN §11.4)

| ID | Package | Status |
|---|---|---|
| K.1 | Lifetime feat counts, 16 cosmetics (emblems, markings, finishes) on every family and body, Gear > Cosmetics, migration 007 | review (claude/project-thread-kky7vx); unlock thresholds are first guesses, tune after play |

## Release 0: first public deployment (owner asked 2026-12-06; gate list)

Goal: a deliberately unstable "pre-alpha" that strangers can open, understand and finish a match in; a living project with
rolling releases. Estimate: closed testers about 1-2 weeks of sessions after the gates, open link 3-4 weeks. Gates, in order:

| Gate | Needs | Status |
|---|---|---|
| R0.1 | **Characters and movement** (tester-visible first impression). Movement accepted by the owner (2026-12-08). Race models: the owner chose the Quaternius base characters (2026-12-12), so this gate now means **Q.2** (rig and animation port, Quaternius as the default) and **Q.4** (four races, two factions) done; Q.3 gear sockets and Q.5 tier visuals can follow the first deploy | done: the Quaternius bodies were since replaced by our own soldier models (V.9); movement was redone in V.19, which awaits the owner's playtest |
| R0.10 | **Production database**: the owner creates the Turso database and sets `STARFALL_DB_URL` / `STARFALL_DB_TOKEN` (`docs/DEPLOY.md`); without it the server is guest-only (no stash, draft, catalysts, workshop, presets) | done: the live server is connected to Turso (owner, 2026-12-29) |
| R0.11 | **Aim mode sanity pass** (Track A): one human playtest of aim vs tab with the +10% bonus; if aim mode is not ready, deploy with the match option defaulting to `'tab'` instead of `'choice'` (one data change, `SETTING_DEFAULTS.combat`) | no longer applies: tab-target combat was removed (X.6, DESIGN §16.9). The human playtest that is left is the swing assist and aim feel |
| R0.12 | **Release smoke on a quiet machine**: `npm run gate` passes with no flakes on the release commit; the known load flakes (`fields`, `vision-fog`, `gathering`, `services-sticky`, `online-reconnect`) pass alone | ongoing |
| R0.2 | **Hotbar package**: per-profession layout, free starter melee, smart default loadout, permanent combat toggles | done (H.1); action icons (`client/src/action-icons-data.js`: a drawn glyph for every action, weapon and Combat, programs/utilities reuse the G.2 item art; letters only as a fallback) and slot names shown while the action book is open; `tests/action-icons.test.js`, smoke `actionbar-icons` |
| R0.3 | **U.1** minimap: own marker and facing readable | done |
| R0.4 | **Onboarding and minimal UI pass**: first-run control hints or short tutorial, settings, basic mobile check | done (`client/src/onboarding*.js`: 6 soldier / 4 commander tips once, How to play panel, version label; smoke `onboarding*`) |
| R0.5 | **QA and stability**: online disconnect/rejoin/server restart, the solo-melee smoke flake investigated, perf on a mid-range laptop | mostly done (wp/R0.5-stability, 828 tests): `onLeave(p)` system hook clears per-player state (services, comms, focus-mark, pets, professions), `server/app.js` rejoin loop guarded, client returns to the menu with "Connection lost" instead of hanging, tests `stability-*`, smoke `online-reconnect`, sim prints tick p95 (14-16 ms, 0.7% of ticks over 30 ms); `nav.js` indexed binary heap + `cacheMax` 96 cut 5-min sim tick p95 from 11.0 to 8.4 ms (0 ticks > 30 ms vs 1). Left: laptop perf (human), the solo-melee flake (did not reproduce), no auto-reconnect |
| R0.6 | **Legal and ops**: original-IP check of all content, repo and asset licence, privacy-light server log | done (branch `wp/R0.678-ops`: `tools/ip-check.mjs` + `tests/ip-check.test.js`, MIT `LICENSE`, `docs/ASSETS.md`, `server/log.js`, Privacy in README). Owner: confirm MIT and the MakeHuman CC0 pack notes |
| R0.7 | **Hosting and ops**: one Node host serving client and `ws`, version shown in the UI, max concurrent matches, a switch that falls back to solo, deploy script | done (`server/app.js` module + `config.js` + `limits-data.js`: caps, rate and size limits, `refused` message, `/healthz`, `DISABLE_ONLINE=1`, clean shutdown; `Dockerfile`, `Procfile`, `docs/DEPLOY.md`; `tests/server-limits.test.js`). WebSocket compression on by default (`WS_COMPRESSION`, `limits-data.js` `wsCompression`): about 87% less snapshot traffic per player, `tests/ws-compression.test.js`, DEPLOY.md "Bandwidth and compression". The server runs one shared match, so max matches is 1. Hosting recipe: `deploy/compose.yaml` (game + Caddy for TLS), `deploy/update.sh`, Google Cloud e2-micro (`deploy/gcp/startup-script.sh`, DEPLOY.md "Google Cloud (e2-micro)"). CI and continuous deployment: `.github/workflows/ci.yml` (`npm run check` on PRs), `deploy.yml` (check, arm64 image to ghcr.io, SSH deploy through a forced-command key, `deploy/setup-deploy-user.sh`). Images are multi-arch (arm64 + amd64). Not built: draining matches before a restart. The server is set up: the deploy job succeeds on every merge to `main` (seen 2026-12-29, `/healthz` ok, version 0.2.15)  |
| R0.8 | **Feedback loop**: in-game "report a bug or idea" button (version, seed, recent console errors, no personal data), public issue tracker, changelog, release notes template | done (`client/src/feedback*.js`, `server/feedback.js`, `docs/FEEDBACK.md`, `.github/ISSUE_TEMPLATE/`, `CHANGELOG.md`, `docs/RELEASE_NOTES_TEMPLATE.md`; `tests/feedback.test.js`; smoke `feedback`, `feedback-phone`) |
| R0.9 | **Minimum audio**: weapon, hit and UI sounds (can ship just after the first deploy) | done (all synthesized with WebAudio: `client/src/sfx-data.js` recipes + pure voice cap / rate limiter / footstep logic, `sfx.js` engine with positional panning, per-preset voice caps and ambient bed, `systems/audio.js` footsteps, jump/land, low-hp, death/respawn, structure complete; master / effects / ambient sliders and mute in the key-bindings screen, saved in `starfall.audio`; `playCue('command' \| 'ping')` hook for N.10c; `tests/sfx-data.test.js`; smoke `audio`) |
| R0.14 | **Moderation and friend joining** (owner request 2026-12-29): mute, report, kick (creator or vote), invite links | done (`server/moderation.js`, `client/src/systems/social.js`, `client/src/invite.js`; `tests/moderation.test.js`; smoke `invite-moderate`). Left: no account-wide ban or report review screen (the owner reads `reports.jsonl`); no friends list or parties |
| R0.13 | **U.3 No-scroll windows** (owner request 2026-12-19): the menu, the deploy sheet, stronghold services and the gear window fit a desktop screen without scrolling, using tabs where needed | done: shared `client/src/ui-tabs.js` (stacked panes keep a constant size); menu tabs Character / Profession / Match & options; deploy and services loadout tabs Primary weapon / Extras with the deploy map beside them; gear window tabs Weapons & abilities / Commander modules with the pack always shown; services panel no longer rebuilds on every credit tick. Smoke `no-scroll`, `services-sticky`. Phones may still scroll (desktop-first) |
| R0.15 | **Orchestral soundtrack** (owner request 2026-12-29): a base score that grows with the Vey threat, and battle music while fighting the other team, the Vey or a brood camp | `client/src/music-data.js`, `client/src/systems/music.js`, `client/public/music/`, `tools/music/make-loops.py` | done: six looped tracks the owner made with Gemini; Music slider in the key-bindings screen; `tests/music.test.js`. Needs a listening playtest (track matching, loop seams, how soon battle music starts and stops) |

Deliberately not gates: phone and touch play (desktop-first, owner decision 2026-12-14; touch-only devices get a notice), N.8, N.9, N.10, N.6, Phase 3, Phase 6 workshop polish, Q.3/Q.5, aim mode on touch screens, remaining visual polish and the 2.3 re-score; these follow tester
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

## Phase 2: aliens and perks (DESIGN §7)

Contracts: wave 1 `docs/contracts/aliens.md`; wave 2 `docs/contracts/perks-escalation.md`.

Goal: neutral alien nests, team-wide alien XP, commander perk cards, and escalation replacing overtime.

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| P2.4 | 2 | **XP and perks.** Team alien XP with catch-up, 10 levels, perk cards in 4 branches with capstones, `perk` message, 20 s auto-pick; perk effects through existing hooks. | `shared/game/systems/perks.js`, `shared/game/perks-data.js`, `tests/perks.test.js` | `systems/index.js` | P2.1 | done (`systems/perks.js`, `tests/perks.test.js`); Tamer and Requisition capstones built (`systems/tamer.js`, `systems/requisition.js`); Blitz's instant relay is still a stub |
| P2.7 | 2 | **Client: perks and XP.** XP bar, level-up card picker for the commander, team notice of picks, threat-level display. | `client/src/systems/perks.js`, `.css` | `client/src/systems/index.js` | P2.4 message format | done (`client/src/systems/perks.js`) |
| P2.8 | 3 | **AI for aliens** (folded into C.5). Bots hunt nests when idle and defend against raids; AI commander scores perk cards and sends hunting parties. | — | `bots.js`, `commander.js` | P2.1–P2.5 | done (folded into C.5): bots hunt nests and turn on raids, the AI commander picks perk cards |

**Follow-ups found while building:**
- Turrets miss a Skitter hugging them at ~2 m (shots pass over a low target under a high muzzle).
- Aliens don't target walls or decoys; Spitter acid doesn't hurt other aliens; alien flow fields share the 24-entry nav
  cache with bots (eviction not measured).
- The Tyrant has its own brain (tyrant.js, via a per-type BRAINS table). `match.aliens.spawn(type, x, z, { march })` exists for P2.5 raids
  but is untested.

**Acceptance:** AI-only sims show both teams levelling and picking perks; raids hit the field leader at threat 5;
every match ends by ~30 min without overtime.

## Phase N: owner notes (2026-12-05) — professions, melee/ranged, auto-attack, stronghold (DESIGN §17)

Added to the plan by the owner; built except the rows marked otherwise. Every mechanic must also work for bots (CLAUDE.md), with an AI-only `npm run sim` exercising it.
Note: P3.3 "Outposts" (control-field outposts) is a different thing from the abandoned outposts of V.2d.

| ID | Package | Status |
|---|---|---|
| B.1 | **Loadout weapon not usable in play (owner report, maybe user error).** Reproduce: pick a weapon in the Armory/loadout, deploy, check it is equipped, shown on the action bar and fires/attacks (tech gates, weapon slot vs held weapon, brought-gear budget). Fix or document. Test in `tests/loadout-weapon.test.js`. | done (`fix/B1-loadout-weapon`: verified tech gates, gear budget, equip & firing; added unaffordable primary fallback warning in `hud.js`/`loadout-logic.js`, unavailable/deny handling for uncarried `weapon.*` slots in `actionbar.js`/`actionbar-logic.js`, Sandbox Armory note in `armory.js`, and `tests/loadout-weapon.test.js`) |
| N.1 | **Professions** (§17.1). `shared/game/professions-data.js` + a `professions` system: choose at join (locked for the match), role passives and actions on the C.2 action bar (tank aggro/mitigation, healer, support buffs/debuffs, damage roles, **pet professions** with a pet entity: cap, AI, commands, snapshot data), profession picker UI, bots/AI commander choose by style. Reconcile with personal perk lines (§16.5). Likely split: N.1a data + sim, N.1b pets, N.1c client picker/HUD, N.1d AI. | done (N.1a-e: 7 professions, pets, picker, role AI) |
| N.2 | **Melee and ranged mix** (§17.2). Melee weapon kit and actions; ranged weapons cannot fire while moving (`COMBAT.rangedSettle`); profession advantages via the stat hook (tank better at melee); aliens and bots follow the same rules; AI uses melee vs ranged by role and kites. | done (N.2a-b); the ranged settle rule later went with tab-target combat (DESIGN §16.9) |
| N.5c-f | **Follow-ups from N.5c measurement.** (1) Camp without Lure clears too often (target < 30%): the bots' pre-Lure long-range pull already isolates mobs and Tier-1 ring mobs die before they arrive; decide with human play whether the ring needs more danger (data `CAMPS`), knowing it also lowers the Lure rate. (2) Flank nests: mid-game gear adds little against Vey (items mostly raise player-versus-player stats), so early (45%) is above 10-25% and mid (35%) below 60%; a gear-versus-Vey stat or a phase-aware flank scale would separate them. (3) The AI-only sim rarely forms camp parties, so camp Lures mostly show in `tools/solo-clear.mjs`. | todo; measured before the 2026-12-23 combat and camp rework (DESIGN §17.19 F), so measure again first |
| M.2 | **Race models and movement review** (owner note 2026-12-06: movement still looks very unnatural; the owner does not know the fix). Review first, then fix; runs right after V.4 merges (same files: `character.js`, `humanmodel.js`, `locomotion.js`, `anim-data.js`, `camera-rig.js`). Step 1, diagnosis (Opus, no code changes except capture tools): record unpaused motion captures (60 fps frame sequences, third person and others' view) of each race (Terran, Graven, Lumen, Kestrel) idle, jog, sprint, strafe, backpedal, turn, jump, land, melee swing, ranged settle, hit, death; measure what reads wrong (limb proportions and rig scale per race, stride length vs speed, hip/torso sway and counter-rotation, arm swing and weapon carry, head look, foot plant and ankle roll, acceleration and stop curves, jump arc and landing weight, other players' snapshot interpolation and extrapolation, camera follow) against `docs/reference/movement-camera-combat.md` and real locomotion references; write `artifacts/stepM2/diagnosis.md` ranking causes with evidence, and a fix plan with options (more procedural polish vs CC0 clips retargeted, e.g. Quaternius, vs proportion/rig changes) and cost. Step 2, fixes by the ranked plan, split by file ownership, verified with before/after motion captures and the foot-slide metric, with the owner shown the captures. Owner note (2026-12-06, in-game running): **both legs move in unison, as if the character is constantly leaping, not running**: the legs must alternate (opposite phase, half a cycle apart, one planted while the other swings); check `locomotion.js` leg phase per side, the foot-lock logic and mirrored/duplicated phase for the run gait, and that the recording's own frame rate is not hiding it (verify with a frame-by-frame capture, not by eye). Owner evidence: screen recording of the race picker's run preview (Terran, 2026-12-06), frames in `artifacts/stepM2/owner-capture-picker-run.png`: the "run" reads as walking in place with tiny steps, feet barely leave the ground, arms hang straight with almost no swing, no forward lean, no torso counter-rotation or bob, and the figure keeps turning on the turntable while "running"; the picker only animates a walk (speed 6) 2.5 s of every 8 s (`racepicker.js`), so also review that preview (show a real jog and sprint on demand, with the same locomotion code the game uses). Race-specific gaits (Graven heavy and wide, Lumen light and floaty at gravity 0.7, Kestrel long bounding stride) belong here. | done except M.3e, the owner's gait choice; movement was redone in V.19 |
| M.3e | **Gait presets: Sprinter (A) vs Runner (B).** Previews built, **owner to choose** (default stays A until then). Data only in `anim-data.js` (`GAIT_RUNNER`, `RACE_GAIT_RUNNER`; `GAIT.slip` is the controlled foot slide, `tune.land` the landing offset); physics, speeds and shared rules untouched. The race picker showed both looks side by side during development; that A/B view, the Idle/Jog/Sprint/Stop-go/Slow buttons and the soldier-model switch were removed for release (2026-12-19: the picker shows one figure in the chosen look, looping idle, jog and sprint). Setting `starfall.gait` (`gait-look.js`), also a "Running look" select under Controls > Movement options. Browser capture numbers in `artifacts/stepM2/v3/gaits.txt`, sheets `gaits-<race>.png`; `tools/gait-metrics.mjs`, `motion-capture.mjs --gait`, `tests/gait-presets.test.js`. Terran jog: flight 52 % -> 30 %, both soles up 40 % -> 26 %, slide 0.9 % -> 5.6 %, cadence 300 -> 369 spm. Cost: 5-10 % foot slide and a higher cadence (Terran sprint 436 spm). When chosen, make the winner the default and drop the other, or keep the setting. | built, awaiting owner's choice (branch `wp/M3e-gaits`) |
| N.10 | **Team communication, orders, field commanders and focus marks** (owner note 2026-12-06, DESIGN §17.10). Bots and the AI commander announce intentions in team chat and answer each other; a fixed set of commands (attack, defend, rally, retreat, hold, follow, focus, need) that humans, field commanders and AI can emit; obedience chance and priority/lock rules to avoid conflicts; the commander appoints field commanders and sets who may command (everyone / field commanders / nobody); visual focus marks that follow an enemy, and one unique race x profession pair that auto re-targets to the mark (proposed Kestrel Deadeye). Split N.10a rules + server, N.10b call-outs and bot/AI half (Opus), N.10c client, N.10d focus marks. N.10d needs N.8a. | N.10a done (data, pure rules, server system, tests; wp/N.10a-commands); N.10b done (bot and AI-commander call-outs in team chat with `kind` tags, bots answer and obey/decline commands, bot calls, direct commands, AI commander's clearcamp/clearnest and order commands, commander commands mirrored into `team.order`; wp/N.10b-botcomms); N.10c done (client UI: hold-`;` quick menu, `/phrases`, minimap ping, world and minimap markers, toast and log line, command-bar panel for field commanders and permission, chat filter, typed target ids fix; smoke `commands`, `commands-phone`, `commands-commander`; wp/N.10c-commandui); N.10d done (focus marks: server state, bot weight and marking, Kestrel Deadeye `followFocus`, chevron/ring/minimap blip, Alt+Q, audio cues `command`/`ping`; smoke `focus-mark`; wp/N.10d-focusmarks; left: commander command-bar marking, AI commander marks) |
| N.11b | **Weapon-range badge on the target plates** (owner request 2026-12-19). The aim's and the fighting target's plates carry a badge on their top right: "In range" (green), "Out of range" (amber) or "No sight" (red) for the weapon in hand, from the target frame's own measurement (the match's `canAttack` test); none for yourself or for a friend your weapon cannot heal or repair. Client only: bots already check range in the sim. | done (`hpbars-logic.js` `rangeState`, `hpbars-data.js` `plate.range`, `hpbars.js`, `targeting.js`; `tests/hpbars.test.js`; smoke `hpbars` checks the badge) |
| C.1 | **One economy, one construction mode** (owner decision 2026-12-11). Removed the `classic` economy and `auto` construction and every option that selected them: `settings.economy` / `settings.construction`, `ECONOMY` / `CONSTRUCTION` env vars, the title-screen toggles (`client/src/match-options.js` deleted), the lobby create-form fields, sim `--economy` / `--construction`, smoke `?construction=auto`. **Done** (branch `wp/C1-one-economy`). As built: the gathered numbers are plain constants (`MATCH.strongholdIncome` 1.2, extractor 1.0, `MATCH.startFlux` 560; `INCOME` is gone); structures are always sites (`systems/construction.js` has no mode, the self-build path in `match.updateStructures` is deleted); the server drops retired settings from old clients (`RETIRED_SETTINGS`); tests use `opening: false` or `tests/helpers/sites.js` `finishSites(match)`; smoke uses an in-page `finishSites`. DESIGN 17.7 has the decision note. |

## Track P: around the match (owner request 2026-12-29)

| ID | What | Status |
|---|---|---|
| P.1 | **Player profiles and match history**: career totals, per-profession record and the list of online matches on a Career menu page (`server/career.js`, migration 006, `GET /api/profile`; `tests/career.test.js`, smoke `landing`, `draft`). Not built: viewing other players, leaderboards. Score, captures, defences, alien kills and healing are kept too | done |

## Track L: lane maps and the Breach Ram (owner request 2026-12-19; DESIGN §8.7)

| ID | Package | Status |
|---|---|---|
| L.1 | **Lane maps.** `shared/game/lanes.js` + `lanes-data.js`: seeded, mirrored lane network (keeps with two gates, four lanes, pockets, The Confluence hub), cliffs (`terrain.wallDepth`/`walkable`, `physics.cliffStop`, closed highland in nav, server refuses climb reports), a Control Field per lane plus the centre field, wells/outposts/camps/nests/supply placed on the lanes. `settings.lanes: false` keeps the old open map (tests that place units by coordinates, `tools/duel.mjs`). Tests: `tests/lanes.test.js`. | done (2026-12-19). Placement overlaps fixed 2026-12-20 (branch `claude/zen-volta-m4a26t`): the field–outpost and field–well overlaps no longer occur on current main; a 5000-seed scan (`tools/lane-placement-scan.mjs --random`) found the remaining one, a home or flank nest on a lane Control Field (5–37 m from the tower) on about 1 map in 1000, where no lane point passed the nest rules and the placer kept its layout point. `generateNests` now searches around each lane point (`LANES.place.nests.spread`, 30 m) with the hard rules, then takes the spot farthest from the field clearings; 0/5000 after, other seeds unchanged. Test in `tests/lanes.test.js`, before/after in `artifacts/stepL1-nest-placement/`. Still open: a human playtest of lane widths and gate choke size |
| L.3 | **The Braid, a second map** (owner request 2026-12-29, DESIGN §8.8): three crossroads, two back roads into a rear gate; match setting `map`, chosen on the Play page and in the create form; AI walls four gates and sends some waves round the back. Tests: `tests/braid.test.js`; `npm run sim -- --map braid`. | built 2026-12-29, **waiting for the owner's playtest**. Left: back road attacks often break up before the postern; the public online match always plays The Passes; `tools/balance.mjs` has no `--map` yet |
| L.2 | **Breach Ram** (Siege Foundry): two-handed melee siege weapon (`structMul` 6.5) and the **Breaching Blow** action (`melee.breach`, structures only). Bots: `ramShare`, `TARGETING.ram`, `weaponFor`; the AI commander walls its gates. `npm run sim` prints a `lanes` line (gate walls, refused climbs, ram carriers, ram damage, blows). Tests: `tests/breach-ram.test.js`. | done (2026-12-19). Follow-ups: bots use the Breaching Blow rarely (0–4 per sim); strongholds still fall mostly to aliens rather than soldiers; launcher damage in the sim line misses rocket blasts |

## Track M: melee duels and frame progression (owner request 2026-12-22; DESIGN §17.19)

| ID | Wave | Package | Owns | Touches | Depends on | Status |
|---|---|---|---|---|---|---|
| M.1 | 1 | **Duel prototype.** Guard and committed swings for the Light frame, bots that guard by skill, the solo Duel Yard (`?duel=1..5`). | `systems/guard.js`, `systems/duel.js`, `bot-duel.js`, `guard-data.js`, `duel-data.js`, `tools/duel-yard.mjs` | small hooks in aim, melee, character, camera | | built behind the setting `guard`; played by the owner 2026-12-22: fun, difficulty scales well, visuals too basic; swing and guard visuals redone since, then extended to every match by M.2 |
| M.2 | 2 | **Three units per race, each with its own melee weapon and style** (owner request 2026-12-23): Quick, Steady, Crushing, chosen at each deploy; melee weapons left the shop; guard and committed swings in every match; bots buy, swing and guard; the Duel Yard picks both units. | `units-data.js`, `systems/units.js`, `systems/guard.js`, `bot-guard.js`, `blade-moves-data.js` | hooks in arsenal, combat, aim, melee, bots, hud | M.1 | built, **waiting for the owner's playtest**; Stronghold II and III built 2026-12-29 (DESIGN §17.19 D as built) |
| M.4 | after X.2 | Bounty on units, cap on perks and gear, soldiers brought together. | `systems/units.js`, `commander.js`, `bots.js`, `nav.js`, creature and camp data | | X.2 | built 2026-12-23, DESIGN §17.19 F |
| X.1 | 3 | **Extra combat per profession: base, Aegis, Lifewright.** Charge earned in melee, three ranks, HUD bar; Shockwave, Chain, Bastion; Envenom, Lethargy, Contagion; the Duel Yard picks profession and rank. | `systems/extras.js`, `extras-data.js` | action bar, bot-roles, duel | M.2 | built 2026-12-23, in the Duel Yard and in every match; **waiting for the owner's playtest** |
| X.2 | 4 | **Deadeye and the ranged balance.** Guns for the Deadeye only, reserve ammo, others re-armed, bots too. | `extras-data.js`, `combat-data.js` | arsenal, loadout, bots | X.1, owner decisions | built: `arms-data.js`, `extras/deadeye.js`; spare rounds, start distances in the yard, bots re-armed (at most one Deadeye per four bots of a team) |
| X.3 | 4 | **Ravager and Herald.** Vault, Veil, Bloodletting; Standard, Hold, Compel. | `systems/extras.js` | aliens | X.1 | built: `extras/ravager.js`, `extras/herald.js` |
| X.4 | 4 | **Beastcaller and Dronewright.** Young and grown beast, Pounce, Shrieker; Wisp Drone, Tripwire, Siege Rig. | `systems/pets.js`, `pets-data.js` | | X.1 | built: `extras/beastcaller.js`, `extras/dronewright.js`, `PET_RANKS`; the launcher is the drone's |
| X.5 | 5 | Perk cards, race synergies, all pairings at every rank, full-match balance. | data only | `tools/duel-yard.mjs` | X.2 to X.4 | built: 16 perk cards, gun cards only for the Deadeye, `tools/duel-yard.mjs --pairings <rank>`; pairings within about 40 to 60% bot against bot. Race synergies keep their §17.8 effects |
| X.6 | 6 | **One way to fight** (owner decision 2026-12-23): tab-target combat removed; everyone aims; Tab marks a target for heals, pets and `directed` actions; swing assist. | `combat.js`, `systems/aim.js`, `swing-assist.js` | bots, targeting, controls, key bindings | X.5 | built 2026-12-23, DESIGN §16.9; left: a human playtest of the assist strength |
| X.7 | 6 | **Race balance with real weapons.** Graven 180 hp, Kestrel 152 hp, Lumen (and their pets) regenerate only after 4 s unhurt, five pairings retuned: squads win Graven 57%, Lumen 55%, Kestrel 51% against Terran 50%. Open: one on one Graven are still ahead and Kestrel behind among bots; judge with people. | `races.js`, `synergies-data.js`, `systems/pets.js` | | X.6 | built 2026-12-23, DESIGN §16.9 |

## Track W: the commander's war room (owner request 2026-12-24; DESIGN §17.21)

| ID | Package | Status |
|---|---|---|
| W.1 | Production queues, tech tree with doctrines, Mark II upgrades | built |
| W.2 | Warband units: Skimmer, Warden, Siege Crawler, supply, direct orders | built |
| W.3 | Starfalls | built |
| W.4 | Assaults from outposts, Deep Scan, Blackout | built |
| W.5 | Advisor, selection box, control groups | built |
| W.6 | Balance after people have played it (assault bonus, supply, attention early) | open |

As built: systems `production`, `warband`, `starfall`, `assault` (match and client) plus the client-only `advisor`; the AI commander's half is
`commander-war.js`. `npm run sim` prints a "war room" block per team. Tests: `tests/war-room.test.js`, `tests/war-room-ui.test.js`; smoke `war-room`.

## Track T: first contact (owner request 2026-12-25; DESIGN §17.22)

| ID | Package | Status |
|---|---|---|
| T.1 | Training match: 14 steps through both seats, offered on the first visit | built 2026-12-25 |
| T.2 | Landing page: Play, Soldier, Gear, How to play, What's new, Settings, account | built 2026-12-25 |
| T.3 | Watch a few real beginners play the training, then adjust steps and words | open |

Tests: `tests/training.test.js`, `tests/landing.test.js`; smoke `landing`, `training`.

## Track S: spectators (owner request 2026-12-25; DESIGN §17.23)

| ID | Package | Status |
|---|---|---|
| S.1 | Watching a match: delayed stream, seat lock, caps, Watch in the match browser | built 2026-12-25 |
| S.2 | The spectator's view: camera behind a player, switching, free camera, team lists, bots-only battle in the page (`?watch`) | built 2026-12-25 |
| S.3 | Spectators write in the open chat, marked by the server | built 2026-12-26 |
| S.4 | Replays (§17.24): recorder, playback with speeds and jumps, Replays page, kept on the server; figures per battle and `npm run balance` | built 2026-12-26 |
| S.5 | Watching a teammate while down (§17.25) | built 2026-12-26 |
| S.6 | Ideas, not decided: an automatic director, a place in the next battle's queue, marks for kills and falls on a replay's time line | open |

Tests: `tests/spectate.test.js`, `tests/spectate-view.test.js`; smoke `spectate`, `spectate-hud`, `spectate-online`, `replay`, `team-view`. Also `tests/replay.test.js`.

## Track X: gambits, bluff and brinkmanship (owner request 2026-12-26; DESIGN §17.26 to §17.29)

Four mechanics that give an experienced player something to read, fake or gamble on.

| ID | Package | Status |
|---|---|---|
| X.1 | The Orbital Lance and falling stars never finish a stronghold and get no surge bonus (§7.4) | built 2026-12-26 |
| X.2 | Lodestones (§17.26): carry a stone, drag the next star | built 2026-12-26 |
| X.3 | Feints and Echoes (§17.27): fake assaults made of recorded runs | built 2026-12-26 |
| X.4 | Wiretaps (§17.28): hear the enemy commander late, or feed the listeners false orders | built 2026-12-26 |
| X.5 | Last Stand (§17.29): give something up for a shield | built 2026-12-26 |
| X.7 | The Vey only end stalemates: the Breach at 30:00, longer respawns from the Hive Surge on, pushes that go on while they are ahead (§7.4) | built 2026-12-27 |
| X.8 | The brood's scent (§17.30): send the next raid at an enemy building and go in with it | built 2026-12-27 |
| X.6 | Tuning with people playing: price and rate of feints, how often a dragged star should hit, whether taps are found too easily | open |

Tests: `tests/gambits.test.js`; smoke `gambits`. `npm run sim` prints a "gambits" block with how often the AI used each.

## Track V: visual quality (independent)

Renderer and art upgrades that don't change rules. Can run beside any phase; touches only client files. Measure frame
time on a low-end device (a Chromebook) before and after each step, and keep a quality setting so weak GPUs stay
playable.

| ID | Package | Owns / touches | Status |
|---|---|---|---|
| V.3 | **Lighting.** Image-based lighting (CC0 HDRI from Poly Haven), cascaded shadow maps, better fog/atmosphere. | `client/src/sky.js`, `client/src/lighting.js` | done (`feat/V3-lighting`: `client/src/lighting.js` PMREM IBL from K-7 sky env scene, 2/3-cascade CSM with safe `onBeforeCompile` chaining, atmospheric Mie horizon scatter & cloud rim lighting in `sky.js`, quality-preset integration in `quality.js` & `game.js`, `tests/lighting.test.js`, screenshots in `artifacts/stepV3-lighting/`) |
| V.4 | **Terrain materials.** Splatted PBR textures (CC0 from ambientCG / Poly Haven) per biome with triplanar mapping on slopes; detail normals. | `client/src/world.js`, `client/src/terrain-material.js`, `client/public/textures/` | done (`feat/V4-terrain-materials`: 7 tileable 512×512 PBR textures in `client/public/textures/` generated via `tools/textures/generate-terrain-textures.mjs`, `biome` chunk attribute in `world.js`, triplanar slope mapping, biome-aware splatting, packed PBR roughness, and quality-scaled detail normals in `terrain-material.js`, `tests/terrain-material.test.js`, screenshots in `artifacts/stepV4-terrain/`). Follow-up: Low preset uses a `terrainShader: 'lite'` variant (2 texture samples, no triplanar, per-layer roughness, no detail normals): headless frame rate on Low 4 → 9.3 fps, back to the pre-V.4 level |
| V.5 | **Structure and weapon art.** Blender-authored glTF models (or textured upgrades of the kit) for buildings, guns and crates. | `client/public/models/`, `structures.js`, `viewmodel.js`, `tools/` | done (`feat/V5-structure-pbr-textures`: guns & crates via `gun-kit.glb`/`melee-kit.glb`/`props-kit.glb`; 4 tileable 512×512 structure PBR normal & roughness textures in `client/public/textures/` generated via `tools/textures/generate-structure-textures.mjs`, triplanar PBR normal relief, roughness variation, and micro-grain in `structure-trim.js` & `structure-trim-data.js`, `tests/structure-trim.test.js`, screenshots in `artifacts/stepV5-structures/`) |
| V.6 | **Effects.** GPU particles for muzzle flashes, impacts, explosions, dust; decals. | `client/src/effects.js`, `client/src/vfx.js` | done (built earlier as V.5 in `docs/ROADMAP-archive.md`: pooled GPU-driven VFX in `vfx.js`, `vfx-materials.js`, `vfx-data.js`, `tests/vfx.test.js`) |
| V.7 | **WebGPU renderer.** three.js `WebGPURenderer` with automatic WebGL 2 fallback, once V.2–V.4 are in (ports materials and post to TSL nodes). | renderer setup in `main.js`, material modules | done (`feat/V7-webgpu-renderer`: `WebGPURenderer` with automatic WebGL 2 fallback & `?webgl` override in `main.js`, `rendererBackend()` & F3 overlay in `quality.js`, `CSMShadowNode` + WebGPU `PMREMGenerator` in `lighting.js`, TSL `PostProcessing` in `post.js`, TSL node materials in `sky.js`, `terrain-material.js`, `ponds.js`, `base-pad.js`, `vegetation.js`, `trees.js`, `props.js`, `structure-trim.js`, `cities/kit.js`, `well-model.js`, `actor-look.js`, `vfx-materials.js`, `systems/camps.js`; `tests/webgpu.test.js`, screenshots in `artifacts/stepV7-webgpu/`). Port fixes (2026-12-19): wind sway read the instance-transformed `positionLocal` (vegetation flung off the ground), and `vertexColors: true` on materials whose `colorNode` reads `vertexColor()` applied it twice |
| V.8 | **Visual overhaul.** Golden-hour light with aerial perspective, scanned ground, a GPU grass field, AO and light shafts, worn structure and armour surfaces, and one interface design system. | `atmosphere.js`, `grass-field.js`, `surface-detail.js`, `terrain-material.js`, `post.js`, `sky.js`, `theme.css`, `client/style.css` | done; frame time on real GPUs (High) and a Chromebook (Low) still to be measured |
| V.9 | **Soldiers and weapons.** Own soldier models (four races, two sexes) with fitted undersuit and eight armour families that sit on the body piece by piece; one gait phase for legs and arms, lean, feet on slopes; eleven own weapons with tier parts, held in both hands in first and third person. | `soldier-kit.js`, `q-character.js`, `hands.js`, `arsenal.js`, `q-arms.js`, `tools/characters/soldiers/`, `tools/weapons/` | done; the Quaternius bodies, gun kit and melee kit are gone, their clips stay |
| V.10 | **First-person wrist (owner note 2026-12-22).** With the blade held, the wrist bends sharply back from a forearm that comes in at the wrong angle, and the hand reads as a dark lump of loose fingers. Give the wrist a natural line, close the fingers on the grip, light the glove; check every weapon at rest, in a swing and in a guard. | `client/src/q-arms.js`, `viewmodel.js` | done for blades and the maul, in duels and normal matches (joints solved offline by `tools/blade-solve.mjs`, fists closed by `hand-wrap.js`) and for guns (`easyPole` in `arm-pose.js` swings the elbow until the wrist is in range); `tests/blade-arms.test.js` measures every melee move on all eight bodies |
| V.11 | **The Vey hive.** First model from generated concept art (image to 3D): replaces the mound of primitives at every nest and the lair, with a cleared husk look. | `hive-kit.js`, `hive-kit-data.js`, `aliens-view.js`, `systems/aliens.js`, `tools/creatures/build-hive.mjs`, `art/vey-hive/` | done; the concept, conversion and build steps are in `art/vey-hive/README.md` for the next models |
| V.12 | **The Hive Tyrant.** The lair boss gets its own model from generated concept art, with its own skeleton and clips (idle, walk, claw swipe, two-fisted ground slam, hit, death). | `creatures.js`, `creature-models-data.js`, `tools/creatures/build-tyrant.mjs`, `tyrant-rig-data.mjs`, `sculpt-lib.mjs`, `art/hive-tyrant/` | done; still open: drop the unused Dino from `creatures.glb` at its next rebuild (needs the raw pack) |
| V.13 | **Race armour from concept art.** Each race set (Graven, Terran weave, Lumen, Kestrel) gets a clear shape of its own, from art the owner makes in Gemini, rebuilt as flat beveled slabs with the armour tools. | `tools/characters/soldiers/facet.py`, `families.py`, `soldier-data.js`, `art/graven-armor/`, `art/kestrel-armor/`, `art/lumen-armor/`, `art/terran-armor/` | all four sets done |
| V.14 | **Profession items.** Every soldier carries the item of their profession on the back, over any armour; its outline is the icon in the target panel and on the profession cards. | `tools/characters/soldiers/packs.py`, `soldier-kit.js` (`packSpot`), `soldier-data.js` (`PACK`), `prof-icons-data.js`, `art/professions/` | done |
| V.15 | **The other creatures.** One by one the Vey, the camp beasts and the pets get their own models from generated concept art (`art/*/`), converted on a plain CPU (`tools/art/cpu/`), with their own skeletons and clips. The Broodmother stands in the mouth of her hive (`perch` in `aliens-data.js`: hit box and aim go up with her, melee reach does not shrink) and heaves when she gives birth. | `tools/creatures/build-rigged.mjs`, `rigs/`, `poses.mjs`, `creature-models-data.js`, `systems/aliens.js` | done: Broodmother, Skitter, Spitter, Carapace, Sporecap, Gloomtoad, Gravelmaw, Hoarfur, Ridgeback, Wisp Drone (the two pets in their owner's colour) |
| V.16 | **Buildings and outposts, second art pass (owner request 2026-12-27).** Every Aurex and Unbound building rebuilt to a written target with its own outline, and the abandoned outposts turned from tidy cottages into overgrown stone ruins with a landmark each. Solids, layout and rules unchanged. | `spire-aurex.js`, `structures-aurex.js`, `structures-unbound.js`, `aurex-parts.js`, `unbound-parts.js`, `build-shapes.js`, `outpost-ruin.js`, `systems/outposts-view.js`, `village-kit*.js` | done (targets in `artifacts/art-direction.md`, before / after in `artifacts/stepV16-buildings/`, `tests/outpost-ruin.test.js`); frame time on real GPUs still to be measured |
| V.17 | **Third-person combat camera (owner request 2026-12-28).** The mouse wheel zooms every soldier out to a camera over the right shoulder and back; the crosshair, guns, actions and pings all work from there. The match's rules are unchanged. | `camera-rig.js`, `shoulder-aim.js`, `controls-data.js`, `systems/aim.js` | done (`tests/shoulder-aim.test.js`, smoke `third-person`; DESIGN §16.9) |
| V.18 | **Natural world.** Scanned trees, shrubs, ferns, flowers and mossy rocks (Poly Haven, CC0) and modelled reed beds in place of the cartoon nature kit; closed woodland on the highlands; photographic clouds; ponds that refract, reflect the treeline and wet their banks; one canopy map for ground, grass and shade; exposure that opens up under trees. Third pass, each step judged blind against the one before: leaf-keeping mip levels, leaf sprays on far crowns, no sun sheen on foliage, tussocky grass, livelier ponds. Still weak: smooth cliffs, pond-edge contact, hard borders between bare ground and turf. | `client/src/forest-*.js`, `trees.js`, `flora.js`, `ponds.js`, `ground-map.js`, `sky.js`, `tools/vegetation/`, `tools/sky/` | done (visual only; checked in software GL, frame rate on a real graphics card still to be measured) |
| V.19 | **Fluid movement (owner request 2026-12-28: movement should feel as fluid as the big shooters).** Feet that do not slide, stepped starts, stops and turns, landings that run on, first-person stride, landing, sprint view and weapon sway with a Camera motion setting, forgiving jumps. Speeds and rules unchanged. | `foot-plant.js`, `view-feel.js`, `view-feel-data.js`, `jump-assist.js`, `tools/move-feel.mjs`; touches `q-character.js`, `fps.js`, `viewmodel.js`, `interp.js` | built and merged (PR #57), awaiting the owner's play test; left: hard changes of strafe direction still slide a little, and the clip library has no strafe clips of its own  |
| V.20 | **Mining and repair animations (owner request 2026-12-28).** More than the cast bar: soldiers swing a pick at the seam, weld a building site and work the Nano Mender along the damage, on every body (bots too) and on the own hands in first person, with sparks, ore chips and sounds | built and merged (PR #58): DESIGN 17.7 as-built note; `shared/game/systems/work.js`, `client/src/work-moves.js`, `work-look-data.js`, `work-tools.js`, `systems/work.js`; `tests/work.test.js` holds both hands on the tool on all eight bodies; `node tools/work-view.mjs` draws the moves  |
| V.21 | **The commander's units (owner request 2026-12-28).** The Hauler, the scouts, the escorts and the siege crawlers have their own models from generated concept art, like the creatures (V.15). The Hauler wears its team's colour, digs with a pick, builds and repairs with a welder, carries ore in the hopper on its back and is drawn 1.5 times larger from the commander's view, like the Warband. The six war machines are built per faction: scouts lean and trail a flame, escorts walk behind the shield, guns recoil, each has its own end. Rules and hit boxes unchanged. | `worker-model.js`, `unit-model.js`, `creature-models-data.js` (`hauler`, `WORKER_GEAR`, `UNIT_LOOKS`, `UNIT_VIEW`), `creatures.js` (`setLoop`), `systems/workers.js`, `systems/warband.js`, `tools/creatures/rigs/`, `art/` | done (`tests/worker-model.test.js`, `tests/unit-model.test.js`, prompts in `art/warband/prompts.md`); frame time on real GPUs still to be measured |
| V.22 | **Soldiers repair finished buildings with E (owner request 2026-12-29).** Hold E beside a damaged own building, the stronghold included: a worker's speed and price, the welder in the hands, bots too; a short press still opens the services, the relay map or the Vault | built, awaiting the owner's play test: DESIGN 17.7 as-built note; `item.repair` in `construction-data.js`, `systems/construction.js`, `bot-build.js`, client `systems/construction.js`; `tests/construction.test.js`, smoke scenario `repair` |
