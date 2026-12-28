// Client half of the brood's scent (shared/game/systems/scent.js, DESIGN §17.30): the glands on the ground and at their carriers, the haze over a smeared
// building, the prompt (key E, the interact binding: take, smear, scrub), marks on the minimap and a chip with the raid that is coming.
// Receives welcome.sys.scent and `scent`; sends the action messages.

import * as THREE from 'three';
import './gambits.css';
import { STRUCTURES } from '../../../shared/game/data.js';
import { SCENT, SCENT_TAKE, SCENT_SMEAR, SCENT_SCRUB } from '../../../shared/game/scent-data.js';
import { SCENT_VIEW as V, SCENT_UI as U } from '../gambits-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };
const ACTION = { take: SCENT_TAKE, smear: SCENT_SMEAR, scrub: SCENT_SCRUB };

export default function scent(game) {
  const root = new THREE.Group();
  root.name = 'scent';
  game.scene.add(root);
  const glands = new Map(), marks = new Map();   // id -> { id, x, z, held, team, mesh, px, pz }; structure id -> { by, puffs }
  let raid = null;                               // { at, to: [0|1, 0|1] }
  const geo = { gland: new THREE.IcosahedronGeometry(V.size, 1), puff: new THREE.IcosahedronGeometry(1, 1) };
  const mat = {
    gland: new THREE.MeshStandardMaterial({ color: V.gland, roughness: 0.3, flatShading: true, emissive: V.glow, emissiveIntensity: 0.35 }),
    puff: new THREE.MeshBasicMaterial({ color: V.glow, transparent: true, opacity: 0.16, depthWrite: false }),
  };
  const prompt = el('div', 'gmb-prompt scent'), chip = el('div', 'gmb-chip scent');
  prompt.hidden = chip.hidden = true;
  placePanel(prompt, 'scent-prompt'); placePanel(chip, 'raid-chip');

  const alive = () => game.mode === 'soldier' && game.soldier?.alive;
  const ground = (x, z) => game.terrain?.heightAt(x, z) ?? 0;
  const mine = () => { for (const g of glands.values()) if (g.held === game.myId) return g; return null; };
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

  function dropMark(sid) { const k = marks.get(sid); if (k) for (const p of k.puffs) root.remove(p); marks.delete(sid); }
  function set(d) {
    const seen = new Set();
    for (const [id, x, z, held, team] of d?.g ?? []) {
      seen.add(id);
      let g = glands.get(id);
      if (!g) { g = { id, mesh: new THREE.Mesh(geo.gland, mat.gland), px: x, pz: z }; root.add(g.mesh); glands.set(id, g); }
      if (held === game.myId && g.held !== held) sfx.pickup();
      Object.assign(g, { x, z, held, team });
    }
    for (const [id, g] of [...glands]) if (!seen.has(id)) { root.remove(g.mesh); glands.delete(id); }
    const on = new Map(d?.m ?? []);
    for (const sid of [...marks.keys()]) if (!on.has(sid)) dropMark(sid);
    for (const [sid, by] of on) if (!marks.has(sid)) {
      const puffs = Array.from({ length: V.puffs }, () => { const p = new THREE.Mesh(geo.puff, mat.puff); root.add(p); return p; });
      marks.set(sid, { by, puffs });
    }
  }
  /** What E does now: 'scrub', 'smear', 'take' or null. */
  function can() {
    if (!alive()) return null;
    const p = game.soldier.pos, me = mine();
    for (const { data: s } of game.structures.values()) {
      const e = Math.hypot(s.x - p.x, s.z - p.z) - STRUCTURES[s.type].radius;
      if (s.team === game.team) { if (e <= SCENT.scrub.range && marks.get(s.id)?.by === 1 - game.team) return 'scrub'; } else if (me && s.progress >= 1 && e <= SCENT.smear.range) return 'smear';
    }
    if (me) return null;
    for (const g of glands.values()) if (g.held === null && Math.hypot(g.x - p.x, g.z - p.z) <= SCENT.take.range) return 'take';
    return null;
  }
  function use() {
    const k = can();
    if (!k) return false;
    game.net.send({ t: 'action', id: ACTION[k] });
    return true;
  }
  prompt.onclick = use;
  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat || !alive() || !matches(game.controls.bindings, 'interact', e)) return;
    if (document.querySelector('.inv-prompt:not([hidden])')) return; // a crate to pick up goes first
    if (use()) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener('keydown', onKey, true);

  const hud = game.hud, orig = hud?.drawMinimap;
  let patched = null;
  if (orig && hud.mctx) {
    patched = function patchedMinimap() { orig.call(this); try { minimap(this); } catch { /* never break the HUD */ } };
    hud.drawMinimap = patched;
  }
  function minimap(hh) {
    const ctx = hh.mctx, N = hh.minimap.width;
    for (const g of glands.values()) {
      const [x, y] = hh.map(g.px, g.pz, N);
      if ((x - N / 2) ** 2 + (y - N / 2) ** 2 > (N / 2) ** 2) continue;
      ctx.beginPath(); ctx.arc(x, y, V.minimap, 0, Math.PI * 2); ctx.fillStyle = V.glow; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#10200a'; ctx.stroke();
    }
    for (const [sid, k] of marks) {
      const s = game.structures.get(sid)?.data;
      if (!s) continue;
      const [x, y] = hh.map(s.x, s.z, N);
      ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = k.by === game.team || game.spectating ? V.glow : V.danger;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  return {
    id: 'scent',
    onWelcome(d) { set(d); raid = d?.at ? { at: d.at, to: d.to ?? [0, 0] } : null; },
    messages: { scent(m) { if (m.k === 'st') set(m); else if (m.k === 'raid') raid = { at: m.at, to: m.to }; else if (m.k === 'come') raid = null; } },
    frame(dt) {
      const t = performance.now() / 1000;
      for (const g of glands.values()) {
        const b = g.held === null ? null : g.held === game.myId ? (alive() ? game.soldier : null) : game.bodies.get(g.held);
        const at = b && !b.hidden && b.alive !== false ? b.pos : null, k = Math.min(1, dt * V.glide);
        if (at) { g.px = at.x; g.pz = at.z; } else { g.px += (g.x - g.px) * k; g.pz += (g.z - g.pz) * k; }
        g.mesh.position.set(g.px, (at ? at.y : ground(g.px, g.pz)) + (g.held === null ? 0.5 : V.over), g.pz);
        g.mesh.scale.setScalar(1 + 0.08 * Math.sin(t * 5)); // it still beats
        g.mesh.visible = !(g.held === game.myId && !game.soldier.rig?.thirdPerson);
      }
      for (const [sid, k] of marks) {
        const s = game.structures.get(sid)?.data, r = s ? STRUCTURES[s.type].radius : 0;
        k.puffs.forEach((p, i) => {
          p.visible = !!s;
          if (!s) return;
          const u = (t * V.rise + i / k.puffs.length) % 1, a = i * 2.4 + t * 0.3;
          p.position.set(s.x + Math.cos(a) * r * 0.7, s.y + 1 + u * V.height, s.z + Math.sin(a) * r * 0.7);
          p.scale.setScalar(Math.max(0.05, Math.sin(u * Math.PI) * (0.6 + r * 0.25)));
        });
      }
      const k = game.chatting ? null : can();
      if (prompt.hidden !== !k) prompt.hidden = !k;
      if (k) {
        const key = comboLabel(game.controls.bindings.interact?.[0]) || 'E', stamp = `${key}|${k}`;
        if (prompt.dataset.k !== stamp) { prompt.dataset.k = stamp; prompt.replaceChildren(el('kbd', null, key), el('span', null, U[k])); }
      }
      const left = raid ? Math.max(0, Math.ceil(raid.at - game.time)) : null;
      const text = raid && game.mode !== 'over' ? U.raid(left, game.spectating ? null : !!raid.to[game.team], game.spectating ? null : !!raid.to[1 - game.team]) : mine() ? U.carry : null;
      if (chip.hidden !== !text) chip.hidden = !text;
      if (text && chip.textContent !== text) chip.textContent = text;
      chip.classList.toggle('foe', !!raid && !game.spectating && !!raid.to[game.team]);
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = orig;
      game.scene.remove(root);
      for (const g of [...Object.values(geo), ...Object.values(mat)]) g.dispose();
      prompt.remove(); chip.remove();
    },
    get state() { return { glands: [...glands.values()].map(({ id, x, z, held, team }) => ({ id, x, z, held, team })), marks: [...marks].map(([sid, k]) => [sid, k.by]), raid, prompt: prompt.hidden ? null : prompt.textContent, chip: chip.hidden ? null : chip.textContent }; },
  };
}
