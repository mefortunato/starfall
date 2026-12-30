// Client half of the gathering system (shared/game/systems/gathering.js, N.6a): ore seam markers in the world (a crystal
// cluster that shrinks as the seam is worked), loads dropped by killed carriers, the "Gather ore" prompt next to a seam (key
// E, the interact binding, or a click; the channel bar is the action bar's cast bar), the carry bar, and seam and drop blips on
// the minimap. game.carryFull tells the sprint gate (stamina.js) that a full pack cannot sprint; the slow comes in `stats`.
//
// Receives welcome.sys.gathering { seams, drops, cap, range }, snap.sys.gathering (your carry; absent = 0) and the `ore`
// messages (stock, drop, gone, deliver, lost). Sends the C.2 action message { t: 'action', id: 'item.gather' }.

import * as THREE from 'three';
import './gathering.css';
import { ECONOMY, ECONOMY_TEXT as T, GATHER_ID, DEPOT_ID, PACKS, SOLDIER_DEPOT } from '../../../shared/game/economy-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};
const KIND_COLOR = { safe: ECONOMY.fx.color, flank: '#9fffb0', camp: ECONOMY.fx.warm };

export default function gathering(game) {
  const hudRoot = document.getElementById('hud');
  const root = new THREE.Group();
  root.name = 'ore-seams';
  game.scene.add(root);
  const seams = new Map();   // id -> { id, x, z, kind, side, stock, max, mesh }
  const drops = new Map();   // id -> { id, x, z, n, mesh }
  let on = false, cap = ECONOMY.carry.capacity, range = ECONOMY.gather.range, carry = 0, index = [], pack = 0;
  const geo = new THREE.OctahedronGeometry(1, 0);
  const mats = {};
  const matFor = (c) => (mats[c] ||= new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
  const glow = new THREE.MeshBasicMaterial({ color: '#7fe9ff', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  const ringGeo = new THREE.RingGeometry(0.9, 1, 40);
  const t0 = performance.now();

  const prompt = h('div', 'gth-prompt');
  const carryBar = h('div', 'gth-carry');
  const carryText = h('span');
  const carryFill = h('i');
  carryBar.append(carryText, carryFill);
  prompt.hidden = carryBar.hidden = true;
  hudRoot.append(carryBar); placePanel(prompt, 'gather-prompt');

  const alive = () => game.mode === 'soldier' && game.soldier?.alive;
  const send = (msg) => game.net.send(msg);
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  const ground = (x, z) => (game.terrain?.heightAt(x, z) ?? 0);

  function buildSeam(s) {
    const g = new THREE.Group();
    const col = KIND_COLOR[s.kind] ?? ECONOMY.fx.color;
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(geo, matFor(col));
      const a = i * 2.4 + s.x * 0.01, r = i === 0 ? 0 : 0.9 + (i % 2) * 0.5;
      m.position.set(Math.cos(a) * r, 0.9 + (i === 0 ? 0.7 : 0.3), Math.sin(a) * r);
      m.scale.set(0.45 + (i === 0 ? 0.3 : 0.1 * (i % 3)), 1.1 + (i === 0 ? 0.9 : 0.3 * (i % 3)), 0.45 + (i === 0 ? 0.3 : 0.1 * (i % 3)));
      m.rotation.set(0.15 * i, a, 0.1 * (i % 2 ? 1 : -1));
      g.add(m);
    }
    const ring = new THREE.Mesh(ringGeo, glow.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    ring.scale.setScalar(range);
    ring.material.color.set(col);
    g.add(ring);
    for (const m of g.children) if (m.geometry === geo) m.scale.multiplyScalar(0.6), m.position.multiplyScalar(0.6);
    g.position.set(s.x, ground(s.x, s.z), s.z);
    root.add(g);
    return g;
  }
  function setSeam(row) {
    let s = seams.get(row.id);
    if (!s) {
      s = { id: row.id, x: row.x, z: row.z, kind: row.kind, side: row.side, stock: row.stock, max: ECONOMY.kinds[row.kind]?.stock ?? row.stock, mesh: null };
      s.mesh = buildSeam(s);
      seams.set(s.id, s);
    }
    s.stock = row.stock;
    return s;
  }
  /** Rows of discovered seams; `i` is the seam's number in the match's full list (the `ore stock` message counts by it). */
  function addSeams(rows) {
    for (const s of rows) {
      setSeam(s);
      index[s.i ?? index.length] = s.id;
      if (!game.map.seams.some((q) => q.id === s.id)) game.map.seams.push({ id: s.id, x: s.x, z: s.z, kind: s.kind, side: s.side }); // N6d: the depot ghost (rules.js canPlace)
    }
  }
  function setDrop(row) {
    let d = drops.get(row.id);
    if (!d) {
      const m = new THREE.Mesh(geo, matFor(ECONOMY.fx.warm));
      m.position.set(row.x, ground(row.x, row.z) + 0.7, row.z);
      m.scale.set(0.35, 0.6, 0.35);
      root.add(m);
      d = { id: row.id, x: row.x, z: row.z, n: row.n, mesh: m };
      drops.set(d.id, d);
    }
    if (row.n !== undefined) d.n = row.n;
    return d;
  }
  function clear() {
    for (const s of seams.values()) root.remove(s.mesh);
    for (const d of drops.values()) root.remove(d.mesh);
    seams.clear(); drops.clear(); index = [];
  }

  /** The seam within range with something left, and my distance to it. */
  function near() {
    if (!on || !alive()) return null;
    let best = null, bd = range;
    const p = game.soldier.pos;
    for (const s of seams.values()) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d <= bd) { bd = d; best = s; }
    }
    return best && best.stock >= 1 ? best : game.starfallUi?.near(p.x, p.z, range) ?? best; // §17.21: a fallen star is gathered like a seam
  }
  function gatherNow() {
    const s = near();
    if (!s) return false;
    if (carry >= cap) { game.hud.toast(T.full, 'info', 2500); return true; }
    if (s.stock < 1) { game.hud.toast(T.empty, 'info', 2500); return true; }
    send({ t: 'action', id: GATHER_ID });
    return true;
  }
  prompt.onclick = () => { gatherNow(); };
  const setUpDepot = () => send({ t: 'action', id: DEPOT_ID }); // the match answers with the reason if it cannot

  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat || !alive()) return;
    if (matches(game.controls.bindings, 'depot', e)) {
      if (game.actionBar?.server?.has(DEPOT_ID)) { setUpDepot(); e.preventDefault(); }
      return;
    }
    if (!matches(game.controls.bindings, 'interact', e)) return;
    if (document.querySelector('.inv-prompt:not([hidden])')) return; // a crate to pick up goes first
    if (gatherNow()) e.preventDefault();
  };
  window.addEventListener('keydown', onKey, true);

  // ---------------------------------------------------------------- minimap (wraps hud.drawMinimap, like camps)
  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  let patched = null;
  if (origDraw && hud.mctx) {
    patched = function patchedDraw() {
      origDraw.call(this);
      try { drawMinimap(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patched;
  }
  function drawMinimap(hh) {
    if (!on) return;
    const ctx = hh.mctx, N = hh.minimap.width;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const s of seams.values()) {
      const [x, y] = hh.map(s.x, s.z, N);
      const mem = game.vision?.markState(s.x, s.z, 6) === 'mem'; // U.4: remembered seam: no stock shown
      const fill = mem ? 0.5 : Math.max(0, Math.min(1, s.stock / s.max)), r = 2.4 + fill * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.8, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.8, y);
      ctx.closePath();
      ctx.fillStyle = fill < 0.08 ? '#4a5a60' : KIND_COLOR[s.kind] ?? ECONOMY.fx.color;
      ctx.globalAlpha = mem ? 0.5 : s.side === game.team ? 1 : 0.7;
      ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = '#0a1418'; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const d of drops.values()) {
      const [x, y] = hh.map(d.x, d.z, N);
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = ECONOMY.fx.warm; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = '#2a1a06'; ctx.stroke();
    }
    ctx.restore();
  }

  // The stronghold services screen asks for the ore pack on offer (systems/services.js).
  game.gatherUi = {
    /** { key, text, button, disabled, buy() } for the services screen, or null without the gathering rules. */
    packOffer() {
      if (!on) return null;
      const next = PACKS[pack];
      const afford = !!next && game.credits >= next.cost;
      return {
        key: `${pack}|${afford}`,
        text: next ? `Ore pack: you carry ${cap}. ${next.name} carries ${next.capacity}.` : `Ore pack: you carry ${cap}, the most there is.`,
        button: next ? `Buy ¤ ${next.cost}` : null,
        disabled: !afford,
        buy: () => send({ t: 'pack' }),
      };
    },
  };

  return {
    id: 'gathering',

    onWelcome(d) {
      clear();
      on = !!d;
      cap = d?.cap ?? ECONOMY.carry.capacity; range = d?.range ?? range; pack = d?.pack ?? 0;
      for (const s of d?.seams ?? []) setSeam(s);
      index = [];
      game.map.seams = [];
      addSeams(d?.seams ?? []);
      for (const r of d?.drops ?? []) setDrop(r);
    },

    /** U.4: seams discovered later (the `disc` event). */
    onDiscover(d) { addSeams(d?.seams ?? []); for (const r of d?.drops ?? []) setDrop(r); },

    onSnap(v) { carry = typeof v === 'number' ? v : 0; },

    messages: {
      ore(msg) {
        if (msg.k === 'pack') { pack = msg.level; cap = msg.cap; game.hud.toast(T.pack(PACKS[pack - 1].name, cap), 'info', 2500); sfx.buy(); return; }
        if (msg.k === 'stock') { for (const [i, v] of msg.s ?? []) { const s = seams.get(index[i]); if (s) s.stock = v; } }
        else if (msg.k === 'drop') setDrop(msg);
        else if (msg.k === 'gone') { const d = drops.get(msg.id); if (d) { root.remove(d.mesh); drops.delete(msg.id); } }
        else if (msg.k === 'deliver') { game.hud?.toast(T.delivered(msg.n), 'info', 2500); sfx.confirm?.(); }
        else if (msg.k === 'lost') game.hud?.toast(T.dropped, 'alert', 2500);
      },
    },

    frame(dt = 0) {
      const t = (performance.now() - t0) / 1000;
      game.carryFull = on && carry >= cap && ECONOMY.carry.fullNoSprint;
      for (const s of seams.values()) {
        const f = Math.max(0.15, Math.min(1, s.stock / s.max));
        s.hit = Math.max(0, (s.hit ?? 0) - dt * 5);
        s.mesh.scale.setScalar((0.55 + 0.45 * f) * (1 + 0.09 * s.hit));
        s.mesh.rotation.y = t * 0.15 + Math.sin(s.hit * 14) * 0.06 * s.hit;
      }
      for (const d of drops.values()) d.mesh.rotation.y = t * 1.4;
      const s = near();
      const canGather = !!s && carry < cap;
      const canDepot = alive() && !!game.actionBar?.server?.has(DEPOT_ID);
      const showPrompt = (canGather || canDepot) && !game.chatting && game.mode === 'soldier';
      if (showPrompt === prompt.hidden) prompt.hidden = !showPrompt;
      if (showPrompt) {
        const spent = canGather && s.stock < 1;
        prompt.classList.toggle('blocked', spent);
        const key = comboLabel(game.controls.bindings.interact?.[0]) || 'E';
        const dkey = comboLabel(game.controls.bindings.depot?.[0]) || 'Alt+B';
        const poor = game.credits < SOLDIER_DEPOT.cost;
        const txt = `${key}|${canGather}|${spent}|${s?.kind}|${Math.round((s?.stock ?? 0) / 10)}|${canDepot}|${dkey}|${poor}`;
        if (prompt.dataset.k !== txt) {
          prompt.dataset.k = txt;
          const rows = [];
          if (canGather) rows.push(h('kbd', null, key), h('span', null, spent ? 'Seam spent' : ECONOMY.fx.prompt), h('small', null, `${ECONOMY.kinds[s.kind]?.name ?? 'Starfall'} · ${Math.round(s.stock)} left · ${ECONOMY.gather.cast} s`));
          if (canDepot) {
            const d = h('div', `gth-depot${poor ? ' poor' : ''}`);
            d.append(h('kbd', null, dkey), h('span', null, 'Set up depot'), h('small', null, `¤ ${SOLDIER_DEPOT.cost} of your credits`));
            d.onclick = (e) => { e.stopPropagation(); setUpDepot(); };
            rows.push(d);
          }
          prompt.replaceChildren(...rows);
        }
      }
      carryBar.hidden = !(on && carry > 0 && alive());
      if (!carryBar.hidden) {
        carryText.textContent = carry >= cap ? `Ore ${carry}/${cap} · full: slow, no sprint` : `Ore ${carry}/${cap}`;
        carryFill.style.transform = `scaleX(${Math.max(0, Math.min(1, carry / cap))})`;
        carryBar.classList.toggle('full', carry >= cap);
      }
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw;
      clear();
      game.scene.remove(root);
      geo.dispose(); ringGeo.dispose(); glow.dispose();
      for (const m of Object.values(mats)) m.dispose();
      prompt.remove(); carryBar.remove();
      delete game.carryFull;
      delete game.gatherUi;
    },

    /** A pick struck the seam at (x, z) (systems/work.js): it shudders. Returns { kind, color } or null when there is no seam. */
    struck(x, z) {
      for (const s of seams.values()) if (Math.hypot(s.x - x, s.z - z) < 1) { s.hit = 1; return { kind: s.kind, color: KIND_COLOR[s.kind] ?? ECONOMY.fx.color }; }
      return null;
    },

    /** For tests and the console. */
    get state() { return { on, carry, cap, seams: seams.size, drops: drops.size, prompt: !prompt.hidden, full: !!game.carryFull }; },
    seams: () => [...seams.values()].map((s) => ({ id: s.id, x: s.x, z: s.z, kind: s.kind, stock: s.stock })),
  };
}
