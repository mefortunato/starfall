// Client half of the lodestones (shared/game/systems/lodestone.js, DESIGN §17.26): the stones on the ground and above their carriers, the line to
// the star each one drags, the prompt (key E, the interact binding: take it, throw it), a chip with the countdown and marks on the minimap.
// Receives welcome.sys.lodestone and `lode`; sends the action messages. game.lodeHeavy tells the sprint gate (stamina.js) that I carry one.

import * as THREE from 'three';
import './gambits.css';
import { LODESTONE, LODE_TAKE, LODE_THROW } from '../../../shared/game/lodestone-data.js';
import { LODE_VIEW as V, LODE_UI as U } from '../gambits-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function lodestone(game) {
  const root = new THREE.Group();
  root.name = 'lodestones';
  game.scene.add(root);
  const stones = new Map();   // id -> { id, x, z, live, held, team, star, group, line, px, pz }
  const geo = { stone: new THREE.OctahedronGeometry(V.size, 0), shell: new THREE.IcosahedronGeometry(V.size * 1.6, 1) };
  const mat = {
    stone: new THREE.MeshStandardMaterial({ color: V.stone, roughness: 0.35, metalness: 0.4, flatShading: true, emissive: V.glow, emissiveIntensity: 0.16 }),
    shell: new THREE.MeshBasicMaterial({ color: V.glow, transparent: true, opacity: 0.12, depthWrite: false, wireframe: true }),
    line: new THREE.LineBasicMaterial({ color: V.beam, transparent: true, opacity: 0.8 }),
  };
  const prompt = el('div', 'gmb-prompt'), chip = el('div', 'gmb-chip');
  prompt.hidden = chip.hidden = true;
  placePanel(prompt, 'lode-prompt'); placePanel(chip, 'gambit-chip');

  const alive = () => game.mode === 'soldier' && game.soldier?.alive;
  const ground = (x, z) => game.terrain?.heightAt(x, z) ?? 0;
  const mine = () => { for (const s of stones.values()) if (s.held === game.myId) return s; return null; };
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

  function drop(id) { const s = stones.get(id); if (!s) return; root.remove(s.group, s.line); s.line.geometry.dispose(); stones.delete(id); }
  function set(rows) {
    const seen = new Set();
    for (const [id, x, z, live, held, team, star] of rows ?? []) {
      seen.add(id);
      let s = stones.get(id);
      if (!s) {
        const group = new THREE.Group();
        group.add(new THREE.Mesh(geo.stone, mat.stone), new THREE.Mesh(geo.shell, mat.shell));
        const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), mat.line);
        line.frustumCulled = false; line.visible = false;
        root.add(group, line);
        s = { id, group, line, px: x, pz: z };
        stones.set(id, s);
      }
      if (held === game.myId && s.held !== held) sfx.pickup();
      Object.assign(s, { x, z, live: !!live, held, team, star });
    }
    for (const id of [...stones.keys()]) if (!seen.has(id)) drop(id);
  }
  function near() {
    if (!alive()) return null;
    const p = game.soldier.pos;
    return [...stones.values()].filter((s) => s.held === null && Math.hypot(s.x - p.x, s.z - p.z) <= LODESTONE.take.range)[0] ?? null;
  }
  /** What E does now: 'throw', 'take' or null. */
  const can = () => (!alive() ? null : mine() ? 'throw' : near() ? 'take' : null);
  function use() {
    const k = can();
    if (!k) return false;
    game.net.send({ t: 'action', id: k === 'throw' ? LODE_THROW : LODE_TAKE });
    if (k === 'throw') sfx.jump();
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
    const ctx = hh.mctx, N = hh.minimap.width, next = game.starfallUi?.next();
    for (const s of stones.values()) {
      const [x, y] = hh.map(s.px, s.pz, N), r = V.minimap;
      if ((x - N / 2) ** 2 + (y - N / 2) ** 2 > (N / 2) ** 2) continue;
      if (next && s.star >= 0 && next.spots[s.star]) {
        const [sx, sy] = hh.map(...next.spots[s.star], N);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(sx, sy); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = V.glow; ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.75, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.75, y); ctx.closePath();
      ctx.fillStyle = V.glow; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = s.held !== null && s.team !== game.team ? '#ff6a4a' : '#160e24'; ctx.stroke();
    }
  }

  return {
    id: 'lodestone',
    onWelcome(d) { set(d?.l ?? []); },
    messages: {
      lode(m) {
        if (m.k === 'st') set(m.l);
        else if (m.k === 'boom') { const y = ground(m.x, m.z); game.effects.vfx.pulse(m.x, y + 0.4, m.z, 1, m.r, 1.1, V.glow, 0.95, 0.1); game.effects.explosion([m.x, y + 1, m.z], m.r, '#ffb84a'); }
      },
    },
    frame(dt) {
      const t = performance.now() / 1000, next = game.starfallUi?.next(), me = mine();
      game.lodeHeavy = !!me && !LODESTONE.carry.sprint;
      for (const s of stones.values()) {
        // A carrier I can see carries it exactly; otherwise it follows its messages.
        const b = s.held === null ? null : s.held === game.myId ? (alive() ? game.soldier : null) : game.bodies.get(s.held);
        const at = b && !b.hidden && b.alive !== false ? b.pos : null, k = Math.min(1, dt * V.glide);
        if (at) { s.px = at.x; s.pz = at.z; } else { s.px += (s.x - s.px) * k; s.pz += (s.z - s.pz) * k; }
        const y = at ? at.y + V.over : ground(s.px, s.pz) + (s.held === null ? 0.9 : V.over);
        s.group.position.set(s.px, y + Math.sin(t * 2.4) * V.bob, s.pz);
        s.group.rotation.y = t * V.spin;
        s.group.visible = !(s.held === game.myId && !game.soldier.rig?.thirdPerson); // not in my own face
        const spot = next && s.star >= 0 ? next.spots[s.star] : null;
        s.line.visible = !!spot;
        if (spot) { const a = s.line.geometry.attributes.position; a.setXYZ(0, s.px, y, s.pz); a.setXYZ(1, spot[0], ground(spot[0], spot[1]) + 60, spot[1]); a.needsUpdate = true; }
      }
      const k = game.chatting ? null : can();
      if (prompt.hidden !== !k) prompt.hidden = !k;
      if (k) {
        const key = comboLabel(game.controls.bindings.interact?.[0]) || 'E', stamp = `${key}|${k}`;
        if (prompt.dataset.k !== stamp) { prompt.dataset.k = stamp; prompt.replaceChildren(el('kbd', null, key), el('span', null, k === 'take' ? U.take : U.drop)); }
      }
      let text = null, foe = false;
      const spot = next && me?.star >= 0 ? next.spots[me.star] : null;
      if (spot) text = U.chip(next.in, Math.round(Math.hypot(spot[0] - me.px, spot[1] - me.pz)));
      else if (me && !next) text = U.hold;
      else if (next && !game.spectating && [...stones.values()].some((s) => s.star >= 0 && s.team !== game.team)) { text = U.foe(next.in); foe = true; }
      if (chip.hidden !== !text) chip.hidden = !text;
      if (text && chip.textContent !== text) chip.textContent = text;
      chip.classList.toggle('foe', foe);
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = orig;
      for (const id of [...stones.keys()]) drop(id);
      game.scene.remove(root);
      for (const g of [...Object.values(geo), ...Object.values(mat)]) g.dispose();
      prompt.remove(); chip.remove();
      delete game.lodeHeavy;
    },
    get state() { return { stones: [...stones.values()].map(({ id, x, z, live, held, team, star }) => ({ id, x, z, live, held, team, star })), prompt: prompt.hidden ? null : prompt.textContent, chip: chip.hidden ? null : chip.textContent, heavy: !!game.lodeHeavy }; },
  };
}
