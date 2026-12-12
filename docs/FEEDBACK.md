# Feedback loop

How a tester's bug report or idea gets to us and what we do with it.

## What the player sees

A small "Report a bug or idea" link in the footer of the menu, and a button on the key-binding screen. The form has a
category (bug, idea, something else), a text box, an optional contact line (an email or handle, only if they want a
reply) and a checkbox "Attach diagnostics" (on by default). Nothing is sent until they press Send.

## What is sent and stored

`POST /feedback` with JSON: `category`, `text` (up to 2000 characters), `contact` (optional, 120), and with the
checkbox: `diag` = game version, browser user agent, graphics preset, map seed, the last 20 console errors, the last 5
server notes (toasts such as "Barracks complete."). No chat, no player names, no IP address. The server keeps only
those fields, adds an id and a time, and drops anything else.

The reports are appended as JSON lines to `FEEDBACK_DIR/feedback.jsonl` (default `./data/`). The file rotates at 1 MB
and the server keeps five files (`feedback.jsonl`, `.1` to `.4`), so it cannot grow past about 5 MB. Limits: 5 reports
per address per 10 minutes, 200 an hour overall, 16 KB per request. Those limits live in memory; the address is never
written anywhere.

## Triage

1. Read new reports: `tail -n 50 data/feedback.jsonl | jq -r '[.ts,.category,.text] | @tsv'` (or open the file).
2. For each real item, open a GitHub issue with the matching template (`.github/ISSUE_TEMPLATE/`): paste the text and
   the `diag` block, drop the contact line unless you need to reply, label `bug` or `idea`, add the report id
   (`id`) so duplicates can be found.
3. Bugs with a console error or a seed are the easiest to reproduce: start a solo match with that seed
   (`window.starfall.game` in the console) or replay it with `npm run sim --seed <n>`.
4. Ideas go to `docs/ROADMAP.md` only after they have an issue and a second voice; do not promise anything in the reply.
5. Delete reports you have handled when you are done; the contact lines are the only personal data in the file, and
   they should not outlive the reply.

## Public tracker and changelog

- Issues: GitHub issues using the bug and idea templates.
- `CHANGELOG.md` lists what changed per release; `docs/RELEASE_NOTES_TEMPLATE.md` is the template for the post that
  goes with each one.
- The server can switch reports off with `DISABLE_FEEDBACK=1`.
