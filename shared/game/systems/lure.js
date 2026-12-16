// Lure (N.5c, DESIGN §17.11-17.12): a free action of every soldier that pulls ONE Vey from a Brood camp or a home or flank
// nest, so one soldier can take a camp or a nest in pieces. Numbers: ../camps-data.js CAMPS.lure (the same rules for nests;
// which nest kinds: ../nests.js NESTS.lure). The forced target lives in the alien brain (alien.lure, alien-brain.js think).
//
// - The action `basic.lure` (C.2 action engine: range and line of sight checked there, the cooldown and global cooldown
//   too) acts on the AIM target (DESIGN §16.8). Only a camp mob (campRole 'mob') or a pack member of a lure-able nest that
//   can walk: never a camp boss, a Broodmother, the Hive Tyrant or any centre-lair creature, a raider, a soldier, a pet, a
//   structure or anything of the other team. Refused while a mob the caster lured is alive within `busyRange`.
// - Effect: for `holdSeconds` the mob's target is the caster; it leaves its slot and walks to the caster (a spitter stops
//   at its own range). After the hold it uses normal aggro. If the caster dies or is farther than `dropRange` from the
//   mob's slot it walks home (and heals) at once. It fights alone: camps do not count its fight (or its death) as the
//   camp's fight farther than `provokeRadius` from the boss (systems/camps.js), and a nest calls only the mates near it
//   (systems/aliens.js callHelp). A `splashAlert` roll may wake the nearest idle neighbour within its radius.
//
// API (match.lure): check(p, alien) → null | refusal text, luredBy(p) → [aliens], isLured(a), stats.
// Messages: the action goes out as the C.2 `action` message (refusals as `err` with `id: 'basic.lure'`); the pull itself is
//   the `act` event of the action engine (its tether look) plus lure { k: 'pull', v (alien id), a (caster id), s (hold
//   seconds) } for the "Lured" nameplate; lure { k: 'alert' | 'drop', v, a? | why? } to soldiers near the mob (a neighbour
//   woke; a lured mob gave up and walks home: why 'dead' | 'far' | 'idle').

import { mulberry32 } from '../../terrain.js';
import { CAMPS, ACTION_LIST, LURE_ID, LURE_TEXT as T } from '../camps-data.js';
import { NESTS } from '../nests.js';
import { COMBAT } from '../combat-data.js';

const D = CAMPS.lure;

export default function lure(match) {
  const rnd = mulberry32((match.seed ^ D.seedXor) >>> 0);
  const lured = new Set(); // aliens with a live .lure record
  const stats = { lures: 0, botLures: 0, refused: {}, alerts: 0, drops: 0, kills: 0, botKills: 0, byKind: { camp: 0, home: 0, flank: 0 } };

  const nestOf = (a) => match.aliens?.nestOf?.(a) ?? null;
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const homeOf = (a) => ({ x: a.ai?.hx ?? a.pos.x, z: a.ai?.hz ?? a.pos.z });

  /** Why soldier p cannot lure alien `a` (an entity), or null. Range and sight are the action engine's. */
  function check(p, a) {
    if (!a || a.kind !== 'alien') return T.notAlien;
    if (!a.alive) return T.notAlien;
    if (a.dormant) return T.dormant;
    if (a.campRole === 'boss') return T.boss;
    if (a.type === 'broodmother') return T.core;
    if (a.type === 'tyrant' || a.type === 'warden' || a.type === CAMPS.boss) return T.boss;
    if (a.campRole !== 'mob') {
      const n = nestOf(a);
      if (!n) return T.wild;
      if (n.kind === 'lair') return T.lair;
      if (!NESTS.lure.includes(n.kind)) return T.wild;
    }
    if (!(a.def?.speed > 0)) return T.core;
    if (a.lure && a.lure.by !== p && match.time < a.lure.until) return T.already;
    if (a.ai?.state === 'return') return T.returning;
    for (const o of lured) {
      if (o !== a && o.alive && o.lure?.by === p && flat(o.pos, p.pos) < D.busyRange) return T.busy;
    }
    return null;
  }

  /** The members of a's group (camp ring, or the nest's pack that can walk), a excluded. */
  function neighbours(a) {
    if (a.campRole === 'mob') {
      const camp = match.camps?.sites?.find((c) => c.id === a.camp);
      return camp ? [...camp.mobs].filter((m) => m !== a && m.alive) : [];
    }
    const n = nestOf(a);
    return n ? [...n.members].filter((m) => m !== a && m.alive && m.def.speed > 0) : [];
  }

  function broadcastNear(msg, at) {
    const R2 = COMBAT.visualRange ** 2;
    match.broadcast(msg, (q) => !q.pos || (q.pos.x - at.x) ** 2 + (q.pos.z - at.z) ** 2 <= R2);
  }

  /** The Lure's effect on alien a for soldier p (after the action engine's checks). Returns null or a refusal text. */
  function pull(p, a) {
    const why = check(p, a);
    if (why) return why;
    const t = match.time;
    a.lure = { by: p, until: t + D.holdSeconds, at: t, x: a.pos.x, z: a.pos.z };
    lured.add(a);
    const ai = a.ai;
    ai.tp = p; ai.ts = null; ai.state = 'chase'; ai.thinkAt = t; ai.rescanAt = t + 0.5;
    stats.lures++;
    if (p.bot) stats.botLures++;
    broadcastNear({ t: 'lure', k: 'pull', v: a.id, a: match.combat.idOf(p), s: D.holdSeconds }, a.pos);
    const kind = a.campRole === 'mob' ? 'camp' : nestOf(a)?.kind;
    if (kind in stats.byKind) stats.byKind[kind]++;
    // Poor placement still has a cost: a chance the nearest idle neighbour notices.
    if (rnd() < D.splashAlert.chance) {
      let best = null, bd = D.splashAlert.radius;
      for (const m of neighbours(a)) {
        if (m.ai.tp || m.ai.ts || m.ai.state === 'return' || m.lure) continue;
        const d = flat(m.pos, a.pos);
        if (d < bd) { bd = d; best = m; }
      }
      if (best) {
        best.ai.tp = p; best.ai.ts = null; best.ai.thinkAt = t + 0.2;
        best.ai.rescanAt = Math.max(best.ai.rescanAt || 0, t + D.holdSeconds);
        stats.alerts++;
        broadcastNear({ t: 'lure', k: 'alert', v: best.id, a: match.combat.idOf(p) }, best.pos);
      }
    }
    // A nest mate that is lured calls the mates near it (gated: radius and delay; usually it has walked off by then).
    if (a.nest && a.campRole !== 'mob') match.aliens?.callHelp?.(a, p);
    return null;
  }

  function release(a, home, why) {
    const L0 = a.lure ?? { by: null };
    lured.delete(a);
    a.lure = null;
    if (!home || !a.alive) return;
    const ai = a.ai;
    ai.tp = null; ai.ts = null; ai.state = 'return'; ai.thinkAt = match.time;
    stats.drops++;
    broadcastNear({ t: 'lure', k: 'drop', v: a.id, a: L0.by ? match.combat.idOf(L0.by) : undefined, why }, a.pos);
  }

  /** Upkeep: drops a lured mob whose caster died or went beyond dropRange; forgets one that went home or died. */
  function upkeep() {
    for (const a of [...lured]) {
      const L = a.lure;
      if (!a.alive || !L) { lured.delete(a); continue; }
      const p = L.by;
      if (!p.alive || p.role !== 'soldier' || !match.players.has(p.id)) { release(a, true, 'dead'); continue; }
      if (flat(p.pos, homeOf(a)) > D.dropRange) { release(a, true, 'far'); continue; }
      // After the hold: back at its slot with nothing to do (lost its target, walked home): the Lure is over.
      if (match.time >= L.until && !a.ai.tp && !a.ai.ts) release(a, a.ai.state !== 'return' && flat(a.pos, homeOf(a)) > 8, 'idle');
      else if (a.ai.state === 'return') release(a, false);
    }
  }

  match.lure = {
    check, stats,
    luredBy: (p) => [...lured].filter((a) => a.alive && a.lure?.by === p),
    isLured: (a) => !!a?.lure && lured.has(a),
    /** For bots and tests: what the action does after its range and sight checks. */
    pull,
  };

  if (match.actions?.register) {
    match.actions.register(ACTION_LIST[0], (p, ctx) => {
      const t = ctx.t;
      if (!t) return 'no_target';
      if (t.kind !== 'entity') return T.notAlien;
      return pull(p, t.obj) ?? undefined;
    });
  }

  let acc = 0;
  return {
    id: 'lure',

    tick(dt) {
      if (!lured.size) return;
      acc += dt;
      if (acc < 0.25) return;
      acc = 0;
      upkeep();
    },

    onAlienKilled(a, killer) {
      if (!a.lure) return;
      stats.kills++;
      if (killer?.bot) stats.botKills++;
      lured.delete(a);
    },

    // A dead or removed caster: every mob it lured walks home at once (checked on the next upkeep too).
    onKill(victim) {
      for (const a of [...lured]) if (a.lure?.by === victim) release(a, true, 'dead');
    },
  };
}

export { LURE_ID };
