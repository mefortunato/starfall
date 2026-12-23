// Bots in aim mode (DESIGN §17.17, work package A.3). A bot in aim mode fires real shots through match.aim.fire, the same
// path a person's `shot` message takes (rate, ammo, reload, origin, rewind, the ray), with a skill model instead of
// perfect aim. Numbers: aim-data.js AIM_BOT.
//
//   pickMode(bot)          once, at the first spawn: a bot fights in aim mode by a fixed roll on its id when the match allows
//                          a choice (share AIM_BOT.share, or settings.aimBots in the sim); forced settings need nothing
//   aiming(bot)            is the bot in aim mode (and not switching)?
//   aimTick(bot, dt)       every tick after the bot's decisions: track the fighting target, wait out the reaction time and
//                          fire when the weapon is ready (melee swings in reach, the scattergun only up close, the Mender at the
//                          friend it mends, rockets low, grenades on a ballistic arc)
//   throwGrenade(bot, id)  a real grenade throw on an arc at target id, when the weapon timer allows (else null)
//   queueGrenade(bot, id)  act() uses it for grenade.throw in aim mode: aimTick throws at the next ready moment
//   crosshair(bot, id, fallback)   the target under the bot's crosshair for action id (an enemy, or a friend for friendly
//                          actions), else fallback: what the server's `action` message with `d` would pick
//
// The skill model: on a new target the first aim lands off by a flick error and the first shot waits a reaction time; the aim
// point then follows the target with a lag (skilled bots lead part of its motion); every shot adds a seeded angular error that
// grows with range, the target's speed and the bot's own speed; a share of shots goes for the head. Every random draw comes
// from the bot's own mulberry32 stream (seed and id), so a match replays the same and no other stream shifts.

import { mulberry32 } from '../terrain.js';
import { WEAPONS, PROJECTILES } from './data.js';
import { WEAPON_COMBAT } from './combat-data.js';
import { AIM, AIM_BOT as AB } from './aim-data.js';
import { canFire, startReload, selectWeapon, update as updateArsenal } from './arsenal.js';
import { isMelee } from './melee-data.js';
import { getRace } from '../races.js';
import { campSkip } from './bot-camps.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const len3 = (v) => Math.hypot(v[0], v[1], v[2]);
const unit = (v) => { const l = len3(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The share of bots in aim mode for this match: settings.aimBots (sim knob) when given, else AIM_BOT.share. */
export function aimShare(match) {
  const raw = match.settings?.aimBots, s = raw === undefined || raw === null ? NaN : Number(raw);
  return clamp(Number.isFinite(s) ? s : AB.share, 0, 1);
}

/** The bot's own aim state (seeded by the match seed and its id). */
function stateOf(bot) {
  if (!bot.aimS) {
    const m = bot.m;
    bot.aimS = {
      rnd: mulberry32(((m.seed ?? 0) * 0x2545f491 ^ 0xa1b07 ^ Math.imul(bot.p.id + 1, 0x9e3779b1)) >>> 0),
      tid: null, readyAt: 0, pt: null, last: null, vel: [0, 0, 0], waitUntil: 0, dir: null,
      shots: 0, refused: {}, grenades: 0, byWeapon: {},
    };
  }
  return bot.aimS;
}

/** A standard normal draw from the bot's stream. */
function gauss(S) {
  const u = Math.max(1e-9, S.rnd()), v = S.rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** The aim-mode count a team of n bots aims for (AIM.botFlip, the sim's --aim-flip, takes the complement: aim and tab swap). */
const targetCount = (match, n) => { const k = Math.round(aimShare(match) * n); return AIM.botFlip ? n - k : k; };

/** Per match and team: the bots that have taken a mode (id -> aim?) once the team's plan was made. */
const plans = new WeakMap();

/**
 * The team's plan, made when its first bot spawns: group the team's bots by profession, shuffle the professions and the bots
 * in each (mulberry32 from the match seed and the team), then deal round-robin, one per profession in turn, to aim mode until
 * the count is reached. The rest fight in tab mode. Flip swaps the two groups.
 */
function planTeam(m, team) {
  const bots = [...m.players.values()].filter((q) => q.bot && q.role === 'soldier' && q.team === team).sort((x, y) => x.id - y.id);
  const rnd = mulberry32(((m.seed ?? 0) * 0x2545f491 ^ 0xa3b0de ^ Math.imul(team + 1, 0x9e3779b1)) >>> 0);
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const byProf = new Map();
  for (const q of bots) { if (!byProf.has(q.prof)) byProf.set(q.prof, []); byProf.get(q.prof).push(q); }
  const groups = shuffle([...byProf.keys()].sort()).map((k) => shuffle(byProf.get(k)));
  const take = Math.round(aimShare(m) * bots.length), aim = new Set();
  // Round-robin, one per profession in turn; a profession with 2+ bots keeps its last one for tab mode until nothing else is left.
  for (const cap of [(g) => (g.length > 1 ? g.length - 1 : g.length), (g) => g.length])
    for (let round = 0; aim.size < take && round < bots.length; round++) for (const g of groups) if (round < cap(g) && aim.size < take) aim.add(g[round].id);
  return new Map(bots.map((q) => [q.id, AIM.botFlip ? !aim.has(q.id) : aim.has(q.id)]));
}

/** Once per bot: take the mode its team's plan gives it (a late joiner: the one nearest the team's target) when the match allows a choice. */
export function pickMode(bot) {
  const m = bot.m, p = bot.p;
  if (bot.aimPicked || !m.aim) return;
  bot.aimPicked = true;
  if (!m.aim.allowed()) return; // 'tab' or 'aim': the setting decides
  let byTeam = plans.get(m);
  if (!byTeam) plans.set(m, byTeam = new Map());
  let plan = byTeam.get(p.team);
  if (!plan) byTeam.set(p.team, plan = planTeam(m, p.team));
  let on = plan.get(p.id);
  if (on === undefined) { // joined after the plan: keep the team's count nearest the target
    const mates = [...m.players.values()].filter((q) => q.bot && q.role === 'soldier' && q.team === p.team && plan.has(q.id));
    const have = mates.filter((q) => plan.get(q.id)).length;
    on = have < targetCount(m, mates.length + 1);
    plan.set(p.id, on);
  }
  if (on !== m.aim.mode(p)) m.aim.setMode(p, on, { now: true });
  bot.aimMode = on; // kept for the life of the match: no switching mid-fight
}

/** In aim mode and not switching? */
export function aiming(bot) {
  const m = bot.m;
  return !!m.aim && m.aim.mode(bot.p) && !m.aim.switching(bot.p);
}

const skillOf = (bot) => clamp(bot.skill ?? 0.5, 0, 1);
const pair = (ab, s) => ab[0] + (1 - s) * ab[1];

/** Where the bot means to hit target t (resolved) with weapon w: chest, head (rolled per shot), low for rockets. */
function truePoint(m, t, w, head) {
  const c = m.combat;
  if (t.kind === 'structure') return c.aimPoint(t);
  if (WEAPONS[w]?.projectile === 'rocket') {
    const h = t.kind === 'player' ? getRace(t.obj.race).height : t.obj.height ?? 1;
    return [t.pos.x, t.pos.y + h * AB.splashAt, t.pos.z];
  }
  if (head && t.kind === 'player') return [t.pos.x, t.pos.y + getRace(t.obj.race).height * AB.headAt, t.pos.z];
  return c.aimPoint(t);
}

/** Rotates unit d by a random angular error of sd sigma (seeded). */
function jitter(S, d, sigma) {
  if (!(sigma > 0)) return d;
  const ax = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = unit([d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]]);
  const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const a = gauss(S) * sigma, b = gauss(S) * sigma;
  return unit([d[0] + u[0] * a + v[0] * b, d[1] + u[1] * a + v[1] * b, d[2] + u[2] * a + v[2] * b]);
}

/**
 * The launch direction from o that lands a projectile of kind on point at (the low arc), or null when it cannot reach.
 * No gravity (rockets): straight at it.
 */
export function arcDir(kind, o, at) {
  const def = PROJECTILES[kind];
  const dx = at[0] - o[0], dy = at[1] - o[1], dz = at[2] - o[2];
  if (!def?.gravity) return unit([dx, dy, dz]);
  const v = def.speed, g = def.gravity, x = Math.hypot(dx, dz);
  if (x < 1e-3) return unit([dx, dy, dz]);
  const disc = v ** 4 - g * (g * x * x + 2 * dy * v * v);
  if (disc < 0) return null;
  const th = Math.atan2(v * v - Math.sqrt(disc), g * x);
  const c = Math.cos(th);
  return [dx / x * c, Math.sin(th), dz / x * c];
}

/** The target's speed in m/s (soldiers report it, everything else from the tracked motion). */
const speedOf = (t, S) => (t.obj?.vel && typeof t.obj.vel.x === 'number' ? Math.hypot(t.obj.vel.x, t.obj.vel.z) : Math.hypot(S.vel[0], S.vel[2]));

/**
 * Every tick: track the fighting target and fire when the reaction time has passed and the weapon is ready. Fires only
 * through match.aim.fire; a refusal is counted and waits AIM_BOT.backoff before the next try.
 */
export function aimTick(bot, dt) {
  const m = bot.m, p = bot.p, c = m.combat, now = m.time;
  if (!aiming(bot) || !p.alive) return;
  const S = stateOf(bot);
  const tid = c.engagedOf(p) ?? c.targetOf(p);
  const t = tid ? c.resolve(tid) : null;
  if (!t || !t.alive) { S.tid = null; S.dir = null; return; }
  const a = p.arsenal, w = a?.cur, wc = WEAPON_COMBAT[w];
  if (!wc) return;
  const skill = skillOf(bot);
  const eye = c.eyeOf(p);
  const base = truePoint(m, t, w, false);

  // A new target: react, and the first aim lands off by a flick.
  if (S.tid !== tid) {
    S.tid = tid;
    S.readyAt = now + pair(AB.reaction, skill);
    const dist = len3([base[0] - eye[0], base[1] - eye[1], base[2] - eye[2]]);
    const f = pair(AB.flick, skill) * dist;
    S.pt = [base[0] + gauss(S) * f, base[1] + gauss(S) * f * 0.5, base[2] + gauss(S) * f];
    S.last = base.slice();
    S.vel = [0, 0, 0];
  }
  // The target's motion (smoothed) and the aim point following it with a lag, leading part of the motion.
  if (dt > 0) {
    const k = 1 - Math.exp(-dt / AB.velSmooth);
    for (let i = 0; i < 3; i++) S.vel[i] += ((base[i] - S.last[i]) / dt - S.vel[i]) * k;
  }
  S.last = base.slice();
  const lag = pair(AB.lag, skill), lead = AB.lead[0] + skill * AB.lead[1];
  const kk = 1 - Math.exp(-dt / Math.max(1e-3, lag));
  for (let i = 0; i < 3; i++) S.pt[i] += (base[i] + S.vel[i] * lag * lead - S.pt[i]) * kk;
  S.dir = unit([S.pt[0] - eye[0], S.pt[1] - eye[1], S.pt[2] - eye[2]]);

  // May it fire now? A grenade throw act() asked for goes first (it waits for the weapon timer like any shot).
  if (now < S.waitUntil) return;
  if (c.stunned(p) || m.actions?.casting(p)) return;
  updateArsenal(a, now);
  if (S.toss && (now > S.toss.until || throwGrenade(bot, S.toss.id))) S.toss = null;
  if (now < S.readyAt || a.cur !== w) return;
  if (a.reloading) return;
  if (Number.isFinite(a.ammo[w]) && a.ammo[w] <= 0) { startReload(a, now); return; }
  if (!canFire(a, now)) return;
  if (isMelee(w) && m.guard && (m.guard.of(p).guardAt !== null || now < m.guard.of(p).nextSwing)) return;   // committed swings: not yet
  const friendly = t.team === p.team;
  if (w === 'mender') {
    if (!friendly || !(t.obj.hp < t.obj.maxHp)) return;
  } else if (friendly || w === 'grenade') return; // grenades go by throwGrenade
  const flat = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
  let reach = wc.range * AIM.rangeMult;
  if (isMelee(w)) { // swing timing: a less skilled bot sometimes swings early, out of reach (rolled once per swing)
    if (S.swingReach === undefined) S.swingReach = AB.meleeReach[0] + S.rnd() * (1 - skill) * AB.meleeReach[1];
    reach = wc.range * AIM.rangeMult * S.swingReach + AIM.meleeSlack;
  }
  else if (AIM.scatterWeapons.includes(w)) reach = wc.range * AIM.rangeMult * AB.scatterReach;
  if (c.canAttack(p, tid, reach) !== null) return;
  shoot(bot, S, t, w, eye, flat, skill);
}

/** One shot at resolved target t with weapon w: the tracked aim (head rolled per shot), arc for projectiles, error, fire. */
function shoot(bot, S, t, w, eye, dist, skill) {
  const m = bot.m, p = bot.p, now = m.time;
  const head = t.kind === 'player' && w !== 'mender' && S.rnd() < AB.head[0] + skill * AB.head[1];
  const base = truePoint(m, t, w, false), want = head ? truePoint(m, t, w, true) : base;
  const at = [S.pt[0] + want[0] - base[0], S.pt[1] + want[1] - base[1], S.pt[2] + want[2] - base[2]]; // the tracked offset, at the chosen height
  const kind = WEAPONS[w]?.projectile;
  let d = kind ? arcDir(kind, eye, at) : unit([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]);
  if (!d) return null;
  const sp = AB.spread;
  const self = Math.hypot(p.vel?.x ?? 0, p.vel?.z ?? 0);
  const sigma = (sp.base + sp.perRange * dist / 100 + sp.perSpeed * speedOf(t, S) + sp.perSelf * self) * pair(AB.skillMul, skill) * (m.extras?.rank(p, 'deadeye') ? AB.marksman : 1);
  d = jitter(S, d, sigma);
  // A careful shooter: hold fire when the line (a miss flies on: the whole ray) passes a reflecting camp boss.
  if (noGo(bot, eye, d, (WEAPON_COMBAT[w]?.range ?? dist) * AIM.rangeMult + AIM.rangeSlack, w)) { S.waitUntil = now + AB.backoff; return null; }
  const res = m.aim.fire(p, eye, d, now);
  S.swingReach = undefined;
  if (!res.ok) {
    S.refused[res.err] = (S.refused[res.err] || 0) + 1;
    S.waitUntil = now + AB.backoff;
  } else {
    S.shots++;
    const bw = S.byWeapon[w] ??= [0, 0];
    bw[0]++; if (res.hits > 0) bw[1]++;
  }
  return res;
}

/**
 * Would a shot from eye along d (up to `reach` m) pass near something the bot must not hit: a reflecting camp boss, a mob walking
 * home (bot-camps.js campSkip)? A careful shooter holds fire then. Pellet cones and splash widen the margin.
 */
function noGo(bot, eye, d, reach, w) {
  const m = bot.m;
  const wide = AIM.scatterWeapons.includes(w) ? Math.tan(AIM.scatterCone) : isMelee(w) ? Math.tan(AIM.meleeCone) : 0;
  const splash = WEAPONS[w]?.projectile ? PROJECTILES[WEAPONS[w].projectile]?.splash ?? 0 : 0;
  for (const e of m.entities.values()) {
    if (!e.alive || !e.camp || !e.pos || !campSkip(bot, e, true, true)) continue;
    const v = [e.pos.x - eye[0], e.pos.y + (e.height ?? 1) * 0.5 - eye[1], e.pos.z - eye[2]];
    const along = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    if (along < -(e.radius ?? 1) || along > reach + (e.radius ?? 1) + splash) continue;
    const off = Math.hypot(v[0] - d[0] * along, v[1] - d[1] * along, v[2] - d[2] * along);
    if (off < (e.radius ?? 1) + (e.height ?? 1) * 0.5 + AB.noGoMargin + wide * Math.max(0, along) + splash) return true;
  }
  return false;
}

/**
 * A real grenade throw at target id: the grenade in hand for the throw, an arc solved to the target, the usual error, back to
 * the weapon it held. Returns the fire result, or null when it could not throw (out of reach, no grenade, reloading).
 */
export function throwGrenade(bot, id) {
  const m = bot.m, p = bot.p, c = m.combat, a = p.arsenal, now = m.time;
  if (!aiming(bot) || !a || !a.items.includes('grenade') || !(a.ammo.grenade > 0) || a.reloading) return null;
  const t = c.resolve(id);
  if (!t || !t.alive) return null;
  const S = stateOf(bot);
  if (now < S.waitUntil || now + 1e-9 < a.nextFire) return null;
  const prev = a.cur;
  if (prev !== 'grenade') selectWeapon(a, 'grenade');
  let res = null;
  if (canFire(a, now)) {
    const eye = c.eyeOf(p), at = c.aimPoint(t);
    const dist = Math.hypot(at[0] - eye[0], at[2] - eye[2]);
    if (dist <= WEAPON_COMBAT.grenade.range) {
      const skill = skillOf(bot), sp = AB.spread;
      const d0 = arcDir('grenade', eye, at);
      if (d0) {
        const sigma = (sp.base + sp.perRange * dist / 100 + sp.perSpeed * speedOf(t, S)) * pair(AB.skillMul, skill);
        const d = jitter(S, d0, sigma);
        res = noGo(bot, eye, d, dist + 4, 'grenade') ? null : m.aim.fire(p, eye, d, now);
        if (!res) { if (prev !== 'grenade') selectWeapon(a, prev); return null; }
        if (res.ok) S.grenades++;
        else { S.refused[res.err] = (S.refused[res.err] || 0) + 1; S.waitUntil = now + AB.backoff; }
      }
    }
  }
  if (prev !== 'grenade') selectWeapon(a, prev);
  return res;
}

/** act() wants a grenade on target id: thrown by aimTick as soon as the weapon timer allows (within AIM_BOT.tossWait s). */
export function queueGrenade(bot, id) {
  const a = bot.p.arsenal;
  if (!aiming(bot) || !a?.items.includes('grenade') || !(a.ammo.grenade > 0) || a.reloading) return false;
  stateOf(bot).toss = { id, until: bot.m.time + AB.tossWait };
  return true;
}

/** The target under the bot's crosshair for action id (what the server's `action` with `d` would take), else fallback. */
export function crosshair(bot, id, fallback) {
  const m = bot.m, p = bot.p, S = bot.aimS, rec = m.actions?.get(id);
  if (!S?.dir || !rec || (rec.target !== 'enemy' && rec.target !== 'friendly') || !aiming(bot)) return fallback;
  const friendly = rec.target === 'friendly';
  const range = (rec.range ?? WEAPON_COMBAT[p.arsenal.cur]?.range ?? 0) + AIM.rangeSlack;
  const tr = m.trace(m.combat.eyeOf(p), S.dir, range, p.team, p.id, friendly);
  const hitId = tr.player ? 'p' + tr.player.id : tr.structure ? 's' + tr.structure.id : tr.entity ? tr.entity.id : null;
  const team = tr.player?.team ?? tr.structure?.team ?? tr.entity?.team;
  if (!hitId || (tr.entity && campSkip(bot, tr.entity, true, true))) return fallback;
  if (friendly ? team === p.team : team !== p.team) return hitId;
  return fallback;
}

/** What tools/sim.mjs and the tests read: shots fired by the skill model and refusals by reason. */
export function aimBotStats(bot) {
  const S = bot.aimS;
  return S ? { shots: S.shots, grenades: S.grenades, refused: { ...S.refused }, byWeapon: structuredClone(S.byWeapon) } : { shots: 0, grenades: 0, refused: {}, byWeapon: {} };
}
