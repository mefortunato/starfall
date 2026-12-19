// The Recall Beacon system (N.9, DESIGN §17.9): a loadout consumable that returns a soldier to their stronghold after a channel.
//
//  * Buying: `recall { op: 'want', on }` (client → match) marks that the soldier wants one. Dead (the respawn screen): it is bought
//    at the next spawn when the team has the Nano Lab and the credits cover it. At the stronghold services: bought (or handed
//    back for a refund) at once. One charge per life; death loses it. Bots buy at spawn with spare budget (BOT_RECALL.buy).
//  * Using: the action `item.recall` (hotbar, C.2 action message) or match.recall.use(p). Refused while in combat (engaged, or
//    took or dealt damage within RECALL.combatWindow s) unless the soldier's race x profession is an exception, while stunned,
//    casting, channeling, or within RECALL.minDistance of the stronghold. A channel of RECALL.channel s starts; damage, a stun,
//    another cast or death cancels it and the charge is kept; reaching the end moves the soldier next to their stronghold.
//    Using it again during the channel cancels it.
//
// Messages: recall { op: 'want', on } (client → match); recall { k: 'state', want, n } (own state, on change), recall
// { k: 'start' | 'end' | 'cancel', id, at: [x, y, z], to?: [x, y, z], dur?, why? } (visuals and sound, to soldiers near `at` or
// `to` and the owner), cast { id, until } / { id, until: null, why } (own cast bar, the C.2 format). Errors as `err` with `id`.
// API: match.recall = { n(p), channeling(p), inCombat(p), combatLeft(p), canUse(p), use(p), cancel(p, why), buy(p), want(p, on), stats }.

import { RECALL as R, RECALL_ID, RECALL_TEXT as T, ACTION_LIST } from '../recall-data.js';
import { combatException, channelFor, damageBreaks, unlocked, botBuys } from '../recall.js';
import { BOT_RECALL } from '../bots-roles-data.js';
import { STRUCTURES } from '../data.js';
import { COMBAT } from '../combat-data.js';
import { mulberry32 } from '../../terrain.js';

const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function recall(match) {
  const rnd = mulberry32((match.seed ^ 0x2eca11) >>> 0);
  const states = new WeakMap(); // soldier → { want, n, ch, dealt, sent }
  const stats = { bought: 0, started: 0, completed: 0, cancelled: 0, refused: 0, refunded: 0, combatUses: 0, bot: { bought: 0, started: 0, completed: 0, cancelled: 0 } };
  const st = (p) => {
    let s = states.get(p);
    if (!s) { s = { want: false, n: 0, ch: null, dealt: -1e9, sent: '' }; states.set(p, s); }
    return s;
  };
  const isSoldier = (p) => !!p && p.role === 'soldier' && !!p.alive;
  const home = (p) => {
    const s = match.teams[p.team]?.stronghold;
    return s && s.hp > 0 && s.progress >= 1 && match.structures.has(s.id) ? s : null;
  };
  const sendErr = (p, m) => p.client?.send({ t: 'err', m, id: RECALL_ID });

  function sync(p) {
    if (!p.client) return;
    const s = st(p), msg = { t: 'recall', k: 'state', want: s.want, n: s.n };
    const key = JSON.stringify(msg);
    if (s.sent === key) return;
    s.sent = key;
    p.client.send(msg);
  }

  // ---------------------------------------------------------------- combat

  /** Seconds until p counts as out of combat (0 = out; Infinity while engaged on a fighting target). */
  function combatLeft(p) {
    if (!p.alive) return 0;
    if (match.combat.engagedOf?.(p) != null) return Infinity;
    const last = Math.max(p.lastHurt ?? -1e9, st(p).dealt);
    return Math.max(0, last + R.combatWindow - match.time);
  }
  const inCombat = (p) => combatLeft(p) > 0 || !!match.combat.stunned(p);

  // ---------------------------------------------------------------- buying

  function priceError(p) {
    if (!unlocked(match.teams[p.team].tech)) return T.tech;
    if (p.credits < R.cost) return T.credits(R.cost);
    return null;
  }

  /** Buys one for p now (alive or spawning). Returns null or the reason. */
  function buy(p) {
    const s = st(p);
    if (s.n >= R.max) return T.owned;
    const err = priceError(p);
    if (err) return err;
    p.credits -= R.cost;
    s.n = R.max;
    stats.bought++;
    if (p.bot) stats.bot.bought++;
    sync(p);
    return null;
  }

  /** The want flag changed. At the services a living soldier buys or hands back at once. */
  function want(p, on) {
    const s = st(p);
    s.want = !!on;
    if (isSoldier(p) && p.arsenal) {
      const at = match.services?.canUseServices(p);
      if (s.want && !s.n) {
        if (!at) sendErr(p, T.far);
        else { const err = buy(p); if (err) { sendErr(p, err); s.want = false; } }
      } else if (!s.want && s.n && at && !s.ch) {
        s.n = 0;
        p.credits += Math.round(R.cost * R.refundRate);
        stats.refunded++;
      }
    }
    sync(p);
  }

  // ---------------------------------------------------------------- using

  /** Why p may not start a recall now, or null. */
  function canUse(p) {
    if (match.over) return T.over;
    if (!isSoldier(p)) return T.dead;
    const s = st(p);
    if (s.ch) return T.busy;
    if (s.n < 1) return T.none;
    if (match.combat.stunned(p)) return T.stunned;
    if (match.actions?.casting(p)) return T.casting;
    const h = home(p);
    if (!h) return T.nohome;
    if (flat(p.pos, h) - STRUCTURES[h.type].radius < R.minDistance) return T.home;
    if (!combatException(p)) {
      const left = combatLeft(p);
      if (left === Infinity) return T.engaged;
      if (left > 0) return T.combat(Math.ceil(left));
    }
    return null;
  }

  function event(p, msg, ...spots) {
    const range = COMBAT.visualRange;
    const tests = [msg.at, ...spots].filter(Boolean).map((o) => (q) => q.pos && Math.hypot(q.pos.x - o[0], q.pos.z - o[2]) <= range);
    match.broadcast({ t: 'recall', id: p.id, ...msg }, (q) => q === p || tests.some((f) => f(q)));
  }
  const spot = (p) => [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)];

  function start(p) {
    const err = canUse(p);
    if (err) { stats.refused++; return err; }
    const s = st(p), dur = channelFor(p);
    s.ch = { until: match.time + dur, x: p.pos.x, z: p.pos.z };
    stats.started++;
    if (p.bot) stats.bot.started++;
    if (inCombat(p)) stats.combatUses++;
    p.client?.send({ t: 'cast', id: RECALL_ID, until: r2(s.ch.until) });
    event(p, { k: 'start', at: spot(p), dur });
    return null;
  }

  /** The action handler and the bots' entry: start a recall, or cancel the one running. Null or the reason. */
  function use(p) {
    if (st(p).ch) { cancel(p, 'cancel'); return null; }
    return start(p);
  }

  function cancel(p, why = 'cancel') {
    const s = states.get(p);
    if (!s?.ch) return false;
    s.ch = null;
    stats.cancelled++;
    if (p.bot) stats.bot.cancelled++;
    p.client?.send({ t: 'cast', id: RECALL_ID, until: null, why });
    if (p.alive) event(p, { k: 'cancel', at: spot(p), why });
    if (T.cancelled[why]) p.client?.send({ t: 'note', m: T.cancelled[why] });
    sync(p);
    return true;
  }

  /** A spot beside p's stronghold on the side facing the map centre. */
  function arrival(h) {
    const rad = STRUCTURES[h.type].radius, A = R.arrive;
    const dl = Math.hypot(h.x, h.z) || 1, ux = -h.x / dl, uz = -h.z / dl;
    let x = h.x, z = h.z;
    for (let k = 0; k < A.tries; k++) {
      const a = Math.atan2(ux, uz) + (rnd() - 0.5) * 2.2, d = rad + A.offset + rnd() * A.spread;
      x = h.x + Math.sin(a) * d; z = h.z + Math.cos(a) * d;
      const y = match.terrain.heightAt(x, z);
      if (!match.colliders.pointBlocked(x, y + 1, z) && !match.colliders.pointBlocked(x, y + 0.2, z) && match.terrain.walkable(x, z, 0.5)) break; // lane maps: not up the cliffs
    }
    return { x, z };
  }

  function finish(p) {
    const s = st(p), h = home(p);
    if (!h) { cancel(p, 'gone'); return; }
    const from = spot(p), at = arrival(h);
    s.ch = null;
    s.n = 0;
    s.want = false; // used up: the entry shows empty and one click buys a new one (bots decide by budget at spawn)
    stats.completed++;
    if (p.bot) stats.bot.completed++;
    p.pos.x = at.x; p.pos.z = at.z; p.pos.y = match.terrain.heightAt(at.x, at.z) + 0.2;
    p.vel.x = p.vel.y = p.vel.z = 0;
    p.onGround = true;
    p.lastUpdate = match.time;
    match.combat.setTarget(p, null);
    p.client?.send({ t: 'correct', p: [p.pos.x, p.pos.y, p.pos.z] });
    p.client?.send({ t: 'cast', id: RECALL_ID, until: null, why: 'done' });
    event(p, { k: 'end', at: from, to: spot(p) }, spot(p));
    sync(p);
  }

  match.recall = { n: (p) => st(p).n, channeling: (p) => !!states.get(p)?.ch, inCombat, combatLeft, canUse, use, cancel, buy, want, stats };

  if (match.actions?.register) {
    const rec = match.actions.register(ACTION_LIST[0], (p) => use(p) ?? undefined);
    match.actions.provide((p) => (states.get(p)?.n > 0 ? [rec.id] : null));
  }

  return {
    id: 'recall',

    onJoin(p) { sync(p); },

    onSpawn(p) {
      const s = st(p);
      s.ch = null;
      s.n = 0;
      if (p.bot ? botBuys(p.credits, BOT_RECALL.buy.reserve) : s.want) buy(p);
      sync(p);
    },

    onKill(victim) {
      const s = states.get(victim);
      if (!s) return;
      if (s.ch) {
        s.ch = null;
        stats.cancelled++;
        if (victim.bot) stats.bot.cancelled++;
        victim.client?.send({ t: 'cast', id: RECALL_ID, until: null, why: 'dead' });
      }
      s.n = 0;
      sync(victim);
    },

    tick() {
      for (const p of match.players.values()) {
        const s = states.get(p);
        if (!s?.ch) continue;
        if (!isSoldier(p)) { cancel(p, 'dead'); continue; }
        if (match.combat.stunned(p)) { cancel(p, 'stun'); continue; }
        if (match.actions?.casting(p)) { cancel(p, 'cast'); continue; }
        if (R.cancelOnMove && Math.hypot(p.pos.x - s.ch.x, p.pos.z - s.ch.z) > R.moveTolerance) { cancel(p, 'move'); continue; }
        if (match.time >= s.ch.until) finish(p);
      }
    },

    // The last observer of damage: what actually landed (after invulnerability and other systems) breaks a channel and marks combat.
    modifyPlayerDamage(dmg, victim, attacker) {
      if (dmg > 0) {
        if (attacker && attacker !== victim && attacker.role === 'soldier') st(attacker).dealt = match.time;
        if (states.get(victim)?.ch && damageBreaks(victim, dmg)) cancel(victim, 'damage');
      }
      return dmg;
    },
    modifyEntityDamage(dmg, e, attacker) { if (dmg > 0 && attacker?.role === 'soldier') st(attacker).dealt = match.time; return dmg; },
    modifyStructureDamage(dmg, s, attacker) { if (dmg > 0 && attacker?.role === 'soldier') st(attacker).dealt = match.time; return dmg; },

    messages: {
      recall(p, msg) {
        if (msg.op === 'want') want(p, msg.on === true);
      },
    },
  };
}
