// Health bars above characters. Two layers, one pooled DOM layer (no per-character elements are created after warm-up):
//   * a thin bar over every character the client can see (soldiers of both teams and bots, my pets, hired hands, enemy
//     pets and workers, Vey), always on, fading out past a distance the player picks; my own soldier only in third person;
//   * a bigger framed plate with the name and the numbers over the two targeted characters (the aim and the fighting
//     target, DESIGN §16.8), in the minimap's target colours, a chevron on top, never faded. It replaces the old name plates.
//     A badge on its top right says whether the equipped weapon reaches the target (in range, out of range, no sight).
// Only what the snapshots already carry is used: `ps` rows hold every visible soldier's hp (the fog of war filters the
// rows server-side, so a hidden enemy has no body here and gets no bar), and the systems' targets() give the creatures'.
// The rules (fade, scale, tint, state) are in hpbars-logic.js, the numbers in hpbars-data.js.

import * as THREE from 'three';
import { getRace } from '../../shared/races.js';
import { HPBARS } from './hpbars-data.js';
import {
  targetState, relationOf, distanceScale, hpStage, barColor, hpFraction, barAlpha, onScreen, loadPrefs, savePrefs,
} from './hpbars-logic.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export class HpBars {
  /** parent: the element the layer goes into (the targeting root); game: the running Game; targeting: for the player hp maxima. */
  constructor(game, parent, targeting) {
    this.g = game;
    this.t = targeting;
    this.prefs = loadPrefs(storage());
    this.layer = h('div', 'hb-layer');
    parent.append(this.layer);
    this.pool = [];                  // plain bars
    this.cand = [];                  // reused candidate records (screen position, fade, colour) of this frame
    this.candN = 0;
    this.plates = { aim: this.makePlate('aim'), fight: this.makePlate('fight') };
    this.v = new THREE.Vector3();
    this.pidNum = (id) => (typeof id === 'string' && id.charCodeAt(0) === 112 ? +id.slice(1) : NaN); // 'p12' → 12
  }

  get on() { return this.prefs.on; }
  get range() { return this.prefs.range; }

  /** True while these bars stand in for the creatures' own 3D bars (pets.js, workers.js, aliens.js hide theirs then). */
  replaces3d() { return this.prefs.on && (this.g.mode === 'soldier' || !!this.g.spectating); }

  setOptions({ on = this.prefs.on, range = this.prefs.range } = {}) {
    this.prefs = { on: !!on, range };
    savePrefs(storage(), this.prefs);
    if (!this.prefs.on) this.hidePlain(0);
  }

  dispose() { this.layer.remove(); }

  // ---------------------------------------------------------------- the pooled elements

  slot(i) {
    if (this.pool[i]) return this.pool[i];
    const el = h('div', 'hb'), name = h('b'), track = h('div', 'hb-track'), fill = h('i');
    track.append(fill);
    el.append(name, track);
    this.layer.insertBefore(el, this.plates.aim.el);
    return (this.pool[i] = { el, name, track, fill, x: NaN, y: NaN, s: NaN, a: NaN, w: NaN, key: '', label: '', shown: false });
  }

  makePlate(kind) {
    const el = h('div', `hb-plate ${kind}`), chev = h('div', 'hb-chev', '▼');
    const head = h('div', 'hb-phead'), tag = h('em'), name = h('b');
    head.append(tag, name);
    const bar = h('div', 'hb-pbar'), fill = h('i'), nums = h('span');
    bar.append(fill, nums);
    const rng = h('div', 'hb-range');
    rng.hidden = true;
    el.append(chev, rng, head, bar);
    el.hidden = true;
    this.layer.append(el);
    return { el, tag, name, fill, nums, rng, x: NaN, y: NaN, w: NaN, text: '', key: '', range: null };
  }

  hidePlain(from) {
    for (let i = from; i < this.pool.length; i++) { const s = this.pool[i]; if (s.shown) { s.el.hidden = true; s.shown = false; } }
  }

  // ---------------------------------------------------------------- per frame

  /**
   * Called every frame after the camera is placed. d / fd: describe() records of the aim and the fighting target (or null),
   * at / fat: their chest positions; aimId / fightId their ids. ranges: { aim, fight } weapon-range states of the two
   * (hpbars-logic rangeState: 'in' | 'far' | 'los' | null).
   */
  update(soldier, aimId, d, at, fightId, fd, fat, ranges = null) {
    const g = this.g, cam = g.camera;
    if (!soldier && !g.spectateCtl?.live) { this.hidePlain(0); this.hidePlate(this.plates.aim); this.hidePlate(this.plates.fight); return; }
    cam.updateMatrixWorld();
    const aim = aimId, fight = fightId;
    if (this.prefs.on) this.collect(cam, aim, fight); else this.candN = 0;
    this.drawPlain();
    // The plates: the fighting target's (also when it is the aim) and, when different, the aim's.
    this.drawPlate(this.plates.fight, fight ? fd : null, fight ? fat : null, 'fight', cam, ranges?.fight ?? null);
    const aimSep = aim && aim !== fight;
    this.drawPlate(this.plates.aim, aimSep ? d : null, aimSep ? at : null, 'aim', cam, ranges?.aim ?? null);
  }

  /** Project a point above a character: fills this.px / this.py (CSS px) and returns the distance, or -1 when off-screen. */
  project(cam, x, y, z, range) {
    const dx = x - cam.position.x, dy = y - cam.position.y, dz = z - cam.position.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist >= range) return -1;
    const v = this.v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    const front = v.z < -cam.near;
    if (!front) return -1;
    v.applyMatrix4(cam.projectionMatrix);
    if (!onScreen(v.x, v.y, true)) return -1;
    this.px = (v.x + 1) / 2 * innerWidth;
    this.py = (1 - v.y) / 2 * innerHeight;
    return dist;
  }

  add(cam, x, y, z, rel, frac, name, hostileName, range) {
    const dist = this.project(cam, x, y, z, range);
    if (dist < 0) return;
    const alpha = barAlpha(dist, range, frac);
    if (alpha < 0.03) return;
    const c = this.cand[this.candN] || (this.cand[this.candN] = {});
    this.candN++;
    c.dist = dist; c.x = this.px; c.y = this.py; c.s = distanceScale(dist); c.a = alpha; c.rel = rel; c.frac = frac;
    c.name = hostileName && dist <= HPBARS.nameRange ? name : '';
  }

  collect(cam, aim, fight) {
    const g = this.g, range = this.prefs.range, gap = HPBARS.headGap, myTeam = g.team;
    this.candN = 0;
    for (let i = 0; i < this.cand.length; i++) this.cand[i].dist = Infinity;
    const aimN = this.pidNum(aim), fightN = this.pidNum(fight);
    for (const [pid, b] of g.bodies) {
      if (pid === g.myId || pid === aimN || pid === fightN || !b.alive || b.hidden) continue;
      const r = g.roster.get(pid);
      if (!r || r.role === 'commander' || (b.faint && r.team !== myTeam)) continue;
      if (g.spectateCtl?.follows(pid)) continue; // the card shows their health
      const race = getRace(r.race), rel = g.spectating ? `team${r.team}` : relationOf({ team: r.team, myTeam });
      const hp = b.hp, max = this.t.playerMax(pid, race, hp);
      this.add(cam, b.pos.x, b.pos.y + race.height + gap, b.pos.z, rel, hpFraction(hp, max), r.name, !g.spectating && rel !== 'friend', range); // (a spectator reads every name on the bodies)
    }
    // My own soldier, only when the camera can see it (the orbit / third-person view).
    const me = `p${g.myId}`;
    if (g.soldier.thirdPerson && g.soldier.alive && aim !== me && fight !== me) {
      const p = g.soldier.pos;
      this.add(cam, p.x, p.y + g.race.height + gap, p.z, 'me', hpFraction(g.hp, this.t.myMax()), '', false, range);
    }
    for (const sys of g.systems || []) {
      if (!sys.targets) continue;
      for (const t of sys.targets()) {
        if (t.id === aim || t.id === fight || t.hp === undefined || t.hp <= 0) continue;
        const rel = g.spectating && t.team != null ? `team${t.team}` : relationOf({ team: t.team ?? null, myTeam });
        this.add(cam, t.x, t.y + t.height + gap, t.z, rel, Math.min(1, t.hp), t.name || '', rel !== 'friend', range);
      }
    }
  }

  drawPlain() {
    const list = this.cand, n = Math.min(this.candN, HPBARS.maxBars);
    if (this.candN > n) list.sort((a, b) => a.dist - b.dist); // stale records carry dist Infinity and sort last
    for (let i = 0; i < n; i++) {
      const c = list[i], s = this.slot(i);
      if (!s.shown) { s.el.hidden = false; s.shown = true; }
      const x = Math.round(c.x), y = Math.round(c.y);
      if (x !== s.x || y !== s.y) { s.x = x; s.y = y; s.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; }
      const sc = Math.round(c.s * 100) / 100;
      if (sc !== s.s) { s.s = sc; s.track.style.transform = `scale(${sc})`; }
      const a = Math.round(c.a * 50) / 50;
      if (a !== s.a) { s.a = a; s.el.style.opacity = a; }
      const w = Math.round(c.frac * 100);
      if (w !== s.w) { s.w = w; s.fill.style.width = `${w}%`; }
      const stage = hpStage(c.frac), key = `${c.rel}${stage}`;
      if (key !== s.key) { s.key = key; s.fill.style.background = barColor(c.rel, stage); s.el.dataset.rel = c.rel; }
      if (c.name !== s.label) { s.label = c.name; s.name.textContent = c.name; s.name.hidden = !c.name; }
    }
    this.hidePlain(n);
  }

  hidePlate(p) { if (!p.el.hidden) p.el.hidden = true; }

  /** One targeted plate over `d` (a describe() record) at chest position `at`. */
  drawPlate(p, d, at, kind, cam, range = null) {
    if (!d || !at || (d.me && !this.g.soldier.thirdPerson)) { this.hidePlate(p); return; }
    const top = at[1] - d.height * 0.6 + d.height + HPBARS.headGap;
    const v = this.v.set(at[0], top, at[2]).applyMatrix4(cam.matrixWorldInverse);
    if (!(v.z < -cam.near)) { this.hidePlate(p); return; }
    v.applyMatrix4(cam.projectionMatrix);
    if (!onScreen(v.x, v.y, true, 0.02)) { this.hidePlate(p); return; }
    const x = Math.round((v.x + 1) / 2 * innerWidth), y = Math.round((1 - v.y) / 2 * innerHeight - HPBARS.plate.lift);
    if (p.el.hidden) p.el.hidden = false;
    if (x !== p.x || y !== p.y) { p.x = x; p.y = y; p.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; }
    const st = HPBARS.plate.states[kind], rel = d.me ? 'me' : d.team === null || d.team === undefined ? 'neutral' : d.hostile ? 'enemy' : 'friend';
    const frac = hpFraction(d.hp, d.max), stage = hpStage(frac), key = `${kind}${rel}${stage}`;
    if (key !== p.key) {
      p.key = key;
      p.el.style.setProperty('--st', st.color);
      p.el.style.setProperty('--hp', barColor(rel, stage));
      p.tag.textContent = st.tag;
    }
    if (d.name !== p.name.textContent) p.name.textContent = d.name;
    const w = Math.round(frac * 100);
    if (w !== p.w) { p.w = w; p.fill.style.width = `${w}%`; }
    const text = d.hp === null ? '' : `${d.hp} / ${d.max}`;
    if (text !== p.text) { p.text = text; p.nums.textContent = text; }
    if (range !== p.range) {
      p.range = range;
      const r = range && HPBARS.plate.range[range];
      p.rng.hidden = !r;
      if (r) {
        p.rng.textContent = r.text;
        p.rng.title = r.title;
        p.rng.dataset.state = range;
        p.rng.style.setProperty('--rc', r.color);
      }
    }
  }
}
