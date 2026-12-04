# Playbook: coordinating sub-agents

How a coordinating Claude session builds the roadmap with several sub-agents working in parallel, without the
packages stepping on each other. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` first.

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
   below. Run independent packages in the background and in parallel. Keep to about 4 at once so you can review
   each result properly.
4. **Review each result** with the checklist below. Send fixes back to the same agent (SendMessage) rather than
   fixing them yourself, unless they're trivial.
5. **Merge into the integration branch** in dependency order (`git merge --no-ff <package branch>`), running
   `npm run check` after each merge. Resolve conflicts in shared files following the rules below.
6. **Close the wave:** run `npm run smoke` and look at the screenshots, run `npm run sim` on two or three seeds and
   read the reports, update the statuses in `docs/ROADMAP.md`, commit, push.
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
| `README.md`, `docs/*.md` | Coordinator only. Agents report what should change in their final message. |
| `package.json` | Coordinator only. Agents ask before adding a dependency, and dependencies must be free and open source. |

If two packages in a wave turn out to need the same file, stop one of them, merge the other, then let the second
continue on top of it.

## Prompt template for a sub-agent

```
You are implementing work package <ID> "<name>" of Starfall, a browser RTS/FPS game.
Read CLAUDE.md, docs/ARCHITECTURE.md, docs/DESIGN.md §<sections> and the <ID> row of docs/ROADMAP.md first.

Goal: <one paragraph: what exists when you're done, in player terms and code terms>

You own these files (create or change freely): <owns list>
You may make these small edits outside them: <touches list, with what each edit is for>
Don't edit anything else. If you find you need to, stop and say so in your final message.

Contract (other packages are being built against this at the same time, so don't change it):
<message types and fields, sys data shapes, exported signatures>

Work on a branch named wp/<ID>-<slug> in your worktree and commit there; do not push.
Done means:
- npm test passes, with new tests in tests/<feature>.test.js covering the rules;
- npm run sim --quiet --expect-end passes for seeds 7 and 11 (and the mechanic shows up in an AI-only match, if this
  package touches AI);
- npm run build passes; for client work, npm run smoke passes and you looked at the screenshots;
- tunable numbers are in a data module, not in logic.

Final message: what you built, files changed, the commit hash, anything left undone, any contract or doc change you
recommend, and suggested balance follow-ups.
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
