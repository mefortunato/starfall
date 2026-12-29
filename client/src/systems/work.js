// Soldiers at work, drawn (shared/game/systems/work.js): mining a seam with a pick, building with an arc welder, repairing with the Nano Mender. The body others
// see and the own hands in first person move the same way (work-moves.js); this decides who works, hands out the tools and adds what the work throws off:
// sparks, ore chips that fly to the miner, the arc on the wall, the sounds and a light jolt of the picture.
//
// Receives snap.sys.work [[id, kind, x, z]] for mining and building. Repairing with the Mender has no channel: game.workUi.mend(id, targetId) is called at every
// tick of the beam on a structure (game.js) and the work goes on for WORK_FX.mendHold after it. Sends nothing.

import * as THREE from 'three';
import { WORK_KINDS } from '../../../shared/game/work-data.js';
import { STRUCTURES } from '../../../shared/game/data.js';
import { WorkLayer } from '../work-moves.js';
import { workTool } from '../work-tools.js';
import { WORK_FX as F, WORK_MOVES, WORK_VIEW_SCALE } from '../work-look-data.js';
import { rgb } from '../vfx.js';
import { sfx } from '../sfx.js';

const ORE = '#7fe9ff';

export default function work(game) {
  const jobs = new Map();   // soldier id -> { kind, x, z, sid, until (ms), body, view: WorkLayer, blows, arcT, soundT }
  const chips = [];         // { mesh, from, id, t, dur }
  const root = new THREE.Group(), chipGeo = new THREE.OctahedronGeometry(1, 0), chipMats = new Map();
  root.name = 'work'; game.scene.add(root);
  const v = new THREE.Vector3(), dir = new THREE.Vector3();
  const vfx = () => game.effects.vfx, ground = (x, z) => game.terrain.heightAt(x, z), rand = (a, b) => a + Math.random() * (b - a);
  const mine = (id) => id === game.myId;
  const firstPerson = (id) => mine(id) && !game.soldier.rig.thirdPerson;
  const armed = (id) => (mine(id) ? game.soldier.arsenal?.cur : game.bodies.get(id)?.weapon);
  const seamsOf = () => game.systems.find((s) => s.id === 'gathering');

  function job(id, kind, x, z, hold, sid = null) {
    let j = jobs.get(id);
    if (!j) jobs.set(id, j = { kind: null, body: new WorkLayer('body'), view: new WorkLayer('view'), shown: { body: null, view: null }, blows: 0, arcT: 0, soundT: 0 });
    Object.assign(j, { kind, x, z, sid, until: performance.now() + hold });
  }

  game.workUi = {
    /** A tick of soldier `id`'s Mender on target `v`: only a structure is worked on (a soldier is healed from afar, as before). */
    mend(id, target) {
      const s = /^s\d+$/.test(target) ? game.structures.get(+target.slice(1))?.data : null;
      if (s) job(id, 'mend', s.x, s.z, F.mendHold, s.id);
    },
  };

  /** Where a soldier stands: { x, y, z } or null when it is not in the picture's world. */
  function place(id) {
    if (mine(id)) return game.mode === 'soldier' && game.soldier.alive ? game.soldier.pos : null;
    const b = game.bodies.get(id);
    return b?.alive && !b.hidden ? b.pos : null;
  }

  /** The layer and the tool of a body or of the own hands; tools are made when they are first needed. */
  function dress(j, side, who, team) {
    if (!who?.setWork) return;
    const L = j[side], tool = L.move?.tool ?? null;
    if (who.work === L && j.shown[side] === L.kind) return;
    const T = tool && workTool(tool, team);
    if (T && side === 'view') T.scale.setScalar(WORK_VIEW_SCALE[tool]);
    who.setWork(L, T); j.shown[side] = L.kind;
  }
  function undress(j) {
    for (const side of ['body', 'view']) { const who = j.who?.[side]; if (who?.work === j[side]) who.setWork(null); }
  }

  /** World position of the working end of the tool that is on screen, or null. */
  function tip(id, j) {
    const first = firstPerson(id), who = j.who[first ? 'view' : 'body'], obj = first ? who.tool ?? who.current : (who.workRig ?? who.weaponRig)?.children[0];
    if (!obj?.userData.muzzle) return null;
    obj.updateWorldMatrix(true, false);
    v.copy(obj.userData.muzzle).applyMatrix4(obj.matrixWorld);
    return [v.x, v.y, v.z];
  }

  // ---------------------------------------------------------------- mining

  function chipMat(color) { let m = chipMats.get(color); if (!m) chipMats.set(color, m = new THREE.MeshBasicMaterial({ color })); return m; }
  function chip(id, x, y, z, color) {
    let c = chips.find((q) => q.t >= q.dur);
    if (!c) { if (chips.length >= F.chips.max) return; c = { mesh: new THREE.Mesh(chipGeo, chipMat(color)), from: new THREE.Vector3() }; chips.push(c); root.add(c.mesh); }
    c.mesh.material = chipMat(color); c.from.set(x, y, z); c.size = rand(...F.chips.size);
    Object.assign(c, { id, t: -rand(0, 0.12), dur: rand(...F.chips.time), spin: rand(6, 14) });
  }
  function moveChips(dt) {
    for (const c of chips) {
      if (c.t >= c.dur) continue;
      c.t += dt;
      const to = place(c.id), u = Math.max(0, c.t / c.dur);
      c.mesh.visible = !!to && c.t > 0 && u < 1;
      if (!to) { c.t = c.dur; continue; }
      // to the chest; in first person into the pack below the picture, so that no chip fills the screen
      const e = u * u * (3 - 2 * u), first = firstPerson(c.id), K = first ? F.chips.own : F.chips, stop = first ? 1 - K.short / Math.max(K.short, Math.hypot(to.x - c.from.x, to.z - c.from.z)) : 1;
      c.mesh.position.set(c.from.x + (to.x - c.from.x) * e * stop, c.from.y + (to.y + K.to - c.from.y) * e + Math.sin(Math.PI * u) * K.rise, c.from.z + (to.z - c.from.z) * e * stop);
      c.mesh.scale.set(1, 1.6, 1).multiplyScalar(c.size * (1 - K.shrink * u));
      c.mesh.rotation.set(c.t * c.spin, c.t * c.spin * 0.7, 0);
    }
  }

  /** The point of the pick came down: sparks and dust where it struck, a crack that runs to the seam, and chips off the crystal. */
  function blow(id, j, at) {
    const X = vfx(), G = F.ground, spark = rgb(G.spark), ore = seamsOf()?.struck?.(j.x, j.z)?.color ?? ORE, c = rgb(ore), first = firstPerson(id), small = first ? 0.5 : 1;
    const y = first ? at[1] : Math.max(at[1], ground(at[0], at[2]) + 0.03);
    for (let i = X.n(G.sparks); i > 0; i--) X.put(X.glow, at[0], y, at[2], rand(-1, 1) * G.speed * 0.6, rand(0.4, 1) * G.speed, rand(-1, 1) * G.speed * 0.6, rand(0.15, 0.35), 0.05 * small, 0.01, spark, 1.4, 1, 14, 1.2, 1.2, 1);
    X.flare([at[0], y, at[2]], ore, 0.45 * small, 0.09, 0.6, 1.2);
    if (!first) for (let i = X.n(G.dust); i > 0; i--) X.put(X.smoke, at[0], y, at[2], rand(-0.5, 0.5), rand(0.3, 0.7), rand(-0.5, 0.5), rand(0.5, 0.9), 0.15, rand(0.5, 0.8), rgb(G.dustColor), 1, 0.35, -0.4, 2.2, 0, 2);
    const gy = ground(j.x, j.z), K = F.crack, d = Math.hypot(j.x - at[0], j.z - at[2]);
    if (d > 0.8) X.strip(at[0], ground(at[0], at[2]) + 0.06, at[2], j.x, gy + 0.25, j.z, K.delay + 0.12, K.width, 0, 0, 0.4, c, 1.3, 0.8);
    for (let i = X.n(K.sparks); i > 0; i--) X.put(X.glow, j.x + rand(-0.5, 0.5), gy + rand(0.5, 1.2), j.z + rand(-0.5, 0.5), rand(-1, 1) * K.speed, rand(0.2, 1) * K.speed, rand(-1, 1) * K.speed, rand(0.25, 0.5), 0.09, 0.02, c, 1.5, 1, 9, 1.2, 1, 1, K.delay);
    X.flare([j.x, gy + 0.9, j.z], ore, 1.3, 0.16, 0.5, 0.9);
    for (let i = Math.round(rand(...F.chips.n)); i > 0; i--) chip(id, j.x + rand(-0.4, 0.4), gy + rand(0.6, 1.2), j.z + rand(-0.4, 0.4), ore);
    sfx.work('pick', first ? null : at); sfx.work('crack', [j.x, gy + 1, j.z]);
    if (first) game.guardCtl?.punch?.(...F.punch);
  }

  // ---------------------------------------------------------------- building and repairing

  /** Where the arc meets the structure: straight ahead of the tool if there is a wall, else toward the structure's middle; null when it is out of reach. */
  function contact(id, j, at) {
    const hit = (d, n) => { const h = game.colliders.raycast(at[0], at[1], at[2], d.x, d.y, d.z, n); return h && [at[0] + d.x * h.t, at[1] + d.y * h.t, at[2] + d.z * h.t]; };
    const far = j.kind === 'mend' ? 16 : F.arc.reach, L = j[firstPerson(id) ? 'view' : 'body'];
    if (firstPerson(id)) { const p = hit(game.camera.getWorldDirection(dir), far); if (p && Math.hypot(p[0] - j.x, p[2] - j.z) < edge(j) + 1.5) return p; }
    const a = Math.atan2(j.x - at[0], j.z - at[2]) + Math.sin(L.t * 2.1) * 0.16;
    v.set(0, 0, -1).applyQuaternion(L.out.q);   // as high or low as the tool points
    return hit(dir.set(Math.sin(a), v.y * 0.5, Math.cos(a)).normalize(), far);
  }
  const edge = (j) => { const s = j.sid !== null ? game.structures.get(j.sid)?.data : [...game.structures.values()].find((q) => Math.hypot(q.data.x - j.x, q.data.z - j.z) < 1)?.data; return s ? STRUCTURES[s.type].radius : 4; };

  function arc(id, j, dt) {
    const A = F.arc, C = A[j.kind];
    j.arcT -= dt; j.soundT -= dt;
    if (j.arcT > 0) return;
    j.arcT = A.every;
    const at = tip(id, j), p = at && contact(id, j, at);
    if (!p) return;
    const X = vfx(), d = Math.hypot(at[0] - p[0], at[2] - p[2]) || 1, nx = (at[0] - p[0]) / d, nz = (at[2] - p[2]) / d, q = [p[0] + nx * 0.05, p[1], p[2] + nz * 0.05], spark = rgb(C.spark);
    X.beam(at, q, C.beam, A.life, A.width * rand(0.6, 1.3), 0, 1.3, 0.9);
    X.flare(q, C.hot, rand(0.16, 0.42), A.life, 0.2, 1.5);
    X.flare(at, C.beam, rand(0.05, 0.10), A.life, 0, 1.2);
    for (let i = X.n(A.sparks); i > 0; i--) X.put(X.glow, q[0], q[1], q[2], nx * rand(0.3, 1) * A.speed + rand(-1, 1), rand(-0.2, 1) * A.speed, nz * rand(0.3, 1) * A.speed + rand(-1, 1), rand(0.25, 0.6), 0.05, 0.012, spark, 1.5, 1, 11, 1.1, 1.2, 1);
    if (j.soundT <= 0) { j.soundT = A.sound; if (j.kind === 'build') sfx.work('arc', q); }
  }

  // ---------------------------------------------------------------- every frame

  function clear() { for (const j of jobs.values()) undress(j); jobs.clear(); }

  return {
    id: 'work',

    onSnap(rows) { for (const [id, k, x, z] of rows ?? []) if (WORK_KINDS[k]) job(id, WORK_KINDS[k], x, z, F.grace); },

    frame(dt) {
      const now = performance.now(), cam = game.camera.position;
      for (const [id, j] of jobs) {
        const at = place(id), rec = game.bodyOf(`p${id}`), C = rec?.character;
        if (!at || !C || C.dead) { undress(j); jobs.delete(id); continue; }
        j.who = { body: C, view: mine(id) ? game.soldier.viewModel : null };
        const go = now < j.until && (j.kind !== 'mend' || armed(id) === 'mender') ? j.kind : null;
        const near = Math.hypot(j.x - at.x, j.z - at.z);
        for (const side of ['body', 'view']) {
          if (!j.who[side]) continue;
          const L = j[side];
          if (go && L.kind !== go && L.kind) L.p = 0;
          L.set(go);
          L.face = near > F.face ? Math.atan2(j.x - at.x, j.z - at.z) : null;
          if (L.active) dress(j, side, j.who[side], rec.team ?? game.team);
        }
        const first = firstPerson(id), L = j[first ? 'view' : 'body'];
        if (!j.body.active && !j.view.active) { undress(j); jobs.delete(id); continue; }
        // the side that is not on the screen is not posed: it keeps the pace of the other one, so that a change of camera goes on where the work was
        if (mine(id)) { const O = j[first ? 'body' : 'view']; O.t = L.t; O.p = L.p; O.blows = L.blows; }
        if (L.blows < j.blows) j.blows = L.blows;   // other work was begun
        if (L.blows > j.blows) {
          j.blows = L.blows;
          const p = L.on && Math.hypot(cam.x - at.x, cam.z - at.z) < F.far ? tip(id, j) : null;
          if (p) blow(id, j, p);
        }
        if (L.arcing && Math.hypot(cam.x - at.x, cam.z - at.z) < F.far) arc(id, j, dt);
      }
      moveChips(dt);
    },

    dispose() {
      clear();
      game.scene.remove(root); chipGeo.dispose(); for (const m of chipMats.values()) m.dispose();
      delete game.workUi;
    },

    /** For tests and the console: who works at what. */
    get state() { return [...jobs].map(([id, j]) => ({ id, kind: j.kind, moves: Object.keys(WORK_MOVES).includes(j.kind), t: j[firstPerson(id) ? 'view' : 'body'].t, p: j[firstPerson(id) ? 'view' : 'body'].p, blows: j.blows })); },
  };
}
