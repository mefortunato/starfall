// The action system (DESIGN §16.4, contract docs/contracts/combat.md "Wave 2"): everything a soldier does besides the
// auto-attack is an action with an id: weapon specials, programs and utilities, gear-granted actions, perk actions
// (registered by C.3) and basics. This file is the engine; systems/actions.js wires it into the match (messages,
// ticks, hooks). Numbers and records: actions-data.js; how gear changes a special: weapon-mods-data.js `specials`.
//
// match.actions = createActions(match):
//   get(id) → record                      available(p) → [ids]
//   use(p, id, targetId|null, ground|null) → null | error code (see ACTION_ERRORS) | an abilities.js message
//   readyAt(p, id), gcdUntil(p), casting(p) → { id, until } | null, cancel(p, why)
//   register(record, handler)             handler(p, ctx) runs the effect once (at the end of a cast): returns an error string, or nothing;
//                                         { ammo: n } overrides the ammo spent. ctx = { p, id, rec, t, target (id), targetId (same), ground,
//                                         weapon, fx, plan } (t = combat.resolve(target), ground = [x, z]).
//   provide(fn)                           fn(p) → ids of registered actions p owns (perk systems, anything else)
//   applyStatus(p, id), hasStatus(p, id)  timed stat changes (STATUSES) that specials apply
// A hook any system may implement (reduce): actionCooldown(seconds, p, actionId) → seconds.
// Everything runs on the server; people and bots use the same use().

import { getBase } from './items.js';
import { weaponFx, specialPlan } from './systems/weapon-mods.js';
import { WEAPON_COMBAT, COMBAT } from './combat-data.js';
import { WEAPONS, PROJECTILES, STRUCTURES } from './data.js';
import { getRace } from '../races.js';
import { mulberry32 } from '../terrain.js';
import { combineStats } from './stats.js';
import { startReload } from './arsenal.js';
import { isMelee } from './melee-data.js';
import { ACTIONS, ACTION_CONFIG, ACTION_DEFAULTS, ACTION_NUMBERS, STATUSES } from './actions-data.js';

const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function createActions(match) {
  const rnd = mulberry32((match.seed ^ 0xac71) >>> 0);
  const roll = ([lo, hi]) => lo + (hi - lo) * rnd();
  const registry = new Map(); // id → { rec, handler }
  const providers = [];
  const states = new WeakMap(); // soldier → { gcdUntil, ready: Map(id → time), cast }
  const statuses = new Map();   // soldier → Map(statusId → until)
  const now = () => match.time;
  const combat = () => match.combat;

  const st = (p) => {
    let s = states.get(p);
    if (!s) { s = { gcdUntil: 0, ready: new Map(), cast: null }; states.set(p, s); }
    return s;
  };
  const isSoldier = (p) => !!p && p.role === 'soldier' && !!p.alive && !!p.arsenal;

  // ---------------------------------------------------------------- registry and availability

  function register(record, handler) {
    if (!record || typeof record.id !== 'string' || typeof handler !== 'function') throw new Error('register(record, handler): bad arguments');
    const rec = {
      ...ACTION_DEFAULTS, ...record,
      cost: { ...record.cost }, requires: { ...record.requires }, params: { ...ACTION_DEFAULTS.params, ...record.params },
    };
    registry.set(rec.id, { rec, handler });
    return rec;
  }
  const get = (id) => registry.get(id)?.rec ?? null;
  const provide = (fn) => { providers.push(fn); };

  const equippedItems = (p) => match.inventory?.equipped(p) ?? [];
  const hasTech = (team, type) => [...match.structures.values()].some((s) => s.team === team && s.type === type && s.progress >= 1 && s.hp > 0);
  const grantedIds = (p) => equippedItems(p).map((it) => getBase(it.base)?.action).filter(Boolean);
  const providedIds = (p) => providers.flatMap((fn) => fn(p) ?? []);

  function isAvailable(p, rec, extra) {
    if ((extra ?? providedIds(p)).includes(rec.id)) return true;
    const rq = rec.requires;
    if (rq.weapon && p.arsenal.cur !== rq.weapon) return false;
    if (rq.carry && !p.arsenal.items.includes(rq.carry)) return false;
    if (rq.melee && !isMelee(p.arsenal.cur)) return false; // melee actions (N.2a): a melee weapon in hand
    if (rec.kind === 'gear') return grantedIds(p).includes(rec.id);
    if (rq.item && !equippedItems(p).some((it) => it.base === rq.item)) return false;
    if (rq.tech && !hasTech(p.team, rq.tech)) return false;
    if (rq.perk) return !!(match.pperks?.has ? match.pperks.has(p, rq.perk) : match.pperks?.owned?.(p)?.includes(rq.perk));
    if (rec.kind === 'perk') return false; // a perk action needs a perk or a provider
    return true;
  }

  function available(p) {
    if (!isSoldier(p)) return [];
    const extra = providedIds(p);
    const out = [];
    for (const { rec } of registry.values()) if (isAvailable(p, rec, extra)) out.push(rec.id);
    return out;
  }

  function readyAt(p, id) {
    const rec = get(id);
    if (!rec) return 0;
    if (rec.kind === 'program') return match.abilities?.readyAt(p) ?? 0; // the program's own cooldown (abilities.js)
    return states.get(p)?.ready.get(id) ?? 0;
  }
  const gcdUntil = (p) => states.get(p)?.gcdUntil ?? 0;
  const casting = (p) => { const c = states.get(p)?.cast; return c ? { id: c.id, until: c.until } : null; };

  // ---------------------------------------------------------------- statuses (timed stat changes)

  function applyStatus(q, id) {
    const def = STATUSES[id];
    if (!def || !q?.alive) return;
    let m = statuses.get(q);
    if (!m) statuses.set(q, m = new Map());
    m.set(id, now() + def.duration);
    match.refreshStats(q);
  }
  const hasStatus = (q, id) => (statuses.get(q)?.get(id) ?? 0) > now();
  function statusStats(q) {
    const m = statuses.get(q);
    if (!m) return null;
    let out = null;
    for (const [id, until] of m) if (until > now()) out = combineStats(out ?? {}, STATUSES[id].stats);
    return out;
  }
  function expireStatuses() {
    for (const [q, m] of statuses) {
      let changed = false;
      for (const [id, until] of m) if (until <= now()) { m.delete(id); changed = true; }
      if (!m.size) statuses.delete(q);
      if (changed && q.alive) match.refreshStats(q);
    }
  }

  // ---------------------------------------------------------------- validation

  const weaponOf = (p, rec) => rec.requires.weapon ?? rec.requires.carry ?? p.arsenal.cur;
  // actionParam hook (race x profession synergies, DESIGN §17.8): a system may change an action's range, cast time or cast break per soldier.
  const rangeOf = (p, rec) => (rec.range != null ? match.reduce('actionParam', rec.range, p, rec.id, 'range')
    : rec.kind === 'weapon' ? WEAPON_COMBAT[weaponOf(p, rec)]?.range ?? 0 : null);

  function fitsTarget(p, rec, r) {
    if (!r || !r.alive || r.obj === p) return rec.target === 'friendly' && r?.obj === p && r.alive && (!rec.kinds || rec.kinds.includes('player'));
    if (rec.kinds && !rec.kinds.includes(r.kind)) return false;
    if (rec.target === 'enemy') {
      if (r.team === p.team) return false;
      if (match.vision && !match.vision.canSee(p.team, r.obj)) return false;
      if (r.kind === 'player' && match.abilities?.isCloaked?.(r.obj) && flat(p.pos, r.pos) > COMBAT.cloakReveal) return false;
      return true;
    }
    if (rec.target === 'friendly') return r.team === p.team;
    return true;
  }

  /** Everything use() and a finishing cast check; { err } or { ctx }. resume: a cast finishing (skip casting/gcd/cooldown). */
  function check(p, id, targetId, ground, resume = false) {
    if (match.over) return { err: 'over' };
    if (!isSoldier(p)) return { err: 'dead' };
    const entry = registry.get(id);
    if (!entry) return { err: 'unknown' };
    const rec = entry.rec, s = st(p), a = p.arsenal, t0 = now();
    if (!isAvailable(p, rec)) return { err: 'unavailable' };
    if (combat().stunned(p)) return { err: 'stunned' };
    if (rec.kind === 'weapon' && combat().settleLeft(p, weaponOf(p, rec)) > 0) return { err: 'moving' }; // ranged settle (DESIGN §17.2)
    if (!resume) {
      if (s.cast) return { err: 'casting' };
      if (rec.gcd && t0 < s.gcdUntil) return { err: 'gcd' };
      if (readyAt(p, id) > t0) return { err: 'cooldown' };
    }
    const wid = weaponOf(p, rec);
    if (rec.cost.ammo) {
      if (a.reloading === wid) return { err: 'reloading' };
      if (!(a.ammo[wid] >= rec.cost.ammo)) return { err: 'ammo' };
    }
    if (rec.cost.charge && (match.inventory?.chargesOf(p) ?? 0) < 1) return { err: 'charge' };

    // Target and ground.
    let t = null, tid = null, gpos = null;
    if (rec.target !== 'self') {
      // The client sends its aim; without one the aim the match knows, then the fighting target (DESIGN §16.8): the first
      // that fits the action.
      const explicit = typeof targetId === 'string' && targetId ? targetId : null;
      let cand = explicit;
      if (!cand) {
        const slots = [combat().targetOf(p), combat().engagedOf?.(p)].filter(Boolean);
        cand = slots.find((id) => fitsTarget(p, rec, combat().resolve(id))) ?? slots[0] ?? null;
      }
      if (ground != null) {
        if (!Array.isArray(ground) || ground.length !== 2 || !ground.every(Number.isFinite)
          || Math.hypot(ground[0], ground[1]) > match.map.radius) return { err: 'bad_ground' };
        gpos = [ground[0], ground[1]];
      }
      if (cand) {
        const r = combat().resolve(cand);
        if (fitsTarget(p, rec, r)) { t = r; tid = cand; }
        else if (explicit || !(rec.targetOptional || gpos)) return { err: 'bad_target' };
      }
      if (!t && !gpos && !rec.targetOptional) return { err: 'no_target' };
      if (t && rec.target === 'ground') gpos = null; // a target stands for its own position
      if (!t && (rec.target === 'enemy' || rec.target === 'friendly')) gpos = null;
      if (t) {
        const R = rangeOf(p, rec);
        if (R !== null) {
          const e = combat().canAttack(p, tid, R);
          if (e === 'range') return { err: 'range' };
          if (e === 'los' && rec.los) return { err: 'los' };
          if (e === 'invalid') return { err: 'bad_target' };
        }
      } else if (gpos) {
        const R = rangeOf(p, rec);
        if (R !== null && Math.hypot(gpos[0] - p.pos.x, gpos[1] - p.pos.z) > R) return { err: 'range' };
      }
    }
    const weapon = rec.kind === 'weapon' ? wid : null;
    const fx = weapon ? weaponFx(equippedItems(p), weapon) : {};
    return { ctx: { p, id, rec, t, target: tid, targetId: tid, ground: gpos, weapon, fx, plan: weapon ? specialPlan(fx, id) : null } };
  }

  // ---------------------------------------------------------------- using

  function spendAmmo(p, rec, n) {
    const a = p.arsenal, wid = weaponOf(p, rec);
    if (Number.isFinite(a.ammo[wid])) a.ammo[wid] = Math.max(0, a.ammo[wid] - n);
    if (wid !== a.cur) return;
    if (rec.kind === 'weapon') a.nextFire = Math.max(a.nextFire, now() + (WEAPON_COMBAT[wid]?.interval ?? 0) / (a.stats?.fireRate ?? 1));
    if (a.ammo[wid] <= 0 && WEAPONS[wid]?.mag) startReload(a, now());
  }

  function announce(ctx) {
    const { p, id } = ctx;
    const ev = { t: 'act', a: combat().idOf(p), id };
    if (ctx.target) ev.v = ctx.target;
    if (ctx.ground) ev.at = ctx.ground.map(r2);
    const o = p.pos, range2 = COMBAT.visualRange ** 2;
    match.broadcast(ev, (q) => !q.pos || (q.pos.x - o.x) ** 2 + (q.pos.z - o.z) ** 2 <= range2);
  }

  /** Runs the effect and applies costs, cooldown and global cooldown. Null or an error. */
  function perform(p, ctx, fromCast) {
    const { rec } = ctx, s = st(p);
    const res = registry.get(ctx.id).handler(p, ctx);
    if (typeof res === 'string') return res;
    if (rec.cost.ammo) spendAmmo(p, rec, res?.ammo ?? rec.cost.ammo);
    const cd = rec.cooldown > 0 ? match.reduce('actionCooldown', rec.cooldown, p, rec.id) : 0;
    if (cd > 0) s.ready.set(rec.id, now() + cd);
    if (rec.gcd && !fromCast) s.gcdUntil = now() + ACTION_CONFIG.gcd;
    announce(ctx);
    return null;
  }

  function use(p, id, targetId = null, ground = null) {
    if (match.services?.isOpen(p)) return 'busy';
    const c = check(p, id, targetId, ground);
    if (c.err) return c.err;
    const { ctx } = c;
    if (ctx.rec.cast > 0) return startCast(p, ctx);
    return perform(p, ctx, false);
  }

  // ---------------------------------------------------------------- casts

  const sendCast = (p, id, until, why) => p.client?.send(until === null ? { t: 'cast', id, until: null, why } : { t: 'cast', id, until: r2(until) });

  function startCast(p, ctx) {
    const s = st(p);
    const seconds = match.reduce('actionParam', ctx.rec.cast, p, ctx.id, 'cast');
    s.cast = {
      id: ctx.id, until: now() + seconds, br: match.reduce('actionParam', ctx.rec.castBreak, p, ctx.id, 'castBreak'), target: ctx.target, ground: ctx.ground, weapon: p.arsenal.cur,
      x: p.pos.x, z: p.pos.z,
    }; // the fighting target stays engaged; combat.js holds the auto-attack while the cast runs
    if (ctx.rec.gcd) s.gcdUntil = now() + ACTION_CONFIG.gcd;
    sendCast(p, ctx.id, s.cast.until);
    return null;
  }

  function endCast(p, why, ok) {
    const s = states.get(p), cast = s?.cast;
    if (!cast) return;
    s.cast = null;
    if (!ok) s.gcdUntil = Math.min(s.gcdUntil, now()); // a broken cast costs nothing
    sendCast(p, cast.id, null, why);
  }

  function cancel(p, why = 'cancel') {
    if (!states.get(p)?.cast) return 'no_cast';
    endCast(p, why, false);
    return null;
  }

  function tickCasts() {
    for (const p of match.players.values()) {
      const s = states.get(p), cast = s?.cast;
      if (!cast) continue;
      const br = cast.br;
      if (!p.alive) { endCast(p, 'dead', false); continue; }
      if (p.arsenal.cur !== cast.weapon) { endCast(p, 'weapon', false); continue; }
      if ((br === 'move' || br === 'both') && Math.hypot(p.pos.x - cast.x, p.pos.z - cast.z) > ACTION_CONFIG.castMoveTolerance) { endCast(p, 'move', false); continue; }
      if (cast.target && !combat().resolve(cast.target)?.alive) { endCast(p, 'target', false); continue; }
      if (now() < cast.until) continue;
      const c = check(p, cast.id, cast.target, cast.ground, true);
      const err = c.err ?? perform(p, c.ctx, true);
      endCast(p, err ?? 'done', !err);
    }
  }

  /** modifyPlayerDamage observer: a big enough hit breaks a cast that can be broken by damage. */
  function onDamage(dmg, victim, attacker) {
    const cast = states.get(victim)?.cast;
    if (!cast || attacker === victim || dmg < ACTION_CONFIG.castBreakDamage) return;
    const br = cast.br;
    if (br === 'damage' || br === 'both') endCast(victim, 'damage', false);
  }

  // ---------------------------------------------------------------- effects

  /** One attack roll of the action's weapon at ctx.target, with the record's numbers and the gear's plan. */
  function strike(ctx, o = {}) {
    const P = ctx.rec.params;
    return combat().resolveAttack(ctx.p, o.target ?? ctx.target, {
      weapon: ctx.weapon, source: ctx.id, dmgMul: (P.dmgMul ?? 1) * (o.dmgMul ?? 1), arMul: P.arMul ?? 1,
      critAdd: (P.critAdd ?? 0) + (ctx.plan?.critAdd ?? 0),
    });
  }

  function knock(q, from, speed) {
    const dx = q.pos.x - from.x, dz = q.pos.z - from.z, l = Math.hypot(dx, dz) || 1;
    const vx = dx / l * speed, vz = dz / l * speed, vy = speed * ACTION_NUMBERS.pushUp;
    if (q.bot) { q.vel.x += vx; q.vel.z += vz; q.vel.y += vy; q.onGround = false; }
    else q.client?.send({ t: 'push', v: [r2(vx), r2(vy), r2(vz)] });
  }

  /** The projectile the last attack launched (same tick, same owner), tagged with the action. */
  function tagProjectile(p, action) {
    let pr = null;
    for (const v of match.projectiles.values()) pr = v;
    if (!pr || pr.owner !== p.id || pr.born !== now()) return null;
    pr.action = action;
    return pr;
  }

  /** The nearest enemy within the pierce band behind the target (Piercing Coil), as an id. */
  function behindTarget(ctx, band) {
    const { p, t } = ctx;
    const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz = dz / l;
    let best = null, bestAlong = Infinity;
    const cands = [...[...match.players.values()].filter((q) => q.role === 'soldier').map((q) => combat().idOf(q)), ...match.entities.keys()];
    for (const cid of cands) {
      if (cid === ctx.target) continue;
      const r = combat().resolve(cid);
      if (!r || !r.alive || r.team === p.team || r.obj === p) continue;
      const rx = r.pos.x - t.pos.x, rz = r.pos.z - t.pos.z;
      const along = rx * ux + rz * uz, lateral = Math.abs(rx * uz - rz * ux);
      if (along <= 0 || along > band.range || lateral > band.lateral || along >= bestAlong) continue;
      if (combat().canAttack(p, cid, WEAPON_COMBAT[ctx.weapon].range)) continue;
      best = cid; bestAlong = along;
    }
    return best;
  }

  /** A few quick rolls (Burst Volley, Quick Draw): one more with Burst Converter, never more than the magazine holds. */
  function volley(p, ctx) {
    const n = Math.min(ctx.rec.params.rolls + (ctx.plan?.extraRolls ?? 0), p.arsenal.ammo[ctx.weapon]);
    let used = 0;
    for (let i = 0; i < n; i++) {
      if (!combat().resolve(ctx.target)?.alive) break;
      strike(ctx);
      used++;
    }
    return { ammo: used };
  }

  /** A point-and-click throw: at an enemy it rolls to land on it, otherwise it lands on the ground spot. */
  function throwGrenade(p, ctx) {
    const t = ctx.t;
    if (t && t.team !== p.team && t.obj !== p) {
      combat().resolveAttack(p, ctx.target, { weapon: 'grenade', source: ctx.id });
      tagProjectile(p, ctx.id);
      return null;
    }
    const gx = t ? t.pos.x : ctx.ground[0], gz = t ? t.pos.z : ctx.ground[1];
    const def = PROJECTILES.grenade;
    const from = [p.pos.x, p.pos.y + getRace(p.race).height * 0.9, p.pos.z];
    const dest = [gx, match.terrain.heightAt(gx, gz) + ACTION_NUMBERS.groundMargin, gz];
    let dx = dest[0] - from[0], dy = dest[1] - from[1], dz = dest[2] - from[2];
    const len = Math.hypot(dx, dy, dz) || 1, off = 0.8;
    const start = [from[0] + dx / len * off, from[1] + dy / len * off, from[2] + dz / len * off];
    dx = dest[0] - start[0]; dy = dest[1] - start[1]; dz = dest[2] - start[2];
    const T = Math.max(COMBAT.minFlight, Math.hypot(dx, dy, dz) / def.speed);
    const vel = [dx / T, dy / T + 0.5 * def.gravity * (T + COMBAT.flightStep), dz / T];
    const pr = match.launch('grenade', start, vel, p.team, p.id, null);
    pr.fuse = T + 0.03;
    pr.action = ctx.id;
    return null;
  }

  function surge(p, ctx) {
    const { t, rec } = ctx, P = rec.params;
    const boost = p.race === 'lumen' ? P.lumenBoost : 1;
    let amount = 0;
    if (t.kind === 'player') {
      const q = t.obj;
      if (q.hp >= q.maxHp) return 'need_heal';
      const before = q.hp;
      q.hp = Math.min(q.maxHp, q.hp + roll(P.heal) * boost * match.statsOf(p).heal);
      amount = q.hp - before;
      match.hook('onHeal', p, q, amount);
    } else {
      const s = t.obj;
      if (s.progress >= 1 && s.hp >= s.maxHp) return 'need_heal';
      amount = roll(P.repair) * boost;
      if (s.progress < 1 && match.construction?.assist?.(s, p)) {
        // N6d: on a construction site a mend makes the caster a builder for a moment (systems/construction.js assist)
      } else if (s.progress < 1) {
        const add = amount / s.maxHp;
        s.progress = Math.min(1, s.progress + add);
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.9 * add);
        if (s.progress >= 1) match.completeStructure(s);
      } else s.hp = Math.min(s.maxHp, s.hp + amount);
      match.dirty.add(s.id);
    }
    const result = { r: 1, n: Math.round(amount) };
    const hit = { t: 'hit', a: combat().idOf(p), v: ctx.target, r: 1, n: result.n, w: ctx.id, heal: 1 };
    p.client?.send(hit);
    if (t.kind === 'player' && t.obj !== p) t.obj.client?.send(hit);
    const o = [p.pos.x, p.pos.y + getRace(p.race).height * 0.9, p.pos.z], e = [t.pos.x, t.pos.y + 1.2, t.pos.z];
    match.broadcast({ t: 'mend', id: p.id, o: o.map(r2), e: e.map(r2) }, (q) => q.id !== p.id);
    match.hook('onAttack', p, ctx.target, result, { weapon: 'mender', source: ctx.id, heal: true });
    return null;
  }

  // ---- programs and utilities: aim a unit vector from the target or ground, then call abilities.js

  const radiusOf = (t) => (t.kind === 'player' ? getRace(t.obj.race).radius : t.kind === 'structure' ? STRUCTURES[t.obj.type].radius : t.obj.radius ?? 0.5);

  function aimFor(p, ctx, vertical) {
    const eye = [p.pos.x, p.pos.y + getRace(p.race).height * 0.9, p.pos.z];
    let to = null;
    if (ctx.t) {
      const h = ctx.t.kind === 'player' ? getRace(ctx.t.obj.race).height * 0.6 : ctx.t.kind === 'structure' ? 1.5 : (ctx.t.obj.height ?? 1) * 0.6;
      to = [ctx.t.pos.x, ctx.t.pos.y + h, ctx.t.pos.z];
    } else if (ctx.ground) to = [ctx.ground[0], match.terrain.heightAt(ctx.ground[0], ctx.ground[1]) + ACTION_NUMBERS.groundMargin, ctx.ground[1]];
    if (to) {
      const d = [to[0] - eye[0], vertical ? to[1] - eye[1] : 0, to[2] - eye[2]], len = Math.hypot(...d);
      if (len > 1e-3) return d.map((x) => x / len);
    }
    const cp = vertical ? Math.cos(p.pitch ?? 0) : 1;
    return [-Math.sin(p.yaw) * cp, vertical ? Math.sin(p.pitch ?? 0) : 0, -Math.cos(p.yaw) * cp];
  }

  function abilityHandler(kind, name) {
    return (p, ctx) => {
      const actx = {};
      if (ctx.t?.kind === 'structure') actx.structure = ctx.t.obj;
      if (name === 'blink' && (ctx.t || ctx.ground)) {
        const to = ctx.t ? ctx.t.pos : { x: ctx.ground[0], z: ctx.ground[1] };
        actx.maxDist = flat(p.pos, to) - (ctx.t ? radiusOf(ctx.t) + ACTION_NUMBERS.blinkStopShort : 0);
      }
      const r = match.abilities.use(p, kind, aimFor(p, ctx, name === 'flare'), actx);
      return r ?? null;
    };
  }

  // ---- registration of the built-in records

  const vol = (p, ctx) => volley(p, ctx);
  const HANDLERS = {
    'basic.reload': (p) => (startReload(p.arsenal, now()) ? null : 'no_reload'),

    'carbine.burst': vol,
    'pistol.quickdraw': vol,
    'carbine.suppress': (p, ctx) => {
      const res = strike(ctx);
      if (res.r > 0 && ctx.t.kind === 'player') applyStatus(ctx.t.obj, ctx.rec.params.status);
      return null;
    },
    'scatter.pointblank': (p, ctx) => { strike(ctx); return null; },
    'scatter.concuss': (p, ctx) => {
      const res = strike(ctx);
      if (res.r > 0 && ctx.t.kind === 'player' && ctx.t.obj.alive) {
        knock(ctx.t.obj, p.pos, ctx.rec.params.push);
        applyStatus(ctx.t.obj, ctx.rec.params.status);
      }
      return null;
    },
    'rail.aimed': (p, ctx) => {
      strike(ctx);
      if (ctx.plan.pierce) {
        const second = behindTarget(ctx, ctx.plan.pierce);
        if (second) strike(ctx, { target: second, dmgMul: ctx.plan.pierce.dmgMul });
      }
      return null;
    },
    'rail.overload': (p, ctx) => { strike(ctx); return null; },
    'launcher.demolition': (p, ctx) => {
      strike(ctx);
      const pr = tagProjectile(p, ctx.id);
      if (pr?.def) pr.def.structMul *= ctx.rec.params.structMul;
      return null;
    },
    'launcher.shrapnel': (p, ctx) => {
      strike(ctx);
      const pr = tagProjectile(p, ctx.id);
      if (pr?.def) pr.def.splash *= ctx.rec.params.splashMul;
      return null;
    },
    'mender.surge': surge,
    'grenade.throw': throwGrenade,

    'gear.adrenal_surge': (p, ctx) => { applyStatus(p, ctx.rec.params.status); return null; },
    'gear.field_patch': (p, ctx) => {
      p.hp = Math.min(p.maxHp, p.hp + ctx.rec.params.heal * match.statsOf(p).heal);
      return null;
    },
    'gear.shockwave': (p, ctx) => {
      const P = ctx.rec.params;
      for (const q of match.players.values()) {
        if (!q.alive || q.team === p.team || flat(q.pos, p.pos) > P.radius) continue;
        knock(q, p.pos, P.push);
        applyStatus(q, P.status);
      }
      return null;
    },
  };

  for (const rec of Object.values(ACTIONS)) {
    const [group, name] = rec.id.split('.');
    const handler = HANDLERS[rec.id] ?? (group === 'program' || group === 'utility' ? abilityHandler(group, name) : null);
    if (!handler) throw new Error(`no handler for action ${rec.id}`);
    register(rec, handler);
  }

  /** Projectile hook: Shrapnel slows every enemy soldier its blast touches. */
  function onExplode(pr, at) {
    if (pr.action !== 'launcher.shrapnel') return;
    const status = get(pr.action).params.status, splash = pr.def?.splash ?? 0;
    for (const q of match.players.values()) {
      if (!q.alive || q.team === pr.team) continue;
      const h = getRace(q.race);
      const cy = Math.max(q.pos.y, Math.min(q.pos.y + h.height, at[1]));
      if (Math.hypot(q.pos.x - at[0], cy - at[1], q.pos.z - at[2]) - h.radius < splash) applyStatus(q, status);
    }
  }

  /** Ends action id's cooldown for p at once (personal perk triggers: a kill resets Execute). */
  function resetCooldown(p, id) {
    const s = states.get(p);
    if (s?.ready.has(id)) s.ready.delete(id);
  }

  function reset(p) {
    states.delete(p);
    statuses.delete(p);
  }

  return {
    get, available, use, readyAt, gcdUntil, casting, cancel, register, provide, applyStatus, hasStatus, resetCooldown,
    // used by the system wrapper
    statusStats, expireStatuses, tickCasts, onDamage, onExplode, reset, endCast,
  };
}
