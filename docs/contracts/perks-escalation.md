# Contract: Phase 2 wave 2 (XP and perks, escalation, Hive Tyrant)

Builds on `docs/contracts/aliens.md` (merged: `match.aliens`, `onAlienKilled(alien, killer, team)`, `match.threat ?? 1`).

## XP and perks (P2.4, system id `perks`)

- Team alien XP: every alien kill credited to a team (`onAlienKilled` team ≠ null) gives that team XP = the alien type's
  XP value (aliens-data.js) × catch-up (+40% per level behind the other team). 10 levels; XP to the next level rises ~20%
  per level (numbers in `perks-data.js`).
- Perk cards: 4 branches (assault, bastion, hunter, logistics; DESIGN §7.3) with ids like `assault.dmg`. Each level the
  team's commander is offered 3 cards (4 with the Xenoscope module: `match.teamModules?.(t).extraPerkCard`), has 20 s to
  pick, else the best-scoring card is auto-picked. Teams without a human commander pick by the same score at once.
  Two cards of one branch unlock its capstone at level 5 or 10; capstones of different branches exclude each other.
- Effects through existing hooks (`playerStats`, `structureCost`, `structureMaxHp`, `teamIncome`, `modifyPlayerDamage`,
  …). A respawn-time hook may be added to `match.js` by P2.4 (generic: `respawnDelay(seconds, p)`).
- API: `match.perks = { level(t), xp(t), owned(t) → [ids], has(t, id), pick(t, id) → null|error, offer(t) → cards|null,
  score(t, id) }` (the AI package P2.8 uses `score`).

Wire (registered in docs/ARCHITECTURE.md):
- client → match `{ t: 'perk', id }`: the team's commander picks an offered card.
- match → team `{ t: 'xp', team, level, xp, next }`: on change, at most once a second.
- match → team `{ t: 'perks', team, offer: [{ id, branch, name, desc, capstone }], until }`: cards offered (until = match
  time of the auto-pick).
- match → everyone `{ t: 'perks', team, picked: { id, branch, name, desc, capstone }, level, owned: [ids] }`: a pick.
- `welcome.sys.perks = { teams: [{ level, xp, next, owned }, { … }], offer: […]|null, until }`.

## Escalation (P2.5, system id `escalation`; replaces `systems/overtime.js`)

- `match.threat` goes 1 → 8, one step every 3 min (2 on High pressure, 4 on Low: `match.settings.pressure` = 'low' |
  'normal' | 'high', default 'normal'). Aliens already scale with `match.threat` (P2.1).
- Threat 5+: a raid every 2 min: a pack spawns at the map edge and marches at the leading team
  (`match.aliens.spawn(type, x, z, { march: { x, z }, threat })`). Leader = the team holding more Control Fields (Phase 3;
  until then: the team with the higher alien level, then more structures).
- Threat 7: Hive Surge: sets `match.lateGame = true` (AI commanders go all in) and structures take escalating damage
  like overtime did, so every match ends by about 30 min.
- Wire: match → everyone `{ t: 'threat', level, next }` (next = match time of the next step) on each step and in
  `welcome.sys.escalation = { level, next }`; alerts use the built-in `alert` message.

## Hive Tyrant (P2.6, `shared/game/tyrant.js`)

- The lair nest's tyrant sleeps until threat 4, then wakes; ground slam (area damage + knock-back) and summons Skitters;
  on death drops a guaranteed Tier 4 item crate (via `match.inventory.spawnCrate` and `rollItem`) plus normal XP.
- Wire: reuses `alienatk` kind `'slam'` and `'summon'`; `{ t: 'alert', m }` when it wakes and dies.
