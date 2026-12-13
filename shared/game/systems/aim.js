// Aim mode (DESIGN §17.17, work package A.1): first-person shooting beside tab-target combat. Numbers: aim-data.js.
//
// A soldier is in tab mode (the default) or aim mode. Aim mode fires `shot { o, d, ts }` rays instead of auto-attacking: the
// server validates the shot, rewinds soldiers and creatures to the client's time (at most AIM.maxRewind), traces the ray
// with match.trace() and resolves what it hits through the normal attack path (match.combat.resolveAttack), so armour, perks,
// kills and events all behave as usual. Aim-mode attacks never roll AR/DEF (the ray is the roll) and deal x AIM.damageBonus.
//
// match.aim (people and bots use exactly this):
//   setting                       'choice' | 'tab' | 'aim' (settings.combat); allowed() is true when it is 'choice'
//   mode(p) → bool                p is in aim mode (forced by the setting when it is 'tab' or 'aim')
//   switching(p) → null | { to, until }   a pending switch (no shots, no actions meanwhile)
//   setMode(p, on, { now? }) → null | reason   request a mode: takes AIM.switchDelay; `now: true` (tests, bot setup) skips the wait.
//                                 Reasons: forced, role, casting, same, (null = accepted or already pending)
//   fire(p, o, d, ts) → { ok: true, ...trace result, n, hits, head } | { ok: false, err }
//                                 the same path the `shot` message takes. err: over, dead, mode, switching, casting, stunned, bad,
//                                 dir, origin, weapon, reloading, ammo, rate. A mender shot with nothing to mend is ok and spends nothing.
//   stats(p) → { shots, hits, heads, rejected, dmg }   accuracy, kept per player (hits: shots whose ray touched an enemy target)
//   flagged(p) → bool             a person whose accuracy or head rate is past AIM.flag (for the review, A.4; bots are never flagged)
//   report() → { setting, players: [...], totals }   what tools/sim.mjs prints
//   botDriver                     true (default): a bot in aim mode fires straight at its engaged target. A.3 sets it false and fires itself.
//
// Messages: aimmode { on } and shot { o, d, ts } (client → match); aimmode { id, on, at } to everyone when a mode takes effect,
// aimmode { id, on, at, pending: 1 } to the asker when a switch starts (at = when it completes), aimmode { id, on, refused } to the asker
// on a refusal (match → client). The `action` message may carry `d` (a unit direction): in aim mode the target is what the ray from
// the eye hits (an enemy, or a friend for friendly actions) instead of msg.target; the action engine then re-checks range and line of sight.
// welcome.sys.aim = { combat, on, delay, bonus, modes: [ids of soldiers in aim mode] }.

import { mulberry32 } from '../../terrain.js';
import { WEAPONS, PROJECTILES } from '../data.js';
import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { AIM } from '../aim-data.js';
import { canFire, consume, startReload, update as updateArsenal } from '../arsenal.js';
import { isMelee } from '../melee-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const len3 = (v) => Math.hypot(v[0], v[1], v[2]);

export default function aim(match) {
  const rnd = mulberry32((match.seed ^ 0xa1a1) >>> 0);
  const setting = AIM.settings.includes(match.settings.combat) ? match.settings.combat : AIM.defaultSetting;
  const botShare = clamp(Number(match.settings.aimBots) || 0, 0, 1);
  const states = new Map();   // player id → { sw, shots, hits, heads, rejected, dmg }
  const dmgByMode = { aim: 0, tab: 0 };
  const S = (p) => { let s = states.get(p.id); if (!s) { s = { sw: null, shots: 0, hits: 0, heads: 0, rejected: 0, dmg: 0 }; states.set(p.id, s); } return s; };
  const now = () => match.time;
  const combat = () => match.combat;

  const mode = (p) => !!p && p.role === 'soldier' && (setting === 'aim' ? true : setting === 'tab' ? false : !!p.aim);
  const switching = (p) => states.get(p.id)?.sw ?? null;
  const allowed = () => setting === 'choice';
  const syncFlag = (p) => { p.aim = mode(p); };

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
    if (tr.player && cloakedFar(p, tr.player)) return null;
    const id = idOfHit(tr);
    return id && (tr.player || tr.structure || tr.entity?.alive) ? id : null;
  }

  // ---------------------------------------------------------------- modes

  function announceMode(p, on, at) {
    match.broadcast({ t: 'aimmode', id: p.id, on, at: Math.round(at * 100) / 100 });
  }

  function apply(p, on, at) {
    const s = S(p);
    s.sw = null;
    const was = mode(p);
    p.aim = on;
    if (was !== on) combat().disengage(p); // leaving aim leaves combat; entering it keeps the aim target (a highlight) but not a fight nobody shoots
    announceMode(p, mode(p), at);
  }

  function setMode(p, on, { now: instant = false } = {}) {
    on = on === true || on === 1;
    if (!p || p.role !== 'soldier') return 'role';
    if (setting !== 'choice') return 'forced';
    const s = S(p);
    if (s.sw) {
      if (s.sw.to === on) return null;                     // already on its way
      s.sw = null;                                         // asking for the mode you are still in cancels the switch
      p.client?.send({ t: 'aimmode', id: p.id, on: mode(p), at: Math.round(now() * 100) / 100 });
      return null;
    }
    if (on === mode(p)) return 'same';
    if (match.actions?.casting(p)) return 'casting';
    if (instant || !p.alive) { apply(p, on, now()); return null; }
    s.sw = { to: on, until: now() + AIM.switchDelay };
    p.client?.send({ t: 'aimmode', id: p.id, on, at: Math.round(s.sw.until * 100) / 100, pending: 1 });
    return null;
  }

  // ---------------------------------------------------------------- firing

  const dirOk = (d) => isVec3(d) && Math.abs(len3(d) - 1) <= AIM.dirSlack;

  /** Pellet directions: random rays in a cone of half-angle AIM.scatterCone around unit d (seeded). */
  function cone(d, n) {
    const ax = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    const ul = len3(u); u = u.map((x) => x / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const out = [];
    for (let i = 0; i < n; i++) {
      const r = Math.tan(AIM.scatterCone) * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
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
    let info = { weapon: id, source: 'aim', dmg: wc.dmg, dmgMul: 1, arMul: 1, critAdd: 0, noMiss: true };
    info = match.reduce('modifyAttack', info, p, tid);
    const dmg = (info.dmg[0] + (info.dmg[1] - info.dmg[0]) * rnd()) * info.dmgMul;
    const start = [o[0] + d[0] * 0.8, o[1] + d[1] * 0.8, o[2] + d[2] * 0.8];
    const pr = match.launch(kind, start, d.map((x) => x * def.speed), p.team, p.id, null);
    pr.fuse = def.fuse ?? Math.min(def.life, wc.range / def.speed + 0.1);
    pr.def = { ...def, dmg };
    return pr;
  }

  function fire(p, o, d, ts) {
    const s = p ? S(p) : null;
    const rej = (err) => { if (s) s.rejected++; return { ok: false, err }; };
    if (match.over) return { ok: false, err: 'over' };
    if (!p?.alive || p.role !== 'soldier' || !p.arsenal) return { ok: false, err: 'dead' };
    if (!mode(p)) return rej('mode');
    if (s.sw) return rej('switching');
    if (match.actions?.casting(p)) return rej('casting');
    if (combat().stunned(p)) return rej('stunned');
    if (!isVec3(o) || !isVec3(d)) return rej('bad');
    if (!dirOk(d)) return rej('dir');
    const eye = combat().eyeOf(p);
    if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > AIM.originSlack || !match.los(eye, o)) return rej('origin');

    const a = p.arsenal, id = a.cur, wc = WEAPON_COMBAT[id], t0 = now();
    if (!wc) return rej('weapon');
    updateArsenal(a, t0);
    if (a.reloading) return rej('reloading');
    if (Number.isFinite(a.ammo[id]) && a.ammo[id] <= 0) { startReload(a, t0); return rej('ammo'); }
    if (!canFire(a, t0, AIM.rateSlack)) return rej('rate');
    ts = clampTs(ts);
    const spend = () => { match.hook('beforeAttack', p, id); consume(a, clamp(a.nextFire, t0 - AIM.rateSlack, t0)); };
    const out = { ok: true, t: 0, end: [o[0], o[1], o[2]], player: null, structure: null, entity: null, head: false, n: 0, hits: 0 };
    const reach = wc.range;
    const wdef = WEAPONS[id];

    // Nano Mender: heals the friendly the ray hits (a soldier, or a structure that needs it).
    if (id === 'mender') {
      const tid = rewound(ts, p, () => {
        const tr = match.trace(o, d, reach + AIM.rangeSlack, p.team, p.id, true);
        Object.assign(out, tr);
        return (tr.player && tr.player.team === p.team) || (tr.structure && tr.structure.team === p.team) ? idOfHit(tr) : null;
      });
      if (!tid) return out;
      match.hook('beforeAttack', p, id);
      if (!combat().mend(p, tid)) return out;
      consume(a, clamp(a.nextFire, t0 - AIM.rateSlack, t0));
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
    const dirs = pellets > 1 ? cone(d, pellets) : [d];
    const traces = rewound(ts, p, () => dirs.map((dir) => match.trace(o, dir, reach + AIM.rangeSlack, p.team, p.id)));
    spend();
    const dmg = pellets > 1 ? [wc.dmg[0] / pellets, wc.dmg[1] / pellets] : wc.dmg;
    let anyHead = false;
    traces.forEach((tr, i) => {
      if (i === 0) Object.assign(out, tr);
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

  // ---------------------------------------------------------------- actions in aim mode

  /** The target id under the crosshair for action id along unit d (an enemy, or a friend for friendly actions), or null. */
  function actionTarget(p, id, d, ts) {
    const rec = match.actions?.get(id);
    if (!rec || (rec.target !== 'enemy' && rec.target !== 'friendly') || !dirOk(d) || !p.alive) return null;
    const friendly = rec.target === 'friendly';
    const range = (rec.range ?? WEAPON_COMBAT[p.arsenal.cur]?.range ?? 0) + AIM.rangeSlack;
    const eye = combat().eyeOf(p);
    return rewound(clampTs(ts), p, () => {
      const tr = match.trace(eye, d, range, p.team, p.id, friendly);
      if (friendly) return (tr.player && tr.player.team === p.team) || (tr.structure && tr.structure.team === p.team) ? idOfHit(tr) : null;
      return targetOfHit(p, tr);
    });
  }

  let wrapped = false;
  /** Actions are refused while a mode switch is pending (people and bots alike): wraps match.actions.use once. */
  function wrapActions() {
    if (wrapped || !match.actions) return;
    wrapped = true;
    const use = match.actions.use;
    match.actions.use = (p, ...rest) => (states.get(p.id)?.sw ? 'switching' : use(p, ...rest));
  }

  // ---------------------------------------------------------------- bots (until A.3)

  const isAimBot = (p) => botShare > 0 && ((p.id * AIM.botRollStep) % 1) < botShare;

  /** A bot in aim mode fires straight at its fighting target: no reaction time, no spread (A.3 replaces this with a skill model). */
  function botFire(p) {
    const tid = combat().engagedOf(p), a = p.arsenal;
    const t = tid && combat().resolve(tid), wc = WEAPON_COMBAT[a?.cur];
    if (!t || !t.alive || !wc || a.reloading || combat().stunned(p) || match.actions?.casting(p)) return;
    if (combat().canAttack(p, tid, wc.range) !== null || !canFire(a, now(), 0)) return;
    const eye = combat().eyeOf(p), at = combat().aimPoint(t);
    const v = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], l = len3(v) || 1;
    fire(p, eye, [v[0] / l, v[1] / l, v[2] / l], now());
  }

  // ---------------------------------------------------------------- stats

  const stats = (p) => { const s = states.get(p.id); return s ? { shots: s.shots, hits: s.hits, heads: s.heads, rejected: s.rejected, dmg: Math.round(s.dmg) } : { shots: 0, hits: 0, heads: 0, rejected: 0, dmg: 0 }; };
  const flagged = (p) => {
    const s = states.get(p.id), F = AIM.flag;
    return !!s && !p.bot && s.shots >= F.minShots && (s.hits / s.shots > F.accuracy || (s.hits >= F.minShots / 2 && s.heads / s.hits > F.headRate));
  };
  function report() {
    const players = [...match.players.values()].filter((p) => p.role === 'soldier').map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, aim: mode(p), ...stats(p), flagged: flagged(p) }));
    const totals = { aimPlayers: players.filter((q) => q.aim).length, players: players.length, shots: 0, hits: 0, heads: 0, rejected: 0, aimDmg: Math.round(dmgByMode.aim), tabDmg: Math.round(dmgByMode.tab) };
    for (const q of players) { totals.shots += q.shots; totals.hits += q.hits; totals.heads += q.heads; totals.rejected += q.rejected; }
    return { setting, players, totals };
  }

  match.aim = { setting, allowed, mode, switching, setMode, fire, stats, flagged, report, botDriver: true };

  return {
    id: 'aim',

    afterMove() {
      const t = now();
      for (const p of match.players.values()) if (p.alive && p.role === 'soldier') sample(p, t);
      for (const e of match.entities.values()) if (e.alive && e.pos && e.radius && e.height) sample(e, t);
      if (!match.aim.botDriver) return;
      for (const p of match.players.values()) if (p.bot && p.alive && p.role === 'soldier' && mode(p) && !states.get(p.id)?.sw) botFire(p);
    },

    tick() {
      wrapActions();
      for (const [id, s] of states) {
        if (!s.sw || now() < s.sw.until) continue;
        const p = match.players.get(id);
        if (p) apply(p, s.sw.to, now()); else s.sw = null;
      }
    },

    onJoin(p) { syncFlag(p); },
    onSpawn(p) {
      forget(p);
      const s = S(p);
      s.sw = null;
      if (setting === 'choice' && p.bot && p.aim === undefined && isAimBot(p)) p.aim = true;
      syncFlag(p);
    },
    onKill(v) { const s = states.get(v.id); if (s) s.sw = null; },

    canAutoAttack(ok, p) { return ok && !mode(p) && !states.get(p.id)?.sw; },

    modifyAttack(info, attacker) {
      if (info.source === 'turret' || !attacker?.arsenal || !mode(attacker)) return info;
      return { ...info, noMiss: true, dmgMul: info.dmgMul * AIM.damageBonus };
    },

    onAttack(attacker, targetId, result, info) {
      if (!attacker?.arsenal || info?.heal || !(result.n > 0)) return;
      const aimed = mode(attacker);
      dmgByMode[aimed ? 'aim' : 'tab'] += result.n;
      if (aimed) S(attacker).dmg += result.n;
    },

    messages: {
      aimmode(p, msg) {
        const err = setMode(p, msg.on === true || msg.on === 1);
        if (err && err !== 'same') p.client?.send({ t: 'aimmode', id: p.id, on: mode(p), refused: err });
      },
      shot(p, msg) { fire(p, msg.o, msg.d, typeof msg.ts === 'number' ? msg.ts : NaN); },
      action(p, msg) {
        wrapActions();
        const acts = match.systems.find((s) => s.id === 'actions');
        let m = msg;
        if (mode(p) && msg.d !== undefined && typeof msg.id === 'string') {
          const tid = actionTarget(p, msg.id, msg.d, typeof msg.ts === 'number' ? msg.ts : NaN);
          if (tid) m = { ...msg, target: tid };
        }
        acts?.messages.action(p, m);
      },
    },

    welcome(p) {
      return {
        combat: setting, on: mode(p), delay: AIM.switchDelay, bonus: AIM.damageBonus,
        modes: [...match.players.values()].filter((q) => mode(q)).map((q) => q.id),
      };
    },
  };
}
