// The commander's chair: a top-down view of the battlefield to place structures, give the
// team orders and call down powers.
//
// Mouse: left click places / selects, right click orders (enemy structure: attack it; own
// structure: defend it; ground: move there) or cancels placement. Keys: W/S (up/down arrows) pan forward and back,
// A/D (left/right arrows) turn the camera like the soldier, Z/C strafe (like the soldier), wheel zooms, R rotates the ghost, 1-9 and 0 build, Q/X/Y/U powers, M assault, E clears the order,
// Space jumps to the stronghold, Delete demolishes the selected structure. Workers (N.6b, systems/workers.js): click selects one,
// right-click orders the selected ones (a seam: gather; one of your soldiers: follow; the ground: go and hold), B hires, V all, G auto, T return, H hold, F follow. Alt+Q (remappable `markFocus`, or the Mark
// button in the command bar) marks the enemy under the cursor (soldier, creature, structure) or the one last clicked as the
// team's focus; Alt+L (`locker`) opens the Team Locker. Warband units (§17.21, systems/warband.js): click or drag a box to select, N takes all,
// Alt+1-4 stores a group and Shift+1-4 recalls it, right-click attacks, escorts or advances (Shift: move without fighting), H holds, F escorts.

import * as THREE from 'three';
import { STRUCTURES, BUILD_MENU, POWERS, structureName } from '../../shared/game/data.js';
import { canPlace, structureGround } from '../../shared/game/rules.js';
import { terrainHit } from '../../shared/game/ray.js';
import { buildModel } from './structures.js';
import { sfx } from './sfx.js';
import { commandFor } from './keybinds.js';
import { BUILD_EXTRA_KEYS } from './vault-view-data.js';
import { pickNearest } from './focus-ui.js';
import { POWER_KEYS, POWER_COLORS, DRAG_PX } from './war-room-data.js';

const ghostOk = new THREE.MeshBasicMaterial({ color: '#5dff8a', transparent: true, opacity: 0.45, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0.45, depthWrite: false });

export class Commander {
  constructor(game) {
    this.g = game;
    const base = game.map.bases[game.team];
    this.target = new THREE.Vector2(base.x, base.z);
    this.height = 110;
    this.yaw = base.facing + Math.PI; // look towards the enemy
    this.placing = null;   // { type, rot, ghost, ok, reason, x, z }
    this.power = null;     // 'strike' | 'surge' while targeting
    this.selected = null;  // structure id
    this.markSel = null;   // an enemy soldier or creature (mark id) clicked last: the Mark button's target when nothing is under the cursor
    this.mouse = new THREE.Vector2(0, 0); // NDC
    this.mouseIn = false;
    this.ground = null;    // world point under the mouse
    this.overlay = new THREE.Group();
    game.scene.add(this.overlay);
    this.powerRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }));
    this.powerRing.visible = false;
    game.scene.add(this.powerRing);
    this.territoryKey = '';
  }

  dispose() {
    this.cancel();
    this.g.scene.remove(this.overlay, this.powerRing);
    this.overlay.traverse((o) => o.geometry?.dispose());
  }

  // ---------------------------------------------------------------- input

  onMouseMove(e) {
    this.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.mouseIn = true;
    this.screen = [e.clientX, e.clientY];
  }

  onWheel(dy) { this.height = Math.min(260, Math.max(35, this.height * (dy > 0 ? 1.12 : 0.89))); }

  /** `e`: the key event (game.js), used for the remappable commands shared with the soldier (markFocus, locker). */
  onKey(code, e) {
    const cmd = e ? commandFor(this.g.controls.bindings, e) : null;
    if (cmd === 'markFocus') { this.g.focusMarks?.markCurrent(); return; }
    if (cmd === 'locker') { this.g.lockerUi?.toggleKey(); return; }
    if (this.g.warbandUi?.key(code, e)) { if (code === 'Escape') e?.preventDefault(); return; } // §17.21: control groups, N all units, H F while units are selected
    if (this.g.workersUi?.key(code)) { if (code === 'Escape') e?.preventDefault(); return; } // N.6b: B hire, V G T H F orders for the selected workers (systems/workers.js)
    const i = code === 'Digit0' ? 9 : Number(code.replace('Digit', '')) - 1; // N.6d: 0 is the 10th entry (the depot)
    if (code.startsWith('Digit') && BUILD_MENU[i] && i < 10) return this.startPlacing(BUILD_MENU[i]);
    const extra = BUILD_MENU.find((type) => BUILD_EXTRA_KEYS[type]?.code === code); // entries past the tenth (the Vault)
    if (extra) return this.startPlacing(extra);
    const power = Object.keys(POWER_KEYS).find((k) => POWER_KEYS[k].code === code);
    if (power) return this.startPower(power);
    if (this.g.assaultUi?.key(code)) return; // M: call the assault, then send it in
    if (this.g.feintUi?.key(code) || this.g.wiretapUi?.key(code)) return; // §17.27 J: a feint; §17.28 K: a false order for a wiretap
    switch (code) {
      case 'KeyR': if (this.placing) this.placing.rot += STRUCTURES[this.placing.type].wall ? Math.PI / 8 : Math.PI / 4; break;
      case 'KeyE': this.g.net.send({ t: 'order', kind: 'clear' }); break;
      case 'Space': { const b = this.g.map.bases[this.g.team]; this.target.set(b.x, b.z); break; }
      case 'Delete': case 'Backspace': this.demolish(); break;
      case 'Escape': { // used only when something was cancelled; otherwise the key opens the game menu (systems/game-menu.js)
        const busy = !!(this.placing || this.power || this.selected != null);
        this.cancel(); this.selected = null;
        if (busy) e?.preventDefault();
        break;
      }
    }
  }

  onMouseDown(e) {
    if (e.button === 2) {
      if (this.placing || this.power) { this.cancel(); return; }
      this.order(e.shiftKey);
      return;
    }
    if (e.button !== 0) return;
    if (this.power) {
      if (this.ground) {
        this.g.net.send({ t: 'power', kind: this.power, x: this.ground.x, z: this.ground.z });
        sfx.ui();
      }
      this.power = null;
      return;
    }
    if (this.placing) {
      const p = this.placing;
      if (!p.ok) { sfx.deny(); this.g.hud.toast(p.reason || 'Cannot build there', 'err'); return; }
      this.g.net.send({ t: 'build', type: p.type, x: p.x, z: p.z, rot: p.rot });
      sfx.build();
      if (!e.shiftKey) this.cancel();
      return;
    }
    this.drag = { x: e.clientX, y: e.clientY, shift: e.shiftKey }; // §17.21: held and moved, it draws a selection box (onMouseUp)
    if (this.g.warbandUi?.click(e.shiftKey)) { this.selected = null; if (!e.shiftKey) this.g.workersUi?.select([]); return; }
    if (this.g.workersUi?.click(e.shiftKey)) { this.selected = null; return; } // a worker under the cursor: select it (systems/workers.js)
    const s = this.pick();
    this.selected = s ? s.id : null;
    const h = this.hoverEnemy();
    this.markSel = h && !h.startsWith('s') ? h : null;
    if (s) sfx.ui();
  }

  /** The drag rectangle on screen { x0, y0, x1, y1 }, or null while the mouse has not moved far enough to be one. */
  dragBox() {
    const d = this.drag, s = this.screen;
    if (!d || !s || Math.hypot(s[0] - d.x, s[1] - d.y) < DRAG_PX) return null;
    return { x0: Math.min(d.x, s[0]), y0: Math.min(d.y, s[1]), x1: Math.max(d.x, s[0]), y1: Math.max(d.y, s[1]) };
  }
  onMouseUp(e) {
    if (e.button !== 0 || !this.drag) return;
    const box = this.dragBox(), { shift } = this.drag;
    this.drag = null;
    if (box && (this.g.warbandUi?.box(box, shift) || this.g.workersUi?.box(box, shift))) { this.selected = null; sfx.ui(); }
  }

  /**
   * The enemy soldier or creature nearest the cursor, else the enemy structure under it: a mark id ('p3', 's12', 'a5') or null.
   * units: enemy Haulers and Warband units count too (orders to the own Warband; they cannot be marked).
   */
  hoverEnemy(units = false) {
    const g = this.g, t = g.targeting;
    if (!this.mouseIn || !this.screen || !t) return null;
    const cands = [];
    const add = (id) => {
      const d = t.describe(id), at = d?.hostile && d.alive ? g.posOf(id) : null, p = at && g.project(at[0], at[1], at[2]);
      if (p) cands.push({ id, x: p.x, y: p.y });
    };
    for (const r of g.roster.values()) if (r.team !== g.team && r.role === 'soldier') add(`p${r.id}`);
    for (const a of t.extra()) if (a.kind === 'alien' || (units && (a.kind === 'worker' || a.kind === 'warband'))) add(a.id);
    const e = pickNearest(cands, this.screen[0], this.screen[1]);
    if (e) return e;
    const s = this.pick();
    return s && s.data.team !== g.team ? `s${s.data.id}` : null;
  }

  /** What the mark key and button act on: the enemy under the cursor, else the last one clicked (soldier, creature or structure). */
  markTargetId() {
    const g = this.g;
    const sel = this.selected && g.structures.get(this.selected);
    return this.hoverEnemy() ?? this.markSel ?? (sel && sel.data.team !== g.team ? `s${sel.data.id}` : null);
  }

  startPlacing(type) {
    this.cancel();
    const def = STRUCTURES[type];
    const ghost = buildModel(type, this.g.team).group;
    ghost.traverse((o) => { if (o.isMesh) { o.material = ghostOk; o.castShadow = false; } if (o.isPoints) o.visible = false; });
    this.g.scene.add(ghost);
    this.placing = { type, rot: this.yaw + Math.PI, ghost, ok: false, reason: '', x: 0, z: 0, def };
    this.g.hud.toast(`${structureName(type, this.g.team)}: ${def.blurb}`, 'info');
  }

  startPower(kind) {
    if (POWERS[kind].perk && !this.g.perksUi?.owns(POWERS[kind].perk)) return; // Supply Drop: only with the card
    this.cancel();
    this.power = kind;
    this.powerRing.scale.setScalar(POWERS[kind].radius);
    this.powerRing.material.color.set(POWER_COLORS[kind] ?? '#ffffff');
  }

  cancel() {
    if (this.placing) {
      this.g.scene.remove(this.placing.ghost);
      this.placing.ghost.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      this.placing = null;
    }
    this.power = null;
  }

  demolish() {
    const s = this.selected && this.g.structures.get(this.selected);
    if (!s || s.data.type === 'stronghold') return;
    this.g.net.send({ t: 'demolish', id: s.data.id });
    this.selected = null;
  }

  order(shift = false) {
    if (this.g.warbandUi?.order(shift)) return; // §17.21: units selected (attack, escort, go there) or the works selected (rally point)
    if (this.g.workersUi?.order()) return; // workers selected: they take the order (gather a seam, follow a soldier, go there)
    const s = this.pick();
    const g = this.g;
    if (s) {
      const own = s.data.team === g.team;
      g.net.send({ t: 'order', kind: own ? 'defend' : 'attack', x: s.data.x, z: s.data.z, sid: s.data.id });
    } else if (this.ground) {
      g.net.send({ t: 'order', kind: 'move', x: this.ground.x, z: this.ground.z });
    }
    sfx.ui();
  }

  /** Structure under the mouse, or null. */
  pick() {
    const ray = this.ray();
    if (!ray) return null;
    const hit = this.g.colliders.raycast(...ray.o, ...ray.d, 2000);
    if (!hit) return null;
    const ground = terrainHit(this.g.terrain, ray.o, ray.d, hit.t, 3);
    if (ground !== null) return null;
    return this.g.structures.get(hit.c.owner) || null;
  }

  ray() {
    if (!this.mouseIn) return null;
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.mouse, this.g.camera);
    return { o: rc.ray.origin.toArray(), d: rc.ray.direction.toArray() };
  }

  // ---------------------------------------------------------------- per frame

  update(dt) {
    const g = this.g, keys = g.keys;
    if (!g.chatting) {
      const speed = this.height * 1.1 * dt;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      let mx = 0, mz = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) { mx += fx; mz += fz; }
      if (keys.has('KeyS') || keys.has('ArrowDown')) { mx -= fx; mz -= fz; }
      // Z/C strafe, like the soldier (A/D and the left/right arrows turn the camera).
      if (keys.has('KeyC')) { mx += rx; mz += rz; }
      if (keys.has('KeyZ')) { mx -= rx; mz -= rz; }
      // Edge scrolling.
      if (this.mouseIn && this.screen && document.hasFocus()) {
        const [sx, sy] = this.screen, e = 8;
        if (sx < e) { mx -= rx; mz -= rz; } else if (sx > innerWidth - e) { mx += rx; mz += rz; }
        if (sy < e) { mx += fx; mz += fz; } else if (sy > innerHeight - e) { mx -= fx; mz -= fz; }
      }
      this.target.x += mx * speed;
      this.target.y += mz * speed;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) this.yaw += dt * 1.6;
      if (keys.has('KeyD') || keys.has('ArrowRight')) this.yaw -= dt * 1.6;
    }
    const r = g.map.radius - 60, d = this.target.length();
    if (d > r) this.target.multiplyScalar(r / d);

    // Mouse → ground.
    const ray = this.ray();
    this.ground = null;
    if (ray) {
      const t = terrainHit(g.terrain, ray.o, ray.d, 2500, 3);
      if (t !== null) this.ground = new THREE.Vector3().fromArray(ray.o).addScaledVector(new THREE.Vector3().fromArray(ray.d), t);
    }
    this.updateGhost();
    this.powerRing.visible = !!(this.power && this.ground);
    if (this.powerRing.visible) this.powerRing.position.set(this.ground.x, this.ground.y + 0.6, this.ground.z);
    this.updateTerritory();
    for (const s of g.structures.values()) s.view.showBar = s.data.team === g.team || s.data.id === this.selected;
  }

  updateGhost() {
    const p = this.placing;
    if (!p) return;
    const g = this.g;
    if (!this.ground) { p.ghost.visible = false; p.ok = false; return; }
    p.ghost.visible = true;
    const ctx = g.placementContext();
    const res = canPlace(ctx, g.team, p.type, this.ground.x, this.ground.z, p.rot);
    p.x = res.ok ? res.x : this.ground.x;
    p.z = res.ok ? res.z : this.ground.z;
    if (res.ok && p.def.onWell) p.rot = 0;
    p.ok = res.ok;
    p.reason = res.reason;
    p.ghost.position.set(p.x, structureGround(g.terrain, p.type, p.x, p.z, p.rot), p.z);
    p.ghost.rotation.y = p.rot;
    const m = res.ok ? ghostOk : ghostBad;
    p.ghost.traverse((o) => { if (o.isMesh) o.material = m; });
  }

  /** Outlines of the team's territory, drawn on the ground. */
  updateTerritory() {
    const g = this.g;
    const sources = [...g.structures.values()].filter((s) => s.data.team === g.team && STRUCTURES[s.data.type].territory);
    const key = sources.map((s) => s.data.id).join(',');
    if (key === this.territoryKey) return;
    this.territoryKey = key;
    this.overlay.traverse((o) => o.geometry?.dispose());
    this.overlay.clear();
    const mat = new THREE.LineBasicMaterial({ color: g.teamDef.color, transparent: true, opacity: 0.55 });
    for (const s of sources) {
      const r = STRUCTURES[s.data.type].territory;
      const pts = [];
      for (let i = 0; i <= 72; i++) {
        const a = i / 72 * Math.PI * 2;
        const x = s.data.x + Math.sin(a) * r, z = s.data.z + Math.cos(a) * r;
        // Skip the parts of the circle inside another source's territory: draw the union's edge.
        const inside = sources.some((o) => o !== s && (o.data.x - x) ** 2 + (o.data.z - z) ** 2 < STRUCTURES[o.data.type].territory ** 2);
        pts.push(inside ? null : new THREE.Vector3(x, g.terrain.heightAt(x, z) + 0.6, z));
      }
      let run = [];
      const flush = () => { if (run.length > 1) this.overlay.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(run), mat)); run = []; };
      for (const p of pts) { if (p) run.push(p); else flush(); }
      flush();
    }
  }

  camera(cam) {
    const tilt = 0.55 + (this.height - 35) / 225 * 0.35; // steeper when zoomed out
    const back = this.height / Math.tan(tilt);
    const tx = this.target.x, tz = this.target.y;
    const ty = this.g.terrain.heightAt(tx, tz);
    cam.position.set(tx + Math.sin(this.yaw) * back, ty + this.height, tz + Math.cos(this.yaw) * back);
    cam.lookAt(tx, ty, tz);
  }

  /** Focus the camera on a point (minimap clicks, alerts). */
  focus(x, z) { this.target.set(x, z); }
}
