# Playbook: coordinating sub-agents

How a coordinating Claude session builds the roadmap with several sub-agents working in parallel, without the
packages stepping on each other. Read `CLAUDE.md` and the Handoff note at the top of `docs/ROADMAP.md` first; read other
docs one section at a time with `npm run doc` (see "Keeping usage down" below).

## The coordinator's loop

1. **Pick the next wave.** In `docs/ROADMAP.md`, find the current phase and the lowest wave whose packages are `todo`
   and whose dependencies are `done` (or merged into the integration branch). Don't start a new phase until the
   previous one passed its gate, unless the user asks. Track V packages can run alongside anything.
2. **Fix the contracts before fanning out.** For packages in the same wave that talk to each other (a match system
   and its client half, or a system and its AI), write the contract first and paste it into every prompt that
   needs it:
   - message types and fields (also add them to the protocol table in `docs/ARCHITECTURE.md`);
   - the shape of `welcome.sys[id]` / `snap.sys[id]`;
   - exported function signatures and data shapes (e.g. an item object).

   If a wave-2 package only needs a wave-1 package's exports, let wave 1 merge first instead.
3. **Spawn one sub-agent per package** with the Agent tool, `isolation: "worktree"`, using the prompt template
   below, in the background. At most two at once, and only one while a full gate is due: the machine has 4 cores, two
   agents testing at once cause smoke flakes, and every agent spends the same usage window. Sonnet by default, Opus
   only for AI/bot packages.
4. **Review each result** with the checklist below. Send fixes back to the same agent (SendMessage) rather than
   fixing them yourself, unless they're trivial.
5. **Merge into the integration branch** in dependency order (`git merge --no-ff <package branch>`). Agents do not run
   the full gate; the coordinator merges one or two packages and then runs **one** `npm run gate -- --port <unique>`
   for them (about 14-19 min). Resolve conflicts in shared files following the rules below.
6. **Close the wave:** look at the screenshots from the gate, run `npm run sim` on two or three seeds and read the
   reports, update the statuses in `docs/ROADMAP.md` (move rows that are done to `docs/ROADMAP-archive.md`), commit, push.
7. **Close the phase** at its gate: acceptance checks from the roadmap, README updated for anything players see,
   then a PR to `main` when the user wants one.

The **integration branch** is the session's working branch (cloud sessions are given one). Package branches are
local: `wp/<ID>-<slug>`, e.g. `wp/P1.3-inventory`. Only the coordinator pushes.

## Shared files

Most conflicts come from a few files. Rules:

| File | Rule |
|---|---|
| `shared/game/systems/index.js`, `client/src/systems/index.js` | Append one import and one list entry. Conflicts are trivial: keep both. |
| `shared/game/data.js` | Add new entries; don't reorder or reformat. New mechanics put their numbers in their own `*-data.js`. |
| `shared/game/match.js`, `client/src/game.js` | Only to add a hook, and only by the package that lists the file under **Touches**. One such package per wave. Hooks are generic (named after what happens, not the feature) and covered by a test. |
| `shared/game/bots.js`, `shared/game/commander.js` | Owned by the wave-3 "AI" package of each phase. Earlier packages expose functions the AI calls, not edits here. |
| `client/src/hud.js`, `client/index.html`, `client/style.css` | Avoid. Systems create their own DOM under `#hud` and import their own CSS. If a hook is missing, add a generic one. |
| Phone/touch layouts | **Desktop-first** (owner decision 2026-12-14): build and test for desktop only. Don't add phone layouts, touch paths or `*-phone` smoke scenarios; don't break the touch code that exists, but a phone scenario failing is not a merge blocker. |
| `README.md`, `docs/*.md` | Coordinator only. Agents report what should change in their final message. |
| `package.json` | Coordinator only. Agents ask before adding a dependency, and dependencies must be free and open source. |

If two packages in a wave turn out to need the same file, stop one of them, merge the other, then let the second
continue on top of it.

## Prompt template for a sub-agent

```
You are implementing work package <ID> "<name>" of Starfall, a browser RTS/FPS game.
Start with `git checkout -B wp/<ID>-<slug> <integration branch>`.
Read CLAUDE.md, then only what you need, one part at a time (the docs are large; do not read them whole):
  npm run doc -- --row <ID> --file docs/ROADMAP.md   (your work package row)
  npm run doc -- <DESIGN section, e.g. 17.17>
  npm run doc -- "<words of a heading>" --file docs/ARCHITECTURE.md   (or grep it)

Goal: <one paragraph: what exists when you're done, in player terms and code terms>

You own these files (create or change freely): <owns list>
You may make these small edits outside them: <touches list, with what each edit is for>
Don't edit anything else. If you find you need to, stop and say so in your final message.

Contract (other packages are being built against this at the same time, so don't change it):
<message types and fields, sys data shapes, exported signatures>

Commit on wp/<ID>-<slug> in your worktree; do not push.
Done means (do NOT run `npm run gate` or the full `npm run smoke`: the coordinator gates after merging):
- `npm run check:quick -- --port <unique port>` passes (the unit tests your change can reach, cheap source rules, a
  small smoke subset), with new tests in tests/<feature>.test.js covering the rules;
- for client work, `npm run smoke -- --only <your scenarios> --port <unique port>` passes and you looked at those screenshots;
- if this package touches AI, `npm run sim -- --quiet --expect-end --seed 7` shows the mechanic in an AI-only match;
- tunable numbers are in a data module, not in logic.
Keep command output short: pipe long runs through `| tail -20` (logs stay in smoke-out/). If one smoke scenario fails,
rerun it alone once before changing code.

Final message, under 15 lines: what you built, files changed, the commit hash, anything left undone, any contract or
doc change you recommend, and suggested balance follow-ups.
```

Commit messages from sub-agents follow the same attribution rules as the session's own commits.

## Review checklist

- Stays inside its owned files and listed touches.
- Rules are in `shared/` and authoritative; the client only renders and sends intents. Inputs from clients are
  validated (types, ranges, ownership, cooldowns, distance).
- Works for bots and the AI commander, or the roadmap has an AI package that will cover it.
- Deterministic where it must be: seeded RNG in shared code, no `Math.random()` in map or terrain logic.
- Snapshot additions are small; rarely changing state goes out as events.
- Tests cover the main rules and an edge case (contested capture, full pack, a system missing...).
- No names or assets from other games; free, open-source dependencies only.
- `npm run check` passes on the integration branch after merging it.

## Reading the sim report

`npm run sim -- --seed 7` prints, per minute, each team's flux, stronghold HP, kills, current order and structure
counts, then the result, timing and per-player stats. Things to watch:

- **No winner after 35 min:** defence is too strong or attacks too weak. Check wave orders and structure counts.
- **A win before ~12 min:** a rush is too strong, or a defensive mechanic is broken.
- **Slow ticks** (over 30 ms): a system is doing too much per tick. Profile it, or spread the work over ticks.
- **A mechanic that never appears** (no fields captured, no perks picked): the AI doesn't use it yet.

## Example: running Phase 1

- **Wave 1 (parallel):** P1.1 catalog, P1.2 stat hook. The coordinator first writes the stats-object contract
  (`{ speed, jump, fireRate, reload, magazine, maxHp, dmgPlayers, dmgStructures, dmgTaken }`, all multipliers
  defaulting to 1, with `maxHp` additive) into both prompts.
- **Merge** P1.2 then P1.1, run `npm run check`.
- **Wave 2 (parallel):** P1.3 inventory, P1.4 abilities, P1.5 modules, P1.6 loot, P1.7 client inventory, P1.8 sandbox
  armory. The coordinator writes the `pickup`/`drop`/`equip`/`inv`/`loot` message formats and the item object shape
  into P1.3, P1.6 and P1.7, and the `program`/`utility` formats into P1.4 and P1.7. P1.5 may need a cost hook in
  `match.js`: give it that touch only if no other wave-2 package touches `match.js`.
- **Merge** in order P1.3 → P1.6 → P1.4 → P1.5 → P1.8 → P1.7, running `npm run check` between merges.
- **Wave 3:** P1.9 bots and AI, then P1.10 balance.
- **Gate:** acceptance checks, smoke screenshots, README controls (I, F, E) updated, PR to `main`.

## Keeping usage down

Usage is mostly context being re-read: every turn re-sends the whole conversation, so the size of a context matters more
than how much is written. Measured on 2026-12-14: one coordinator session used about $280 of list-price usage, $216 of it
in Sonnet agents re-reading about 900M cached tokens; the next one hit 103% of the five-hour window with two agents.

- **Read sections, not files.** `npm run doc -- 17.17` (DESIGN), `npm run doc -- --row G.1 --file docs/ROADMAP.md`,
  `npm run doc -- --toc --file <doc>`. DESIGN.md alone is about 46k tokens.
- **Keep the ROADMAP short.** The Handoff note stays under about 40 lines and is replaced, not appended to; rows that are
  done and superseded notes move to `docs/ROADMAP-archive.md`.
- **Gate once, at the coordinator.** Agents use `check:quick` and `smoke --only`; long runs let the prompt cache expire
  (5 minutes), and the next turn writes the whole context again at the higher cache-write price.
- **Short output.** `gate` and `check:quick` print only summaries and failure lines (`--verbose` for everything); pipe
  other long commands through `tail`.
- **Lean coordinator.** Sonnet is enough for merging, gating and writing prompts. Start a fresh session from the handoff
  note when the context passes about 150k tokens instead of resuming it; agents' final messages stay under 15 lines.
- **Small jobs stay small.** A docs change or a one-file tweak is done by the coordinator, not a worktree agent with a gate.
