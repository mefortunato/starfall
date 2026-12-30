// Aiming (DESIGN §16.9): a soldier's attacks go where they look. Numbers: aim-data.js.
//
// A client sends `shot { o, d, ts }` rays: the server validates the shot, rewinds soldiers and creatures to the client's time (at
// most AIM.maxRewind), traces the ray with match.trace() and resolves what it hits through the normal attack path
// (match.combat.resolveAttack), so armour, perks, kills and events all behave as usual. Every shot deals x AIM.damageBonus.
//
// match.aim (people and bots use exactly this):
//   fire(p, o, d, ts) → { ok: true, ...trace result, n, hits, head } | { ok: false, err }
//                                 the same path the `shot` message takes. err: over, dead, casting, stunned, bad, dir, origin,
//                                 weapon, reloading, ammo, rate. A mender shot with nothing to mend is ok and spends nothing.
//   stats(p) → { shots, hits, heads, swings, swingHits, rejected, dmg }   kept per player: shots of a gun and those whose ray
//                                 touched an enemy, swings of a blade and those that landed on somebody
//   flagged(p) → bool             a person whose accuracy or head rate is past AIM.flag (for a look; bots are never flagged)
//   report() → { players: [...], totals }   what tools/sim.mjs prints
//   Bots fire through fire() themselves, with a skill model (shared/game/bot-aim.js).
//
// Messages: shot { o, d, ts } and action { id, d, ts, target } (client → match). Whom a person's action is for: an enemy action
// takes the enemy the ray `d` from the eye hits (melee ones: the nearest in a cone around it); a friendly action, and an
// enemy one marked `directed`, first takes the target chosen with Tab when it is in range and in sight, then the one under the
// crosshair. The action engine then re-checks range and line of sight. welcome.sys.aim = { bonus, rangeMult }.

import { mulberry32 } from '../../terrain.js';
import { WEAPONS, PROJECTILES } from '../data.js';
import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { AIM } from '../aim-data.js';
import { canFire, consume, startReload, update as updateArsenal } from '../arsenal.js';
import { isMelee } from '../melee-data.js';
import { tierOfWeapon } from '../units-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const COUNTS = ['shots', 'hits', 'heads', 'swings', 'swingHits', 'rejected', 'dmg'];
const len3 = (v) => Math.hypot(v[0], v[1], v[2]);

export default function aim(match) {
  const rnd = mulberry32((match.seed ^ 0xa1a1) >>> 0);
  const states = new Map();   // player id → { shots, hits, heads (guns), swings, swingHits (blades), rejected, dmg }
  const S = (p) => { let s = states.get(p.id); if (!s) { s = { shots: 0, hits: 0, heads: 0, swings: 0, swingHits: 0, swinging: false, rejected: 0, dmg: 0 }; states.set(p.id, s); } return s; };
  const now = () => match.time;
  const combat = () => match.combat;

  // ---------------------------------------------------------------- position history (lag compensation)

  const N = Math.ceil(AIM.historySeconds / 0.05) + 2;
  const hist = new WeakMap(); // soldier or entity → ring of samples { t, x, y, z }
  function sample(o, t) {
    let h = hist.get(o);
    if (!h) { h = { t: new Float64Array(N), x: new Float64Array(N), y: new Float64Array(N), z: new Float64Array(N), head: 0, n: 0 }; hist.set(o, h); }
    const i = h.head;
    h.t[i] = t; h.x[i] = o.pos.x; h.y[i] = o.pos.y; h.z[i] = o.pos.z;
    h.head = (i + 1) % N;
    h.n = Math.min(h.n + 1, N);
  }
  const forget = (o) => hist.delete(o);

  /** Where o was at match time ts: [x, y, z], or null when "now" is the answer (no history, or ts is not before the newest sample). */
  function posAt(o, ts) {
    const h = hist.get(o);
    if (!h || !h.n) return null;
    const at = (k) => (h.head - 1 - k + 2 * N) % N; // k = 0 newest
    if (ts >= h.t[at(0)]) return null;
    for (let k = 1; k < h.n; k++) {
      const a = at(k), b = at(k - 1);
      if (h.t[a] > ts) continue;
      const gap = Math.hypot(h.x[b] - h.x[a], h.z[b] - h.z[a]);
      const span = h.t[b] - h.t[a];
      const u = gap > AIM.teleportGap ? (ts - h.t[a] < span / 2 ? 0 : 1) : span > 1e-9 ? (ts - h.t[a]) / span : 1;
      return [h.x[a] + (h.x[b] - h.x[a]) * u, h.y[a] + (h.y[b] - h.y[a]) * u, h.z[a] + (h.z[b] - h.z[a]) * u];
    }
    const o0 = at(h.n - 1); // older than the history: the oldest sample
    return [h.x[o0], h.y[o0], h.z[o0]];
  }

  /** Runs fn with every soldier (but `skip`) and creature moved to where it was at ts; positions are restored afterwards. */
  function rewound(ts, skip, fn) {
    if (!(ts < now() - 1e-6)) return fn();
    const saved = [];
    const move = (o) => {
      const at = posAt(o, ts);
      if (!at) return;
      const pos = o.pos;
      saved.push(pos, pos.x, pos.y, pos.z);
      pos.x = at[0]; pos.y = at[1]; pos.z = at[2];
    };
    try {
      for (const q of match.players.values()) if (q !== skip && q.alive && q.role === 'soldier') move(q);
      for (const e of match.entities.values()) if (e.alive && e.pos) move(e);
      return fn();
    } finally {
      for (let i = 0; i < saved.length; i += 4) { const pos = saved[i]; pos.x = saved[i + 1]; pos.y = saved[i + 2]; pos.z = saved[i + 3]; }
    }
  }

  const clampTs = (ts) => (Number.isFinite(ts) ? clamp(ts, now() - AIM.maxRewind, now()) : now());

  // ---------------------------------------------------------------- what a trace hit

  const idOfHit = (tr) => (tr.player ? 'p' + tr.player.id : tr.structure ? 's' + tr.structure.id : tr.entity ? tr.entity.id : null);
  const cloakedFar = (p, q) => !!match.abilities?.isCloaked?.(q) && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > COMBAT.cloakReveal;
  /** The target id a ray hit for attacker p (null: nothing attackable; a cloaked soldier beyond reveal range is not there). */
  function targetOfHit(p, tr) {
    if (tr.player && (tr.player.team === p.team || cloakedFar(p, tr.player))) return null;
    if (tr.structure && tr.structure.team === p.team) return null;
    const id = idOfHit(tr);
    return id && (tr.player || tr.structure || tr.entity?.alive) ? id : null;
  }

  // ---------------------------------------------------------------- firing

  const dirOk = (d) => isVec3(d) && Math.abs(len3(d) - 1) <= AIM.dirSlack;

  /** Pellet directions: random rays in a cone of half-angle AIM.scatterCone x spread around unit d (seeded). */
  function cone(d, n, spread) {
    const ax = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    const ul = len3(u); u = u.map((x) => x / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const out = [];
    for (let i = 0; i < n; i++) {
      const r = Math.tan(AIM.scatterCone * spread) * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
      const q = [d[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, d[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, d[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r];
      const l = len3(q);
      out.push([q[0] / l, q[1] / l, q[2] / l]);
    }
    return out;
  }

  /** Melee: the straight ray first (it also reaches big structures), else the nearest enemy soldier or creature inside the cone. */
  function meleeTarget(p, o, d, reach) {
    const tr = match.trace(o, d, reach + AIM.meleeSlack, p.team, p.id);
    const direct = targetOfHit(p, tr);
    if (direct) return { id: direct, tr };
    const cosMin = Math.cos(AIM.meleeCone);
    let best = null, bestD = Infinity;
    const cands = [...match.players.values()].filter((q) => q.alive && q.role === 'soldier' && q.team !== p.team && q !== p).map((q) => 'p' + q.id)
      .concat([...match.entities.values()].filter((e) => e.alive && e.team !== p.team && e.targetable !== false).map((e) => e.id));
    for (const id of cands) {
      const t = combat().resolve(id);
      if (!t || !t.alive || (t.kind === 'player' && cloakedFar(p, t.obj))) continue;
      const at = combat().aimPoint(t), v = [at[0] - o[0], at[1] - o[1], at[2] - o[2]], l = len3(v);
      if (l < 1e-6 || (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l < cosMin || l >= bestD) continue;
      if (combat().canAttack(p, id, reach) !== null) continue;
      best = id; bestD = l;
    }
    return { id: best, tr };
  }

  function projectile(p, id, wc, o, d, tid) {
    const kind = WEAPONS[id].projectile, def = PROJECTILES[kind];
    let info = { weapon: id, source: 'aim', dmg: wc.dmg, dmgMul: 1, arMul: 1, critAdd: 0 };
    info = match.reduce('modifyAttack', info, p, tid);
    const crit = rnd() < clamp((match.statsOf(p).crit ?? COMBAT.critChance) + (info.critAdd || 0), 0, 1);
    const dmg = (info.dmg[0] + (info.dmg[1] - info.dmg[0]) * rnd()) * info.dmgMul * combat().rating(p, tid, { arMul: info.arMul, weapon: id }) * (crit ? COMBAT.critMul : 1);
    const wall = match.trace(o, d, 0.8, p.team, p.id);
    const dist = wall.t > 0 && wall.t < 0.8 ? Math.max(0.05, wall.t - 0.1) : 0.8;
    const start = [o[0] + d[0] * dist, o[1] + d[1] * dist, o[2] + d[2] * dist];
    const pr = match.launch(kind, start, d.map((x) => x * def.speed), p.team, p.id, null);
    pr.fuse = def.fuse ?? Math.min(def.life, wc.range / def.speed + 0.1);
    pr.def = { ...def, dmg };
    if (tid) combat().fight(p, tid);
    match.hook('onAttack', p, tid, { hit: true, n: dmg, crit, kill: false }, info);
    return pr;
  }

  function fire(p, o, d, ts) {
    const s = p ? S(p) : null;
    const rej = (err) => { if (s) s.rejected++; return { ok: false, err }; };
    if (match.over) return { ok: false, err: 'over' };
    if (!p?.alive || p.role !== 'soldier' || !p.arsenal) return { ok: false, err: 'dead' };
    if (match.services?.isOpen(p)) return rej('services');
    if (match.actions?.casting(p)) return rej('casting');
    if (combat().stunned(p) || match.guard?.staggered(p) || match.guard?.frozen) return rej('stunned');
    if (!isVec3(o) || !isVec3(d)) return rej('bad');
    if (!dirOk(d)) return rej('dir');
    const eye = combat().eyeOf(p);
    if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > AIM.originSlack || !match.los(eye, o)) return rej('origin');

    const a = p.arsenal, id = a.cur, wc = WEAPON_COMBAT[id], t0 = now();
    if (!wc) return rej('weapon');
    if (match.guard && tierOfWeapon(id)) { const why = match.guard.swing(p); if (why) return rej(why); s.swings++; s.swinging = true; return { ok: true, n: 0, hits: 0 }; }   // committed swings (guard.js)
    updateArsenal(a, t0);
    if (a.reloading) return rej('reloading');
    if (Number.isFinite(a.ammo[id]) && a.ammo[id] <= 0) { startReload(a, t0); return rej('ammo'); }
    if (!canFire(a, t0, AIM.rateSlack)) return rej('rate');
    ts = clampTs(ts);
    const spend = () => { match.hook('beforeAttack', p, id); consume(a, Math.max(a.nextFire, t0 - AIM.rateSlack)); };
    const out = { ok: true, t: 0, end: [o[0], o[1], o[2]], player: null, structure: null, entity: null, head: false, n: 0, hits: 0 };
    const reach = wc.range * AIM.rangeMult;   // the rays below add only the small jitter slack
    const wdef = WEAPONS[id];

    // Nano Mender: heals the friendly the ray hits (a soldier, or a structure that needs it), else the one chosen with Tab.
    if (id === 'mender') {
      const tid = rewound(ts, p, () => {
        const tr = match.trace(o, d, reach + AIM.rangeSlack, p.team, p.id, true);
        Object.assign(out, tr);
        return (tr.player && tr.player.team === p.team) || (tr.structure && tr.structure.team === p.team) ? idOfHit(tr) : null;
      }) ?? chosen(p, true, reach);
      if (!tid) return out;
      match.hook('beforeAttack', p, id);
      if (!combat().mend(p, tid)) return out;
      consume(a, Math.max(a.nextFire, t0 - AIM.rateSlack));
      s.shots++; s.hits++; out.hits = 1;
      return out;
    }

    s.shots++;

    // Melee: a swing (spends the interval whether it connects or not).
    if (isMelee(id)) {
      spend();
      const { id: tid, tr } = rewound(ts, p, () => meleeTarget(p, o, d, reach));
      Object.assign(out, tr);
      if (tid) {
        const head = !!(tr.player && tr.head && idOfHit(tr) === tid);
        const res = combat().resolveAttack(p, tid, { weapon: id, source: 'aim', head, critAdd: head ? 1 : 0, end: tr.end });
        out.n = res.n; out.hits = 1; out.head = head; s.hits++; if (head) s.heads++;
      }
      return out;
    }

    // Launcher and grenade: the projectile flies along d and splashes where it lands.
    if (wdef.projectile) {
      spend();
      const hit = rewound(ts, p, () => match.trace(o, d, reach, p.team, p.id));
      projectile(p, id, wc, o, d, targetOfHit(p, hit));
      Object.assign(out, hit);
      return out;
    }

    // Hitscan: one ray, or the scatter cone's pellets with the damage roll split between them.
    const pellets = AIM.scatterWeapons.includes(id) ? AIM.scatterPellets : 1;
    const dirs = pellets > 1 ? cone(d, pellets, match.statsOf(p).spread) : [d];
    const traces = rewound(ts, p, () => dirs.map((dir) => match.trace(o, dir, reach + AIM.rangeSlack, p.team, p.id)));
    spend();
    const dmg = pellets > 1 ? [wc.dmg[0] / pellets, wc.dmg[1] / pellets] : wc.dmg;
    let anyHead = false;
    traces.forEach((tr, i) => {
      if (i === 0) Object.assign(out, tr);
      if (!p.alive) return;
      const tid = targetOfHit(p, tr);
      if (!tid) { match.broadcast({ t: 'shot', a: combat().idOf(p), v: null, w: id, r: 0, e: tr.end.map((x) => Math.round(x * 100) / 100) }, (q) => q !== p && (!q.pos || (q.pos.x - p.pos.x) ** 2 + (q.pos.z - p.pos.z) ** 2 <= COMBAT.visualRange ** 2)); return; }
      const head = !!(tr.player && tr.head);
      const res = combat().resolveAttack(p, tid, { weapon: id, source: 'aim', dmg, head, critAdd: head ? 1 : 0, end: tr.end });
      out.n += res.n; out.hits++;
      if (head) anyHead = true;
    });
    out.head = anyHead;
    if (out.hits) s.hits++;
    if (anyHead) s.heads++;
    return out;
  }

  // ---------------------------------------------------------------- whom an action is for

  /** The target p chose with Tab, when it is a friend (or an enemy) in range and in sight. */
  function chosen(p, friendly, range) {
    const id = combat().targetOf(p), t = id && combat().resolve(id);
    return t && (t.team === p.team) === friendly && combat().canAttack(p, id, range) === null ? id : null;
  }

  /** The target id of a person's action record rec along unit d, or null. */
  function actionTarget(p, rec, d, ts) {
    if (!p.alive) return null;
    const friendly = rec.target === 'friendly', range = rec.range ?? WEAPON_COMBAT[p.arsenal.cur]?.range ?? 0;
    const pick = friendly || rec.directed ? chosen(p, friendly, range) : null;
    if (pick || !dirOk(d)) return pick;
    const eye = combat().eyeOf(p);
    return rewound(clampTs(ts), p, () => {
      if (rec.group === 'melee' && !friendly) return meleeTarget(p, eye, d, range).id;
      const tr = match.trace(eye, d, range + AIM.rangeSlack, p.team, p.id, friendly);
      if (friendly) return (tr.player && tr.player.team === p.team) || (tr.structure && tr.structure.team === p.team) ? idOfHit(tr) : null;
      return targetOfHit(p, tr);
    });
  }

  // ---------------------------------------------------------------- stats

  const stats = (p) => { const s = states.get(p.id); const n = (k) => Math.round(s?.[k] ?? 0); return Object.fromEntries(COUNTS.map((k) => [k, n(k)])); };
  const flagged = (p) => {
    const s = states.get(p.id), F = AIM.flag;
    return !!s && !p.bot && s.shots >= F.minShots && (s.hits / s.shots > F.accuracy || (s.hits >= F.minShots / 2 && s.heads / s.hits > F.headRate));
  };
  function report() {
    const players = [...match.players.values()].filter((p) => p.role === 'soldier').map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, ...stats(p), flagged: flagged(p) }));
    const totals = { players: players.length, ...Object.fromEntries(COUNTS.map((k) => [k, players.reduce((n, q) => n + q[k], 0)])) };
    return { players, totals };
  }

  match.aim = { fire, stats, flagged, report, rewound };

  return {
    id: 'aim',

    afterMove() {
      const t = now();
      for (const p of match.players.values()) if (p.alive && p.role === 'soldier') sample(p, t);
      for (const e of match.entities.values()) if (e.alive && e.pos && e.radius && e.height) sample(e, t);
    },

    onSpawn(p) { forget(p); },

    modifyAttack(info, attacker) {
      if (info.source === 'turret' || !attacker?.arsenal || info.source === 'guard') return info;
      return { ...info, dmgMul: info.dmgMul * AIM.damageBonus };
    },

    onAttack(attacker, targetId, result, info) {
      if (!attacker?.arsenal || info?.heal || !(result.n > 0)) return;
      S(attacker).dmg += result.n;
      const s = S(attacker);
      if (info?.source === 'guard' && s.swinging) { s.swingHits++; s.swinging = false; }   // (once, however many it cut)
    },

    messages: {
      shot(p, msg) { fire(p, msg.o, msg.d, typeof msg.ts === 'number' ? msg.ts : NaN); },
      action(p, msg) {
        const acts = match.systems.find((s) => s.id === 'actions'), rec = typeof msg.id === 'string' ? match.actions?.get(msg.id) : null;
        if (rec?.target !== 'enemy' && rec?.target !== 'friendly') return acts?.messages.action(p, msg);
        const { target, ...rest } = msg;                    // (what a client says it aims at does not count)
        const tid = actionTarget(p, rec, msg.d, typeof msg.ts === 'number' ? msg.ts : NaN) ?? (rec.target === 'friendly' ? combat().idOf(p) : null);   // nobody chosen or looked at: yourself
        return acts?.messages.action(p, tid ? { ...rest, target: tid } : rest);
      },
    },

    welcome: () => ({ bonus: AIM.damageBonus, rangeMult: AIM.rangeMult }),
  };
}
