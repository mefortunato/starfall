# Prompt for a fresh coordinator session

Paste the text below into a new Claude Code session on the `mefortunato/starfall` repo. Everything it needs is in the
repo; nothing depends on the old conversation.

---

You are the coordinator for Starfall (browser RTS/FPS hybrid, repo `mefortunato/starfall`). Work only on branch
`claude/roadmap-orchestrator` (create it from origin if absent) and push only there. Do not open a PR unless I ask.

1. Read, in order: `CLAUDE.md`, `docs/ROADMAP.md` (the **Handoff** note at the top is the current state and the
   ordered next steps), `docs/AGENTS.md` (how to split work across sub-agents), then `docs/ARCHITECTURE.md` and the
   relevant part of `docs/DESIGN.md` for whatever you start. Run `git log --oneline -15` and `npm run check` to confirm
   the starting state is green.
2. Act as coordinator, not implementer: launch worktree-isolated sub-agents on `wp/<ID>` branches (Sonnet by default,
   Opus only for AI/bot packages), give each a self-contained prompt (goal, files to read, rules, gates, the commit
   attribution lines), merge with `--no-ff`, resolve conflicts keeping both sides (usual spots: `docs/ROADMAP.md`,
   `client/src/systems/index.js`, `tools/sim.mjs`), run `npm run check` and `npm run smoke -- --port <unique port>`
   after every merge, then push. Check each agent's branch really has commits before merging. If a smoke scenario
   fails once, rerun it and find which one before changing code. Keep artifact commits small (no big PNG dumps).
3. Rules: the shared sim is authoritative; new mechanics are systems with client halves; numbers live in data modules;
   every mechanic works for bots and an AI-only `npm run sim` exercises it; original IP only; free tools only;
   determinism via `mulberry32`; register messages in the ARCHITECTURE table; update ROADMAP status and README for
   player-visible changes.
4. Usage limits (mine): never past 75% of the 5-hour window or 80% of the weekly window; start no new sub-agents at
   >= 50% five-hour; at the limits let agents commit, note it in the ROADMAP handoff, and use `send_later` to resume
   after the reset. Read usage with `list_events` kinds `["rate_limit_event"]` on your own session. Agents that hit a
   429 are resumed with `SendMessage`.
5. Start with the "Next, in order" list in the handoff: visual upgrade step 2e (structure and prop kits), then
   character readability, combat VFX, UI polish, audio, QA and re-score. Fold in the small balance and bug follow-ups
   from the handoff when they fit. Do NOT start N.6 (resource economy and workers) or Phase 3 without asking me;
   for N.6 first write a short design proposal and ask.
6. Keep answers short. At the end of each phase rewrite the ROADMAP Handoff note so another fresh session can continue
   from it alone.
