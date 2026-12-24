// Client half of assaults and the late powers (shared/game/systems/assault.js, DESIGN §17.21): the Assault button and key M of the commander, the
// countdown chip every team member sees, the ring at the outpost where the team gathers, and the zones of Deep Scan and Blackout. Receives
// welcome.sys.assault, `mst` (own team) and `dark`; sends `muster`. Published as game.assaultUi { state, key(code), press(), powerLock(kind), onPower(msg) }.

import * as THREE from 'three';
import './war-room.css';
import { placePanel } from '../hud-layout.js';
import { POWERS, structureName } from '../../../shared/game/data.js';
import { RESEARCH, PRODUCTION_TEXT } from '../../../shared/game/production-data.js';
import { MUSTER, SCAN, BLACKOUT } from '../../../shared/game/assault-data.js';
import { ASSAULT_VIEW as V, WAR_KEYS, WAR_UI as U } from '../war-room-data.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function assault(game) {
  let st = { ph: 0, ready: 0 };
  const zones = [];           // { mesh, until, color }
  const ringGeo = new THREE.RingGeometry(0.97, 1, 72).rotateX(-Math.PI / 2), diskGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: V.gather, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  ring.visible = false;
  game.scene.add(ring);
  const chip = el('div', 'wr-chip');
  chip.hidden = true;
  placePanel(chip, 'assault-chip');

  const left = (until) => Math.max(0, Math.ceil(until - game.time));
  const commander = () => game.mode === 'commander';
  const send = (op, extra = {}) => { game.net.send({ t: 'muster', op, ...extra }); sfx.ui(); };
  /** M or the button: call it (at the selected outpost, else where the match thinks best), then send it in. */
  function press() {
    if (st.ph === 1) return send('go');
    const sel = game.commanderCtl?.selected;
    send('call', sel ? { sid: sel } : {});
  }

  function powerLock(kind) {
    const d = POWERS[kind];
    if (d.tech && !game.productionUi?.state.done.includes(d.tech)) return PRODUCTION_TEXT.needs(RESEARCH[d.tech].names[game.team]);
    const need = (d.req ?? []).filter((r) => !game.tech.has(r));
    return need.length ? PRODUCTION_TEXT.needs(need.map((r) => structureName(r, game.team)).join(', ')) : null;
  }

  function zone(x, z, r, until, color) {
    const mesh = new THREE.Mesh(diskGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false, depthTest: false }));
    mesh.position.set(x, (game.terrain?.heightAt(x, z) ?? 0) + 0.6, z);
    mesh.scale.setScalar(r);
    game.scene.add(mesh);
    zones.push({ mesh, until });
  }

  game.assaultUi = {
    get state() { return st; }, press, powerLock,
    key(code) { if (code !== WAR_KEYS.assault || !commander()) return false; press(); return true; },
    onPower(m) {
      const def = POWERS[m.kind], color = V[m.kind === 'scan' ? 'scan' : 'dark'];
      game.effects.vfx.pulse(m.x, m.y + 0.4, m.z, 1, def.radius, 1.2, color, 0.9, 0.08);
      if (m.kind === 'scan' && m.team === game.team) zone(m.x, m.z, def.radius, game.time + SCAN.seconds, color);
      if (m.kind === 'blackout') { hudToast(m.team === game.team ? U.darkFoe : U.darkOwn, m.team === game.team ? 'info' : 'alert'); sfx.boom([m.x, m.y, m.z]); }
    },
  };
  const hudToast = (t, kind) => game.hud?.toast(t, kind, 3500);

  // The button joins the powers of the command bar (hud.commandBar is wrapped, like the Hire button).
  const btn = el('button', 'bb wr-assault'), label = el('b'), cost = el('span');
  btn.append(el('kbd', null, 'M'), label, cost);
  btn.title = U.assaultTip(MUSTER.cost);
  btn.onclick = press;
  const off = el('button', 'small', U.callOff);
  off.onclick = () => send('cancel');
  const hud = game.hud, orig = hud?.commandBar;
  const patched = function patchedCommandBar() { orig.call(this); const box = document.getElementById('cmd-powers'); if (box && !btn.isConnected) box.append(btn, off); };
  if (orig) hud.commandBar = patched;

  function button() {
    const wait = left(st.ready);
    label.textContent = st.ph === 1 ? U.assaultGo : U.assault;
    cost.textContent = st.ph ? `${left(st.until)} s` : wait ? `${wait} s` : `◆ ${MUSTER.cost}`;
    btn.classList.toggle('locked', st.ph === 2 || (!st.ph && wait > 0));
    btn.classList.toggle('poor', !st.ph && game.flux < MUSTER.cost);
    btn.classList.toggle('on', st.ph > 0);
    off.hidden = st.ph !== 1;
    if (!btn.isConnected) document.getElementById('cmd-powers')?.append(btn, off);
  }

  return {
    id: 'assault',
    onWelcome(d) { st = d ?? { ph: 0, ready: 0 }; for (const z of d?.dark ?? []) zone(z.x, z.z, z.r, z.until, V.dark); },
    messages: {
      mst(m) { st = m; },
      dark(m) { zone(m.x, m.z, m.r ?? POWERS.blackout.radius, m.until ?? game.time + BLACKOUT.seconds, V.dark); },
    },
    frame() {
      const on = st.ph > 0 && game.mode !== 'over';
      if (chip.hidden === on) chip.hidden = !on;
      if (on) {
        const text = st.ph === 1 ? U.gathering(left(st.until), st.n ?? 0, st.pct ?? 0) : U.pushing(left(st.until), st.pct ?? 0);
        if (chip.textContent !== text) chip.textContent = text;
        chip.classList.toggle('push', st.ph === 2);
      }
      ring.visible = st.ph === 1;
      if (ring.visible) {
        ring.position.set(st.x, game.terrain.heightAt(st.x, st.z) + 0.8, st.z);
        ring.scale.setScalar(MUSTER.radius * (1 + Math.sin(performance.now() / 250) * 0.01));
      }
      for (let i = zones.length - 1; i >= 0; i--) {
        const z = zones[i];
        z.mesh.material.opacity = 0.12 + 0.08 * Math.abs(Math.sin(performance.now() / 220));
        if (game.time >= z.until) { game.scene.remove(z.mesh); z.mesh.material.dispose(); zones.splice(i, 1); }
      }
      if (commander()) button();
    },
    dispose() {
      if (hud && hud.commandBar === patched) hud.commandBar = orig;
      game.scene.remove(ring);
      for (const z of zones) { game.scene.remove(z.mesh); z.mesh.material.dispose(); }
      ringGeo.dispose(); diskGeo.dispose(); ring.material.dispose();
      btn.remove(); off.remove(); chip.remove();
      delete game.assaultUi;
    },
    get state() { return { ...st, chip: chip.hidden ? null : chip.textContent, ring: ring.visible, zones: zones.length, button: btn.isConnected }; },
  };
}
