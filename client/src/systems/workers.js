// Client half of the workers system (shared/game/systems/workers.js, N.6b): draws the hired Haulers, lets the commander hire,
// select and order them, and puts them on the minimap. Receives welcome.sys.workers { on, cap, cost, n, at, w, e, hp }, snap.sys.workers
// { w: own rows, e: enemy rows the team sees } (rows [num, x, z, state]) and the `wk` messages (add, del, hp, team). Sends `hire` and `wcmd`.
//
// Commander input is reached through game.workersUi (the hooks in commander.js stay three lines): click(shift) selects a worker under
// the cursor, order() gives the right-click order (a seam: gather; one of my soldiers: follow; the ground: go and hold), key(code)
// handles B (hire), V (select all), G (auto-gather), T (return), H (hold), F (follow the soldier under the cursor).
// The hire button joins the commander's build bar (hud.commandBar is wrapped, not edited); the panel lists the workers.
// `targets()` publishes living workers (mine friendly, the enemy's hostile) to the targeting code, like pets.

import * as THREE from 'three';
import './workers.css';
import { placePanel } from '../hud-layout.js';
import { WORKERS, WORKER_SYSTEM as S, WORKER_TEXT as T, WS, DEFAULT_KIND } from '../../../shared/game/workers-data.js';
import { TEAMS, STRUCTURES } from '../../../shared/game/data.js';
import { sfx } from '../sfx.js';

const VIEW = {
  interpDelay: 110,        // ms drawn in the past
  staleAfter: 700,         // ms without a row: hidden (an enemy that left sight)
  dropAfter: 5000,         // ms without a row: forgotten
  farRange: 200, farRangeCommander: 420,
  pickPx: 34,              // px from the cursor within which a worker (or a soldier to follow) is picked
  seamPick: 9,             // m from a seam's centre a right-click still counts as that seam
  hurtFlash: 0.18, deathTime: 0.7, barWidth: 1.1,
  minimap: { own: 3.2, enemy: 2.6 },
};
const KEYS = { hire: 'KeyB', all: 'KeyV', auto: 'KeyG', ret: 'KeyT', hold: 'KeyH', follow: 'KeyF' };
const lerpAngle = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const numOf = (id) => (typeof id === 'number' ? id : parseInt(String(id).replace(/\D/g, ''), 10));
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

// ---------------------------------------------------------------- the model (procedural, shared geometry)

const G = {};
function geos() {
  if (G.box) return G;
  G.box = new THREE.BoxGeometry(1, 1, 1);
  G.gem = new THREE.OctahedronGeometry(0.5, 0);
  G.plane = new THREE.PlaneGeometry(1, 1);
  G.ring = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
  return G;
}
const M = {};
function mats() {
  if (M.suit) return M;
  M.suit = new THREE.MeshStandardMaterial({ color: '#6c7683', roughness: 0.7, metalness: 0.2, flatShading: true });
  M.dark = new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.8, flatShading: true });
  M.visor = new THREE.MeshBasicMaterial({ color: '#9fefff' });
  M.ore = new THREE.MeshBasicMaterial({ color: '#7fe9ff' });
  M.barBack = new THREE.MeshBasicMaterial({ color: '#10141a', transparent: true, opacity: 0.7, depthTest: false, depthWrite: false });
  M.barFill = new THREE.MeshBasicMaterial({ color: '#5fe08a', depthTest: false, depthWrite: false });
  M.ring = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  M.flash = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  return M;
}
function part(geo, mat, sx, sy, sz, x, y, z, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A stocky hauler in a team-coloured harness with a cargo pack. Faces -Z; the origin is at the feet. */
function buildHauler(accent) {
  const g = geos(), m = mats();
  const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5, emissive: accent, emissiveIntensity: 0.3, flatShading: true });
  const suit = m.suit.clone();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  part(g.box, suit, 0.62, 0.72, 0.38, 0, 1.0, 0, body);                  // torso
  part(g.box, acc, 0.66, 0.16, 0.42, 0, 1.2, 0, body);                   // harness band
  part(g.box, m.dark, 0.5, 0.2, 0.34, 0, 0.62, 0, body);                 // hips
  const head = new THREE.Group();
  head.position.set(0, 1.55, -0.02);
  body.add(head);
  part(g.box, suit, 0.4, 0.36, 0.38, 0, 0, 0, head);
  part(g.box, m.visor, 0.3, 0.1, 0.05, 0, 0.03, -0.2, head);
  part(g.box, acc, 0.44, 0.1, 0.42, 0, 0.2, 0, head);                    // cap
  const pack = new THREE.Group();
  pack.position.set(0, 1.08, 0.36);
  body.add(pack);
  part(g.box, acc, 0.58, 0.62, 0.34, 0, 0, 0, pack);
  const ore = part(g.gem, m.ore, 0.34, 0.5, 0.34, 0, 0.42, 0, pack);     // shown while it carries a load
  ore.visible = false;
  const arms = [], legs = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.42, 1.28, 0);
    part(g.box, suit, 0.16, 0.6, 0.18, 0, -0.28, 0, arm);
    body.add(arm);
    arms.push(arm);
    const leg = new THREE.Group();
    leg.position.set(sx * 0.17, 0.6, 0);
    part(g.box, m.dark, 0.2, 0.62, 0.22, 0, -0.3, 0, leg);
    root.add(leg);
    legs.push(leg);
  }
  return { root, body, head, arms, legs, ore, hit: [suit], owned: [acc, suit], top: 1.9 };
}

// ---------------------------------------------------------------- the system

export default function workers(game) {
  const scene = game.scene;
  const root = new THREE.Group();
  root.name = 'workers';
  scene.add(root);
  const g = geos(), mt = mats();
  const ents = new Map();           // num -> { num, team, mine, model, group, buf, state, hp, ... }
  const dying = [];                 // { group, model, t, tip }
  const sel = new Set();            // selected own worker numbers (commander)
  const rings = [];                 // pooled selection rings
  const marks = [];                 // order flashes { mesh, t }
  let on = false, cap = S.cap, price = WORKERS[DEFAULT_KIND].cost, n = 0, readyAt = 0;

  const hud = game.hud, hudRoot = document.getElementById('hud') || document.body;
  const ground = (x, z) => game.terrain?.heightAt(x, z) ?? 0;
  const send = (msg) => game.net?.send(msg);
  const mine = () => [...ents.values()].filter((e) => e.mine).sort((a, b) => a.num - b.num);
  const commander = () => game.mode === 'commander';
  const accentOf = (team) => TEAMS[team]?.color ?? '#ffcf5a';

  // ---------------------------------------------------------------- entities

  function make(num, team, x, z, hp = 1) {
    let e = ents.get(num);
    if (e) return e;
    const model = buildHauler(accentOf(team));
    root.add(model.root);
    const now = performance.now(), y = ground(x, z);
    e = {
      num, team, mine: team === game.team, def: WORKERS[DEFAULT_KIND], model, group: model.root, hp, state: 0, phase: num * 1.9, speed: 0, mv: 0, hurt: 0,
      lastSeen: now, buf: [{ t: now, x, y, z, state: 0 }], x, y, z, yaw: 0, show: true, bar: null, flash: 0,
    };
    ents.set(num, e);
    model.root.position.set(x, y, z);
    return e;
  }
  function disposeModel(model) { for (const m of model.owned) m.dispose(); }
  function drop(e) {
    root.remove(e.group);
    if (e.bar) root.remove(e.bar.group);
    disposeModel(e.model);
    ents.delete(e.num);
    sel.delete(e.num);
  }
  function die(e, killed) {
    const grp = e.group;
    root.remove(e.group);
    if (e.bar) root.remove(e.bar.group);
    ents.delete(e.num);
    sel.delete(e.num);
    if (!killed) { disposeModel(e.model); return; }
    root.add(grp);
    dying.push({ group: grp, model: e.model, t: 0, tip: e.num % 2 ? 1 : -1 });
  }
  function bar(e) {
    if (e.bar) return e.bar;
    const grp = new THREE.Group();
    const back = new THREE.Mesh(g.plane, mt.barBack), fill = new THREE.Mesh(g.plane, mt.barFill.clone());
    back.scale.set(VIEW.barWidth, 0.14, 1);
    fill.position.z = 0.01;
    back.renderOrder = 20; fill.renderOrder = 21;
    grp.add(back, fill);
    root.add(grp);
    return (e.bar = { group: grp, fill });
  }

  /** Rows [num, x, z, state] from the welcome and every snapshot. */
  function rows(list, own) {
    const now = performance.now();
    for (const [num, x, z, state] of list) {
      const e = ents.get(num) ?? make(num, own ? game.team : 1 - game.team, x, z, 1);
      e.mine = own;
      e.lastSeen = now;
      e.state = state;
      e.buf.push({ t: now, x, y: ground(x, z), z, state });
      if (e.buf.length > 12) e.buf.shift();
    }
  }

  function sample(e, renderT) {
    const b = e.buf;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > renderT) i--;
    const a = b[Math.max(0, i - 1)], c = b[i];
    const span = c.t - a.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
    return { a, c, k, span };
  }

  function animate(e, dt, t) {
    const m = e.model;
    const moving = Math.min(1, e.speed / (e.def.speed * 0.7));
    e.mv += (moving - e.mv) * Math.min(1, dt * 10);
    e.phase += dt * (3 + e.speed * 0.9);
    if (e.hurt > 0) e.hurt = Math.max(0, e.hurt - dt);
    const flash = e.hurt > 0 ? e.hurt / VIEW.hurtFlash : 0;
    for (const hm of m.hit) hm.emissive?.setRGB(flash * 0.9, flash * 0.15, flash * 0.1);
    const sw = Math.sin(e.phase) * 0.7 * e.mv;
    m.legs[0].rotation.x = sw; m.legs[1].rotation.x = -sw;
    const digging = e.state === WS.GATHER || e.state === WS.BUILD || e.state === WS.REPAIR; // N.6c: building and repairing swing the arms like digging
    const dig = digging ? Math.sin(t * (e.state === WS.GATHER ? 5 : 8) + e.num) * 0.5 : 0;
    m.arms[0].rotation.x = -sw * 0.8 + (digging ? -1.1 + dig : 0);
    m.arms[1].rotation.x = sw * 0.8 + (digging ? -1.1 - dig : 0);
    m.body.rotation.x = (digging ? 0.35 : 0) + (e.state === WS.FLEE ? 0.15 : 0);
    m.body.position.y = Math.abs(Math.sin(e.phase)) * 0.05 * e.mv;
    m.ore.visible = e.state === WS.DELIVER || e.state === WS.FLEE;
    m.ore.rotation.y = t * 1.5;
  }

  // ---------------------------------------------------------------- selection, rings and marks

  const ringFor = (i) => {
    if (!rings[i]) { const r = new THREE.Mesh(g.ring, mt.ring); r.renderOrder = 15; root.add(r); rings[i] = r; }
    return rings[i];
  };
  function flashAt(x, z, color) {
    const m = new THREE.Mesh(g.ring, mt.flash.clone());
    m.material.color.set(color);
    m.position.set(x, ground(x, z) + 0.3, z);
    root.add(m);
    marks.push({ mesh: m, t: 0 });
  }

  /** The own worker nearest the cursor (within VIEW.pickPx), or null. */
  function pickWorker() {
    const cmd = game.commanderCtl;
    if (!cmd?.mouseIn || !cmd.screen) return null;
    let best = null, bd = VIEW.pickPx;
    for (const e of mine()) {
      if (e.show === false) continue;
      const p = game.project(e.x, e.y + 0.9, e.z);
      if (!p) continue;
      const d = Math.hypot(p.x - cmd.screen[0], p.y - cmd.screen[1]);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  /** One of my soldiers under the cursor (to follow), or null. */
  function pickSoldier() {
    const cmd = game.commanderCtl;
    if (!cmd?.mouseIn || !cmd.screen) return null;
    let best = null, bd = VIEW.pickPx + 6;
    for (const r of game.roster?.values?.() ?? []) {
      if (r.team !== game.team || r.role !== 'soldier') continue;
      const at = game.posOf(`p${r.id}`), p = at && game.project(at[0], at[1], at[2]);
      if (!p) continue;
      const d = Math.hypot(p.x - cmd.screen[0], p.y - cmd.screen[1]);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  function seamAt(x, z) {
    const gs = game.systems.find((s) => s.id === 'gathering');
    let best = null, bd = VIEW.seamPick;
    for (const s of [...(gs?.seams?.() ?? []), ...(game.starfallUi?.rocks() ?? [])]) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d <= bd) { bd = d; best = s; }
    }
    return best;
  }

  function wcmd(k, extra = {}) {
    const ids = [...sel];
    send({ t: 'wcmd', k, ...(ids.length ? { ids } : {}), ...extra });
    sfx.ui();
  }
  function hire() {
    if (!on) { hud?.toast(T.off, 'err'); return; }
    send({ t: 'hire', kind: DEFAULT_KIND });
  }

  /** Commander left click: select (shift adds) the worker under the cursor. True when it was a worker (the click is used). */
  function click(shift) {
    const e = pickWorker();
    if (e) {
      if (shift) { if (!sel.delete(e.num)) sel.add(e.num); } else { sel.clear(); sel.add(e.num); }
      sfx.ui();
      return true;
    }
    if (sel.size && !shift) sel.clear();
    return false;
  }

  /** Commander right click with workers selected: gather / follow / go. True when it was used. */
  function order() {
    if (!sel.size || !commander()) return false;
    const cmd = game.commanderCtl, at = cmd.ground;
    const q = pickSoldier();
    if (q) { wcmd('follow', { pid: q.id }); flashAt(game.bodies.get(q.id)?.pos.x ?? at?.x ?? 0, game.bodies.get(q.id)?.pos.z ?? at?.z ?? 0, '#9fffb0'); return true; }
    if (!at) return false;
    const st = cmd.pick?.(); // N.6c: an own unfinished or damaged structure: build or repair it
    if (st && st.data.team === game.team && (st.data.progress < 1 || st.data.hp < (game.maxHpOf?.(st.data) ?? STRUCTURES[st.data.type]?.hp) - 1)) {
      wcmd('build', { sid: st.data.id }); flashAt(st.data.x, st.data.z, '#ffcf5a'); return true;
    }
    const s = seamAt(at.x, at.z);
    if (s) { wcmd('gather', { seam: s.id }); flashAt(s.x, s.z, '#7fe9ff'); return true; }
    wcmd('goto', { x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 });
    flashAt(at.x, at.z, '#ffffff');
    return true;
  }

  /** Commander keys. True when the key was a worker command. */
  function key(code) {
    if (!commander()) return false;
    switch (code) {
      case KEYS.hire: hire(); return true;
      case KEYS.all: sel.clear(); for (const e of mine()) sel.add(e.num); return true;
      case KEYS.auto: wcmd('auto'); return true;
      case KEYS.ret: wcmd('return'); return true;
      case KEYS.hold: wcmd('hold'); return true;
      case KEYS.follow: {
        const q = pickSoldier();
        if (!q) { hud?.toast(T.noSoldier, 'info', 2000); return true; }
        wcmd('follow', { pid: q.id });
        return true;
      }
      case 'Escape': { const had = sel.size > 0; sel.clear(); return had; } // nothing selected: the commander's own Esc, then the game menu
      default: return false;
    }
  }

  /** Drag box: selects the own workers inside the screen rectangle. False when there is none. */
  function box(r, shift) {
    const hit = mine().filter((e) => { const p = e.show !== false && game.project(e.x, e.y + 0.9, e.z); return p && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1; });
    if (!hit.length) return false;
    if (!shift) sel.clear();
    for (const e of hit) sel.add(e.num);
    return true;
  }

  game.workersUi = { box, info: () => ({ on, n, cap, price }), selected: () => sel.size, near: () => pickWorker(), click, order, key, build: (sid) => wcmd('build', { sid }), select: (nums) => { sel.clear(); for (const k of nums) if (ents.get(k)?.mine) sel.add(k); }, hire };

  // ---------------------------------------------------------------- the hire button (in the commander's build bar) and the panel

  const hireBtn = h('button', 'bb wk-hire');
  const hireKbd = h('kbd', null, 'B'), hireName = h('b', null, `Hire ${WORKERS[DEFAULT_KIND].name}`), hireCost = h('span');
  hireBtn.append(hireKbd, hireName, hireCost);
  hireBtn.onclick = () => hire();
  const panel = h('div', 'wk-panel');
  panel.hidden = true;
  placePanel(panel, 'workers');
  let panelKey = '';

  const origBar = hud?.commandBar;
  let patchedBar = null;
  if (origBar) {
    patchedBar = function patchedCommandBar() {
      origBar.call(this);
      const box = document.getElementById('cmd-build');
      if (box && on && !hireBtn.isConnected) box.append(hireBtn);
    };
    hud.commandBar = patchedBar;
  }

  function updateButton() {
    if (!on) { hireBtn.remove(); return; }
    const full = n >= cap, poor = game.flux < price;
    hireCost.textContent = full ? `${n}/${cap} employed` : `◆ ${price} · ${n}/${cap}`;
    hireBtn.classList.toggle('locked', full);
    hireBtn.classList.toggle('poor', !full && poor);
    hireBtn.title = `${WORKERS[DEFAULT_KIND].blurb}\nHealth ${WORKERS[DEFAULT_KIND].hp} · no upkeep · up to ${cap}\nKey: B`;
    if (!hireBtn.isConnected) document.getElementById('cmd-build')?.append(hireBtn);
  }

  function updatePanel() {
    const show = on && commander() && game.mode !== 'over';
    const list = mine();
    const k = show ? `${list.map((e) => `${e.num}:${e.state}:${Math.round(e.hp * 20)}:${sel.has(e.num) ? 1 : 0}`).join(',')}|${n}/${cap}` : '';
    if (show === panel.hidden) panel.hidden = !show;
    if (!show || k === panelKey) return;
    panelKey = k;
    panel.replaceChildren();
    panel.append(h('div', 'wk-title', `${WORKERS[DEFAULT_KIND].name}s ${list.length}/${cap}`));
    if (!list.length) panel.append(h('div', 'wk-empty', 'None hired. Press B or use Hire in the build bar.'));
    for (const e of list) {
      const row = h('button', `wk-row${sel.has(e.num) ? ' on' : ''}`);
      row.append(h('span', 'wk-name', `${e.def.name} ${e.num}`), h('span', 'wk-state', T.states[e.state] ?? ''), h('span', 'wk-hp', `${Math.max(1, Math.round(e.hp * 100))}%`));
      row.onclick = (ev) => { if (ev.shiftKey) { if (!sel.delete(e.num)) sel.add(e.num); } else { sel.clear(); sel.add(e.num); } sfx.ui(); panelKey = ''; };
      panel.append(row);
    }
    if (list.length) {
      const btns = h('div', 'wk-btns');
      const add = (label, kc, fn, tip) => { const b = h('button', 'small', `${label} (${kc})`); b.title = tip; b.onclick = fn; btns.append(b); };
      add('All', 'V', () => { for (const e of mine()) sel.add(e.num); panelKey = ''; }, 'Select every worker');
      add('Auto', 'G', () => wcmd('auto'), 'Gather by themselves again');
      add('Return', 'T', () => wcmd('return'), 'Walk home, deliver, hold');
      add('Hold', 'H', () => wcmd('hold'), 'Stand still');
      panel.append(btns, h('div', 'wk-hint', sel.size ? `${sel.size} selected: right-click a seam to gather, an unfinished or damaged structure to build or repair it, one of your soldiers to follow, the ground to move` : 'Click a worker (shift adds). With none selected the buttons act on all'));
    }
  }

  // ---------------------------------------------------------------- minimap (wraps hud.drawMinimap, like gathering)

  const origDraw = hud?.drawMinimap;
  let patchedDraw = null;
  if (origDraw && hud.mctx) {
    patchedDraw = function patchedMinimap() {
      origDraw.call(this);
      try { drawMinimap(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patchedDraw;
  }
  function drawMinimap(hh) {
    if (!on || !ents.size) return;
    const ctx = hh.mctx, N = hh.minimap.width;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    const now = performance.now();
    for (const e of ents.values()) {
      if (now - e.lastSeen > VIEW.staleAfter) continue;
      const [x, y] = hh.map(e.x, e.z, N);
      const r = e.mine ? VIEW.minimap.own : VIEW.minimap.enemy;
      ctx.fillStyle = accentOf(e.team);
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.lineWidth = sel.has(e.num) ? 2 : 1;
      ctx.strokeStyle = sel.has(e.num) ? '#ffffff' : '#0a1418';
      ctx.strokeRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- frame

  function frame(dt) {
    const nowMs = performance.now(), renderT = nowMs - VIEW.interpDelay, t = nowMs / 1000;
    const cp = game.camera.position;
    const far = commander() ? VIEW.farRangeCommander : VIEW.farRange;
    for (const e of [...ents.values()]) {
      const age = nowMs - e.lastSeen;
      if (age > VIEW.dropAfter) { drop(e); continue; }
      const dx = e.x - cp.x, dz = e.z - cp.z, dy = e.y - cp.y, d2 = dx * dx + dy * dy + dz * dz;
      e.show = age <= VIEW.staleAfter && d2 < far * far;
      e.group.visible = e.show;
      if (!e.show) { if (e.bar) e.bar.group.visible = false; continue; }
      const s = sample(e, renderT);
      const x = s.a.x + (s.c.x - s.a.x) * s.k, y = s.a.y + (s.c.y - s.a.y) * s.k, z = s.a.z + (s.c.z - s.a.z) * s.k;
      e.speed = s.span > 0 ? Math.hypot(s.c.x - s.a.x, s.c.z - s.a.z) / (s.span / 1000) : 0;
      if (e.speed > 0.8) e.yaw = lerpAngle(e.yaw, Math.atan2(-(s.c.x - s.a.x), -(s.c.z - s.a.z)), Math.min(1, dt * 10));
      e.x = x; e.y = y; e.z = z;
      e.group.position.set(x, y, z);
      e.group.rotation.y = e.yaw;
      animate(e, dt, t);
      if (e.hp < 0.999 && e.hp > 0 && !game.targeting?.bars?.replaces3d()) {
        const b = bar(e);
        b.group.visible = true;
        const sc = Math.min(4, Math.max(1, Math.sqrt(d2) / 30));
        b.group.position.set(x, y + e.model.top + 0.3 * sc, z);
        b.group.quaternion.copy(game.camera.quaternion);
        b.group.scale.setScalar(sc);
        const w = VIEW.barWidth - 0.04, hp = Math.max(0.03, e.hp);
        b.fill.scale.set(w * hp, 0.09, 1);
        b.fill.position.x = -w * (1 - hp) / 2;
        b.fill.material.color.setHex(hp > 0.5 ? 0x5fe08a : hp > 0.25 ? 0xe8c84a : 0xe85a4a);
      } else if (e.bar) e.bar.group.visible = false;
    }
    for (let i = dying.length - 1; i >= 0; i--) {
      const c = dying[i];
      c.t += dt;
      const k = Math.min(1, c.t / VIEW.deathTime);
      c.group.rotation.z = c.tip * k * 1.3;
      c.group.scale.setScalar(1 - Math.max(0, k - 0.6) * 2.4);
      if (k >= 1) { root.remove(c.group); disposeModel(c.model); dying.splice(i, 1); }
    }
    // Selection rings (commander) and order flashes.
    let ri = 0;
    if (commander()) {
      for (const num of sel) {
        const e = ents.get(num);
        if (!e || e.show === false) continue;
        const r = ringFor(ri++);
        r.visible = true;
        r.position.set(e.x, e.y + 0.12, e.z);
        r.scale.setScalar(1.15 + Math.sin(t * 4) * 0.06);
      }
    }
    for (; ri < rings.length; ri++) rings[ri].visible = false;
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i];
      m.t += dt;
      const k = m.t / 0.8;
      m.mesh.scale.setScalar(1 + k * 3);
      m.mesh.material.opacity = 0.8 * (1 - k);
      if (k >= 1) { root.remove(m.mesh); m.mesh.material.dispose(); marks.splice(i, 1); }
    }
    for (const num of [...sel]) if (!ents.get(num)?.mine) sel.delete(num);
    updateButton();
    updatePanel();
  }

  return {
    id: 'workers',

    /** Living workers for targeting: [{ id ('h<n>'), name, kind, x, y, z, radius, height, hp (0..1), max, team, sub }]. */
    targets() {
      const out = [];
      for (const e of ents.values()) {
        if (e.show === false) continue;
        out.push({ id: `h${e.num}`, name: e.def.name, kind: 'worker', sub: `${TEAMS[e.team].short} · hired hand`, max: e.def.hp, x: e.x, y: e.y, z: e.z, radius: e.def.radius, height: e.def.height, hp: e.hp, team: e.team });
      }
      return out;
    },

    onWelcome(d) {
      on = !!d?.on;
      if (!on) return;
      cap = d.cap ?? cap; price = d.cost ?? price; n = d.n ?? 0; readyAt = d.at ?? 0;
      rows(d.w ?? [], true);
      rows(d.e ?? [], false);
      for (const [num, hp] of d.hp ?? []) { const e = ents.get(num); if (e) e.hp = hp / 100; }
    },

    onSnap(d) {
      if (!on) return;
      if (!d) return;
      rows(d.w ?? [], true);
      rows(d.e ?? [], false);
    },

    messages: {
      wk(msg) {
        if (msg.k === 'add') {
          make(numOf(msg.id), game.team, msg.x, msg.z, (msg.hp ?? 100) / 100).mine = true;
          if (commander()) { sfx.ui(); hud?.toast(T.hired(WORKERS[DEFAULT_KIND].name), 'info', 2000); }
        } else if (msg.k === 'del') {
          const e = ents.get(numOf(msg.id));
          if (e) die(e, msg.why === 'killed');
        } else if (msg.k === 'hp') {
          const e = ents.get(numOf(msg.id));
          if (e) { if (msg.hp / 100 < e.hp) e.hurt = VIEW.hurtFlash; e.hp = msg.hp / 100; }
        } else if (msg.k === 'team') {
          n = msg.n; cap = msg.cap ?? cap; price = msg.cost ?? price; readyAt = msg.at ?? readyAt;
        }
      },
    },

    frame,

    dispose() {
      for (const e of [...ents.values()]) drop(e);
      for (const c of dying) { root.remove(c.group); disposeModel(c.model); }
      for (const m of marks) m.mesh.material.dispose();
      dying.length = 0; marks.length = 0;
      scene.remove(root);
      if (hud && patchedBar && hud.commandBar === patchedBar) hud.commandBar = origBar;
      if (hud && patchedDraw && hud.drawMinimap === patchedDraw) hud.drawMinimap = origDraw;
      hireBtn.remove(); panel.remove();
      delete game.workersUi;
      void readyAt;
    },

    /** For tests and the console. */
    get state() { return { on, n, cap, price, ents: ents.size, mine: mine().length, selected: [...sel], panel: !panel.hidden, button: hireBtn.isConnected, states: mine().map((e) => e.state) }; },
    ui: () => game.workersUi,
    debug: { ents, sel },
  };
}
