// Ravager: Ambush (DESIGN §17.20). Vault, Veil and Bloodletting. See systems/extras.js for the shape of a module.

import { getRace } from '../../races.js';
import { EXTRA_FX, EXTRA_ERRORS } from '../extras-data.js';
import { offAngle } from '../systems/guard.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default function ravager(match, { tell, foes, rank, idOf, live, commit, gone, mod }) {
  const V = EXTRA_FX.vault, L = EXTRA_FX.veil, B = EXTRA_FX.bloodletting;
  const leaps = new Map();     // soldier → { from, to, yaw, turn, at, until }
  const veil = new Map();      // soldier → until

  /** The foe p would leap over, and a free spot behind them: { t, to } or null. */
  function over(p) {
    const h = getRace(p.race).height, eye = [p.pos.x, p.pos.y + h * 0.9, p.pos.z];
    for (const t of foes(p, V.range)) {
      if (t.d < V.near || offAngle(p.pos, p.yaw, t.pos) > V.aim || Math.abs(t.pos.y - p.pos.y) > V.height) continue;
      if (t.kind === 'entity' && (t.obj.height ?? 0) > V.height + 1) continue;
      if (!match.los(eye, [t.pos.x, t.pos.y + 1.2, t.pos.z], t.obj)) continue;
      const ux = (t.pos.x - p.pos.x) / t.d, uz = (t.pos.z - p.pos.z) / t.d, past = V.behind + (t.obj.radius ?? 0.4);
      const x = t.pos.x + ux * past, z = t.pos.z + uz * past, g = match.terrain.heightAt(x, z), y = Math.max(g, match.colliders.groundAt(x, z, p.pos.y, g));
      if (!match.terrain.walkable(x, z, 0) || [0.3, 0.6, 0.95].some((f) => match.colliders.pointBlocked(x, y + h * f, z))) continue;
      if (!match.los([t.pos.x, t.pos.y + 1.2, t.pos.z], [x, y + 1.2, z], t.obj)) continue;
      return { t, to: { x, y, z } };
    }
    return null;
  }
  function leap(p) {
    const f = over(p);
    if (!f) { tell(p.pos, { k: 'vault', a: idOf(p), r: 'miss' }); return; }
    const { t, to } = f, yaw = Math.atan2(to.x - t.pos.x, to.z - t.pos.z), turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    leaps.set(p, { from: { ...p.pos }, to, yaw: p.yaw, turn, at: match.time, until: match.time + V.flight });
    tell(p.pos, { k: 'vault', a: idOf(p), v: t.id, f: [p.pos.x, p.pos.y, p.pos.z].map(r2), to: [to.x, to.y, to.z].map(r2), y: r2(p.yaw), u: r2(turn), s: V.flight, h: V.rise });
  }

  const veiled = (p) => (veil.get(p) ?? 0) > match.time;
  function show(p) {
    if (!veil.delete(p)) return;
    tell(p.pos, { k: 'veil', a: idOf(p), s: 0 });
  }
  /** Does a swing of p find v open: from behind, or standing staggered? */
  const bare = (p, v) => match.guard.staggered(v) || offAngle(v.pos, v.yaw, p.pos) > Math.PI - B.arc;

  return {
    moves: {
      'extra.ravager.vault': (p) => (over(p) ? commit(p, 'vault', V, leap) : EXTRA_ERRORS.noFoe),
      'extra.ravager.veil'(p) {
        if (match.guard.of(p).swing) return EXTRA_ERRORS.busy;
        match.guard.lower(p);
        const s = r2(L.lasts * mod(p, 'veil'));
        veil.set(p, match.time + s);
        for (const s of match.structures.values()) if (s.target === p.id) s.target = null;
        tell(p.pos, { k: 'veil', a: idOf(p), s });
        return null;
      },
    },
    api: { veiled, leaping: (p) => leaps.has(p) },

    tick() {
      for (const [p, until] of veil) if (until <= match.time || !p.alive || match.guard.of(p).swing) show(p);
      for (const [p, l] of leaps) {
        const k = Math.min(1, (match.time - l.at) / V.flight), e = k;
        if (!live(p)) { leaps.delete(p); continue; }
        p.pos.x = l.from.x + (l.to.x - l.from.x) * e; p.pos.z = l.from.z + (l.to.z - l.from.z) * e;
        p.pos.y = l.from.y + (l.to.y - l.from.y) * e + V.rise * 4 * k * (1 - k);
        p.yaw = l.yaw + l.turn * k;
        p.vel.x = p.vel.y = p.vel.z = 0; p.onGround = k >= 1;
        if (k < 1) continue;
        leaps.delete(p);
        p.lastUpdate = match.time;
        gone(p);
      }
    },
    clear(p) { leaps.delete(p); if (veil.has(p)) show(p); },
    moveCheck: (ok, p) => ok && !leaps.has(p),

    // Bloodletting: an open foe bleeds for more, and part of that heals.
    modifyAttack(info, p, id) {
      if (info.source !== 'guard' || id[0] !== 'p' || rank(p, 'ravager') < 3) return info;
      const v = match.players.get(+id.slice(1));
      return v && bare(p, v) ? { ...info, dmgMul: info.dmgMul * (1 + B.more), blood: true } : info;
    },
    onAttack(p, id, result, info) {
      if (!info?.blood || !live(p)) return;
      const was = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + result.n * (1 - 1 / (1 + B.more)) * B.heal * mod(p, 'blood'));
      if (p.hp > was) match.hook('onHeal', p, p, p.hp - was);
      tell(p.pos, { k: 'blood', a: idOf(p), v: id, n: Math.round(p.hp - was) });
    },
    modifyPlayerDamage(dmg, v) { if (dmg > 0 && veil.has(v)) show(v); return dmg; },
  };
}
