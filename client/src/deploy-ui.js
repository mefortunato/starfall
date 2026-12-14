// The DOM and canvas halves of the deploy screen's two helpers (maths and texts are in deploy-map.js and special-info.js):
//
//   DeployMap          the map on the "ready to deploy" screen. Shows the chosen (or hovered) spawn point with a marker and a
//                      label, pans and zooms to it, and draws the same marker on the minimap while you are dead. Clicking a
//                      spawn point on it picks that point. Cleared as soon as you have deployed.
//   renderSpecials     the detail panel of a weapon's special attacks (cost, cooldown, cast, range, pairing modifiers).
//
// hud.js owns an instance (hud.deployMap) and calls frame() each frame; the deploy screen builds its DOM with mount().

import './deploy-ui.css';
import { STRUCTURES, structureName, TEAMS } from '../../shared/game/data.js';
import { worldToMap, mapToWorld, markScale, rimDirection } from './minimap.js';
import { SIZES, COLORS } from './minimap-data.js';
import { DEPLOY_MAP, DEPLOY_COLORS as C, DEPLOY_SIZES as Z, DEPLOY_TEXT as T } from './deploy-map-data.js';
import { highlightedSpawn, spawnNames, meters, deployView, easeView, nearestSpawn, pulsePhase, labelBox } from './deploy-map.js';
import { SPECIAL_TEXT as ST } from './special-info-data.js';
import { metaLine } from './special-info.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

/**
 * Draws the spawn marker at map pixel (x, y) of a round map N pixels wide: a halo-ringed dot, a pulsing ring and a label box
 * with a leader. Off the rim (the minimap zoomed or turned away) it is a gold arrow pointing the way instead.
 * Returns { x, y, inside } (where it landed).
 */
export function drawSpawnMarker(ctx, { N, s, x, y, label, phase }) {
  const dir = rimDirection(x, y, N);
  ctx.save();
  ctx.lineJoin = 'round';
  if (dir) { // off the map: an arrow on the rim
    const r = Z.rim * s, px = N / 2 + dir[0] * (N / 2 - r * 1.8), py = N / 2 + dir[1] * (N / 2 - r * 1.8), a = Math.atan2(dir[1], dir[0]);
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
    ctx.lineTo(px + Math.cos(a + 2.4) * r, py + Math.sin(a + 2.4) * r);
    ctx.lineTo(px + Math.cos(a - 2.4) * r, py + Math.sin(a - 2.4) * r);
    ctx.closePath();
    ctx.fillStyle = C.marker;
    ctx.strokeStyle = C.halo;
    ctx.lineWidth = 1.5 * s;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return { x, y, inside: false };
  }
  const ring = Z.ring * s;
  // Pulse: a ring that grows from the marker and fades.
  ctx.globalAlpha = 1 - phase;
  ctx.strokeStyle = C.marker;
  ctx.lineWidth = Z.width * s;
  ctx.beginPath(); ctx.arc(x, y, ring + Z.pulseGrow * s * phase, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;
  // The ring and the centre dot, each with a dark halo so they read on any terrain.
  ctx.strokeStyle = C.halo;
  ctx.lineWidth = (Z.width + 2.5) * s;
  ctx.beginPath(); ctx.arc(x, y, ring, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = C.marker;
  ctx.lineWidth = Z.width * s;
  ctx.beginPath(); ctx.arc(x, y, ring, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = C.halo;
  ctx.beginPath(); ctx.arc(x, y, (Z.dot + 1.5) * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.marker;
  ctx.beginPath(); ctx.arc(x, y, Z.dot * s, 0, Math.PI * 2); ctx.fill();
  if (label) {
    let fs = Z.font * s;
    ctx.font = `bold ${fs}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(label).width, maxW = N * Z.maxLabel - Z.labelPadX * 2 * s;
    if (textW > maxW) { fs *= maxW / textW; ctx.font = `bold ${fs}px system-ui, sans-serif`; } // a long name shrinks to fit the map
    const w = ctx.measureText(label).width + Z.labelPadX * 2 * s, h = fs + Z.labelPadY * 2 * s;
    const box = labelBox(x, y, w, h, N, ring, Z.labelGap * s);
    // Leader from the ring to the box.
    ctx.strokeStyle = C.marker;
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(x, box.above ? y - ring : y + ring);
    ctx.lineTo(Math.max(box.x + 3 * s, Math.min(box.x + w - 3 * s, x)), box.above ? box.y + h : box.y);
    ctx.stroke();
    ctx.fillStyle = C.labelBg;
    ctx.strokeStyle = C.labelEdge;
    ctx.lineWidth = 1.2 * s;
    ctx.fillRect(box.x, box.y, w, h);
    ctx.strokeRect(box.x, box.y, w, h);
    ctx.fillStyle = C.label;
    ctx.textAlign = 'left';
    ctx.fillText(label, box.x + Z.labelPadX * s, box.y + h / 2 + 0.5 * s);
  }
  ctx.restore();
  return { x, y, inside: true };
}

export class DeployMap {
  /**
   * `opts.isActive` (default: I am dead) says when the map is up; `opts.minimap: false` keeps the marker off the in-world minimap.
   * The Redeploy sheet (systems/redeploy.js) builds its own instance with these and drives frame() itself.
   */
  constructor(hud, opts = {}) {
    this.hud = hud;
    this.isActive = opts.isActive || (() => this.g.mode === 'dead');
    this.markMinimap = opts.minimap !== false;
    this.points = [];        // [{ id, type, x, z }] my team's ready spawn points
    this.names = new Map();  // id -> display name
    this.chosen = null;      // the picked spawn id (hud.spawnAt)
    this.hover = null;       // the option being pointed at or focused
    this.onPick = null;
    this.canvas = null;
    this.caption = null;
    this.view = null;
    this.last = performance.now();
    this.frames = 0;
    this.scale = 1;
    this.seen = null;        // the id highlighted last frame (restarts the pulse)
    this.pulseAt = this.last;
    this.marks = { deploy: null, minimap: null };
  }

  get g() { return this.hud.g; }

  /** The deploy screen is up: I am dead and the sheet shows. */
  get active() { return this.isActive() && !!this.points.length; }

  /** The highlighted spawn point id (hover first, then the pick). */
  get id() { return highlightedSpawn(this.points, this.chosen, this.hover); }

  /** The picked spawn point (what Deploy uses), ignoring hover. */
  get chosenId() { return highlightedSpawn(this.points, this.chosen, null); }

  point(id = this.id) { return this.points.find((p) => p.id === id) || null; }

  /** Refresh the list from the match (the sheet calls this every update). */
  setPoints(structures, chosen, onPick) {
    const g = this.g;
    this.points = structures.map((s) => ({ id: s.data.id, type: s.data.type, x: s.data.x, z: s.data.z }));
    this.names = spawnNames(this.points, (type) => structureName(type, g.team));
    this.chosen = chosen;
    this.onPick = onPick;
    if (this.hover != null && !this.point(this.hover)) this.hover = null;
  }

  setHover(id) { this.hover = id; }

  /** Name of a spawn point as the list and the marker show it. */
  nameOf(id) { return this.names.get(id) || ''; }

  /** Metres from spawn point `p` to the enemy stronghold. */
  fromEnemy(p) { return meters(p, this.g.map.bases[1 - this.g.team]); }

  /** The map and its caption for the deploy screen (a fresh element each time the sheet rebuilds; the view eases across rebuilds). */
  mount() {
    const wrap = el('div', 'dm-wrap');
    const canvas = el('canvas', 'dm-canvas');
    canvas.width = canvas.height = DEPLOY_MAP.canvas;
    canvas.title = T.mapTitle;
    canvas.onclick = (e) => {
      const r = canvas.getBoundingClientRect(), v = this.view;
      if (!v || !r.width) return;
      const [x, z] = mapToWorld((e.clientX - r.left) / r.width * canvas.width, (e.clientY - r.top) / r.height * canvas.height, v, canvas.width);
      const p = nearestSpawn(this.points, x, z);
      if (p) this.onPick?.(p.id);
    };
    this.canvas = canvas;
    this.caption = el('div', 'dm-caption');
    this.captionId = null;
    wrap.append(canvas, this.caption);
    this.scale = 0;
    return wrap;
  }

  /** The sheet is gone: nothing is drawn or highlighted any more. */
  clear() {
    this.hover = null;
    this.canvas = null;
    this.caption = null;
    this.marks = { deploy: null, minimap: null };
    this.view = null;
    this.seen = null;
  }

  /** Per frame: ease the view, draw the deploy map, mark the minimap. */
  frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.active) { if (this.canvas || this.marks.minimap || this.marks.deploy) this.clear(); return; }
    const id = this.id;
    if (id !== this.seen) { this.seen = id; this.pulseAt = now; }
    this.updateCaption(id);
    this.drawDeployMap(now, dt, id);
    if (this.markMinimap) this.drawOnMinimap(now, id);
  }

  updateCaption(id) {
    if (!this.caption || this.captionId === id) return;
    this.captionId = id;
    const p = this.point(id);
    this.caption.textContent = p ? T.caption(this.nameOf(id), this.fromEnemy(p)) : '';
    this.caption.dataset.spawn = id ?? '';
  }

  /** The deploy map itself: terrain, structures, every spawn point, the marker on the highlighted one. */
  drawDeployMap(now, dt, id) {
    const g = this.g, c = this.canvas;
    if (!c || !c.isConnected) return;
    const hud = this.hud, ctx = c.getContext('2d'), N = c.width, R = g.map.radius;
    if (!hud.mapBg) hud.buildMapBg();
    const target = this.point(id) || g.map.bases[g.team];
    this.view = easeView(this.view, deployView({ target, radius: R, base: g.map.bases[g.team] }), dt);
    const v = this.view;
    if (!this.scale || ++this.frames % 40 === 0) this.scale = markScale(N, c.clientWidth || N);
    const s = this.scale;
    ctx.clearRect(0, 0, N, N);
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#070511';
    ctx.fillRect(0, 0, N, N);
    ctx.save();
    ctx.translate(N / 2, N / 2);
    ctx.scale(N / (2 * v.span), N / (2 * v.span));
    ctx.rotate(v.angle);
    ctx.translate(-v.cx, -v.cz);
    ctx.drawImage(hud.mapBg, -R, -R, R * 2, R * 2);
    ctx.restore();
    const k = N / (v.span * 2);
    ctx.lineWidth = Math.max(1, s * 0.9);
    ctx.strokeStyle = COLORS.allyEdge;
    for (const st of g.structures.values()) {
      const d = st.data, [x, y] = worldToMap(d.x, d.z, v, N);
      const r = d.type === 'stronghold' ? SIZES.strongholdHalf * s : Math.max(2 * s, STRUCTURES[d.type].radius * k * 1.4);
      ctx.fillStyle = TEAMS[d.team].color;
      ctx.globalAlpha = d.progress < 1 ? 0.5 : 1;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      if (d.type === 'stronghold' || d.progress >= 1) ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    // Every other spawn point: a hollow white square, so you can see what you could pick.
    ctx.strokeStyle = C.other;
    ctx.lineWidth = 1.5 * s;
    for (const p of this.points) {
      if (p.id === id) continue;
      const [x, y] = worldToMap(p.x, p.z, v, N), h = (p.type === 'stronghold' ? SIZES.strongholdHalf : Z.spawnHalf) * s + 2 * s;
      ctx.strokeRect(x - h, y - h, h * 2, h * 2);
    }
    const p = this.point(id);
    if (p) {
      const [x, y] = worldToMap(p.x, p.z, v, N);
      this.marks.deploy = drawSpawnMarker(ctx, { N, s, x, y, label: T.label(this.nameOf(id)), phase: pulsePhase((now - this.pulseAt) / 1000, Z.pulseSeconds) });
    } else this.marks.deploy = null;
    ctx.restore();
    ctx.strokeStyle = g.teamDef.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** The same marker over the in-world minimap (drawn after everything else the minimap shows). */
  drawOnMinimap(now = performance.now(), id = this.id) {
    const hud = this.hud, p = this.point(id);
    if (!p || !hud.minimap) { this.marks.minimap = null; return; }
    const ctx = hud.mctx, N = hud.minimap.width, s = hud.mmScale || 1;
    const [x, y] = hud.map(p.x, p.z, N);
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
    ctx.clip();
    this.marks.minimap = drawSpawnMarker(ctx, { N, s, x, y, label: T.label(this.nameOf(id)), phase: pulsePhase((now - this.pulseAt) / 1000, Z.pulseSeconds) });
    ctx.restore();
  }

  /** What the smoke test and the console read: the highlighted point and where its marker is on each map (canvas pixels). */
  state() {
    const id = this.id, p = this.point(id);
    return {
      active: this.active, id, name: id ? this.nameOf(id) : null, label: id ? T.label(this.nameOf(id)) : null,
      world: p ? { x: p.x, z: p.z } : null, hover: this.hover, chosen: this.chosen,
      deploy: this.marks.deploy, minimap: this.marks.minimap, view: this.view ? { cx: this.view.cx, cz: this.view.cz, span: this.view.span } : null,
      canvasSize: this.canvas ? [this.canvas.width, this.canvas.height] : null,
    };
  }
}

// ---------------------------------------------------------------- special attacks

/** Fills `box` with the explanation `d` (special-info.js weaponSpecials): each special's effect, numbers, cost, cooldown, cast, range, modifiers. */
export function renderSpecials(box, d) {
  box.replaceChildren();
  box.dataset.weapon = d.weaponId;
  box.append(el('h4', null, ST.heading(d.weapon)));
  if (d.none) box.append(el('p', 'spec-none', ST.none));
  let anyMod = d.modifiers.length > 0;
  for (const s of d.specials) {
    const row = el('div', 'spec');
    row.dataset.action = s.id;
    row.append(el('b', null, s.name), el('span', 'spec-desc', s.desc));
    const nums = [...s.numbers, ...s.facts];
    if (nums.length) row.append(el('div', 'spec-nums', nums.join(' · ')));
    row.append(el('div', 'spec-meta', metaLine(s)));
    for (const m of s.modifiers) { row.append(el('div', 'spec-mod', m)); anyMod = true; }
    box.append(row);
  }
  if (d.pairing && !d.none) {
    box.append(el('div', 'spec-pair', ST.pairing(d.pairing)));
    for (const m of d.modifiers) box.append(el('div', 'spec-mod', m));
    if (!anyMod) box.append(el('div', 'spec-mod none', ST.noModifier));
  }
}
