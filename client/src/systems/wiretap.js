// Client half of the wiretaps (shared/game/systems/wiretap.js, DESIGN §17.28): the prompt at a relay (key E), the box on a tapped relay, the panel with
// what the enemy commander said and where on the minimap, and the commander's False order (key K, then a click) while the enemy listens in.
// Receives welcome.sys.wiretap and `tap`; sends the action messages and `tap` { op: 'lie' }. Published as game.wiretapUi { key(code), press() }.

import * as THREE from 'three';
import './gambits.css';
import { STRUCTURES, structureName } from '../../../shared/game/data.js';
import { jobName } from '../../../shared/game/production-data.js';
import { WIRETAP, TAP_PLANT, TAP_PULL, TAP_TEXT as T } from '../../../shared/game/wiretap-data.js';
import { TAP_VIEW as V, TAP_UI as U } from '../gambits-data.js';
import { WAR_KEYS } from '../war-room-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function wiretap(game) {
  const mine = new Set(), found = new Set(), boxes = new Map();   // structure ids; id -> mesh
  let lines = [], picking = false;
  const geo = new THREE.BoxGeometry(0.24, 0.34, 0.16), lamp = new THREE.SphereGeometry(0.05, 8, 6), dark = new THREE.MeshStandardMaterial({ color: '#1b2228', roughness: 0.6, metalness: 0.5 }), mats = { mine: new THREE.MeshBasicMaterial({ color: V.mine }), found: new THREE.MeshBasicMaterial({ color: V.found }) };
  const prompt = el('div', 'gmb-prompt tap'), panel = el('div', 'gmb-tap');
  prompt.hidden = panel.hidden = true;
  placePanel(prompt, 'tap-prompt'); placePanel(panel, 'wiretap');

  const alive = () => game.mode === 'soldier' && game.soldier?.alive;
  const commander = () => game.mode === 'commander';
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

  function boxesNow() {
    for (const [id, m] of boxes) if (!game.structures.has(id) || !(mine.has(id) || found.has(id))) { game.scene.remove(m); boxes.delete(id); }
    for (const id of [...mine, ...found]) {
      const s = game.structures.get(id)?.data;
      if (!s || boxes.has(id)) continue;
      const m = new THREE.Mesh(geo, dark), r = V.out, light = new THREE.Mesh(lamp, mine.has(id) ? mats.mine : mats.found);
      light.position.set(0.06, 0.22, 0);
      m.add(light);
      m.position.set(s.x + r, s.y + V.height, s.z);
      game.scene.add(m); boxes.set(id, m);
    }
  }
  /** What E does here: { k: 'plant' | 'pull' } or null. */
  function can() {
    if (!alive()) return null;
    const p = game.soldier.pos;
    for (const { data: s } of game.structures.values()) {
      if (s.type !== WIRETAP.type || Math.hypot(s.x - p.x, s.z - p.z) - STRUCTURES[s.type].radius > WIRETAP.range) continue;
      if (s.team === game.team ? found.has(s.id) : !mine.has(s.id) && s.progress >= 1) return s.team === game.team ? 'pull' : 'plant';
    }
    return null;
  }
  function use() {
    const k = can();
    if (!k) return false;
    game.net.send({ t: 'action', id: k === 'pull' ? TAP_PULL : TAP_PLANT });
    return true;
  }
  prompt.onclick = use;
  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat) return;
    if (picking && e.code === 'Escape') { picking = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!alive() || !matches(game.controls.bindings, 'interact', e)) return;
    if (use()) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener('keydown', onKey, true);

  // ---------------------------------------------------------------- the false order
  function press() {
    if (!found.size) { sfx.deny(); game.hud.toast(T.nolie, 'err', 2500); return; }
    picking = !picking;
    if (picking) { game.commanderCtl?.cancel(); game.hud.toast(T.liePick, 'info', 4000); }
    sfx.ui();
  }
  const onDown = (e) => {
    if (!picking || !commander() || e.target?.closest?.('#hud button, #hud .wr-panel, #minimap')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const at = e.button === 0 ? game.commanderCtl?.ground : null;
    if (e.button === 0 && !at) return; // the sky: ask again
    picking = false;
    if (at) { game.net.send({ t: 'tap', op: 'lie', kind: 'attack', x: at.x, z: at.z }); sfx.confirm(); }
  };
  window.addEventListener('mousedown', onDown, true);
  game.wiretapUi = { press, key(code) { if (code !== WAR_KEYS.lie || !commander() || !found.size) return false; press(); return true; } };
  const btn = el('button', 'bb wr-assault');
  btn.append(el('kbd', null, U.lieKey), el('b', null, U.lie), el('span', null, `${WIRETAP.lie.hold} s`));
  btn.dataset.gambit = 'lie';
  btn.title = U.lieTip;
  btn.onclick = press;
  const bar = game.hud?.commandBar; // the bar is rebuilt now and then: the button goes back in at once
  const showBtn = () => { if (commander() && found.size) { if (!btn.isConnected) document.getElementById('cmd-powers')?.append(btn); } else if (btn.isConnected) btn.remove(); };
  const patchedBar = function patchedCommandBar() { bar.call(this); showBtn(); };
  if (bar) game.hud.commandBar = patchedBar;

  // ---------------------------------------------------------------- what they said

  /** Where (x, z) is, in words: near a stronghold, near the middle, or on a side as seen from my base. */
  function place(x, z) {
    const own = game.map.bases[game.team], foe = game.map.bases[1 - game.team], d = (b) => Math.hypot(b.x - x, b.z - z), P = U.places;
    if (d(own) < 110) return P.own;
    if (d(foe) < 110) return P.foe;
    const ux = foe.x - own.x, uz = foe.z - own.z, l = Math.hypot(ux, uz) || 1, side = (ux * (z - own.z) - uz * (x - own.x)) / l;
    return Math.abs(side) < 70 ? P.mid : side > 0 ? P.right : P.left;
  }
  function words(l) {
    const foe = 1 - game.team;
    if (l.k === 'order') return U.heard(U.order[l.kind] ?? l.kind, place(l.x, l.z));
    if (l.k === 'build') return U.build(structureName(l.id, foe), place(l.x, l.z));
    if (l.k === 'muster') return U.muster(place(l.x, l.z));
    return U.train(jobName(l.id, l.st, foe) ?? l.id);
  }
  function draw() {
    const show = (mine.size > 0 || lines.some((l) => game.time - l.at < 60)) && !game.spectating && game.mode !== 'over';
    if (panel.hidden === show) panel.hidden = !show;
    if (!show) return;
    const last = lines.slice(-V.lines).reverse(), key = `${mine.size}|${last.map((l) => `${l.at}:${Math.round((game.time - l.at) / 5)}`).join()}`;
    if (panel.dataset.k === key) return;
    panel.dataset.k = key;
    const title = el('div', 'gmb-title', U.title);
    title.append(el('span', null, U.live(mine.size)));
    panel.replaceChildren(title, ...last.map((l) => { const d = el('div', 'gmb-line'); d.append(el('span', null, words(l)), el('small', null, U.ago(Math.max(0, Math.round((game.time - l.at) / 5) * 5) + WIRETAP.delay))); return d; }));
  }
  const hud = game.hud, orig = hud?.drawMinimap;
  let patched = null;
  if (orig && hud.mctx) {
    patched = function patchedMinimap() { orig.call(this); try { minimap(this); } catch { /* never break the HUD */ } };
    hud.drawMinimap = patched;
  }
  function minimap(hh) {
    const ctx = hh.mctx, N = hh.minimap.width;
    const l = [...lines].reverse().find((q) => (q.k === 'order' || q.k === 'muster') && game.time - q.at < V.mark); // the latest place they spoke of
    if (l) {
      const [x, y] = hh.map(l.x, l.z, N);
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = V.mine; ctx.stroke(); ctx.setLineDash([]);
    }
    for (const id of [...mine, ...found]) {
      const s = game.structures.get(id)?.data;
      if (!s) continue;
      const [x, y] = hh.map(s.x, s.z, N);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.lineWidth = 1.6; ctx.strokeStyle = mine.has(id) ? V.mine : V.found; ctx.stroke();
    }
  }

  return {
    id: 'wiretap',
    onWelcome(d) {
      mine.clear(); found.clear();
      for (const id of d?.mine ?? []) mine.add(id);
      for (const id of d?.found ?? []) found.add(id);
      lines = [...(d?.lines ?? [])];
    },
    messages: {
      tap(m) {
        if (m.k === 'on') { mine.add(m.sid); sfx.confirm(); } else if (m.k === 'off') mine.delete(m.sid);
        else if (m.k === 'found') found.add(m.sid);
        else if (m.k === 'cut') { found.delete(m.sid); if (!found.size) picking = false; } else if (m.k === 'line') { lines.push(m.l); if (lines.length > 12) lines.shift(); sfx.scout('found'); }
      },
    },
    frame() {
      boxesNow();
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(performance.now() / 300));
      for (const m of boxes.values()) m.children[0].scale.setScalar(0.6 + pulse);
      const k = game.chatting ? null : can();
      if (prompt.hidden !== !k) prompt.hidden = !k;
      if (k) {
        const key = comboLabel(game.controls.bindings.interact?.[0]) || 'E', stamp = `${key}|${k}`;
        if (prompt.dataset.k !== stamp) { prompt.dataset.k = stamp; prompt.replaceChildren(el('kbd', null, key), el('span', null, k === 'plant' ? U.plant : U.pull)); }
      }
      draw();
      showBtn();
      btn.classList.toggle('on', picking);
      if (!commander()) picking = false;
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
      if (hud && hud.commandBar === patchedBar) hud.commandBar = bar;
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = orig;
      for (const m of boxes.values()) game.scene.remove(m);
      geo.dispose(); lamp.dispose(); dark.dispose(); mats.mine.dispose(); mats.found.dispose();
      prompt.remove(); panel.remove(); btn.remove();
      delete game.wiretapUi;
    },
    get state() { return { mine: [...mine], found: [...found], lines: lines.map(words), prompt: prompt.hidden ? null : prompt.textContent, panel: !panel.hidden, picking, button: btn.isConnected, boxes: boxes.size }; },
  };
}
