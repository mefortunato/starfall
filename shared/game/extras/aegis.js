// Aegis: Retaliation (DESIGN §17.20). Shockwave, Chain and Bastion. See systems/extras.js for the shape of a module.

import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { isMelee } from '../melee-data.js';
import { GUARD } from '../guard-data.js';
import { EXTRA_FX } from '../extras-data.js';
import { offAngle } from '../systems/guard.js';

export default function aegis(match, { tell, foes, hurt, stagger, rank, idOf, live, commit, mod }) {
  const S = EXTRA_FX.shockwave, C = EXTRA_FX.chain, B = EXTRA_FX.bastion;
  const drags = new Map();     // victim → { by, until }
  const ground = (q) => { const g = match.terrain.heightAt(q.pos.x, q.pos.z); return Math.max(g, match.colliders.groundAt(q.pos.x, q.pos.z, q.pos.y, g)); };
  const at = (o, h = 1) => [o.pos.x, o.pos.y + h, o.pos.z].map((v) => Math.round(v * 100) / 100);

  function slam(p) {
    const hit = [];
    for (const t of foes(p, S.range)) {
      if (offAngle(p.pos, p.yaw, t.pos) > S.arc + 0.4 / Math.max(1, t.d) || t.obj.flying || t.pos.y - ground(t.obj) > S.clear) continue;
      if (!match.los([p.pos.x, p.pos.y + 1, p.pos.z], [t.pos.x, t.pos.y + 0.8, t.pos.z], t.obj)) continue;
      let s = 0;
      if (t.kind === 'player') s = stagger(t.obj, S.stagger); else match.melee?.stun(t.obj, S.stagger, p);
      hit.push([t.id, Math.round(hurt(t, S.dmg * mod(p, 'slam'), p)), s]);
    }
    tell(p.pos, { k: 'slam', a: idOf(p), y: p.yaw, hit });
  }

  function hook(p) {
    const t = foes(p, C.range).find((f) => offAngle(p.pos, p.yaw, f.pos) < Math.atan2(C.width + (f.obj.radius ?? 0), f.d) && match.los([p.pos.x, p.pos.y + 1.3, p.pos.z], [f.pos.x, f.pos.y + 1, f.pos.z], f.obj));
    if (!t || t.obj.def?.boss || t.obj.campRole === 'boss') { tell(p.pos, { k: 'hook', a: idOf(p), v: t?.id ?? null, r: 'miss' }); return; }
    if (t.kind === 'player' && match.guard.guarding(t.obj, p.pos)) { tell(p.pos, { k: 'hook', a: idOf(p), v: t.id, r: 'guard' }); return; }
    if (t.kind === 'player') { match.guard.interrupt(t.obj); match.guard.stagger(t.obj, Math.max(0, t.d - C.to) / C.speed + C.hold); } else match.melee?.stun(t.obj, C.hold + t.d / C.speed, p);
    drags.set(t.obj, { by: p, until: match.time + C.range / C.speed + 0.1 });
    tell(p.pos, { k: 'hook', a: idOf(p), v: t.id, r: 'hit' });
  }

  return {
    moves: {
      'extra.aegis.shockwave': (p) => commit(p, 'slam', S, slam),
      'extra.aegis.chain': (p) => commit(p, 'hook', C, hook),
    },

    tick(dt) {
      for (const [q, g] of drags) {
        const dx = g.by.pos.x - q.pos.x, dz = g.by.pos.z - q.pos.z, d = Math.hypot(dx, dz), go = Math.min(d - C.to, C.speed * dt);
        if (go <= 0.01 || !q.alive || !live(g.by) || match.time > g.until) { drags.delete(q); continue; }
        const x = q.pos.x + dx / d * go, z = q.pos.z + dz / d * go, y = Math.max(match.terrain.heightAt(x, z), match.colliders.groundAt(x, z, q.pos.y + 1, -1e9)) + 0.05;
        if (match.colliders.pointBlocked(x, y + 0.9, z) || !match.los([q.pos.x, q.pos.y + 1, q.pos.z], [x, y + 1, z], q)) { drags.delete(q); continue; }
        q.pos.x = x; q.pos.y = y; q.pos.z = z;
        if (q.vel) q.vel.x = q.vel.z = 0;
        q.client?.send({ t: 'correct', p: at(q, 0) });
      }
    },
    clear(p) { drags.delete(p); for (const [q, g] of drags) if (g.by === p) drags.delete(q); },

    // Bastion: part of what the guard stops goes back, and allies close behind it are covered from shots.
    onBlow(p, id, r, sw) {
      if (r !== 'guard' && r !== 'held') return;
      const v = match.players.get(+id.slice(1));
      if (!v?.alive || !p.alive || rank(v, 'aegis') < 3) return;
      const n = hurt({ kind: 'player', obj: p }, sw.K.dmg * B.back * mod(v, 'back'), v);
      tell(v.pos, { k: 'back', a: idOf(v), v: idOf(p), n: Math.round(n) });
    },
    modifyPlayerDamage(dmg, v, a, weapon) {      // (runs before guard.js halves a guarded shot)
      if (!a?.pos || !WEAPON_COMBAT[weapon] || isMelee(weapon) || a.team === v.team) return dmg;
      if (match.guard.guarding(v, a.pos)) {
        if (rank(v, 'aegis') >= 3 && live(a)) match.damagePlayer(a, dmg * B.back * mod(v, 'back') / COMBAT.pvpDamage, v, v.arsenal.cur);
        return dmg;
      }
      for (const q of match.players.values()) {
        if (q === v || !live(q) || q.team !== v.team || rank(q, 'aegis') < 3 || !match.guard.guarding(q, a.pos)) continue;
        const near = Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z);
        if (near <= B.behind && Math.hypot(a.pos.x - q.pos.x, a.pos.z - q.pos.z) < Math.hypot(a.pos.x - v.pos.x, a.pos.z - v.pos.z)) return dmg * GUARD.ranged;
      }
      return dmg;
    },
  };
}
