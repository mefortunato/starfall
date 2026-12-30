// Client half of focus marks (shared/game/systems/focus-mark.js, N.10d, DESIGN §17.10 item 5): a chevron with the marker's
// name above each team mark and a ring at the target's feet, both drawn over walls (DOM overlay, ring without depth test),
// a minimap blip, a chat line and a `starfall:focusMark` DOM event (the audio system plays a ping), and the mark key.
// Pure logic: focus-ui.js; looks: focus-ui-data.js.
//
// Receives mark { id, idk, by, name, role, since, until } / { id: null, by, was, why } and welcome.sys.focus = { marks }.
// Sends mark { id, squad? } (the aim, else the fighting target; again on my own mark clears it; `squad`: the squad key, seen by
// my squad only, drawn in its own colour). Hook: game.focusMarks.markCurrent(squad).
// The commander marks from the top-down view too: the key (or the command bar's Mark button, added here) acts on the enemy under
// the cursor or the last one clicked (commander.js markTargetId); the chevron, ring and blip draw in that view as well.

import './focus-marks.css';
import * as THREE from 'three';
import { FOCUS_UI as U } from '../focus-ui-data.js';
import { comboLabel } from '../keybinds.js';
import { applyMarkEvent, pruneMarks, markAlpha, markIntent, markLine } from '../focus-ui.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function focusMarks(game) {
  const marks = new Map(); // marker id → mark
  const views = new Map(); // marker id → { node, ring, id }
  const hud = document.getElementById('hud');
  const root = new THREE.Group();
  root.name = 'focus-marks';
  root.renderOrder = 999;
  game.scene?.add(root);
  const geo = new THREE.RingGeometry(U.ring.radius - U.ring.width, U.ring.radius, 40);
  geo.rotateX(-Math.PI / 2);
  const now = () => game.time ?? 0;
  const colorOf = (mk) => ((mk.sq ?? null) !== null ? U.squadColor : mk.by === game.myId ? U.ownColor : U.color);

  function view(mk) {
    let v = views.get(mk.by);
    if (v && v.id === mk.id && v.sq === mk.sq) return v;
    drop(mk.by);
    const node = el('div', 'fm-mark');
    node.append(el('i', null, '▼'), el('b'), el('small'));
    node.hidden = true;
    hud?.append(node);
    const mat = new THREE.MeshBasicMaterial({ color: colorOf(mk), transparent: true, opacity: U.ring.opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(geo, mat);
    ring.renderOrder = 999;
    ring.visible = false;
    root.add(ring);
    v = { node, ring, id: mk.id, sq: mk.sq, text: '' };
    views.set(mk.by, v);
    return v;
  }
  function drop(by) {
    const v = views.get(by);
    if (!v) return;
    v.node.remove();
    root.remove(v.ring);
    v.ring.material.dispose();
    views.delete(by);
  }

  const nameOf = (id) => game.targeting?.describe(id)?.name ?? null;
  /** `squad`: for my squad only (soldiers; the commander has none). */
  function markCurrent(squad = false) {
    const cmdr = game.mode === 'commander';
    if (cmdr && squad) return false;
    if (!cmdr && !(game.mode === 'soldier' && game.soldier?.alive)) return false;
    const t = game.targeting;
    const pointed = cmdr ? game.commanderCtl?.markTargetId() ?? null : null;
    if (cmdr && !pointed && marks.get(game.myId)) { game.net.send({ t: 'mark', id: null }); return true; } // nothing pointed at: the button clears mine
    const r = markIntent({
      aim: cmdr ? pointed : t?.current ?? null, engaged: cmdr ? null : game.engaged ?? null,
      hostile: (id) => !!t?.describe(id)?.hostile, mine: marks.get(game.myId) ?? null, squad, hint: cmdr ? U.buttonHint : undefined });
    if (r.error) { game.hud?.toast(r.error, 'err', 2000); return false; }
    game.net.send(r.msg);
    return true;
  }

  // ---------------------------------------------------------------- minimap (wraps hud.drawMinimap, like the comms UI)
  const origDraw = game.hud?.drawMinimap;
  let patched = null;
  if (origDraw && game.hud.mctx) {
    patched = function patchedDraw() {
      origDraw.call(this);
      try { drawMini(this); } catch { /* never break the HUD */ }
    };
    game.hud.drawMinimap = patched;
  }
  function drawMini(h) {
    if (!marks.size) return;
    const ctx = h.mctx, N = h.minimap.width, s = h.mmScale || 1, t = performance.now() / 1000;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const mk of marks.values()) {
      const at = game.posOf(mk.id);
      const a = markAlpha(mk, now());
      if (!at || !a) continue;
      const [x, y] = h.map(at[0], at[2], N);
      const c = colorOf(mk), r = U.mini.radius * s * (1 + 0.2 * Math.sin(t * 6));
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#05030c'; ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.moveTo(x, y + r); ctx.lineTo(x - r, y - r * 0.6); ctx.lineTo(x + r, y - r * 0.6); ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = c; ctx.lineWidth = 2 * s;
      ctx.stroke();
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x, y, U.mini.dot * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // The commander's Mark button (one persistent element in #cmdbar; the command bar rebuilds only its own children).
  let btn = null;
  function commandButton() {
    const host = game.mode === 'commander' ? document.getElementById('cmdbar') : null;
    if (!host) { btn?.remove(); return; }
    if (!btn) {
      btn = el('button', 'small ghost fm-btn');
      btn.onclick = () => markCurrent();
    }
    const key = game.controls?.bindings?.markFocus?.find(Boolean);
    const mine = marks.get(game.myId);
    const text = `${mine ? 'Clear mark' : 'Mark enemy'}${key ? ` (${comboLabel(key)})` : ''}`;
    if (btn.textContent !== text) { btn.textContent = text; btn.title = U.buttonHint; }
    if (btn.parentNode !== host) host.insertBefore(btn, document.getElementById('cmd-mods') ?? null);
  }

  const api = {
    id: 'focus',
    markCurrent,
    marks: () => [...marks.values()],

    onWelcome(d) {
      marks.clear();
      for (const mk of d?.marks ?? []) applyMarkEvent(marks, mk);
    },
    messages: {
      mark(msg) {
        const r = applyMarkEvent(marks, msg);
        if (r === 'removed') { drop(msg.by); return; }
        if (r !== 'added') return;
        const mk = marks.get(msg.by);
        game.hud?.chat(null, markLine(mk, nameOf(mk.id), game.myId), 'sys cmdline');
        if (mk.by !== game.myId) game.hud?.toast(markLine(mk, nameOf(mk.id), game.myId), 'info', U.toastMs);
        document.dispatchEvent(new CustomEvent('starfall:focusMark', { detail: mk })); // the audio system plays a ping
      },
    },

    frame() {
      commandButton();
      const t = now();
      pruneMarks(marks, t);
      for (const by of [...views.keys()]) if (!marks.has(by)) drop(by);
      const over = game.mode === 'over';
      const me = game.mode === 'soldier' ? game.soldier.pos : null;
      for (const mk of marks.values()) {
        const v = view(mk);
        const at = over ? null : game.posOf(mk.id);
        const a = markAlpha(mk, t);
        if (!at || !a) { v.node.hidden = true; v.ring.visible = false; continue; }
        const ground = game.terrain?.heightAt?.(at[0], at[2]) ?? at[1] - 1;
        const feet = Math.max(ground, mk.idk === 'structure' ? ground : at[1] - 1.2);
        v.ring.visible = true;
        v.ring.position.set(at[0], feet + U.ring.lift, at[2]);
        v.ring.scale.setScalar(1 + U.ring.pulse * Math.sin(performance.now() / 160));
        v.ring.material.opacity = U.ring.opacity * a;
        const p = game.project(at[0], at[1] + U.chevronLift, at[2]);
        if (!p) { v.node.hidden = true; continue; }
        v.node.hidden = false;
        v.node.style.left = `${Math.min(innerWidth - 40, Math.max(40, p.x))}px`;
        v.node.style.top = `${Math.min(innerHeight - 60, Math.max(40, p.y))}px`;
        v.node.style.opacity = a;
        v.node.style.setProperty('--c', colorOf(mk));
        const d = me ? Math.hypot(at[0] - me.x, at[2] - me.z) : null;
        const text = `${mk.by === game.myId ? 'Your mark' : mk.name ?? ''}${d !== null && d <= U.maxLabelDistance ? ` · ${Math.round(d)} m` : ''}`;
        if (text !== v.text) { v.text = text; v.node.children[1].textContent = (mk.sq ?? null) === null ? 'Focus' : 'Squad'; v.node.children[2].textContent = text; }
      }
    },

    dispose() {
      if (game.hud && patched && game.hud.drawMinimap === patched) game.hud.drawMinimap = origDraw;
      for (const by of [...views.keys()]) drop(by);
      game.scene?.remove(root);
      geo.dispose();
      btn?.remove();
      if (game.focusMarks === api) delete game.focusMarks;
    },
  };
  game.focusMarks = api;
  return api;
}
