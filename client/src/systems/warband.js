// Client half of the Warband (shared/game/systems/warband.js, DESIGN §17.21): draws the units (unit-model.js) and their shots, and lets the commander select and
// order them. Receives welcome.sys.warband { w, e, hp }, snap.sys.warband { w, e } (rows [num, kind index, x, z, yaw, state]), `wb` (add, del, hp)
// and `wbatk`. Sends `wbc`. Commander input comes through game.warbandUi (hooks in commander.js): click(shift), box(rect, shift), order(shift),
// orderAt(x, z, shift) (minimap), key(code, event), all(), info(). What a right-click means and the groups: war-room.js. Numbers: war-room-data.js.

import * as THREE from 'three';
import './war-room.css';
import { placePanel } from '../hud-layout.js';
import { TEAMS } from '../../../shared/game/data.js';
import { WARBAND, WARBAND_KINDS, WARBAND_TEXT as T, BS } from '../../../shared/game/warband-data.js';
import { BAND_VIEW as V, WAR_KEYS, WAR_UI as U, GROUPS } from '../war-room-data.js';
import { makeGroups, smartOrder } from '../war-room.js';
import { unitModel } from '../unit-model.js';
import { onCreatureKit } from '../creatures.js';
import { mixerRate } from '../creature-models-logic.js';
import { CREATURE_VIEW } from '../creature-models-data.js';
import { sfx } from '../sfx.js';

const lerpAngle = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const numOf = (id) => (typeof id === 'number' ? id : parseInt(String(id).replace(/\D/g, ''), 10));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

const G = { cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), plane: new THREE.PlaneGeometry(1, 1), ring: new THREE.RingGeometry(0.86, 1, 32).rotateX(-Math.PI / 2) };
const barMat = { back: new THREE.MeshBasicMaterial({ color: '#10141a', transparent: true, opacity: 0.7, depthTest: false, depthWrite: false }) };

// ---------------------------------------------------------------- the system

export default function warband(game) {
  const root = new THREE.Group();
  root.name = 'warband';
  game.scene.add(root);
  const ents = new Map(), sel = new Set(), groups = makeGroups(), rings = [], marks = [], shells = [], dying = [];
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
  const shellMat = new THREE.MeshBasicMaterial({ color: '#ffb84a' });
  const hud = game.hud, commander = () => game.mode === 'commander';
  const ground = (x, z) => game.terrain?.heightAt(x, z) ?? 0;
  const mine = () => [...ents.values()].filter((e) => e.mine).sort((a, b) => a.num - b.num);
  const nameOf = (e) => e.def.names[e.team];

  function make(num, team, kind, x, z, hp = 1) {
    const old = ents.get(num);
    if (old) return old;
    const model = unitModel(kind, team), now = performance.now(), y = ground(x, z);
    root.add(model.root);
    model.root.position.set(x, y, z);
    const e = { num, team, mine: team === game.team, kind, def: WARBAND[kind], model, hp, state: 0, x, y, z, yaw: 0, yawTo: 0, speed: 0, hurt: 0, kick: 0, show: true, lastSeen: now, buf: [{ t: now, x, z }], bar: null };
    ents.set(num, e);
    return e;
  }
  const free = (m) => m.dispose();
  // The model files can arrive after the first units exist: swap theirs in place.
  const offKit = onCreatureKit(() => {
    for (const e of ents.values()) {
      if (e.model.kit) continue;
      const model = unitModel(e.kind, e.team);
      if (!model.kit) { free(model); continue; }
      root.remove(e.model.root); free(e.model);
      root.add(model.root);
      e.model = model;
    }
  });
  function drop(e, killed = false) {
    ents.delete(e.num); sel.delete(e.num);
    if (e.bar) { root.remove(e.bar.group); e.bar.fill.material.dispose(); }
    if (!killed) { root.remove(e.model.root); free(e.model); return; }
    dying.push({ e, t: 0, clip: e.model.die(V.deathTime * CREATURE_VIEW.deathClipShare) });
    game.effects.explosion([e.x, e.y + 1, e.z], e.def.radius * 3 + 1.5, '#ff9a4a');
    sfx.boom([e.x, e.y, e.z], e.kind === 'crawler');
  }
  function rows(list, own) {
    const now = performance.now();
    for (const [num, k, x, z, yaw, state] of list ?? []) {
      const e = ents.get(num) ?? make(num, own ? game.team : 1 - game.team, WARBAND_KINDS[k], x, z);
      e.lastSeen = now; e.state = state; e.yawTo = yaw;
      e.buf.push({ t: now, x, z });
      if (e.buf.length > 12) e.buf.shift();
    }
  }
  const setHp = (list) => { for (const [num, hp] of list ?? []) { const e = ents.get(num); if (e) e.hp = hp / 100; } };

  // ---------------------------------------------------------------- selection and orders

  const screenOf = (e) => (e.show ? game.project(e.x, e.y + e.def.height * 0.5, e.z) : null);
  /** The own unit nearest the cursor, or null. */
  function pick() {
    const c = game.commanderCtl;
    if (!c?.mouseIn || !c.screen) return null;
    let best = null, bd = V.pickPx;
    for (const e of mine()) { const p = screenOf(e), d = p ? Math.hypot(p.x - c.screen[0], p.y - c.screen[1]) : Infinity; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  /** Something of mine under the cursor to escort: soldier, Hauler, unit outside the selection, structure. An id or null. */
  function friend() {
    const c = game.commanderCtl;
    let best = null, bd = V.pickPx;
    const add = (id, at) => { const p = at && game.project(at[0], at[1], at[2]), d = p ? Math.hypot(p.x - c.screen[0], p.y - c.screen[1]) : Infinity; if (d < bd) { bd = d; best = id; } };
    if (!c?.mouseIn || !c.screen) return null;
    for (const r of game.roster.values()) if (r.team === game.team && r.role === 'soldier') add(`p${r.id}`, game.posOf(`p${r.id}`));
    for (const e of mine()) if (!sel.has(e.num)) add(`w${e.num}`, [e.x, e.y + 1, e.z]);
    const w = best ? null : game.workersUi?.near();
    if (best || w) return best ?? `h${w.num}`;
    const s = c.pick?.();
    return s && s.data.team === game.team ? `s${s.data.id}` : null;
  }
  function flash(x, z, color) {
    const m = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, ground(x, z) + 0.35, z);
    root.add(m); marks.push({ m, t: 0 });
  }
  function send(o) {
    if (!sel.size) { hud?.toast(U.noUnit, 'info', 2000); return true; }
    game.net.send({ t: 'wbc', ids: [...sel], ...o });
    const at = o.id ? game.posOf(o.id) : [o.x, 0, o.z];
    if (at && Number.isFinite(at[0])) flash(at[0], at[2], V.markColors[o.k]);
    sfx.ui();
    return true;
  }
  const select = (nums, shift) => { if (!shift) sel.clear(); for (const n of nums) sel.add(n); };
  function click(shift) {
    const e = pick();
    if (!e) { if (!shift) sel.clear(); return false; }
    if (shift && sel.has(e.num)) sel.delete(e.num); else select([e.num], shift);
    sfx.ui();
    return true;
  }
  function box(r, shift) {
    const hit = mine().filter((e) => { const p = screenOf(e); return p && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1; });
    if (!hit.length) return false;
    select(hit.map((e) => e.num), shift);
    if (!shift) game.workersUi?.select([]);
    return true;
  }
  function order(shift) {
    const c = game.commanderCtl;
    if (!sel.size) {
      const s = c.selected && game.structures.get(c.selected)?.data;
      if (s?.type !== 'works' || s.team !== game.team || !c.ground) return false;
      game.productionUi?.rally(s.id, c.ground.x, c.ground.z);
      flash(c.ground.x, c.ground.z, V.markColors.rally);
      return true;
    }
    const enemy = c.hoverEnemy(true), o = smartOrder({ enemy, friend: enemy ? null : friend(), ground: c.ground, shift });
    return o ? send(o) : true;
  }
  const orderAt = (x, z, shift) => (sel.size ? send(smartOrder({ ground: { x, z }, shift })) : false);
  function all() { select(mine().map((e) => e.num), false); game.workersUi?.select([]); sfx.ui(); }

  function key(code, ev) {
    if (!commander()) return false;
    const n = code.startsWith('Digit') ? Number(code.slice(5)) : 0;
    if (n >= 1 && n <= GROUPS && ev?.altKey) { ev.preventDefault?.(); groups.set(n, sel); return true; }
    if (n >= 1 && n <= GROUPS && ev?.shiftKey) {
      const l = groups.get(n, (k) => !!ents.get(k)?.mine), again = l.length && l.length === sel.size && l.every((k) => sel.has(k));
      if (again) { const e = ents.get(l[0]); game.commanderCtl.focus(e.x, e.z); } else { select(l, false); game.workersUi?.select([]); } // twice: look at it
      return true;
    }
    if (code === WAR_KEYS.all) { all(); return true; }
    if (code === 'KeyV') { sel.clear(); return false; }
    if (!sel.size) return false;
    if (code === WAR_KEYS.hold) return send({ k: 'hold' });
    if (code === WAR_KEYS.escort) { const id = friend(); if (!id) { hud?.toast(U.noWard, 'info', 2500); return true; } return send({ k: 'escort', id }); }
    if (code === 'Escape') { sel.clear(); return true; }
    return false;
  }

  game.warbandUi = { click, box, order, orderAt, key, all, select: (nums) => select(nums, false), selected: () => [...sel], info: () => { const l = mine(); return { n: l.length, idle: l.filter((e) => e.state === BS.IDLE).length }; } };

  // ---------------------------------------------------------------- panel, drag box, minimap

  const panel = el('div', 'wr-panel wr-band'), dragEl = el('div', 'wr-box');
  panel.hidden = dragEl.hidden = true;
  placePanel(panel, 'warband');
  document.getElementById('hud').append(dragEl);
  let panelKey = '';
  function drawPanel() {
    const list = mine(), show = commander() && list.length > 0;
    if (panel.hidden === show) panel.hidden = !show;
    if (!show) return;
    const sup = game.productionUi?.supply() ?? [0, 0];
    const k = `${list.map((e) => `${e.num}:${e.state}:${Math.round(e.hp * 20)}:${sel.has(e.num)}:${groups.of(e.num)}`)}|${sup}`;
    if (k === panelKey) return;
    panelKey = k;
    const title = el('div', 'wr-title', U.band);
    title.append(el('span', null, U.supply(...sup)));
    panel.replaceChildren(title);
    for (const e of list) {
      const b = el('button', `wr-unit${sel.has(e.num) ? ' on' : ''}`), g = groups.of(e.num);
      b.append(el('span', null, `${nameOf(e)}${g.length ? ` [${g.join(',')}]` : ''}`), el('span', 'wr-st', T.states[e.state] ?? ''), el('span', 'wr-hp', `${Math.max(1, Math.round(e.hp * 100))}%`));
      b.onclick = (ev) => { if (ev.shiftKey && sel.has(e.num)) sel.delete(e.num); else select([e.num], ev.shiftKey); if (!ev.shiftKey) game.workersUi?.select([]); sfx.ui(); };
      b.ondblclick = () => game.commanderCtl.focus(e.x, e.z);
      panel.append(b);
    }
    if (sel.size) panel.append(el('div', 'wr-hint', U.bandHint));
  }
  const orig = hud?.drawMinimap;
  let patched = null;
  if (orig && hud.mctx) {
    patched = function patchedMinimap() { orig.call(this); try { minimap(this); } catch { /* never break the HUD */ } };
    hud.drawMinimap = patched;
  }
  function minimap(hh) {
    const ctx = hh.mctx, N = hh.minimap.width, now = performance.now();
    for (const e of ents.values()) {
      if (now - e.lastSeen > V.staleAfter) continue;
      const [x, y] = hh.map(e.x, e.z, N), r = (e.mine ? V.minimap.own : V.minimap.enemy) * (e.kind === 'crawler' ? 1.3 : 1);
      if ((x - N / 2) ** 2 + (y - N / 2) ** 2 > (N / 2) ** 2) continue;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath();
      ctx.fillStyle = TEAMS[e.team].color; ctx.fill();
      ctx.lineWidth = sel.has(e.num) ? 2 : 1; ctx.strokeStyle = sel.has(e.num) ? '#ffffff' : '#0a1418'; ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- shots

  function shot(m) {
    const e = ents.get(numOf(m.a)), to = m.e;
    if (e) { e.kick = 1; e.model.shoot(); e.yawTo = Math.atan2(-(to[0] - e.x), -(to[2] - e.z)); }
    const from = e && [e.x, e.y + e.model.top * 0.7, e.z];
    if (e?.kind === 'crawler') { // a lobbed shell: it lands when the match counts the hit
      const mesh = new THREE.Mesh(G.cyl, shellMat);
      mesh.scale.set(0.5, 1.1, 0.5);
      root.add(mesh);
      shells.push({ mesh, from, to, t: 0, life: e.def.flight });
      game.effects.sprite('#ffcf8a', 3, [e.x, e.y + 3.3, e.z], 0.25, 1);
      sfx.boom(from);
    } else if (from) { game.effects.tracer(from, to, e.kind === 'warden' ? 'carbine' : 'pistol'); sfx.shot(e.kind === 'warden' ? 'carbine' : 'pistol', from); }
    else if (m.v?.[0] === 's') shells.push({ mesh: null, to, t: 0, life: WARBAND.crawler.flight }); // from out of sight: only the hit is seen
  }

  function bar(e) {
    if (e.bar) return e.bar;
    const group = new THREE.Group(), back = new THREE.Mesh(G.plane, barMat.back), fill = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: '#5fe08a', depthTest: false, depthWrite: false }));
    back.scale.set(V.barWidth, 0.18, 1); fill.position.z = 0.01; back.renderOrder = 20; fill.renderOrder = 21;
    group.add(back, fill); root.add(group);
    return (e.bar = { group, fill });
  }

  function frame(dt) {
    const nowMs = performance.now(), at = nowMs - V.interpDelay, t = nowMs / 1000, cp = game.camera.position, far = commander() ? V.farRangeCommander : V.farRange;
    for (const e of [...ents.values()]) {
      const age = nowMs - e.lastSeen;
      if (age > V.dropAfter) { drop(e); continue; }
      const b = e.buf;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > at) i--;
      const p = b[Math.max(0, i - 1)], q = b[i], span = q.t - p.t, k = span > 0 ? Math.min(1, Math.max(0, (at - p.t) / span)) : 1;
      e.x = p.x + (q.x - p.x) * k; e.z = p.z + (q.z - p.z) * k; e.y = ground(e.x, e.z);
      e.speed = span > 0 ? Math.hypot(q.x - p.x, q.z - p.z) / (span / 1000) : 0;
      const d = Math.hypot(e.x - cp.x, e.y - cp.y, e.z - cp.z), m = e.model;
      e.show = age <= V.staleAfter && d < far;
      m.root.visible = e.show;
      if (e.bar) e.bar.group.visible = false;
      if (!e.show) continue;
      e.yaw = lerpAngle(e.yaw, e.yawTo, Math.min(1, dt * 8));
      m.root.position.set(e.x, e.y, e.z);
      m.root.rotation.y = e.yaw;
      m.root.scale.setScalar(commander() ? V.commanderScale : 1);
      e.kick = Math.max(0, e.kick - dt * 4);
      e.hurt = Math.max(0, e.hurt - dt);
      m.animate({ dt, t, num: e.num, speed: e.speed, kick: e.kick, hurt: e.hurt / V.hurtFlash, rate: mixerRate(d * d) === 'full' ? 'full' : 'slow' });   // never frozen: a commander watches from far above
      if ((e.hp < 0.999 || sel.has(e.num)) && !game.targeting?.bars?.replaces3d()) {
        const br = bar(e), sc = Math.min(4, Math.max(1, d / 45)), w = V.barWidth - 0.05, hp = Math.max(0.03, e.hp);
        br.group.visible = true;
        br.group.position.set(e.x, e.y + m.top * m.root.scale.y + 0.35 * sc, e.z);
        br.group.quaternion.copy(game.camera.quaternion);
        br.group.scale.setScalar(sc);
        br.fill.scale.set(w * hp, 0.12, 1); br.fill.position.x = -w * (1 - hp) / 2;
        br.fill.material.color.set(hp > 0.5 ? '#5fe08a' : hp > 0.25 ? '#e8c84a' : '#e85a4a');
      }
    }
    let ri = 0;
    if (commander()) for (const num of sel) {
      const e = ents.get(num);
      if (!e?.show) continue;
      const r = (rings[ri] ??= root.add(new THREE.Mesh(G.ring, ringMat)).children.at(-1));
      ri++;
      r.visible = true; r.position.set(e.x, e.y + 0.15, e.z); r.scale.setScalar(e.def.radius + 0.9 + Math.sin(t * 4) * 0.06);
    }
    for (; ri < rings.length; ri++) rings[ri].visible = false;
    for (let i = marks.length - 1; i >= 0; i--) { const q = marks[i]; q.t += dt; q.m.scale.setScalar(1 + q.t * 4); q.m.material.opacity = Math.max(0, 0.9 - q.t * 1.2); if (q.t > 0.75) { root.remove(q.m); q.m.material.dispose(); marks.splice(i, 1); } }
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.life);
      if (s.mesh) { s.mesh.position.set(s.from[0] + (s.to[0] - s.from[0]) * k, s.from[1] + (s.to[1] - s.from[1]) * k + Math.sin(k * Math.PI) * V.shellArc, s.from[2] + (s.to[2] - s.from[2]) * k); s.mesh.rotation.z = k * Math.PI; }
      if (k >= 1) { if (s.mesh) root.remove(s.mesh); game.effects.explosion(s.to, 5, '#ffb050'); sfx.boom(s.to); shells.splice(i, 1); }
    }
    for (let i = dying.length - 1; i >= 0; i--) { const q = dying[i]; q.t += dt; if (q.clip) q.e.model.kit.update(dt); else q.e.model.root.rotation.z = q.t * 1.5; q.e.model.root.position.y -= dt * 2; if (q.t > V.deathTime) { root.remove(q.e.model.root); free(q.e.model); dying.splice(i, 1); } }
    const d = commander() ? game.commanderCtl.dragBox() : null;
    dragEl.hidden = !d;
    if (d) Object.assign(dragEl.style, { left: `${d.x0}px`, top: `${d.y0}px`, width: `${d.x1 - d.x0}px`, height: `${d.y1 - d.y0}px` });
    drawPanel();
  }

  return {
    id: 'warband',
    /** Living units for targeting, name plates and orders. */
    targets() {
      return [...ents.values()].filter((e) => e.show).map((e) => ({ id: `w${e.num}`, name: nameOf(e), kind: 'warband', sub: `${TEAMS[e.team].short} · war machine`, max: e.def.hp, x: e.x, y: e.y, z: e.z, radius: e.def.radius, height: e.def.height, hp: e.hp, team: e.team }));
    },
    onWelcome(d) { for (const e of [...ents.values()]) drop(e); rows(d?.w, true); rows(d?.e, false); setHp(d?.hp); },
    onSnap(d) { if (d) { rows(d.w, true); rows(d.e, false); } },
    messages: {
      wb(m) {
        const num = numOf(m.id), e = ents.get(num);
        if (m.k === 'add') { const u = make(num, game.team, m.kind, m.x, m.z, (m.hp ?? 100) / 100); if (commander()) { sfx.confirm(); hud?.toast(`${nameOf(u)} ready`, 'info', 2000); } }
        else if (m.k === 'del') { if (e) drop(e, true); }
        else if (m.k === 'hp' && e) { if (m.hp / 100 < e.hp) { e.hurt = V.hurtFlash; e.model.kit?.hit(); } e.hp = m.hp / 100; }
      },
      wbatk: shot,
    },
    frame,
    dispose() {
      offKit();
      for (const e of [...ents.values()]) drop(e);
      for (const q of dying) free(q.e.model);
      for (const q of marks) q.m.material.dispose();
      ringMat.dispose(); shellMat.dispose();
      game.scene.remove(root);
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = orig;
      panel.remove(); dragEl.remove();
      delete game.warbandUi;
    },
    get state() { return { ents: ents.size, mine: mine().map((e) => ({ num: e.num, kind: e.kind, state: e.state, x: e.x, z: e.z })), selected: [...sel], panel: !panel.hidden }; },
  };
}
