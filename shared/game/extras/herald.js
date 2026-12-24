// Herald: Command (DESIGN §17.20). Standard, Hold and Compel. See systems/extras.js for the shape of a module.

import { combineStats } from '../stats.js';
import { STAMINA } from '../stamina-data.js';
import { EXTRA_FX } from '../extras-data.js';
import { offAngle } from '../systems/guard.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const r2 = (v) => Math.round(v * 100) / 100;

export default function herald(match, { tell, foes, hurt, rank, idOf, live, commit, mod }) {
  const S = EXTRA_FX.standard, H = EXTRA_FX.hold, C = EXTRA_FX.compel;
  const banners = new Map();   // owner → entity
  const roots = new Map();     // soldier → until
  const thralls = new Map();   // owner → alien
  const eye = (o, h = 1.3) => [o.pos.x, o.pos.y + h, o.pos.z];
  let next = 1;

  // ---- Standard

  function furl(p, why = 'out') {
    const e = banners.get(p);
    if (!e) return;
    banners.delete(p);
    match.removeEntity(e);
    tell(e.pos, { k: 'furl', b: e.id, r: why });
  }
  function plant(p) {
    furl(p);
    const sn = Math.sin(p.yaw), cs = Math.cos(p.yaw), x = p.pos.x + sn * S.back - cs * S.side, z = p.pos.z + cs * S.back + sn * S.side, y = match.terrain.heightAt(x, z), pole = mod(p, 'pole'), reach = r2(S.reach * mod(p, 'banner'));
    const e = match.addEntity({
      id: `b${next++}`, team: p.team, owner: p.id, ownerP: p, kind: 'banner', targetable: true, last: true, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 },
      radius: S.radius, height: S.height, hp: S.hp * pole, maxHp: S.hp * pole, reach, until: match.time + S.lasts * pole,
      damage(n) { e.hp -= n; if (e.hp <= 0) furl(p, 'down'); },
    });
    banners.set(p, e);
    tell(e.pos, { k: 'banner', a: idOf(p), b: e.id, at: [x, y, z].map(r2), s: r2(S.lasts * pole), r: reach, m: p.team });
  }
  const bannerOf = (p) => { for (const e of banners.values()) if (e.team === p.team && flat(e.pos, p.pos) <= e.reach) return e; return null; };

  // ---- Hold and Compel

  function hold(p) {
    const inSight = foes(p, H.range), pick = match.combat.targetOf(p);   // the enemy chosen with Tab, if it is roughly ahead; else whoever is straight ahead
    const t = inSight.find((f) => f.id === pick && offAngle(p.pos, p.yaw, f.pos) < H.pick && match.los(eye(p), eye(f.obj, (f.obj.height ?? 1.8) * 0.6), f.obj)) ?? inSight.find((f) => f.obj.kind !== 'banner' && offAngle(p.pos, p.yaw, f.pos) < Math.atan2(H.width + (f.obj.radius ?? 0), f.d) && match.los(eye(p), eye(f.obj, (f.obj.height ?? 1.8) * 0.6), f.obj));
    if (!t) { tell(p.pos, { k: 'hold', a: idOf(p), v: null }); return; }
    if (t.kind === 'player') {
      roots.set(t.obj, match.time + H.lasts);
      if (t.obj.vel) t.obj.vel.x = t.obj.vel.z = 0;
      match.refreshStats(t.obj);
    } else if (canCompel(p, t.obj)) { compel(p, t.obj); return; } else match.melee?.stun(t.obj, H.lasts, p);
    tell(p.pos, { k: 'hold', a: idOf(p), v: t.id, s: H.lasts });
  }
  const canCompel = (p, a, below = C.below) => rank(p, 'herald') >= 3 && a.kind === 'alien' && !a.thrall && !a.dormant && a.hp < a.maxHp * below && a.def.speed > 0 && !a.brain && !a.def.boss && !a.def.brood && a.campRole !== 'boss';

  function free(p) {
    const a = thralls.get(p);
    if (!a) return;
    thralls.delete(p);
    if (a.alive) match.aliens.despawn(a);
  }
  /** The creature counts as beaten (its camp or nest is rid of it); the same creature then stands at the Herald's side. */
  function compel(p, was) {
    const { type, threat, yaw } = was, { x, z } = was.pos, share = Math.max(C.health, was.hp / was.maxHp);
    match.aliens.kill(was, p);
    free(p);
    const a = match.aliens.spawn(type, x, z, { threat });
    Object.assign(a, { team: p.team, thrall: p, yaw, hp: a.maxHp * share, until: match.time + C.lasts * mod(p, 'thrall'), atkAt: match.time + 0.5, brain: { update: serve } });
    match.aliens.refresh();
    thralls.set(p, a);
    used++;
    tell(a.pos, { k: 'compel', a: idOf(p), v: a.id, s: r2(C.lasts * mod(p, 'thrall')), m: p.team });
  }
  let used = 0;
  /** A compelled creature's brain: the nearest enemy around its master, else at heel. */
  function serve(a, dt) {
    const p = a.thrall, t = match.time;
    if (!live(p) || t >= a.until) { free(p); return; }
    const foe = foes(p, C.guard).filter((f) => f.obj.kind !== 'banner' && !match.abilities?.isCloaked?.(f.obj)).sort((x, y) => flat(x.pos, a.pos) - flat(y.pos, a.pos))[0];
    const goal = foe?.pos ?? p.pos, d = flat(goal, a.pos) || 0.01, reach = foe ? a.radius + (foe.obj.radius ?? 0.45) + (a.def.melee ? a.def.melee.range : C.spit) : C.heel;
    const go = d > reach * 0.9 ? a.def.speed : 0, k = 1 - Math.exp(-10 * dt), px = a.pos.x, pz = a.pos.z;
    a.vel.x += ((goal.x - px) / d * go - a.vel.x) * k; a.vel.z += ((goal.z - pz) / d * go - a.vel.z) * k;
    if ((a.stunUntil ?? 0) > t) a.vel.x = a.vel.z = 0;
    a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
    match.colliders.resolve(a.pos, a.body, px, pz);
    a.pos.y = match.terrain.heightAt(a.pos.x, a.pos.z);
    a.yaw = Math.atan2(-(goal.x - px), -(goal.z - pz));
    if (!foe || d > reach + 0.3 || t < a.atkAt || (a.stunUntil ?? 0) > t) return;
    const w = a.def.melee ?? a.def.spit;
    if (!w || !match.los(eye(a, a.height * 0.8), eye(foe.obj, 1), foe.obj)) return;
    a.atkAt = t + w.cooldown; a.attackUntil = t + 0.35;
    const n = w.dmg * a.scale * C.dmg * mod(p, 'thrall');
    if (foe.kind === 'player') hurt(foe, n * (match.guard.bite(foe.obj, a.pos) ?? 1), p, 'alien'); else match.damageEntity(foe.obj, n, p, a);
  }

  return {
    moves: {
      'extra.herald.standard'(p) { plant(p); return null; },
      'extra.herald.hold': (p) => commit(p, 'hold', H, hold),
    },
    api: {
      rooted: (p) => Math.max(0, (roots.get(p) ?? 0) - match.time),
      banner: (p) => banners.get(p) ?? null,
      compellable: canCompel,
      thrall: (p) => thralls.get(p) ?? null,
      compelled: () => used,
    },

    modifyAttack(info, p, id) {
      const v = info.source === 'guard' && id[0] === 'p' ? match.players.get(+id.slice(1)) : null;
      return v && (roots.get(v) ?? 0) > match.time ? { ...info, dmgMul: info.dmgMul * (1 + H.more) } : info;
    },

    tick(dt) {
      for (const [p, e] of banners) if (match.time >= e.until || !live(p)) furl(p);
      for (const [q, until] of roots) if (until <= match.time || !q.alive) { roots.delete(q); if (q.alive) match.refreshStats(q); }
      if (!banners.size) return;
      for (const q of match.players.values()) {
        const st = live(q) && match.stamina?.of(q);
        if (st && st.v < 100 && !st.sprinting && st.idle > STAMINA.regenDelay && bannerOf(q)) st.v = Math.min(100, st.v + STAMINA.regen * (S.gain - 1) * dt);
      }
    },
    clear(p) { furl(p); free(p); if (roots.delete(p) && p.alive) match.refreshStats(p); },
    gain: (n, p) => (bannerOf(p) ? n * S.gain : n),
    swingTime(mul, p) { const e = bannerOf(p); return e ? mul * (rank(e.ownerP, 'herald') >= 3 ? S.swing3 : S.swing) : mul; },
    playerStats: (s, p) => ((roots.get(p) ?? 0) > match.time ? combineStats(s, { speed: 0.01, jump: 0.01 }) : s),
  };
}
