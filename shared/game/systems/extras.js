// Extra combat per profession (DESIGN §17.20): the way each profession fights besides its blade. This system owns what they
// share: charge (earned in melee, spent on the moves), the rank a soldier has opened, the C.2 actions and their price. What
// each profession's moves do is in ../extras/<profession>.js; numbers in ../extras-data.js; how bots play them in ../bot-extras.js.
//
// match.extras (people and bots alike):
//   rank(p) → 0..3, charge(p), prof(p)      set(p, prof, rank)   fix both (the Duel Yard)      clear(p)   as freshly deployed
//   use(p, id) → null | error text          the action, through the action system
//   doses(id) → n, slowed(p)                what poison and Lethargy hold on someone now
//   used { actionId: n }                    how often each move was used
// A module is (match, tools) → { moves: { actionId: (p) => null | error }, tick?, onBlow?, onKill?, clear?, modifyPlayerDamage?, swingTime?, api? }.
// tools: { foes(p, range) → [{ id, kind, obj, pos, d }], hurt(target, n, p, weapon?), stagger(q, s), tell(at, msg), rank, idOf, commit(p, kind, K, land) }.
// Messages out: extra { k, ... } for looks (see docs/ARCHITECTURE.md). snap.sys.extras = [charge, rank, doses on me, slowed (s)].

import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { unitTier, tierOfItems } from '../units-data.js';
import { ACTION_LIST, ACTION_BY_ID, CALM, CHARGE, EXTRAS, EXTRA_ERRORS } from '../extras-data.js';
import aegis from '../extras/aegis.js';
import lifewright from '../extras/lifewright.js';

const MODULES = [aegis, lifewright];
const mean = ([a, b]) => (a + b) / 2;

export default function extras(match) {
  if (match.settings.extras === false || match.settings.guard === false) return { id: 'extras' };
  const states = new WeakMap(), used = {};
  const of = (p) => { let s = states.get(p); if (!s) states.set(p, s = { charge: CHARGE.start, prof: null, rank: 0 }); return s; };
  const idOf = (p) => (p.kind ? p.id : `p${p.id}`);
  const profOf = (p) => of(p).prof ?? p.prof;
  const rank = (p, prof = null) => (EXTRAS[profOf(p)] && (!prof || prof === profOf(p)) ? of(p).rank : 0);
  const live = (p) => !!p?.alive && p.role === 'soldier' && !!p.arsenal;
  const gain = (p, n) => { if (rank(p) > 0) { const s = of(p); s.charge = Math.min(CHARGE.max, s.charge + n); } };

  const tools = {
    rank, idOf, live, gain,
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
    commit: (p, kind, K, land) => (match.guard.swing(p, kind, K, land) ? EXTRA_ERRORS.busy : null),
  };
  const mods = MODULES.map((make) => make(match, tools));
  const moves = Object.assign({}, ...mods.map((m) => m.moves));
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
  match.actions.provide((p) => (p && rank(p) ? EXTRAS[profOf(p)].actions.slice(0, rank(p)) : null));

  const api = match.extras = {
    rank, used, prof: profOf,
    /** Charge now; with `n` it is set (tests, tools). */
    charge(p, n) { if (n !== undefined) of(p).charge = n; return of(p).charge; },
    set(p, prof, n) { const s = of(p); s.prof = EXTRAS[prof] ? prof : 'none'; s.rank = EXTRAS[prof] ? Math.max(0, Math.min(3, n)) : 0; },
    clear(p) { of(p).charge = CHARGE.start; each('clear', p); },
    use: (p, id) => match.actions.use(p, id),
    doses: () => 0, slowed: () => 0,
  };
  for (const m of mods) Object.assign(api, m.api);

  return {
    id: 'extras',
    tick(dt) { each('tick', dt); },
    onSpawn(p) { api.clear(p); },
    onLeave(p) { each('clear', p); },
    onKill(v, killer) { each('onKill', v, killer); each('clear', v); },
    onBlow(p, id, r, sw) {
      if (r === 'hit' || r === 'break') gain(p, CHARGE.blow[unitTier(tierOfItems(p.arsenal?.items)).tier - 1]);
      if (r === 'guard') { const v = match.players.get(+id.slice(1)); if (v) gain(v, EXTRAS[profOf(v)]?.timed ?? CHARGE.timed); }
      each('onBlow', p, id, r, sw);
    },
    swingTime: (mul, p) => mods.reduce((n, m) => (m.swingTime ? m.swingTime(n, p) : n), mul),
    modifyPlayerDamage: (dmg, v, a, weapon, structure) => mods.reduce((n, m) => (m.modifyPlayerDamage ? m.modifyPlayerDamage(n, v, a, weapon, structure) : n), dmg),
    welcome: () => ({ on: 1 }),
    snapshot(p) { return live(p) && rank(p) + api.doses(`p${p.id}`) + api.slowed(p) > 0 ? [Math.round(of(p).charge), rank(p), api.doses(`p${p.id}`), Math.round(api.slowed(p) * 10) / 10] : undefined; },
  };
}
