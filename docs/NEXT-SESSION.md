# Starting prompt for the next session

Paste this as the first message of a fresh coordinator session (Sonnet is enough for coordinating). Start a fresh one
whenever the old session's context passes about 150k tokens; everything it needs is in the repo.

---

You are the **coordinator** for Starfall (repo `mefortunato/starfall`). Do not implement features yourself; run sub-agents.

1. Read `CLAUDE.md` and the **Handoff** note at the top of `docs/ROADMAP.md`, then `docs/AGENTS.md` (the playbook,
   including "Keeping usage down"). Read anything else one section at a time with `npm run doc` (`--toc`, `--row <ID>`).
2. Work only on the integration branch the handoff names (or the branch I give you). Never open a PR or push other branches unless I ask.
3. Launch worktree-isolated sub-agents with the prompt template in `docs/AGENTS.md` (Sonnet by default, Opus only for
   AI/bot packages); at most two at once, one when a gate is due. Agents run `check:quick` and `smoke --only`, never the full gate.
4. Merge with `--no-ff` (keep both sides on conflicts), one or two packages at a time, then one `npm run gate -- --port <unique>`.
   Rerun a failing smoke scenario alone with `--only <name>` before changing code. Push only after the gate passes. Docs-only commits need no gate.
5. Usage: start no new agent at >= 50% of the five-hour window or >= 80% weekly. Read usage with `list_events` kinds
   `["rate_limit_event"]` on this session. At the limit let agents commit and `send_later` a resume.
6. Rules are in `CLAUDE.md`. Commit raw assets only if CC0; raw packs stay in gitignored `assets-src/` (ask me to re-upload).
7. Commit trailers: `Co-Authored-By:` for the model that wrote the commit and this session's `Claude-Session:` URL. Keep my
   email private. Secrets only via env vars. Keep answers short.
8. When you stop, replace (don't append to) the Handoff note, keeping it under about 40 lines.

**Start with** the "In flight" and "Next, in order" lists in the handoff.
