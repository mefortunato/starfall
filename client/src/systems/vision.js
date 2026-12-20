// Client half of vision and the fog of war (shared/game/systems/vision.js, B.1; DESIGN §17.13).
//
//   * The fog: the team's own vision (its soldiers, structures, beacons and pets, with the radii from welcome.sys.vision) is
//     computed here a few times a second and drawn as one small image: over the terrain of the minimap (hud.drawMinimap calls
//     drawFog) and over the commander's terrain (a uniform of the terrain shader). Terrain and map sites stay visible. The
//     server never sends hidden enemies, so this is only the look; enemy bodies absent from the snapshots are hidden
//     (Game.updateBodies asks hidesBody), leaving a faded last-seen ghost on the minimap for a few seconds.
//   * Scout Beacons: `vis` add / del / hp, the stake in the world, own beacons on the minimap with their vision ring, found enemy
//     beacons as targets, the destruction effect and sound.
//   * The item: a loadout entry next to the Recall Beacon, the hotbar action `item.scout` (placement mode: a ghost at the aimed
//     ground point, green or red, planted by a click or the key again), refusals as toasts (game.js `err`).
//
// Receives welcome.sys.vision, vis { k: 'add' | 'del' | 'hp' } and scout { k: 'state', want, n }. Sends scout { op: 'want', on }
// and action { id: 'item.scout', at: [x, z] }. Pure logic: vision-ui.js; numbers: vision-ui-data.js; the model: beacon-view.js.

import './vision.css';
import * as THREE from 'three';
import { SCOUT, SCOUT_ID } from '../../../shared/game/vision-data.js';
import { SEA_LEVEL } from '../../../shared/constants.js';
import { VISION_UI as U } from '../vision-ui-data.js';
import { radiiOf, visionSources, fogCircles, sourcesKey, bodyHidden, Ghosts, scoutPlacement, seenAt } from '../vision-ui.js';
import { exploreGrid, decodeCells, locKey, cellCentre } from '../../../shared/game/vision.js';
import { createBeaconAssets, buildBeacon, buildGhost } from '../beacon-view.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function vision(game) {
  let on = false, radii = radiiOf(null), scout = { ...SCOUT, reveal: SCOUT.reveal };
  let want = false, n = 0;
  const beacons = new Map();          // 'v<n>' → { row, view }
  const ghosts = new Ghosts();
  const nowS = () => performance.now() / 1000;
  const now = () => game.time ?? 0;

  // ---------------------------------------------------------------- the fog image
  const fogCanvas = document.createElement('canvas');
  fogCanvas.width = fogCanvas.height = U.fog.res;
  const fctx = fogCanvas.getContext('2d');
  const fogTex = new THREE.CanvasTexture(fogCanvas);
  fogTex.generateMipmaps = false;
  fogTex.minFilter = THREE.LinearFilter;
  fogTex.flipY = false;
  let sources = [], fogKey = null, fogT = 0, fogDirty = true;
  const R = game.map.radius;
  // U.4: what the team has discovered (location keys) and explored (cells of the explored grid), from welcome.sys.vision.disc
  // and the `disc` events. The server never sends an undiscovered location; these sets only decide what the map draws.
  let grid = exploreGrid(R);
  let explore = false;                 // the match tells the exploration is on (welcome.sys.vision.disc)
  const known = new Set();
  const cells = new Set();
  const mask = document.createElement('canvas');     // one pixel per cell, white where explored (scaled up, smoothed, over the fog)
  let mctxMask = null;
  const markCell = (c) => { cells.add(c); if (mctxMask) mctxMask.fillRect(c % grid.n, Math.floor(c / grid.n), 1, 1); };
  function resetMask() {
    mask.width = mask.height = grid.n;
    mctxMask = mask.getContext('2d');
    mctxMask.fillStyle = '#fff';
    for (const c of cells) mctxMask.fillRect(c % grid.n, Math.floor(c / grid.n), 1, 1);
  }
  const terr = game.world?.groundMat?.userData?.uniforms;
  if (terr) { terr.uFogTex.value = fogTex; terr.uFogR.value = R; terr.uFogA.value = U.fog.unexploredAlpha; }

  function ownSources() {
    const soldiers = [];
    for (const [id, b] of game.bodies) if (b.alive && b.team === game.team && game.roster.get(id)?.role !== 'commander') soldiers.push({ x: b.pos.x, z: b.pos.z });
    if (game.mode === 'soldier' && game.soldier.alive) soldiers.push({ x: game.soldier.pos.x, z: game.soldier.pos.z });
    const structures = [];
    for (const s of game.structures.values()) if (s.data.team === game.team) structures.push(s.data);
    const bs = [];
    for (const b of beacons.values()) if (b.row.team === game.team) bs.push(b.row);
    const pets = [];
    const ps = game.systems?.find((s) => s.id === 'pets');
    for (const t of ps?.targets?.() || []) if (t.team === game.team) pets.push(t);
    return visionSources({ soldiers, structures, beacons: bs, pets }, radii);
  }

  function redrawFog() {
    const N = U.fog.res, [r, g, b] = U.fog.color;
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, N, N);
    fctx.fillStyle = `rgba(${r},${g},${b},${explore ? U.fog.unexploredAlpha : U.fog.alpha})`;
    fctx.fillRect(0, 0, N, N);
    fctx.globalCompositeOperation = 'destination-out';
    if (explore) { // explored ground keeps only the ordinary fog: the unexplored shade is lifted there
      fctx.globalAlpha = 1 - U.fog.alpha / U.fog.unexploredAlpha;
      fctx.imageSmoothingEnabled = true;
      const k = (grid.n * grid.cell) / (2 * R); // the grid covers the map square (cells of grid.cell m)
      fctx.drawImage(mask, 0, 0, N * k, N * k);
      fctx.globalAlpha = 1;
    }
    for (const c of fogCircles(sources, R, N)) {
      const grad = fctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(Math.max(0, 1 - U.fog.feather), 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = grad;
      fctx.beginPath();
      fctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      fctx.fill();
    }
    fctx.globalCompositeOperation = 'source-over';
    fogTex.needsUpdate = true;
  }

  function updateFog(dt) {
    fogT -= dt;
    if (fogT > 0 && !fogDirty) return;
    fogT = U.fog.refresh;
    sources = on ? ownSources() : [];
    const key = sourcesKey(sources);
    if (key === fogKey && !fogDirty) return;
    fogKey = key; fogDirty = false;
    if (on) redrawFog();
  }

  // ---------------------------------------------------------------- beacons in the world
  const assets = createBeaconAssets();
  const root = new THREE.Group();
  root.name = 'vision';
  game.scene.add(root);

  const num = (id) => +String(id).slice(1);
  const own = (row) => row.team === game.team;
  const ground = (x, z) => game.terrain.heightAt(x, z);

  function addBeacon(row, fresh) {
    if (beacons.has(row.id)) { beacons.get(row.id).row = row; return; }
    const mine = own(row);
    const view = buildBeacon(assets, { x: row.x, y: row.y ?? ground(row.x, row.z), z: row.z, own: mine, hp: row.hp, max: row.max });
    root.add(view.group);
    beacons.set(row.id, { row: { ...row }, view });
    fogDirty = true;
    if (fresh) {
      const p = [row.x, row.y ?? ground(row.x, row.z), row.z];
      if (mine) { game.effects?.vfx?.pulse(p[0], p[1] + 0.1, p[2], 0.3, 1.6, 0.6, U.beacon.breakFx.color, 0.5, 0.12); sfx.scout('plant', p); } else { sfx.scout('found', p); game.hud?.toast('Enemy Scout Beacon found', 'info', 2200); }
    }
  }

  function removeBeacon(id, why) {
    const b = beacons.get(id);
    if (!b) return;
    const { row } = b, p = [row.x, row.y ?? ground(row.x, row.z), row.z], v = game.effects?.vfx;
    if (why === 'destroyed') {
      const F = U.beacon.breakFx, c = own(row) ? F.color : F.enemyColor;
      v?.pulse(p[0], p[1] + 0.1, p[2], 0.2, F.ring, F.life, c, 0.8, 0.16);
      v?.flare([p[0], p[1] + 0.8, p[2]], c, 1.6, 0.3, 1.2, 1.8);
      game.effects?.explosion?.(p, 1.2);
      sfx.scout('break', p);
    } else if (why === 'expired') {
      const F = U.beacon.expireFx;
      v?.pulse(p[0], p[1] + 0.1, p[2], F.ring, 0.2, F.life, U.beacon.breakFx.color, 0.45, 0.1);
      sfx.scout('expire', p);
    }
    b.view.dispose();
    beacons.delete(id);
    fogDirty = true;
    if (game.targeting?.slots?.manual === id) game.targeting.slots.clearAim();
  }

  // ---------------------------------------------------------------- placement mode
  let placing = null; // { ok, why, text, x, y, z } while the ghost is out
  const ghost = buildGhost(assets);
  root.add(ghost.group);
  const hint = el('div', 'vz-hint');
  hint.hidden = true;
  document.getElementById('hud')?.append(hint);

  const carried = () => n;
  function evaluate() {
    const at = game.controls.groundPoint();
    const p = game.soldier.pos;
    const ownRows = [];
    for (const b of beacons.values()) if (own(b.row)) ownRows.push(b.row);
    return scoutPlacement({
      at, from: { x: p.x, z: p.z }, heightAt: ground, blocked: (x, y, z) => game.colliders.pointBlocked(x, y, z),
      sea: SEA_LEVEL, radius: R, own: ownRows, carried: carried(), placeRange: scout.placeRange ?? SCOUT.placeRange,
    });
  }

  function startPlacing() {
    if (game.mode !== 'soldier' || !game.soldier.alive) return;
    placing = evaluate();
    ghost.group.visible = true;
    sfx.ui?.();
  }
  function stopPlacing(say) {
    if (!placing) return;
    placing = null;
    ghost.group.visible = false;
    hint.hidden = true;
    if (say) game.hud.toast(U.place.cancelled, 'info', 1200);
  }
  function confirm() {
    if (!placing) return;
    const r = evaluate();
    if (!r.ok) { game.hud.toast(r.text, 'err', 2200); sfx.deny(); return; }
    game.net.send({ t: 'action', id: SCOUT_ID, at: [r.x, r.z] });
    const bar = game.actionBar, rec = bar.record(SCOUT_ID);
    if (rec.cooldown) bar.local.set(SCOUT_ID, bar.now() + rec.cooldown);
    stopPlacing(false);
  }

  // Swallow the soldier's click while the ghost is out: it plants instead of shooting or picking a target.
  const onDown = (e) => {
    if (!placing || e.button !== 0 || e.target !== game.canvas) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    confirm();
  };
  const onKey = (e) => { if (placing && e.code === 'Escape') { stopPlacing(true); e.preventDefault(); } };
  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('keydown', onKey, true);

  function updatePlacing() {
    if (!placing) return;
    if (game.mode !== 'soldier' || !game.soldier.alive || n < 1) { stopPlacing(false); return; }
    placing = evaluate();
    ghost.at(placing.x, placing.y, placing.z);
    ghost.setOk(placing.ok);
    hint.hidden = false;
    hint.textContent = placing.ok ? U.place.hint : placing.text;
    hint.classList.toggle('bad', !placing.ok);
  }

  // ---------------------------------------------------------------- the api (hooks used by game.js, hud.js, actionbar.js)
  const api = {
    id: 'vision',

    get on() { return on; },

    /** Is this enemy body hidden (absent from the snapshots)? Game.updateBodies calls it every frame. */
    hidesBody(b, nowMs) {
      return bodyHidden({ on, enemy: b.team !== game.team, alive: b.alive, seenMs: b.seenAt ?? 0, nowMs: game.snapPerf || nowMs });
    },

    /** The fog over the minimap's terrain, drawn in the same transform as the terrain image (hud.drawMinimap). */
    drawFog(ctx, radius) {
      if (!on || api.debug.noFog) return;
      ctx.drawImage(fogCanvas, -radius, -radius, radius * 2, radius * 2);
    },

    /** The action `item.scout` was used: the first use shows the ghost, the next plants (actionbar.use). */
    useScout() {
      if (game.mode !== 'soldier') return;
      if (game.actionBar.casting && game.actionBar.casting.until > game.actionBar.now()) return; // already planting
      if (placing) confirm(); else startPlacing();
    },
    get placing() { return placing; },

    /** The loadout window's entry, next to the Recall Beacon's (hud.loadoutShop). */
    loadoutExtras(extras, l, set) {
      const b = el('button', `item ${want ? 'on' : ''}`);
      b.dataset.scout = n > 0 ? 'carried' : want ? 'wanted' : 'off';
      b.append(el('b', null, U.text.entry), el('span', null, `¤ ${scout.cost}`));
      b.append(el('small', null, `${n > 0 ? U.text.inPack : ''}${U.text.entryBlurb(scout.carry, scout.channel, radii.beacon)}`));
      b.onclick = () => {
        game.net.send({ t: 'scout', op: 'want', on: !want });
        want = !want; // shown at once; the match's state message confirms or takes it back
        set({});
      };
      extras.append(b);
    },

    /** Enemy beacons the team has found, as targets (the match lets only a team that found one aim at it). */
    targets() {
      const out = [];
      for (const { row } of beacons.values()) {
        if (own(row)) continue;
        out.push({ id: row.id, name: U.text.entry, kind: 'beacon', sub: 'Enemy beacon', x: row.x, y: row.y ?? ground(row.x, row.z), z: row.z, radius: SCOUT.radius, height: SCOUT.height, hp: row.hp / Math.max(1, row.max), max: row.max, team: row.team });
      }
      return out;
    },

    /** U.4: has the team discovered this location (kind 'well' | 'nest' | 'outpost' | 'field' | 'seam' | 'camp')? True with the exploration off. */
    knows(kind, id) { return !explore || known.has(locKey(kind, id)); },
    /** U.4: 'live' (in the team's vision now) or 'mem' (remembered) for a place; always 'live' with the fog off. */
    markState(x, z, pad = 0) { return !on || seenAt(sources, x, z, pad) ? 'live' : 'mem'; },
    get exploring() { return explore; },

    onWelcome(data) {
      if (!data) return;
      on = !!data.on;
      radii = radiiOf(data);
      if (data.disc) {
        explore = true;
        grid = exploreGrid(R);
        known.clear(); cells.clear();
        for (const k of data.disc.loc ?? []) known.add(k);
        for (const c of decodeCells(data.disc.cells, grid)) cells.add(c);
        resetMask();
        game.refreshWells?.();
      }
      if (data.scout) scout = { ...SCOUT, ...data.scout, reveal: data.r?.beacon ?? SCOUT.reveal };
      for (const row of data.beacons || []) addBeacon(row, false);
      if (data.state) { want = !!data.state.want; n = data.state.n | 0; }
      fogDirty = true;
      if (terr) terr.uFogTex.value = fogTex;
    },

    messages: {
      // U.4: new discoveries: location keys, the rows the systems need to show them (camps, nests, fields, seams), explored cells.
      disc(msg) {
        explore = true;
        for (const k of msg.loc ?? []) known.add(k);
        for (const c of msg.cells ?? []) markCell(c);
        for (const [id, part] of Object.entries(msg.sys ?? {})) {
          const sys = game.systems?.find((x) => x.id === id);
          if (sys) (sys.onDiscover ?? sys.onWelcome)?.call(sys, part);
        }
        fogDirty = true;
        game.refreshWells?.();
      },
      scout(msg) {
        if (msg.k !== 'state') return;
        const changed = want !== msg.want || n !== msg.n;
        want = !!msg.want; n = msg.n | 0;
        if (changed && game.hud) game.hud.respawnKey = '';
      },
      vis(msg) {
        if (msg.k === 'add') for (const row of msg.b || []) addBeacon(row, true);
        else if (msg.k === 'del') removeBeacon(msg.id, msg.why);
        else if (msg.k === 'hp') {
          const b = beacons.get(msg.id);
          if (!b) return;
          if (msg.hp < b.row.hp) b.view.flash = 0.35;
          b.row.hp = msg.hp; b.view.hp = msg.hp;
        }
      },
    },

    frame(dt) {
      const t = nowS();
      if (terr) terr.uFogOn.value = on && game.mode === 'commander' ? 1 : 0;
      updateFog(dt);
      // Ghosts: enemy soldiers that left vision stay on the minimap, faded, for a few seconds.
      if (on) {
        for (const [id, b] of game.bodies) {
          if (b.team === game.team) continue;
          if (!b.alive) ghosts.drop(id);
          else if (b.hidden) ghosts.lost(id, t);
          else ghosts.seen(id, b.pos.x, b.pos.z, t);
        }
      }
      const soon = (row) => row.until != null && row.until - now() < 20;
      const cmd = game.mode === 'commander';
      for (const { row, view } of beacons.values()) view.update(dt, t, game.camera, soon(row), cmd);
      updatePlacing();
    },

    dispose() {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      if (game.hud && patched && game.hud.drawMinimap === patched) game.hud.drawMinimap = origDraw;
      if (terr) terr.uFogOn.value = 0;
      for (const b of [...beacons.values()]) b.view.dispose();
      beacons.clear();
      ghost.dispose();
      hint.remove();
      game.scene.remove(root);
      assets.dispose();
      fogTex.dispose();
      if (game.vision === api) game.vision = null;
    },

    get state() { return { on, want, n, explore, known: known.size, cells: cells.size, knownKeys: [...known], beacons: beacons.size, own: [...beacons.values()].filter((b) => own(b.row)).length, sources: sources.length, ghosts: ghosts.m.size, placing: !!placing }; },
    debug: { beacons, ghosts, get sources() { return sources; }, fogCanvas, noFog: false }, // noFog: tests compare the minimap with and without
  };
  game.vision = api;

  // ---------------------------------------------------------------- minimap overlay (own beacons and rings, found enemy beacons, ghosts)
  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  let patched = null;
  if (origDraw && hud.mctx) {
    patched = function patchedMinimap() {
      origDraw.call(this);
      try { drawOverlay(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patched;
  }

  function drawOverlay(h) {
    if (!on) return;
    const ctx = h.mctx, N = h.minimap.width, s = h.mmScale || 1, v = h.mapView || h.mapViewNow();
    const k = N / (v.span * 2), M = U.map;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    // U.4: abandoned outposts the team has discovered (they have no live state: a remembered mark, brighter inside vision).
    if (explore) {
      const Rm = U.remembered, half = Rm.outpostHalf * s;
      for (const o of game.map.outposts ?? []) {
        if (!known.has(locKey('outpost', o.id))) continue;
        const [x, y] = h.map(o.x, o.z, N);
        ctx.globalAlpha = seenAt(sources, o.x, o.z, o.radius ?? 0) ? 0.9 : Rm.alpha;
        ctx.strokeStyle = Rm.outpost; ctx.lineWidth = 1.4 * s;
        ctx.strokeRect(x - half, y - half, half * 2, half * 2);
        ctx.beginPath(); ctx.moveTo(x - half, y + half); ctx.lineTo(x, y - half * 1.5); ctx.lineTo(x + half, y + half); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Faded last-seen enemy soldiers.
    for (const g of ghosts.list(nowS())) {
      const [x, y] = h.map(g.x, g.z, N);
      ctx.globalAlpha = g.alpha;
      ctx.strokeStyle = M.ghostFill; ctx.fillStyle = M.ghostEdge;
      ctx.lineWidth = 1.4 * s;
      ctx.beginPath(); ctx.arc(x, y, M.ghostHalf * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const { row } of beacons.values()) {
      const [x, y] = h.map(row.x, row.z, N), mine = own(row), half = M.beaconHalf * s;
      if (mine) {
        ctx.beginPath(); ctx.arc(x, y, radii.beacon * k, 0, Math.PI * 2);
        ctx.fillStyle = M.ringFill; ctx.fill();
        ctx.strokeStyle = M.ring; ctx.lineWidth = M.ringWidth * s; ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x, y - half); ctx.lineTo(x + half, y); ctx.lineTo(x, y + half); ctx.lineTo(x - half, y); ctx.closePath();
      ctx.fillStyle = mine ? M.beaconFill : M.foundFill; ctx.strokeStyle = M.beaconEdge; ctx.lineWidth = 1.2 * s;
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  return api;
}
