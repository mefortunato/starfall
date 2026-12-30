// Extra combat per profession (DESIGN §17.20): the way each profession fights besides its blade. This system owns what they
// share: charge (earned in melee, spent on the moves), the rank a soldier has opened, the C.2 actions and their price. What
// each profession's moves do is in ../extras/<profession>.js; numbers in ../extras-data.js; how bots play them in ../bot-extras.js.
//
// match.extras (people and bots alike):
//   rank(p) → 0..3, charge(p), prof(p)      set(p, prof, rank)   fix both (the Duel Yard)      clear(p)   as freshly deployed
//   use(p, id) → null | error text          the action, through the action system
//   doses(id) → n, slowed(p)                what poison and Lethargy hold on someone now
//   used { actionId: n }                    how often each move was used
// A module is (match, tools) → { moves: { actionId: (p) => null | error }, api?, tick?, onBlow?, onKill?, clear?, gain? (charge about to be
// earned), and any of the match hooks swingTime, playerStats, moveCheck, modifyAttack, onAttack, modifyPlayerDamage }.
// tools: { foes(p, range) → [{ id, kind, obj, pos, d }], hurt(target, n, p, weapon?), stagger(q, s), tell(at, msg), mod(p, key), rank, idOf, commit(p, kind, K, land) }.
// Messages out: extra { k, ... } for looks (see docs/ARCHITECTURE.md). snap.sys.extras = [charge, rank, doses on me, slowed (s)].

import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { unitTier, tierOfItems, tierOfWeapon } from '../units-data.js';
import { ACTION_LIST, ACTION_BY_ID, CALM, CHARGE, EXTRAS, RANKS,  FOLLOW_BLOW, EXTRA_ERRORS } from '../extras-data.js';
import { outfit } from '../arms-data.js';
import aegis from '../extras/aegis.js';
import lifewright from '../extras/lifewright.js';
import ravager from '../extras/ravager.js';
import herald from '../extras/herald.js';
import beastcaller from '../extras/beastcaller.js';
import dronewright from '../extras/dronewright.js';
import deadeye from '../extras/deadeye.js';

const MODULES = [aegis, lifewright, ravager, herald, beastcaller, dronewright, deadeye];
const BOSSES = new Set(['hoarfur', 'broodmother', 'tyrant', 'warden']);
const mean = ([a, b]) => (a + b) / 2;

export default function extras(match) {
  if (match.settings.extras === false || match.settings.guard === false) return { id: 'extras' };
  const states = new WeakMap(), used = {};
  const of = (p) => { let s = states.get(p); if (!s) states.set(p, s = { charge: CHARGE.start, prof: null, rank: 0 }); return s; };
  const idOf = (p) => (p.kind ? p.id : `p${p.id}`);
  const profOf = (p) => of(p).prof ?? p.prof;
  const rank = (p, prof = null) => (EXTRAS[profOf(p)] && (!prof || prof === profOf(p)) ? of(p).rank : 0);
  const live = (p) => !!p?.alive && p.role === 'soldier' && !!p.arsenal;
  const gain = (p, n) => { if (rank(p) > 0) { const s = of(p); s.charge = Math.min(CHARGE.max, s.charge + pass('gain', n * tools.mod(p, 'charge'), p)); } };

  const tools = {
    rank, idOf, live, gain,
    /** What p's perk cards make of number `key` (personal-perks-data.js fx). */
    mod: (p, key) => match.pperks?.mod?.(p, key) ?? 1,
    tell: (at, msg) => match.broadcast({ t: 'extra', ...msg }, (q) => !q.pos || (q.pos.x - at.x) ** 2 + (q.pos.z - at.z) ** 2 <= COMBAT.visualRange ** 2),
    /** Enemy soldiers and creatures within `range`, nearest first. */
    foes(p, range) {
      const out = [], add = (id, kind, obj) => { const d = Math.hypot(obj.pos.x - p.pos.x, obj.pos.z - p.pos.z); if (d <= range + (obj.radius ?? 0)) out.push({ id, kind, obj, pos: obj.pos, d }); };
      for (const q of match.players.values()) if (live(q) && q.team !== p.team) add(`p${q.id}`, 'player', q);
      for (const e of match.entities.values()) if (e.alive && e.pos && e.team !== p.team && e.targetable !== false) add(e.id, 'entity', e);
      return out.sort((a, b) => a.d - b.d);
    },
    /** Take `n` of a soldier's health from a target; creatures lose as much more as a blade takes from them. */
    hurt(t, n, p, weapon = p.arsenal.cur) {
      if (t.kind === 'player') return match.damagePlayer(t.obj, n / COMBAT.pvpDamage, p, weapon);
      const U = unitTier(tierOfItems(p.arsenal.items));
      return match.damageEntity(t.obj, n * mean(WEAPON_COMBAT[U.weapon].dmg) / U.swings.light.dmg, p, weapon);
    },
    /** Stagger soldier q, unless they only just stood staggered. Returns the seconds. */
    stagger(q, seconds) {
      if (match.guard.of(q).staggerUntil + CALM > match.time) return 0;
      match.guard.stagger(q, seconds);
      return seconds;
    },
    /** A move with a windup everyone can see: it takes the place of a swing (guard.js). */
    /** Soldier p was moved by a move: their client is told where they are. */
    gone: (p) => p.client?.send({ t: 'correct', p: [p.pos.x, p.pos.y, p.pos.z].map((v) => Math.round(v * 100) / 100) }),
    commit: (p, kind, K, land) => (match.guard.swing(p, kind, K, land) ? EXTRA_ERRORS.busy : null),
  };
  const mods = MODULES.map((make) => make(match, tools));
  const moves = Object.assign({}, ...mods.map((m) => m.moves));
  const pass = (hook, v, ...a) => mods.reduce((x, m) => (m[hook] ? m[hook](x, ...a) : x), v);
  const each = (hook, ...a) => { for (const m of mods) m[hook]?.(...a); };

  function run(p, id) {
    const s = of(p), price = ACTION_BY_ID[id].charge;
    if (match.guard.frozen || match.guard.staggered(p)) return EXTRA_ERRORS.busy;
    if (s.charge < price) return EXTRA_ERRORS.charge;
    const err = moves[id](p);
    if (err) return err;
    s.charge -= price;
    used[id] = (used[id] || 0) + 1;
    return undefined;
  }
  for (const rec of ACTION_LIST) match.actions.register(rec, (p) => run(p, rec.id));
  match.actions.provide((p) => (p && rank(p) ? EXTRAS[profOf(p)].actions.slice(0, rank(p)).filter(Boolean) : null));

  const api = match.extras = {
    /** What decides which weapons p may carry (arms-data.js). */
    who: (p) => ({ prof: profOf(p), rank: rank(p) }),
    rank, used, prof: profOf,
    /** Charge now; with `n` it is set (tests, tools). */
    charge(p, n) { if (n !== undefined) of(p).charge = n; return of(p).charge; },
    set(p, prof, n) { const s = of(p); s.prof = EXTRAS[prof] ? prof : 'none'; s.rank = EXTRAS[prof] ? Math.max(0, Math.min(3, n)) : 0; match.refreshStats(p); },
    clear(p) { of(p).charge = CHARGE.start; each('clear', p); },
    /** A timed guard of v stopped something other than a blade (a beast's teeth). */
    timed(v) { gain(v, (EXTRAS[profOf(v)]?.timed ?? CHARGE.timed) * tools.mod(v, 'timed')); },
    /** The id p last landed a swing on, for a few seconds: what a pet goes after. */
    lastBlow(p) { const s = of(p); return s.blowAt > match.time - FOLLOW_BLOW ? s.blow : null; },
    use: (p, id) => match.actions.use(p, id),
    doses: () => 0, slowed: () => 0,
  };
  for (const m of mods) Object.assign(api, m.api);
  // a veiled soldier is as hard to find as a cloaked one, for everybody who asks
  const hidden = match.abilities?.isCloaked;
  if (match.abilities) match.abilities.isCloaked = (p) => hidden(p) || api.veiled(p); else match.abilities = { isCloaked: api.veiled };

  /** A normal match: level and buildings open ranks (the yard fixes them with set()). */
  function promote(p) {
    const s = of(p), R = RANKS[s.rank];
    if (s.prof !== null || !R || !EXTRAS[p.prof] || !match.pperks || match.pperks.level(p) < R.level || (R.needs && !match.teams[p.team].tech.has(R.needs))) return;
    s.rank++;
    match.refreshStats(p);
    if (p.alive && match.pets?.of(p)) match.pets.renew(p);      // it grows where its owner stands
    p.client?.send({ t: 'extra', k: 'rank', n: s.rank });
    each('onRank', p, s.rank);
  }

  return {
    id: 'extras',
    observe: true, // spectators see it (index.js)
    tick(dt) {
      if (match.tickCount % 10 === 0 || match.tickCount === undefined) for (const p of match.players.values()) if (p.role === 'soldier') promote(p);
      each('tick', dt);
    },
    onAlienKilled(a, killer) { if (killer?.arsenal && tierOfWeapon(killer.arsenal.cur)) gain(killer, BOSSES.has(a.type) ? CHARGE.boss : CHARGE.creature); },
    loadout: (l, p) => outfit(l, api.who(p)),
    onSpawn(p) { api.clear(p); },
    onLeave(p) { each('clear', p); },
    onKill(v, killer) { each('onKill', v, killer); each('clear', v); },
    onBlow(p, id, r, sw) {
      Object.assign(of(p), { blow: id, blowAt: match.time });
      if (r === 'hit' || r === 'break') gain(p, CHARGE.blow[unitTier(tierOfItems(p.arsenal?.items)).tier - 1]);
      if (r === 'guard') { const v = match.players.get(+id.slice(1)); if (v) api.timed(v); }
      each('onBlow', p, id, r, sw);
    },
    onAttack(...a) { each('onAttack', ...a); },
    swingTime: (mul, p) => pass('swingTime', mul, p),
    playerStats: (s, p) => pass('playerStats', s, p),
    moveCheck: (ok, p) => pass('moveCheck', ok, p),
    modifyAttack: (info, p, id) => (p?.arsenal ? pass('modifyAttack', info, p, id) : info),
    modifyPlayerDamage: (dmg, v, a, weapon, structure) => pass('modifyPlayerDamage', dmg, v, a, weapon, structure),
    welcome: () => ({ on: 1 }),
    snapshot(p) { return p.role === 'soldier' && rank(p) + api.doses(`p${p.id}`) + api.slowed(p) > 0 ? [Math.round(of(p).charge), rank(p), api.doses(`p${p.id}`), Math.round(api.slowed(p) * 10) / 10] : undefined; },
  };
}
