// Professions (docs/DESIGN.md §17.1, work package N.1a). Each soldier has one profession, chosen at join and locked
// for the match (match.js stores it as p.prof; death and respawn keep it). This system gives it effect:
//   - passive stats through playerStats (professions-data.js `stats`, plus the timed effects below);
//   - an attack tweak through modifyAttack (a tank hits harder up close, a ranged specialist is more accurate far away);
//   - signature actions registered on the C.2 action registry (match.actions) and provided to the soldiers whose
//     profession lists them: they appear on the action bar and work for bots (bots.js PROFESSION_AI).
// Pet professions' actions (summon, command) call into the pets system (systems/pets.js, N.1b: match.pets.action); without
// it (a test that loads only this system) they return PET_STUB_ERROR.
// Taunting reuses the targets the aliens (ai.tp) and bots (bot.target) already honour, like the Vanguard perk.
//
// API: match.professions = { of(p) → id, def(p), has(p, effectId), effects(p) → [ids], taunted(p), used → { actionId: n },
//   counts(team) → { id: n }, handlers }.
// No messages of its own: the choice is the `profession` field of join, the roster entries carry `prof`.

import { PROVOKED } from '../extras-data.js';
import { combineStats } from '../stats.js';

import { WEAPON_COMBAT } from '../combat-data.js';
import { isMelee, isRanged } from '../melee-data.js';
import {
  PROFESSIONS, DEFAULT_PROFESSION, EFFECTS, PROF_FX, ACTION_LIST, PET_STUB_ERROR,
} from '../professions-data.js';
import * as syn from '../synergies.js';
import { describeSynergy } from '../synergies.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function professions(match) {
  const fx = new Map();    // soldier → Map(effect id → { until, next?, by })
  const taunts = new Map(); // soldier → { until, next }
  const used = {};          // action id → times it ran (tools/sim.mjs)
  const live = (p) => !!p && !!p.alive && p.role === 'soldier' && !!p.arsenal;
  const profOf = (p) => PROFESSIONS[p?.prof] ?? PROFESSIONS[DEFAULT_PROFESSION];
  const rnd = (lo, hi, r = match.rnd) => lo + (hi - lo) * r();

  // ---------------------------------------------------------------- timed effects
  function apply(q, id, by = null) {
    if (!live(q) || !EFFECTS[id]) return;
    let m = fx.get(q);
    if (!m) fx.set(q, m = new Map());
    // Race x profession synergies (§17.8): the caster's pairing may stretch the effect or change its ticks.
    const every = id === 'renewal' && by ? syn.fx(by, 'renewalEvery', EFFECTS[id].hot.every) : EFFECTS[id].hot?.every ?? 0;
    const heal = id === 'renewal' && by ? syn.fx(by, 'renewalHeal') : 1;
    m.set(id, { until: match.time + EFFECTS[id].duration * (by ? syn.effectDuration(by, id) : 1), next: match.time + every, every, heal, by });
    match.refreshStats(q);
  }
  const has = (q, id) => (fx.get(q)?.get(id)?.until ?? 0) > match.time;
  function clear(q) {
    if (fx.delete(q) && q.alive) match.refreshStats(q);
    taunts.delete(q);
  }

  function heal(healer, q, amount, source) {
    const before = q.hp;
    q.hp = Math.min(q.maxHp, q.hp + amount);
    const n = q.hp - before;
    if (n <= 0) return 0;
    q.client?.send({ t: 'hit', a: `p${healer.id}`, v: `p${q.id}`, r: 1, n: Math.round(n), w: source, heal: 1 });
    if (q !== healer) healer.client?.send({ t: 'hit', a: `p${healer.id}`, v: `p${q.id}`, r: 1, n: Math.round(n), w: source, heal: 1 });
    match.hook('onHeal', healer, q, n);
    match.hook('onAttack', healer, `p${q.id}`, { r: 1, n }, { weapon: 'mender', source, heal: true });
    return n;
  }

  const allies = (p, radius, self = true) => [...match.players.values()]
    .filter((q) => live(q) && q.team === p.team && (self || q !== p) && dist(q.pos, p.pos) <= radius);

  /** Aliens within reach go for p; so do enemy bots (they get p as their enemy target). */
  function applyTaunt(p) {
    const R = PROF_FX.provoke.radius;
    for (const e of match.entities.values()) {
      const ai = e.ai;
      if (!ai || !e.alive || !e.pos || ai.state === 'return' || dist(e.pos, p.pos) > R) continue;
      ai.tp = p; ai.ts = null;
      ai.thinkAt = Math.min(ai.thinkAt ?? 0, match.time + 0.05);
    }
    for (const q of match.players.values()) {
      if (!q.bot || !q.alive || q.team === p.team || dist(q.pos, p.pos) > R) continue;
      q.bot.target = p.id;
    }
  }

  // ---------------------------------------------------------------- action handlers: (p, ctx) → undefined | error text
  const friendOf = (p, ctx) => (ctx.t?.kind === 'player' ? ctx.t.obj : p);
  const baseDmg = (p, fallback) => WEAPON_COMBAT[p.arsenal.cur]?.dmg ?? fallback;

  const handlers = {
    'prof.aegis.provoke'(p) {
      taunts.set(p, { until: match.time + PROF_FX.provoke.duration, next: 0 });
      applyTaunt(p);
    },
    'prof.aegis.stance'(p) { apply(p, 'stance', p); },
    'prof.aegis.secondwind'(p) {
      if (p.hp >= p.maxHp) return 'need_heal';
      heal(p, p, p.maxHp * PROF_FX.secondWind.frac * syn.fx(p, 'secondWindFrac'), 'prof.aegis.secondwind');
    },
    'prof.lifewright.mend'(p, ctx) {
      const q = friendOf(p, ctx);
      if (!live(q)) return 'bad_target';
      if (q.hp >= q.maxHp) return 'need_heal';
      const F = PROF_FX.mend;
      heal(p, q, rnd(F.heal[0], F.heal[1], match.rnd) * syn.fx(p, 'mendHeal') * match.statsOf(p).heal, ctx.id);
    },
    'prof.lifewright.renewal'(p, ctx) {
      const q = friendOf(p, ctx);
      if (!live(q)) return 'bad_target';
      if (has(q, 'renewal')) return 'need_heal';
      apply(q, 'renewal', p);
    },
    'prof.lifewright.resurrect'(p, ctx) {
      const F = PROF_FX.resurrect;
      let best = null, bd = F.radius;
      for (const q of match.players.values()) {
        if (q.alive || q.team !== p.team || q.role !== 'soldier' || q === p || !q.pos) continue;
        const d = dist(q.pos, p.pos);
        if (d <= bd) { bd = d; best = q; }
      }
      if (!best) return 'No fallen ally in reach.';
      match.spawn(best);
      if (!best.alive) return 'Nowhere to redeploy.';
      const a = (best.id * 2.399) % (Math.PI * 2);
      best.pos.x = p.pos.x + Math.sin(a) * 1.6;
      best.pos.z = p.pos.z + Math.cos(a) * 1.6;
      best.pos.y = match.terrain.heightAt(best.pos.x, best.pos.z) + 0.2;
      best.hp = Math.max(1, best.maxHp * F.hpFrac);
      best.spawnedAt = match.time;
      match.broadcast({ t: 'spawn', id: best.id, pos: [best.pos.x, best.pos.y, best.pos.z].map((v) => Math.round(v * 100) / 100), yaw: best.yaw, items: best.arsenal.items, hp: best.hp, credits: best.credits });
      match.hook('onAttack', p, `p${best.id}`, { r: 1, n: best.hp }, { weapon: 'mender', source: ctx.id, heal: true });
    },
    'prof.herald.chant'(p) { for (const q of allies(p, PROF_FX.chant.radius * syn.fx(p, 'chantRadius'))) apply(q, 'chant', p); },
    'prof.herald.expose'(p, ctx) {
      if (ctx.t?.kind !== 'player') return 'bad_target';
      apply(ctx.t.obj, 'exposed', p);
    },
    'prof.herald.fleet'(p) { for (const q of allies(p, PROF_FX.fleet.radius * syn.fx(p, 'fleetRadius'))) apply(q, 'fleet', p); },
    'prof.ravager.execute'(p, ctx) {
      const F = PROF_FX.execute, t = ctx.t;
      if (!t) return 'no_target';
      const low = t.kind !== 'structure' && t.obj.maxHp > 0 && t.obj.hp / t.obj.maxHp < F.lowHp;
      match.combat.resolveAttack(p, ctx.target, {
        weapon: p.arsenal.cur, source: ctx.id, dmg: baseDmg(p, F.fallbackDmg), dmgMul: F.dmgMul * (low ? F.lowMul : 1), arMul: F.arMul,
      });
    },
    'prof.ravager.frenzy'(p) { apply(p, 'frenzy', p); },
    'prof.deadeye.steady'(p) { apply(p, 'steady', p); },
    'prof.deadeye.pinpoint'(p, ctx) {
      const F = PROF_FX.pinpoint;
      if (!ctx.t) return 'no_target';
      match.combat.resolveAttack(p, ctx.target, {
        weapon: p.arsenal.cur, source: ctx.id, dmg: baseDmg(p, F.fallbackDmg), dmgMul: F.dmgMul, critAdd: F.critAdd, noMiss: true,
      });
    },
  };
  for (const rec of ACTION_LIST) if (PROFESSIONS[rec.id.split('.')[1]]?.pet) handlers[rec.id] = (p, ctx) => (match.pets ? match.pets.action(rec.id, p, ctx) : PET_STUB_ERROR);

  let registered = false;
  function register() {
    if (registered || !match.actions?.register) return;
    registered = true;
    for (const rec of ACTION_LIST) {
      match.actions.register(rec, (p, ctx) => {
        const err = handlers[rec.id](p, ctx);
        if (typeof err === 'string') return err;
        used[rec.id] = (used[rec.id] || 0) + 1;
        return undefined;
      });
    }
    match.actions.provide((p) => (p?.prof ? PROFESSIONS[p.prof]?.actions : null));
  }

  match.professions = {
    of: (p) => profOf(p).id,
    def: profOf,
    has,
    effects: (q) => [...(fx.get(q) ?? [])].filter(([, e]) => e.until > match.time).map(([id]) => id),
    taunted: (p) => !!taunts.get(p),
    used,
    counts(team) {
      const out = {};
      for (const q of match.players.values()) if (q.team === team && q.role === 'soldier' && q.prof) out[q.prof] = (out[q.prof] ?? 0) + 1;
      return out;
    },
    apply,
    handlers,
  };
  register();

  // ---------------------------------------------------------------- hooks
  return {
    id: 'professions',

    tick() {
      register();
      const t = match.time;
      for (const [q, m] of fx) {
        let changed = false;
        for (const [id, e] of m) {
          const hot = EFFECTS[id].hot;
          if (hot && q.alive) while (e.next <= t && e.next < e.until) {
            e.next += e.every;
            heal(e.by ?? q, q, hot.heal * e.heal * match.statsOf(e.by ?? q).heal, `prof.${id}`);
          }
          if (e.until <= t) { m.delete(id); changed = true; }
        }
        if (!m.size) fx.delete(q);
        if (changed && q.alive) match.refreshStats(q);
      }
      for (const [p, s] of taunts) {
        if (t >= s.until || !p.alive) taunts.delete(p);
        else if (t >= s.next) { s.next = t + PROF_FX.provoke.every; applyTaunt(p); }
      }
    },

    onSpawn(p) { register(); clear(p); },
    /** Provoked soldiers do little to anybody but whoever provoked them. */
    modifyPlayerDamage(dmg, v, a) {
      if (!match.extras || !a?.arsenal || !taunts.size) return dmg;
      for (const p of taunts.keys()) if (p !== v && p.team !== a.team && p.team === v.team && p.alive && dist(p.pos, a.pos) <= PROF_FX.provoke.radius) return dmg * PROVOKED;
      return dmg;
    },
    onLeave(p) { fx.delete(p); taunts.delete(p); },
    onKill(victim) { clear(victim); },

    playerStats(stats, p) {
      if (!p?.prof || !PROFESSIONS[p.prof]) return stats;
      let out = syn.applyStats(combineStats(stats, PROFESSIONS[p.prof].stats), p);
      const m = fx.get(p);
      if (m) for (const [id, e] of m) {
        if (e.until <= match.time || !EFFECTS[id].stats) continue;
        out = combineStats(out, EFFECTS[id].stats);
        const extra = syn.effectStats(p, id);   // the holder's pairing may reshape its own Iron Stance / Frenzy
        if (extra) out = combineStats(out, extra);
      }
      return out;
    },

    modifyAttack(info, a, targetId) {
      let { dmgMul, arMul } = info;
      if (a?.prof && a.arsenal) {   // race x profession synergies (§17.8): Rage while Frenzy lasts, Entrenched aim
        if (has(a, 'frenzy')) dmgMul *= syn.rageMul(a, a.hp / a.maxHp);
        if (isRanged(info.weapon)) arMul *= syn.entrenchMul(a, match.combat.stillFor(a), match.combat.stillFor(a) < 0.1);
      }
      const A = a?.prof && a.arsenal ? PROFESSIONS[a.prof]?.attack : null;
      if (!A || (!A.close && !A.far && !A.melee && !A.ranged)) return dmgMul === info.dmgMul && arMul === info.arMul ? info : { ...info, dmgMul, arMul };
      // By weapon kind (N.2a): a tank is better with melee weapons, a ranged specialist with ranged ones.
      const kind = isMelee(info.weapon) ? A.melee : isRanged(info.weapon) ? A.ranged : null;
      if (kind) { dmgMul *= kind.dmgMul ?? 1; arMul *= kind.arMul ?? 1; }
      // By distance to the target.
      const t = match.combat.resolve(targetId);
      if (t?.pos) {
        const d = dist(t.pos, a.pos);
        const r = A.close && d <= A.close.range ? A.close : A.far && d >= A.far.range ? A.far : null;
        if (r) { dmgMul *= r.dmgMul ?? 1; arMul *= r.arMul ?? 1; }
      }
      return dmgMul === info.dmgMul && arMul === info.arMul ? info : { ...info, dmgMul, arMul };
    },

    /** Ranged settle time (combat.js settleLeft): a ranged specialist is ready sooner after stopping. */
    rangedSettle(seconds, p, weapon) {
      if (!p?.prof || !isRanged(weapon)) return seconds;
      return seconds * (PROFESSIONS[p.prof]?.attack?.ranged?.settleMul ?? 1) * syn.settleMul(p);
    },

    /** Race x profession synergies (§17.8): cooldowns and the cast, range and cast break of profession actions. */
    actionCooldown(seconds, p, id) { return p?.prof ? syn.cooldownFor(seconds, p, id, p.maxHp > 0 ? p.hp / p.maxHp : 1) : seconds; },
    actionParam(value, p, id, key) { return p?.prof ? syn.actionValue(p, id, key, value) : value; },

    /** This soldier's own pairing, for the stat sheet: welcome.sys.professions = { syn: { key, tier, name, text, ... } }. */
    welcome(p) {
      const d = p?.prof ? describeSynergy(p.race, p.prof) : null;
      return d ? { syn: d } : undefined;
    },
  };
}
