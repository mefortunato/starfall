// Redeploy (R.1, DESIGN §17.14): a living soldier standing at one of their team's spawn structures (the stronghold or a
// finished Field Relay) channels for REDEPLOY.channel s and is moved to another spawn structure of the team. Loadout, ammo, gear and
// hp are kept (nothing respawns). Costs REDEPLOY.cost credits (paid on arrival), then a cooldown. Refused in combat, while
// stunned, casting or recalling; damage, a stun, another cast, walking away or death cancel the channel.
//
// Messages: rdp { op: 'go', to: <structure id> } and rdp { op: 'cancel' } (client → match); rdp { k: 'start', to, dur } and
// rdp { k: 'cancel', why } (own channel), rdp { k: 'cd', left } (own cooldown, after an arrival), rdp { k: 'end', id, at, to }
// (ring and sound, to soldiers within COMBAT.visualRange of either spot, and the owner). Refusals are `err`; `correct` on arrival.
// API (match.redeploy): here(p) → the structure p stands at or null, options(p) → ids p could go to, canUse(p, toId) → null or
// the reason, start(p, toId) → null or the reason, cancel(p, why), channeling(p), cooldownLeft(p), stats.

import { REDEPLOY as R, REDEPLOY_TEXT as T } from '../redeploy-data.js';
import { STRUCTURES } from '../data.js';
import { COMBAT } from '../combat-data.js';
import { mulberry32 } from '../../terrain.js';

const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function redeploy(match) {
  const rnd = mulberry32((match.seed ^ 0x5e9d1a) >>> 0);
  const states = new WeakMap(); // soldier → { ch: { to, until, x, z } | null, cdUntil, dealt }
  const seen = new Set();       // relay ids counted as built
  const stats = { started: 0, completed: 0, cancelled: 0, refused: 0, credits: 0, relaysBuilt: 0, toRelay: 0, toStronghold: 0, bot: { started: 0, completed: 0, cancelled: 0 } };
  const st = (p) => {
    let s = states.get(p);
    if (!s) { s = { ch: null, cdUntil: -1e9, dealt: -1e9 }; states.set(p, s); }
    return s;
  };
  const isSoldier = (p) => !!p && p.role === 'soldier' && !!p.alive && !!p.pos;
  const usable = (s) => !!s && s.hp > 0 && s.progress >= 1 && !!STRUCTURES[s.type]?.spawn && match.structures.get(s.id) === s;
  const points = (team) => match.spawnPoints(team).filter(usable);

  /** The own spawn structure p stands next to (within enterRadius of its edge), nearest first, or null. */
  function here(p) {
    if (!isSoldier(p)) return null;
    let best = null, bd = Infinity;
    for (const s of points(p.team)) {
      const d = flat(p.pos, s) - STRUCTURES[s.type].radius;
      if (d <= R.enterRadius && d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function options(p) {
    const h = here(p);
    if (!h) return [];
    return points(p.team).filter((s) => s !== h && flat(s, h) >= R.minDistance).map((s) => s.id);
  }

  const cooldownLeft = (p) => Math.max(0, st(p).cdUntil - match.time);

  /** Seconds until p counts as out of combat (Infinity while engaged on a target). */
  function combatLeft(p) {
    if (match.combat.engagedOf?.(p) != null) return Infinity;
    const last = Math.max(p.lastHurt ?? -1e9, st(p).dealt);
    return Math.max(0, last + R.combatWindow - match.time);
  }

  function canUse(p, toId) {
    if (match.over) return T.over;
    if (!isSoldier(p)) return T.dead;
    const s = st(p);
    if (s.ch) return T.busy;
    const h = here(p);
    if (!h) return T.here;
    const to = match.structures.get(Number(toId));
    if (!usable(to) || to.team !== p.team) return T.target;
    if (to === h) return T.same;
    if (flat(to, h) < R.minDistance) return T.near;
    if (match.combat.stunned(p)) return T.stunned;
    if (match.actions?.casting(p)) return T.casting;
    if (match.recall?.channeling(p)) return T.recalling;
    const left = combatLeft(p);
    if (left === Infinity) return T.engaged;
    if (left > 0) return T.combat(Math.ceil(left));
    const cd = cooldownLeft(p);
    if (cd > 0) return T.cooldown(Math.ceil(cd));
    if (p.credits < R.cost) return T.credits(R.cost);
    return null;
  }

  function event(p, msg, ...spots) {
    const range = COMBAT.visualRange;
    const tests = spots.filter(Boolean).map((o) => (q) => q.pos && Math.hypot(q.pos.x - o[0], q.pos.z - o[2]) <= range);
    match.broadcast({ t: 'rdp', id: p.id, ...msg }, (q) => q === p || tests.some((f) => f(q)));
  }
  const spot = (o) => [r2(o.x), r2(o.y ?? match.terrain.heightAt(o.x, o.z)), r2(o.z)];

  function start(p, toId) {
    const err = canUse(p, toId);
    if (err) { stats.refused++; return err; }
    const s = st(p);
    s.ch = { to: Number(toId), until: match.time + R.channel, x: p.pos.x, z: p.pos.z };
    stats.started++;
    if (p.bot) stats.bot.started++;
    p.client?.send({ t: 'rdp', k: 'start', to: s.ch.to, dur: R.channel });
    return null;
  }

  function cancel(p, why = 'cancel') {
    const s = states.get(p);
    if (!s?.ch) return false;
    s.ch = null;
    stats.cancelled++;
    if (p.bot) stats.bot.cancelled++;
    p.client?.send({ t: 'rdp', k: 'cancel', why });
    if (T.cancelled[why]) p.client?.send({ t: 'note', m: T.cancelled[why] });
    return true;
  }

  function arrival(to) {
    const rad = STRUCTURES[to.type].radius, A = R.arrive;
    let x = to.x, z = to.z;
    for (let k = 0; k < A.tries; k++) {
      const a = rnd() * Math.PI * 2, d = rad + A.offset + rnd() * A.spread;
      x = to.x + Math.sin(a) * d; z = to.z + Math.cos(a) * d;
      const y = match.terrain.heightAt(x, z);
      if (!match.colliders.pointBlocked(x, y + 1, z) && !match.colliders.pointBlocked(x, y + 0.2, z) && match.terrain.walkable(x, z, 0.5)) break; // lane maps: not up the cliffs
    }
    return { x, z };
  }

  function finish(p) {
    const s = st(p), to = match.structures.get(s.ch.to);
    if (!usable(to) || to.team !== p.team) { cancel(p, 'gone'); return; }
    if (p.credits < R.cost) { cancel(p, 'credits'); stats.credits++; return; }
    const from = spot(p.pos), at = arrival(to);
    s.ch = null;
    s.cdUntil = match.time + R.cooldown;
    p.credits -= R.cost;
    stats.completed++;
    if (p.bot) stats.bot.completed++;
    if (to.type === 'stronghold') stats.toStronghold++; else stats.toRelay++;
    p.pos.x = at.x; p.pos.z = at.z; p.pos.y = match.terrain.heightAt(at.x, at.z) + 0.2;
    p.vel.x = p.vel.y = p.vel.z = 0;
    p.onGround = true;
    p.lastUpdate = match.time;
    match.combat.setTarget(p, null);
    p.client?.send({ t: 'correct', p: [p.pos.x, p.pos.y, p.pos.z] });
    p.client?.send({ t: 'rdp', k: 'cd', left: R.cooldown });
    event(p, { k: 'end', at: from, to: spot(p.pos) }, from, spot(p.pos));
  }

  match.redeploy = { here, options, canUse, start, cancel, channeling: (p) => !!states.get(p)?.ch, cooldownLeft, stats };

  return {
    id: 'redeploy',

    onSpawn(p) { const s = st(p); s.ch = null; s.cdUntil = -1e9; },
    onKill(victim) { const s = states.get(victim); if (s?.ch) cancel(victim, 'dead'); },
    onLeave(p) { states.delete(p); },
    onFinish() { for (const p of match.players.values()) cancel(p, 'over'); },

    tick() {
      for (const s of match.structures.values()) {
        if (s.type === 'beacon' && s.progress >= 1 && !seen.has(s.id)) { seen.add(s.id); stats.relaysBuilt++; }
      }
      for (const p of match.players.values()) {
        const s = states.get(p);
        if (!s?.ch) continue;
        if (!isSoldier(p)) { cancel(p, 'dead'); continue; }
        if (match.combat.stunned(p)) { cancel(p, 'stun'); continue; }
        if (match.actions?.casting(p) || match.recall?.channeling(p)) { cancel(p, 'cast'); continue; }
        if (Math.hypot(p.pos.x - s.ch.x, p.pos.z - s.ch.z) > R.moveTolerance) { cancel(p, 'move'); continue; }
        if (!usable(match.structures.get(s.ch.to)) || !here(p)) { cancel(p, 'gone'); continue; }
        if (match.time >= s.ch.until) finish(p);
      }
    },

    // The last observer of damage: what actually landed breaks a channel and marks combat.
    modifyPlayerDamage(dmg, victim, attacker) {
      if (dmg > 0) {
        if (attacker && attacker !== victim && attacker.role === 'soldier') st(attacker).dealt = match.time;
        if (states.get(victim)?.ch) cancel(victim, 'damage');
      }
      return dmg;
    },
    modifyEntityDamage(dmg, e, attacker) { if (dmg > 0 && attacker?.role === 'soldier') st(attacker).dealt = match.time; return dmg; },
    modifyStructureDamage(dmg, s, attacker) { if (dmg > 0 && attacker?.role === 'soldier') st(attacker).dealt = match.time; return dmg; },

    messages: {
      rdp(p, msg) {
        if (msg.op === 'cancel') { cancel(p, 'cancel'); return; }
        if (msg.op !== 'go') return;
        const err = start(p, msg.to);
        if (err) p.client?.send({ t: 'err', m: err });
      },
    },
  };
}
