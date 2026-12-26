# Starfall: notes for Claude sessions

Starfall is a browser RTS/FPS hybrid. Two factions (Aurex Consortium vs The Unbound) each have a commander who builds a
base top-down and soldiers who fight in first person; destroying the enemy stronghold wins. Empty seats are filled by
AI (bots and an AI commander). Read `README.md` for the game, `docs/DESIGN.md` for the planned mechanics,
`docs/ARCHITECTURE.md` for how the code fits together, and `docs/ROADMAP.md` for what to build next.
The docs are large (DESIGN.md is about 46k tokens): read the section you need with `npm run doc`, not the whole file.

## Commands

```bash
npm install
npm run dev        # dev server with hot reload, http://localhost:3000 (PORT to change)
npm test           # unit tests for the shared simulation (tools/run-tests.mjs: one process per file, longest first, all cores)
npm run sim        # headless AI-vs-AI match with a per-minute report (--seed --minutes --soldiers --quiet --expect-end)
npm run balance    # plays N AI battles, saves replays + figures, prints win rates, professions, races, weapons (--games --out --before DIR; report DIR)
npm run smoke      # drives the real client in headless Chromium, in parallel workers (--jobs N, default 3; --only a,b; --list; --port; --artifacts), screenshots in smoke-out/
npm run check      # test + a full AI-vs-AI match that must end + production build, run together
npm run check:quick  # iteration only: unit tests that can see your changes + a small smoke subset + cheap source rules (not the merge gate)
npm run gate       # the full merge gate: check, then full smoke and the HUD audit, one-screen summary (docs/GATES.md)
npm run doc -- 17.17   # print one section of a big doc (DESIGN.md default; --file docs/ROADMAP.md, --toc, --row <ID>)
```

`?solo` / `?online` in the URL skip the menu. In the browser console, `window.starfall.game` is the running Game and
`window.starfall.game.net.match` the in-page Match during solo play (fast-forward with `match.tick(0.05)` in a loop).

## Rules of the codebase

- **The simulation is shared and authoritative.** All game rules live in `shared/game/` and run identically on the
  server (online) and in the page (solo). The client only renders, predicts its own movement and sends intents. Never
  put a rule only in the client.
- **New mechanics are systems.** Add a match system in `shared/game/systems/` (hooks: tick, spawn, kill, damage
  modifiers, messages, welcome/snapshot data; see `shared/game/systems/index.js`) and its client half in
  `client/src/systems/`. Only touch `match.js`, `game.js` or `hud.js` to add a missing hook, and keep that change
  small and separate from the feature.
- **Numbers live in data.** Tunables go in a data module (`shared/game/data.js` for existing content, or the
  system's own `*-data.js`), never inline in logic, so balance passes don't touch code.
- **Every mechanic works for bots.** If people can do it, bots and the AI commander must do it too: solo play and
  empty seats depend on it. A feature isn't done until an AI-only `npm run sim` exercises it.
- **Original IP only.** The game is inspired by other games but uses its own names, factions, creatures and art.
  Don't use names, characters or assets from Anarchy Online, Savage or any other game.
- **Free, open-source tools only** (three.js, Vite, Node, ws, Blender, CC0 assets).
- **Determinism.** Map, terrain and anything both sides compute come from the seed (`mulberry32`), never
  `Math.random()` in shared code.
- **Protocol.** Messages are small JSON objects `{ t: 'type', ... }`. Register new message types in the table in
  `docs/ARCHITECTURE.md` so systems don't collide. Snapshots go out 20 times a second: keep per-tick data small and
  send rarely-changing state as events.

## Before merging anything

1. `npm run check` passes (tests, an AI-only match that ends, build). `npm run gate` runs this plus the next two steps in the fastest safe
   order and prints one summary; while iterating use `npm run check:quick` (it is not a substitute for the gate).
2. `npm run smoke` passes for anything touching the client (and `node tools/hud-overlap.mjs` for HUD changes; `gate` runs both); look at the screenshots in `smoke-out/`. Smoke does not touch tracked files unless you pass `--artifacts`.
3. New logic has tests in `tests/<feature>.test.js`.
4. `docs/ROADMAP.md` status is updated; `README.md` is updated when controls or rules visible to players change.

## Working in parallel

`docs/AGENTS.md` is the playbook for a coordinating session that splits work across sub-agents: work packages,
file ownership, branch and merge order, and a prompt template. Follow it when asked to run several work packages at
once.
