// Client half of the construction system (shared/game/systems/construction.js, N.6c): a floating label over each unfinished structure of
// the own team ("Needs a builder" in orange while nobody works on it, else the builder count), the soldier's "Hold E: Build" prompt
// beside an own site or "Hold E: Repair" beside a damaged own structure (the action repeats while the key stays down), and the commander's buttons in the selection box
// (game.constructionUi: send workers to a site, repair a damaged structure, cancel a site). The progress bar itself is the structure's own
// bar (structures.js shows it for every unfinished structure).
//
// Receives welcome.sys.construction { sites: [[id, n, stall]] } and the `site` messages { k: 'st', id, n, stall } / { k: 'done', id }.
// Sends the C.2 action message { t: 'action', id: 'item.build' or 'item.repair' }, `wcmd` k 'build' (through game.workersUi) and `demolish` (cancels a site).

import * as THREE from 'three';
import './construction.css';
import { CONSTRUCTION as C, CONSTRUCTION_TEXT as T, BUILD_ID, REPAIR_ID } from '../../../shared/game/construction-data.js';
import { STRUCTURES, structureName } from '../../../shared/game/data.js';
import { edgeDist, inReach } from '../../../shared/game/construction.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};
const VIEW = { labelRange: 140, labelRangeCommander: 360, repeat: 0.35, w: 256, hgt: 48 };

export default function construction(game) {
  const root = new THREE.Group();
  root.name = 'site-labels';
  game.scene.add(root);
  const rows = new Map();     // structure id -> { n, stall }
  const labels = new Map();   // structure id -> { sprite, tex, canvas, key }
  let on = false, holding = false, lastSend = 0, short = null, downAt = 0;   // short: what a short press opens instead (shareKey)

  const prompt = h('div', 'cn-prompt');
  prompt.hidden = true;
  placePanel(prompt, 'build-prompt');

  const alive = () => game.mode === 'soldier' && game.soldier?.alive;
  const commander = () => game.mode === 'commander';
  const send = (msg) => game.net?.send(msg);
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  const isOpen = (s) => on && s.data.team === game.team && s.data.progress < 1 && s.data.hp > 0;
  const stateOf = (id) => rows.get(id) ?? { n: 0, stall: 0 };

  function labelText(id) {
    const r = stateOf(id);
    return r.n > 0 ? T.building(r.n) : T.stalled;
  }

  // ---------------------------------------------------------------- world labels

  function makeLabel() {
    const canvas = document.createElement('canvas');
    canvas.width = VIEW.w; canvas.height = VIEW.hgt;
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.renderOrder = 6;
    root.add(sprite);
    return { sprite, tex, canvas, key: '' };
  }
  function paint(l, text, stalled) {
    const ctx = l.canvas.getContext('2d');
    ctx.clearRect(0, 0, VIEW.w, VIEW.hgt);
    ctx.fillStyle = 'rgba(10,14,20,0.78)';
    ctx.beginPath(); ctx.roundRect(2, 2, VIEW.w - 4, VIEW.hgt - 4, 10); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = stalled ? C.fx.stalled : C.fx.color; ctx.stroke();
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = stalled ? C.fx.stalled : '#fff4d0';
    ctx.fillText(text, VIEW.w / 2, VIEW.hgt / 2 + 1);
    l.tex.needsUpdate = true;
  }
  function dropLabel(id) {
    const l = labels.get(id);
    if (!l) return;
    root.remove(l.sprite);
    l.tex.dispose(); l.sprite.material.dispose();
    labels.delete(id);
  }

  function updateLabels() {
    const cp = game.camera.position, far = commander() ? VIEW.labelRangeCommander : VIEW.labelRange;
    const seen = new Set();
    for (const [id, s] of game.structures) {
      if (!isOpen(s)) continue;
      const pos = s.view.group.position, dx = pos.x - cp.x, dy = pos.y - cp.y, dz = pos.z - cp.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > far) continue;
      seen.add(id);
      let l = labels.get(id);
      if (!l) { l = makeLabel(); labels.set(id, l); }
      const st = stateOf(id), text = `${labelText(id)} ${Math.round(s.data.progress * 100)}%`, stalled = st.n === 0;
      const key = `${text}|${stalled}`;
      if (key !== l.key) { l.key = key; paint(l, text, stalled); }
      const sc = Math.min(9, Math.max(2.4, d / 22));
      l.sprite.scale.set(sc * 2.6, sc * 0.49, 1);
      l.sprite.position.set(pos.x, pos.y + (s.view.height ?? 4) + 3.4 + sc * 0.3, pos.z);
    }
    for (const id of [...labels.keys()]) if (!seen.has(id)) dropLabel(id);
  }

  // ---------------------------------------------------------------- the soldier's Build and Repair actions

  /** The own site within reach of the soldier (the server checks the same distance), or null. */
  function siteNear() {
    if (!on || !alive()) return null;
    const p = game.soldier.pos;
    let best = null, bd = Infinity;
    for (const s of game.structures.values()) {
      if (!isOpen(s) || !inReach(s.data, p.x, p.z, C.action.range - C.range)) continue;
      const d = Math.hypot(s.data.x - p.x, s.data.z - p.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  const maxHp = (d) => game.maxHpOf?.(d) ?? STRUCTURES[d.type].hp;
  const shown = (sel) => !!document.querySelector(sel);
  const casting = () => game.actionBar?.casting?.id;
  /** The damaged finished structure of the team within reach (nearest edge, as on the server), or null; other prompts that use up the key go first. */
  function hurtNear() {
    if (!on || !alive() || shown('.gmb-prompt:not([hidden]), .svc-panel:not([hidden]), .rdp-panel:not([hidden]), .vt-panel:not([hidden])')) return null;
    const p = game.soldier.pos, below = casting() === REPAIR_ID ? 1 : C.repair.below;
    let best = null, bd = Infinity;
    for (const s of game.structures.values()) {
      const d = s.data;
      if (d.team !== game.team || d.progress < 1 || d.hp <= 0 || d.hp >= maxHp(d) * below || !inReach(d, p.x, p.z, C.action.range - C.range)) continue;
      const e = edgeDist(d, p.x, p.z);
      if (e < bd) { bd = e; best = s; }
    }
    return best;
  }
  /** What the key does here: { id, s } or null. */
  function workNear() {
    const site = siteNear(), s = site ?? hurtNear();
    return s && { id: site ? BUILD_ID : REPAIR_ID, s };
  }
  const payable = (w) => w.id === BUILD_ID || game.flux > 0;
  function buildNow() {
    const w = workNear();
    if (!w || !payable(w)) return false;
    if (casting() === w.id) return true;
    if (performance.now() - downAt < C.tap * 1000 && short) return true;   // still a short press
    short = null;
    send({ t: 'action', id: w.id });
    lastSend = performance.now();
    return true;
  }
  prompt.onclick = () => { holding = false; short = null; buildNow(); };

  const onKey = (e) => {
    if (game.disposed || typing(e) || !alive() || !matches(game.controls.bindings, 'interact', e)) return;
    if (document.querySelector('.inv-prompt:not([hidden])') || document.querySelector('.gth-prompt:not([hidden])')) return; // a crate or a seam goes first
    if (e.repeat) { if (holding) e.preventDefault(); return; }
    if (holding) { e.preventDefault(); return; }   // shareKey has taken this press
    holding = true;
    if (buildNow()) e.preventDefault(); else holding = false;
  };
  const release = () => { holding = false; short = null; };
  const onUp = (e) => {
    if (!holding || !matches(game.controls.bindings, 'interact', e)) return;
    const open = short;
    release();
    if (open && alive() && performance.now() - downAt < C.tap * 1000) open();
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onUp, true);
  window.addEventListener('blur', release);

  // ---------------------------------------------------------------- the commander's buttons (the hud's selection box calls these)

  const workers = () => game.workersUi;
  game.constructionUi = {
    /** The status line of a selected structure, or null for the hud's own. */
    status(d) {
      if (!on || d.team !== game.team || d.progress >= 1) return null;
      return `${Math.round(d.progress * 100)}% · ${labelText(d.id)}`;
    },
    /** Extra buttons for a selected own structure: [element]. */
    buttons(d, el) {
      if (!on || d.team !== game.team || !commander()) return [];
      const out = [];
      const site = d.progress < 1, hurt = !site && d.hp < (game.maxHpOf?.(d) ?? STRUCTURES[d.type]?.hp) - 1;
      if (site || hurt) {
        const b = el('button', 'small', site ? 'Send workers' : 'Repair');
        b.title = site ? 'Order the selected workers (or all of them) to build it' : 'Order the selected workers (or all of them) to repair it';
        b.onclick = () => workers()?.build(d.id);
        out.push(b);
      }
      return out;
    },
    /** Another system's E opens something here (`open`). True when the key also repairs here: then a short press opens it and holding repairs. */
    shareKey(open) {
      const w = shown('.inv-prompt:not([hidden]), .gth-prompt:not([hidden])') ? null : workNear();
      if (w?.id !== REPAIR_ID || !payable(w)) return false;
      holding = true; short = open; downAt = performance.now();
      return true;
    },
    cancelLabel: (d) => (on && d.team === game.team && d.progress < 1 ? `Cancel site (Del, ${Math.round(C.refund * 100)}% back)` : null),
    state: stateOf,
  };

  return {
    id: 'construction',

    onWelcome(d) {
      on = !!d;
      game.sitesOn = on; // N.6d: unfinished structures are sites and claim no territory (game.placementContext, rules.js inTerritory)
      rows.clear();
      for (const [id, n, stall] of d?.sites ?? []) rows.set(id, { n, stall });
    },

    messages: {
      site(msg) {
        if (msg.k === 'st') rows.set(msg.id, { n: msg.n, stall: msg.stall });
        else if (msg.k === 'done') { rows.delete(msg.id); dropLabel(msg.id); }
      },
    },

    frame() {
      if (!on) return;
      updateLabels();
      if (holding && !alive()) release();
      if (holding && alive() && !game.chatting && performance.now() - lastSend > VIEW.repeat * 1000) buildNow();
      const w = workNear(), s = w?.s;
      const show = !!w && !game.chatting && !document.querySelector('.gth-prompt:not([hidden])');
      if (show === prompt.hidden) prompt.hidden = !show;
      if (show) {
        const key = comboLabel(game.controls.bindings.interact?.[0]) || 'E';
        const fix = w.id === REPAIR_ID;
        prompt.classList.toggle('fix', fix); // the Vault shares its key with a repair, not with a site
        const st = stateOf(s.data.id), max = maxHp(s.data), pct = fix ? Math.min(99, Math.floor(s.data.hp / max * 100)) : Math.round(s.data.progress * 100);
        const note = !fix ? `${T.building(st.n)} · half a worker's speed` : payable(w) ? T.repairCost(Math.max(1, Math.ceil((max - s.data.hp) * C.repair.fluxPerHp))) : T.noRepairFlux;
        const txt = `${key}|${w.id}|${s.data.type}|${pct}|${note}`;
        if (prompt.dataset.k !== txt) {
          prompt.dataset.k = txt;
          prompt.replaceChildren(h('kbd', null, key), h('span', null, `Hold to ${(fix ? T.repair : T.prompt).toLowerCase()} ${structureName(s.data.type, game.team)}`),
            h('small', null, `${pct}% · ${note}`));
        }
      }
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', release);
      for (const id of [...labels.keys()]) dropLabel(id);
      game.scene.remove(root);
      prompt.remove();
      delete game.constructionUi;
    },

    /** For tests and the console. */
    get state() { return { on, sites: [...rows.entries()].map(([id, r]) => ({ id, ...r })), labels: labels.size, prompt: !prompt.hidden, text: prompt.hidden ? null : prompt.textContent }; },
  };
}
