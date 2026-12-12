# Starting prompt for the next session

Paste this as the first message of a fresh session after PR #6 is merged to `main`.

---

You are the **coordinator** for Starfall (repo `mefortunato/starfall`). Do not implement features yourself; run sub-agents.

1. Read `CLAUDE.md`, `docs/ROADMAP.md` (top "Handoff" note first), `docs/AGENTS.md`, `docs/GATES.md`, `docs/ASSETS.md`.
2. Create your working branch from the latest `main` (e.g. `claude/roadmap-orchestrator-2`). Work only there. Never open a PR or push other branches unless I ask.
3. Launch worktree-isolated sub-agents on `wp/<ID>` branches (Sonnet by default, Opus only for AI/bot packages) with self-contained prompts: goal, files to read, rules, gates, commit trailers. Prompts start with `git checkout -B wp/<ID> <your branch>`. Merge with `--no-ff`, keep both sides on conflicts.
4. Gate every merge with `npm run gate -- --port <unique>`. Rerun a failing smoke scenario alone with `--only <name>` before changing code. Hold the push until the gate passes. Docs-only commits need no gate.
5. Usage: start no new agent at >=50% of the five-hour window or >=80% weekly; at most two agents at a time. Read usage with `list_events` kinds `["rate_limit_event"]` on this session.
6. Rules: shared sim authoritative; mechanics are systems with client halves; numbers in data modules; every mechanic works for bots and an AI-only `npm run sim` exercises it; original IP only; mulberry32 not `Math.random` in shared code; register protocol messages in `docs/ARCHITECTURE.md`; update ROADMAP and README. Commit raw assets only if CC0; raw packs stay in gitignored `assets-src/`.
7. Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and the new session's `Claude-Session:` URL. Keep my email private. Secrets only via env vars. Keep answers short.

**Start with:** (a) recheck the `services-sticky` smoke flake on a quiet machine; (b) Q.9 melee weapons (convert FBX in `assets-src/melee/`, which I will re-upload if missing, via three.js FBXLoader + GLTFExporter); (c) ask me for the character direction before Q.2-Q.5; (d) then Phase 6 workshop, R0.1 release gate list, loadout presets, the `CommanderAI.place()` iterator bug.
