// Dronewright: The Workshop (DESIGN §17.20). The Wisp Drone and its siege rig are systems/pets.js (PET_RANKS); this adds Tripwire.

import { EXTRA_FX, EXTRA_ERRORS } from '../extras-data.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default function dronewright(match, { tell, foes, hurt, stagger, idOf, live, commit, mod }) {
  const W = EXTRA_FX.tripwire;
  const wires = [];            // { id, by, team, x, y, z, armed, until, told: Set of players }
  let next = 1;

  function drop(w, why) {
    const i = wires.indexOf(w);
    if (i < 0) return;
    wires.splice(i, 1);
    tell(w, { k: 'unwire', w: w.id, r: why });
  }
  const show = (w, q) => { if (w.told.has(q)) return; w.told.add(q); q.client?.send({ t: 'extra', k: 'wire', w: w.id, a: idOf(w.by), m: w.team, at: [w.x, w.y, w.z].map(r2), s: r2(Math.max(0, w.armed - match.time)) }); };
  function lay(p) {
    const x = p.pos.x - Math.sin(p.yaw) * W.ahead, z = p.pos.z - Math.cos(p.yaw) * W.ahead;
    const own = wires.filter((w) => w.by === p);
    if (own.length >= W.most) drop(own[0], 'old');
    const w = { id: next++, by: p, team: p.team, x, y: match.terrain.heightAt(x, z), z, armed: match.time + W.arms, until: match.time + W.lasts, told: new Set() };
    wires.push(w);
  }

  return {
    moves: { 'extra.dronewright.tripwire': (p) => (match.guard.of(p).swing ? EXTRA_ERRORS.busy : commit(p, 'wire', W, lay)) },
    api: {
      wires: (p) => wires.filter((w) => w.by === p).length,
      /** The nearest enemy Tripwire soldier p can see and is about to step on, or null. */
      wireAt: (p) => wires.find((w) => w.team !== p.team && Math.hypot(w.x - p.pos.x, w.z - p.pos.z) < W.radius + 1.6) ?? null,
    },
    tick() {
      for (const w of [...wires]) {
        if (match.time >= w.until) { drop(w, 'old'); continue; }
        for (const q of match.players.values()) {
          if (!q.client || !q.pos) continue;
          const d = Math.hypot(q.pos.x - w.x, q.pos.z - w.z);
          if (q.team === w.team ? d < 60 : d < W.seen) show(w, q);
        }
        if (match.time < w.armed) continue;
        const at = { team: w.team, pos: w }, hit = foes(at, W.radius).filter((t) => !t.obj.flying && !t.obj.def?.flying && t.pos.y - w.y < W.high && t.obj.kind !== 'banner');
        if (!hit.length) continue;
        for (const t of hit) {
          const s = t.kind === 'player' ? stagger(t.obj, W.stagger) : 0;
          if (t.kind !== 'player') match.melee?.stun(t.obj, W.stagger, w.by);
          const n = live(w.by) || w.by.arsenal ? hurt(t, W.dmg * mod(w.by, 'wire'), w.by, 'tripwire') : 0;
          tell(w, { k: 'trip', w: w.id, a: idOf(w.by), v: t.id, n: Math.round(n), s, at: [w.x, w.y, w.z].map(r2) });
        }
        drop(w, 'hit');
      }
    },
    clear(p) {
      if (match.settings.duel) { for (const w of [...wires]) drop(w, 'old'); if (p.alive && match.extras.prof(p) === 'dronewright') match.pets.renew(p); }
    },
  };
}
