// Client half of the starfalls (shared/game/systems/starfall.js, DESIGN §17.21): columns of light and a countdown where the next shower lands, the
// falling rocks, their ore on the ground (it shrinks as it is mined) and marks on the minimap. Receives welcome.sys.starfall and the `star`
// messages. Published as game.starfallUi { rocks(), near(x, z, range), next() }: Haulers are ordered to a rock like to a seam, soldiers gather there.

import * as THREE from 'three';
import { STARFALL_TEXT as T } from '../../../shared/game/starfall-data.js';
import { STAR_VIEW as V, WAR_UI as U } from '../war-room-data.js';
import { sfx } from '../sfx.js';

export default function starfall(game) {
  const root = new THREE.Group();
  root.name = 'starfall';
  game.scene.add(root);
  const rocks = new Map();   // id -> { id, x, z, stock, max, kind, group, core, age }
  const beams = [];
  let warn = null;           // { at, mid, s }
  const geo = { rock: new THREE.IcosahedronGeometry(1, 0), beam: new THREE.CylinderGeometry(V.beamRadius, V.beamRadius, V.beamHeight, 10, 1, true).translate(0, V.beamHeight / 2, 0), ring: new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2) };
  const mat = {
    rock: new THREE.MeshStandardMaterial({ color: '#4a3428', roughness: 0.9, flatShading: true, emissive: '#ff7a2a', emissiveIntensity: 0.35 }),
    core: new THREE.MeshBasicMaterial({ color: V.core }),
    beam: new THREE.MeshBasicMaterial({ color: V.warn, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    ring: new THREE.MeshBasicMaterial({ color: V.warn, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }),
  };
  const ground = (x, z) => game.terrain?.heightAt(x, z) ?? 0;
  const left = () => (warn ? Math.max(0, Math.ceil(warn.at - game.time)) : 0);

  function setWarn(w) {
    for (const b of beams) root.remove(b);
    beams.length = 0;
    warn = w;
    for (const [x, z] of w?.s ?? []) {
      const g = new THREE.Group(), ring = new THREE.Mesh(geo.ring, mat.ring);
      ring.scale.setScalar(V.gatherRing);
      ring.position.y = 0.3;
      g.add(new THREE.Mesh(geo.beam, mat.beam), ring);
      g.position.set(x, ground(x, z), z);
      root.add(g); beams.push(g);
    }
  }
  function addRock([id, x, z, stock, max], falling) {
    drop(id);
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) { // a cracked boulder with glowing cores between the pieces
      const m = new THREE.Mesh(geo.rock, i % 2 ? mat.core : mat.rock), a = i * 1.05;
      m.position.set(Math.cos(a) * (i % 2 ? 0.6 : 0.9), 0.5 + (i % 3) * 0.35, Math.sin(a) * (i % 2 ? 0.6 : 0.9));
      m.scale.setScalar(i % 2 ? 0.55 : 0.95);
      m.rotation.set(i, i * 2.1, 0);
      g.add(m);
    }
    g.position.set(x, ground(x, z), z);
    root.add(g);
    rocks.set(id, { id, x, z, stock, max, kind: 'star', group: g, age: falling ? 0 : V.fallFor });
  }
  function drop(id) { const r = rocks.get(id); if (r) { root.remove(r.group); rocks.delete(id); } }

  game.starfallUi = {
    rocks: () => [...rocks.values()],
    near: (x, z, range) => [...rocks.values()].filter((r) => r.stock >= 1 && Math.hypot(r.x - x, r.z - z) <= range)[0] ?? null,
    next: () => (warn ? { in: left(), spots: warn.s } : null),
  };

  const hud = game.hud, orig = hud?.drawMinimap;
  let patched = null;
  if (orig && hud.mctx) {
    patched = function patchedMinimap() { orig.call(this); try { minimap(this); } catch { /* never break the HUD */ } };
    hud.drawMinimap = patched;
  }
  function minimap(hh) {
    if (!rocks.size && !warn) return;
    const ctx = hh.mctx, N = hh.minimap.width, pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
    const star = (x, z, r, ring) => {
      const [px, py] = hh.map(x, z, N);
      if ((px - N / 2) ** 2 + (py - N / 2) ** 2 > (N / 2) ** 2) return;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * 0.4 : r; ctx.lineTo(px + Math.sin(a) * q, py - Math.cos(a) * q); }
      ctx.closePath();
      ctx.fillStyle = V.rock; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = '#2a1a06'; ctx.stroke();
      if (ring) { ctx.beginPath(); ctx.arc(px, py, r + 2 + pulse * 5, 0, Math.PI * 2); ctx.strokeStyle = V.warn; ctx.stroke(); }
    };
    for (const r of rocks.values()) star(r.x, r.z, 6, false);
    for (const [x, z] of warn?.s ?? []) star(x, z, 5, true);
  }

  return {
    id: 'starfall',
    onWelcome(d) {
      for (const id of [...rocks.keys()]) drop(id);
      setWarn(d?.warn ?? null);
      for (const r of d?.r ?? []) addRock(r, false);
    },
    messages: {
      star(m) {
        if (m.k === 'warn') { setWarn(m); hud?.toast(T.warn(left(), !!m.mid), 'info', 6000); sfx.scout('found'); }
        else if (m.k === 'move') { if (warn) warn.s = m.s; } // a lodestone drags it (systems/lodestone.js)
        else if (m.k === 'land') { setWarn(null); for (const r of m.r) addRock(r, true); hud?.toast(T.land, 'info', 4000); }
        else if (m.k === 'stock') for (const [id, v] of m.s) { const r = rocks.get(id); if (r) r.stock = v; }
        else if (m.k === 'gone') { drop(m.id); if (!rocks.size) hud?.toast(T.gone, 'info', 2500); }
      },
    },
    frame(dt) {
      const t = performance.now() / 1000;
      mat.beam.opacity = 0.14 + 0.12 * (0.5 + 0.5 * Math.sin(t * 5));
      beams.forEach((b, i) => { // glide to where the star is being dragged
        const [x, z] = warn?.s[i] ?? [b.position.x, b.position.z], k = Math.min(1, dt * V.glide);
        b.position.x += (x - b.position.x) * k; b.position.z += (z - b.position.z) * k; b.position.y = ground(b.position.x, b.position.z);
      });
      for (const b of beams) b.children[1].scale.setScalar(V.gatherRing + Math.sin(t * 5) * 0.6);
      for (const r of rocks.values()) {
        const y = ground(r.x, r.z);
        if (r.age < V.fallFor) {
          const was = r.age;
          r.age += dt;
          const k = Math.min(1, r.age / V.fallFor), h = V.fallHeight * (1 - k);
          r.group.position.set(r.x - h * 0.5, y + h, r.z - h * 0.25);
          if (was < V.fallFor && r.age >= V.fallFor) { game.effects.explosion([r.x, y + 1, r.z], 9, V.rock); sfx.boom([r.x, y, r.z], true); r.group.position.set(r.x, y, r.z); }
          continue;
        }
        r.group.scale.setScalar(0.55 + 0.75 * Math.max(0.1, Math.min(1, r.stock / r.max)));
      }
    },
    dispose() {
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = orig;
      game.scene.remove(root);
      for (const g of Object.values(geo)) g.dispose();
      for (const m of Object.values(mat)) m.dispose();
      delete game.starfallUi;
    },
    get state() { return { rocks: [...rocks.values()].map((r) => ({ id: r.id, x: r.x, z: r.z, stock: r.stock })), warn: warn && { in: left(), s: warn.s } }; },
  };
}
