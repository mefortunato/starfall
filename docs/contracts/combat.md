# Contract: Phase C (combat, DESIGN §16)

**Superseded in part on 2026-12-23 (DESIGN §16.9).** Tab-target combat is gone. `match.combat` now is: `idOf, resolve, setTarget, targetOf` (the Tab mark),
`fight, engagedOf, disengage` (the enemy last attacked), `foeOf` (whom pets go for), `inCombat, eyeOf, aimPoint, mend, closestHostile, canAttack, rating,
hitChance` (turrets), `resolveAttack, turretFire, tick, clear, stillFor, stunned, stats`; see the header of `shared/game/combat.js`. There is no
`setAttack`, `engage`, `attacking` or `settleLeft`, and no `attack`, `combat` or `aimmode` message. Snapshot `me` = `[hp, credits, respawn, deploy, engagedOf, inCombat]`.
The target ids and hooks below still hold.

Wave 1 is C.1 alone (combat core). C.2 (actions), C.3 (personal perks) and C.4 (client) build on the C.1 API below;
their own contracts are added here before wave 2 starts.

## Target ids

One string id for anything that can be targeted:
- `p<playerId>` a soldier (`p12`), `s<structureId>` a structure (`s34`), and match entities keep their own ids
  (aliens `a<n>`, decoys `d<n>`, walls `w<n>`).
- `match.combat.idOf(obj)` → id; `match.combat.resolve(id)` → `{ kind: 'player'|'structure'|'entity', obj, team, pos,
  alive }` or null.

## Client → match

| t | Fields | Meaning |
|---|---|---|
| target | id (string) or null | Select or clear the target. Validated: exists, alive, not your own body, within `COMBAT.selectRange`, not cloaked (unless within reveal range). Friendly targets are allowed (heals, buffs). |
| attack | on (bool) | Auto-attack on/off. Turns off by itself when the target dies, is cleared, or becomes invalid; pauses (stays on) while out of range or line of sight. |
| reload, sel | (as before) | Manual reload; select the held weapon. |
| ~~fire~~ | — | Removed. |

## Match → client

| t | Fields | Meaning |
|---|---|---|
| target | id or null, ok (bool), reason? | Your target changed (confirmation, or the server cleared it: died, out of select range, cloaked). |
| hit | a (attacker id), v (victim id), r (0 miss, 1 hit, 2 crit), n (amount, rounded), w (weapon or action id) | Sent to the attacker and to the victim if it's a player: floating combat text and the combat log. |
| shot | a, v, w, r | Broadcast to everyone within `COMBAT.visualRange` of the attacker (not the attacker, who has `hit`): draw the tracer/muzzle/impact. Replaces the old `shot` (o/e coordinates). Turrets send it too (a = `s<id>`). |

Snapshot: `me` gains two fields: `me[4]` = your target id or null, `me[5]` = auto-attack on (1/0). (Superseded by C.2, DESIGN 16.8: `me[4]` is now the fighting target, `me[6]` the in-combat flag; see the ARCHITECTURE protocol table.) Other players'
targets are not sent.

## Rules (C.1)

- Auto-attack: every weapon attack interval (× 1 / `fireRate` stat), if the target is valid, in weapon range and in line
  of sight (`match.trace` from the attacker's eye to the target's centre/chest; structures and walls block), consume one
  round (`arsenal`), resolve the attack. Empty magazine → automatic reload.
- Resolve: `hitChance = clamp(base + (AR − DEF) × k, minHit, maxHit)`; on hit, crit with `crit` chance for ×`critMul`;
  damage = uniform roll in the weapon's `[min, max]` × existing multipliers (`dmgPlayers`/`dmgStructures` of the
  attacker, `dmgTaken` of the victim, system `modifyPlayerDamage`/`modifyStructureDamage`, structure multiplier,
  shields). Structures are always hit (no miss roll). Rolls use a seeded RNG (`mulberry32` from the match seed), never
  `Math.random()`.
- AR = weapon `ar` × attacker stat `ar` (+ race bonus). DEF = victim stat `def` (additive) + race size modifier +
  movement bonus (victim horizontal speed above `COMBAT.moveDefFrom`) + cover (line partly blocked near the victim) .
  Aliens and decoys have `def` in their data (aliens-data.js / abilities-data.js read through `resolve()`).
- Projectile weapons (launcher) still spawn their projectile toward the target for visuals, but the hit is decided by
  the roll; on a hit, splash (`match.blast`) centres on the target; on a miss it lands near it.
- Turrets: choose targets as today (`turretTargets` hook), then resolve with the same rolls (`turret` AR in data).
- Bots: they set a target and auto-attack through the same API (`match.combat.setTarget(p, id)`,
  `match.combat.setAttack(p, on)`); their aim error is replaced by the rolls. C.1 makes the minimal bots.js change to
  keep AI matches working; C.5 rewrites bot combat.

## Stats (extends `shared/game/stats.js`)

New keys with neutral defaults: `ar` (multiplier, 1), `def` (additive, 0), `crit` (additive chance, 0),
`critMul` (multiplier on crit damage, 1). Existing `spread` maps to AR: `ar × (1 / spread)` until items are retuned in C.6.

## Server API (for C.2 actions, C.3 perks, C.5 bots)

```js
match.combat = {
  idOf(obj), resolve(id),
  setTarget(p, id) → null | error string,  targetOf(p) → id | null,
  setAttack(p, on),  attacking(p) → bool,
  canAttack(p, id, range) → null | reason ('range' | 'los' | 'invalid'),
  hitChance(attacker, targetId, { arMul = 1, arAdd = 0 } = {}) → 0..1,
  resolveAttack(attacker, targetId, { weapon, dmg: [min, max] | null, dmgMul = 1, arMul = 1, critAdd = 0,
                                      noMiss = false, source = 'auto' | actionId }) → { r, n },
}
```
`resolveAttack` applies damage, sends `hit`/`shot`, and calls the system hook `onAttack(attacker, targetId, result,
info)` (reduce-free notification; replaces `onFire`). A reduce hook `modifyAttack(info, attacker, targetId)` lets
systems change `{ dmgMul, arMul, critAdd, noMiss }` before the roll (replaces `modifyShot`).

## Data

`shared/game/combat-data.js`:
```js
export const COMBAT = { base, k, minHit, maxHit, critBase, critMul, selectRange, visualRange, moveDefFrom, moveDefPer,
  coverDef, raceDef: { terran, graven, lumen, kestrel }, turret: { ar } };
export const WEAPON_COMBAT = { pistol: { interval, dmg: [min, max], range, ar }, carbine: {...}, scatter: {...},
  rail: {...}, launcher: {...}, mender: { interval, heal: [min, max], range } };
```
Numbers are a first pass tuned so time-to-kill with the starting pistol is about what it was, and AI matches still end in
20–30 minutes.

## Wave 2: actions (C.2), personal perks (C.3), client (C.4)

### Action ids and records (C.2 `shared/game/actions.js`, data in `actions-data.js`)

Every action has a string id and a record:
```js
{ id: 'carbine.burst', name: 'Burst Volley', kind: 'weapon'|'program'|'utility'|'perk'|'gear'|'basic',
  icon: 'burst',              // icon key the client maps to an SVG/glyph (no image assets needed)
  target: 'enemy'|'friendly'|'self'|'ground'|'any', range: m|null, los: true|false,
  cooldown: s, gcd: true|false, cast: s (0 = instant), castBreak: 'move'|'damage'|'both'|null,
  cost: { ammo?: n, charge?: 1 },   // charge: one utility charge
  requires: { weapon?: id, item?: base id, perk?: id, tech?: structure id },
  desc: '…' }
```
Ids: weapon specials `<weapon>.<name>` (`carbine.burst`, `carbine.suppress`, `scatter.pointblank`, `scatter.concuss`,
`rail.aimed`, `rail.overload`, `launcher.demolition`, `launcher.shrapnel`, `pistol.quickdraw`, `mender.surge`,
`grenade.throw`); programs and utilities reuse their item base ids (`program.blink`, `utility.stim`, …); perk actions
`perk.<line>.<name>` (C.3); gear-granted actions `gear.<name>`; basics: `basic.reload`.

Server API (C.2):
```js
match.actions = {
  get(id) → record,  available(p) → [ids]            // what p can use now (weapon held, item equipped, perk owned…)
  use(p, id, targetId|null, ground: [x, z]|null) → null | error string   // validates everything; bots use it too
  readyAt(p, id) → match time,  gcdUntil(p) → match time,  casting(p) → { id, until } | null,
  register(record, handler)                          // C.3 registers perk actions; handler(p, ctx) runs the effect
}
```
Effects use `match.combat.resolveAttack` / `hitChance` and existing systems (abilities.js keeps owning the program and
utility effects; C.2 calls into it).

Wire:
- client → match `{ t: 'action', id, target?: targetId, at?: [x, z] }`; `{ t: 'cancel' }` cancels a cast.
- match → user `{ t: 'actions', list: [{ id, readyAt }], gcd }` when availability or cooldowns change (not per tick);
  `{ t: 'cast', id, until }` start (until = null: cast ended or broken, with `why`).
- match → nearby `{ t: 'act', a: attackerId, id, v?: targetId, at?: [x, z] }` for visuals (C.4 / visual phase).

### Personal perks (C.3, rebuilt as the roguelike draft in Track R; system id `pperks`; DESIGN §16.5)

- Per player, per match: XP from kills (`onKill`), assists, structure damage, healing/repair, revives, alien kills
  (`onAlienKilled`); +30% catch-up below the team's average level. 20 levels; every level from 2 queues one pick of 3
  cards (role, build and wild slots, seeded by match seed, soldier, level and rerolls used). Data in `personal-perks-data.js`
  (`CARDS`, `BUFFS`, `PERK_ACTIONS`); the bots' card scoring in `bot-perks.js` with weights `BOT_PERKS` in `bots-data.js`.
- Card effects go through `playerStats`, `modifyAttack`, `modifyPlayerDamage` (shields), `actionCooldown` (Echo),
  `petMods` (pets system hook) and the trigger kinds handled once in the system; the eight perk actions keep their ids
  (`perk.breacher.charge` ...) and are unlocked by a card (`requires.perk` = the card id).
- `match.pperks = { level, xp, next, owned → [ids, stacks repeat], has(p, id), stacks, tags(p, tag), keystones, offer(p),
  queued(p), rerolls(p), pick(p, index) → null|error, reroll(p) → null|error, grant(p, id) (tests and tools), score(p, id),
  addXp(p, amount, source?), actions(p), shield(p), xpStats, handlers }`. `match.actions.resetCooldown(p, id)` was added
  for the `onKillReset` trigger.
- Wire: client → match `{ t: 'pperk', pick: 0..2 }`, `{ t: 'pperkReroll' }`; match → user `{ t: 'pperks', level, xp,
  next, owned, offer, queued, rerolls }` on a level-up, pick or reroll (XP at most once a second); `welcome.sys.pperks`
  has the same. Bots pick at once and never leave picks queued; people pick when they like.

### Client (C.4)

Uses only the messages above plus `me[4]`/`me[5]`. Key bindings (DESIGN §16.1): action slots `1`–`9`, `R`, `F`, `V`,
`B`, `G`; layout `{ [key]: actionId | itemUid | null }` saved in localStorage per player and soldier style; drag from an
action list (from `actions` message) onto slots; a key-binding screen remaps every key.

### C.2 as built

- Error codes from `match.actions.use`: `over dead unknown unavailable casting gcd cooldown no_target bad_target range los ammo reloading charge no_reload bad_ground need_heal`; an effect may return its own text (e.g. abilities.js "No room to blink"). The `action` message answers failures with `{ t: 'err', m, id, code }`.
- Handler ctx: `{ p, id, rec, t (resolved target), target / targetId (id), ground, weapon, fx, plan }`; handlers run once, when a cast completes. A handler returns an error string or nothing (`{ ammo: n }` overrides ammo spent). Cooldown and GCD start only on success; a broken cast costs nothing.
- `match.actions` also has `cancel(p)`, `provide(fn)` (fn(p) → ids owned), `applyStatus(p, id)` / `hasStatus(p, id)`; a reduce hook `actionCooldown(seconds, p, id)` lets systems reshape cooldowns. Record extensions: `kinds`, `targetOptional`, `params`, `requires.carry`.
- Items grant actions with an `action` field on the base (`implant.adrenal` gives `gear.adrenal_surge`, `implant.mender` gives `gear.field_patch`, `armor.graven` gives `gear.shockwave`).
