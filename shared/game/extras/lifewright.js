// Lifewright: Toxins (DESIGN §17.20). Envenom, Lethargy and Contagion. See systems/extras.js for the shape of a module.

import { EXTRA_FX, EXTRA_ERRORS } from '../extras-data.js';
import { offAngle } from '../systems/guard.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default function lifewright(match, { tell, foes, hurt, rank, idOf, live, commit, mod }) {
  const E = EXTRA_FX.envenom, L = EXTRA_FX.lethargy, C = EXTRA_FX.contagion;
  const coated = new Map();    // soldier → until
  const poison = new Map();    // target id → { t: { kind, obj }, by, n, until, next }
  const clouds = [];           // { x, z, y, by, team, from, until }
  const slow = new Map();      // soldier → until

  function dose(t, by, n = 1) {
    const e = poison.get(t.id) ?? { t, n: 0, next: match.time + E.every };
    e.by = by; e.n = Math.min(E.doses, e.n + n); e.until = match.time + E.dose;
    poison.set(t.id, e);
    tell(t.obj.pos, { k: 'dose', v: t.id, n: e.n, s: E.dose });
  }
  function heal(p, n) {
    if (!live(p) || p.hp >= p.maxHp) return;
    const was = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + n);
    match.hook('onHeal', p, p, p.hp - was);
  }
  function drain(e) {
    if (!live(e.by) && !e.by.arsenal) return;
    const n = hurt(e.t, E.dps * E.every * e.n * mod(e.by, 'poison'), e.by, 'toxin');
    if (rank(e.by, 'lifewright') < 3 || e.t.kind !== 'player') return;
    const back = n * C.heal * mod(e.by, 'drain');
    heal(e.by, back);
    let best = null, bd = C.ally;
    for (const q of match.players.values()) {
      const d = live(q) && q !== e.by && q.team === e.by.team && q.hp < q.maxHp ? Math.hypot(q.pos.x - e.by.pos.x, q.pos.z - e.by.pos.z) : Infinity;
      if (d < bd) { bd = d; best = q; }
    }
    if (best) heal(best, back);
  }

  function vial(p) {
    const t = foes(p, L.range).find((f) => f.kind === 'player' && offAngle(p.pos, p.yaw, f.pos) < L.aim);
    const x = t ? t.pos.x : p.pos.x - Math.sin(p.yaw) * L.ahead, z = t ? t.pos.z : p.pos.z - Math.cos(p.yaw) * L.ahead, y = match.terrain.heightAt(x, z), lasts = L.lasts * mod(p, 'cloud');
    clouds.push({ x, y, z, by: p, team: p.team, from: match.time + L.flight, until: match.time + L.flight + lasts });
    tell(p.pos, { k: 'vial', a: idOf(p), at: [x, y, z].map(r2), f: L.flight, r: L.radius, s: lasts });
  }

  return {
    moves: {
      'extra.lifewright.envenom'(p) {
        if ((coated.get(p) ?? 0) > match.time) return EXTRA_ERRORS.active;
        coated.set(p, match.time + E.lasts);
        tell(p.pos, { k: 'coat', a: idOf(p), s: E.lasts });
        return null;
      },
      'extra.lifewright.lethargy': (p) => commit(p, 'vial', L, vial),
    },
    api: {
      doses: (id) => poison.get(id)?.n ?? 0,
      slowed: (p) => Math.max(0, (slow.get(p) ?? 0) - match.time),
      coated: (p) => (coated.get(p) ?? 0) > match.time,
      /** The enemy cloud soldier p stands in, or null. */
      cloudAt: (p) => clouds.find((c) => c.team !== p.team && match.time >= c.from && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) <= L.radius) ?? null,
    },

    tick() {
      const t = match.time;
      for (const [id, e] of poison) {
        if (!e.t.obj.alive) { poison.delete(id); continue; }
        if (t >= e.next - 1e-6) { e.next += E.every; drain(e); }
        if (t >= e.until - 1e-6) poison.delete(id);
      }
      for (let i = clouds.length - 1; i >= 0; i--) {
        const c = clouds[i];
        if (t >= c.until) { clouds.splice(i, 1); continue; }
        if (t < c.from) continue;
        for (const q of match.players.values()) if (live(q) && q.team !== c.team && Math.hypot(q.pos.x - c.x, q.pos.z - c.z) <= L.radius) slow.set(q, t + L.after);
      }
    },
    clear(p) {
      coated.delete(p); slow.delete(p); poison.delete(idOf(p));
      if (match.settings.duel) clouds.length = 0;      // a new round starts clean
    },
    onBlow(p, id, r) {
      if ((r !== 'hit' && r !== 'break') || (coated.get(p) ?? 0) <= match.time || id[0] === 's') return;
      const t = match.combat.resolve(id);
      if (t?.alive) dose({ id, kind: t.kind, obj: t.obj }, p);
    },
    onKill(v) {
      const e = poison.get(idOf(v));
      if (!e || rank(e.by, 'lifewright') < 3) return;
      for (const q of match.players.values()) {
        if (q === v || !live(q) || q.team !== v.team || Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z) > C.radius) continue;
        dose({ id: idOf(q), kind: 'player', obj: q }, e.by, e.n);
      }
    },
    swingTime: (mul, p) => ((slow.get(p) ?? 0) > match.time ? mul * L.slow : mul),
  };
}
