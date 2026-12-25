// Client half of Control Fields (shared/game/systems/fields.js, P3.1/P3.2; the polished view is P3.5): the Control Towers with
// a beam in the owner's colour, the 20 m zone ring (brighter while a window is open) with a progress arc, the 3 pads, the window
// list (what opens when, what is open, who holds what), the capture bar while you stand in an open zone, and field markers on the
// minimap. Announcements arrive as the server's `alert` messages; this system adds the HUD around them.
//
// Data: welcome.sys.fields = { f: [{ n, id, nm, k, s, ty, x, z, r, t: [towerRadius, towerHeight], pads: [[x, z, r]] }], o: [owner per
// field], w: [window row], nx: { in, kind, announced } } and the `fld` messages { k: 'ann' | 'open' | 'ext' | 'close' | 'flip' |
// 'next', ... }; snapshots carry sys.fields = { w: [[n, state (0 announced, 1 open, 2 extended), left s, pct, team, contested,
// n0, n1]] } for the fields that have a window (none: the field has none).
//
// P3.3 / P3.4: the pads show whether they are free or built on (and, to the commander placing something, whether they are theirs to use);
// game.fieldPads (shared/game/field-pads.js) is what the commander's ghost asks through placementContext, so a pad snaps and a refusal says
// why. welcome.sys.fields.dom and the `dom` message { d: [dominance per team], fx: [{ type: weight } per team], bw: [Bulwark reduction per team's
// stronghold], mj: [majority 0|1], cd: [points to the next cache] } feed the bonus lines under the field list: what your held fields give
// (at their diminishing-returns weight), your Bulwark and the enemy's, dominance and the next cache.
//
// P3.5: the towers are the procedural models of client/src/fields-view.js (one silhouette per type; owner colour, capture glow and the
// contested pulse come from here), announcements are a short stack of banners (client/src/fields-view-data.js builds them from the `fld`
// messages; the server's `alert` text for fields carries b: 1 and is not shown as a toast), type icons mark the window list, the banners
// and the minimap, and the cues (sfx-data.js CUES field.*) sound the warning, opening, capture start, capture, loss and contest.

import './fields.css';
import { placePanel } from '../hud-layout.js';
import * as THREE from 'three';
import { TEAMS } from '../../../shared/game/data.js';
import { BONUSES as B, BULWARK as BW, DOMINANCE as D, OUTPOSTS as OUT } from '../../../shared/game/fields-data.js';
import { padRules } from '../../../shared/game/field-pads.js';
import { createFieldsKit } from '../fields-view.js';
import { NEUTRAL, CONTEST, ICONS, lookOf, typeName, iconSvg, bannerForMessage, contestedBanner, BannerQueue, BANNER_KINDS, cueOf } from '../fields-view-data.js';
import { playCue } from '../sfx.js';

const STATE = ['announced', 'open', 'extended'];
const colorOf = (owner) => (owner === 0 || owner === 1 ? TEAMS[owner].color : NEUTRAL);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const now = () => performance.now() / 1000;
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function arcGeometry(inner, outer, frac) {
  return new THREE.RingGeometry(inner, outer, 64, 1, Math.PI / 2, -Math.PI * 2 * Math.max(0.001, Math.min(1, frac)));
}

export default function fields(game) {
  const scene = game.scene;
  const root = new THREE.Group();
  root.name = 'fields';
  scene.add(root);
  const hudRoot = document.getElementById('hud') || document.body;
  const list = h('div', 'fld-list');
  const cap = h('div', 'fld-cap');
  const capTitle = h('span');
  const capBar = h('div', 'bar');
  const capFill = h('i');
  const capNote = h('small');
  capBar.append(capFill);
  cap.append(capTitle, capBar, capNote);
  list.hidden = cap.hidden = true;
  const bannersEl = h('div', 'fld-banners');
  placePanel(list, 'fields-list'); placePanel(cap, 'field-capture'); placePanel(bannersEl, 'field-banners');
  const queue = new BannerQueue();
  let bannerKey = '';

  const byN = new Map();
  let dom = null;                   // the last `dom` state
  let fieldArr = [];                // field records for the pad rules
  let padKey = '';
  let padAt = 0;
  let next = null;                  // { until (now() s), kind, announced }
  let listKey = '', capKey = '';
  const kit = createFieldsKit();
  const geo = {
    beam: new THREE.CylinderGeometry(0.45, 0.45, 80, 10, 1, true),
    zone: new THREE.RingGeometry(19.2, 20, 96),
    disc: new THREE.CircleGeometry(20, 64),
    baseRing: new THREE.RingGeometry(3.2, 4.1, 40),
  };

  function build(row, owner) {
    const f = {
      n: row.n, id: row.id, name: row.nm, kind: row.k, side: row.s, type: row.ty, x: row.x, z: row.z, r: row.r,
      owner, win: null, prog: { team: -1, v: 0 }, contested: false, counts: [0, 0], arcFrac: -1,
    };
    const g = row.t[1];
    const y = game.terrain.heightAt(f.x, f.z);
    f.y = y;
    const grp = new THREE.Group();
    grp.position.set(f.x, y, f.z);
    root.add(grp);
    f.group = grp;
    f.glow = [];                   // materials tinted by the owner
    f.mats = [];                   // every material of this field (disposed with it)
    const tint = (vertexColors = false) => {
      const m = new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors });
      f.glow.push(m); f.mats.push(m); return m;
    };
    f.accentMat = new THREE.MeshBasicMaterial({ color: NEUTRAL, vertexColors: true, side: THREE.DoubleSide });
    f.mats.push(f.accentMat);
    const tower = kit.tower(row.ty, f.accentMat, g);
    grp.add(tower.group);
    f.spin = tower.spin;
    f.towerH = tower.top;
    f.look = tower.look;
    f.model = tower.group.name.replace('tower:', '');
    f.tint = new THREE.Color(NEUTRAL);
    const haloMat = tint(); haloMat.opacity = 0; f.haloMat = haloMat;
    f.halo = new THREE.Mesh(kit.halo, haloMat); f.halo.position.y = tower.top - 1.2; f.halo.renderOrder = 5; grp.add(f.halo);
    const baseMat = tint(); baseMat.opacity = 0.3; f.baseMat = baseMat;
    const baseRing = new THREE.Mesh(geo.baseRing, baseMat); baseRing.rotation.x = -Math.PI / 2; baseRing.position.y = 0.2; baseRing.renderOrder = 3; grp.add(baseRing);
    const beamMat = tint(); beamMat.opacity = 0.3; beamMat.side = THREE.DoubleSide;
    const beam = new THREE.Mesh(geo.beam, beamMat); beam.position.y = tower.top + 40; grp.add(beam); f.beam = beam;
    // The zone: a ring on the level ground, a faint disc while a window is open, and the progress arc inside it.
    const zoneMat = tint(); zoneMat.opacity = 0.55; f.zoneMat = zoneMat;
    const zone = new THREE.Mesh(geo.zone, zoneMat); zone.rotation.x = -Math.PI / 2; zone.position.y = 0.14; zone.renderOrder = 3; grp.add(zone);
    const discMat = tint(); discMat.opacity = 0; f.discMat = discMat;
    const disc = new THREE.Mesh(geo.disc, discMat); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.1; disc.renderOrder = 2; grp.add(disc);
    const arcMat = tint(); arcMat.opacity = 0.85; f.arcMat = arcMat;
    f.arc = new THREE.Mesh(arcGeometry(17.4, 18.6, 0.001), arcMat); f.arc.rotation.x = -Math.PI / 2; f.arc.position.y = 0.17; f.arc.renderOrder = 4; f.arc.visible = false; grp.add(f.arc);
    f.radius = row.r;
    f.pads = row.pads.map(([px, pz, pr]) => ({ x: px, z: pz, r: pr }));
    f.padRings = [];
    const pg = kit.padGeometry();
    for (const [px, pz, pr] of row.pads) {
      const pad = new THREE.Mesh(pg.slab, kit.stone);
      pad.scale.set(pr, 1, pr);
      pad.position.set(px - f.x, game.terrain.heightAt(px, pz) - y - 0.02, pz - f.z);
      pad.receiveShadow = true;
      grp.add(pad);
      const ring = new THREE.Mesh(pg.ring, tint(true)); ring.material.opacity = 0.6;
      ring.scale.set(pr, 1, pr); ring.position.set(px - f.x, pad.position.y + 0.37, pz - f.z); ring.renderOrder = 3; grp.add(ring);
      f.padRings.push({ ring, x: px, z: pz, pad });
    }
    byN.set(f.n, f);
    paint(f);
    return f;
  }

  const rules = padRules({
    fields: () => fieldArr,
    structures: function* structures() { for (const s of game.structures.values()) yield s.data; },
  });

  /** Which pads stand free (every 0.4 s): a built pad dims, a free pad of the holder's team glows while the commander is placing. */
  function paintPads(t) {
    if (t - padAt < 0.4) return;
    padAt = t;
    const taken = new Set();
    for (const s of game.structures.values()) {
      const at = rules.on(s.data);
      if (at) taken.add(`${at.field.n}:${at.field.pads.indexOf(at.pad)}`);
    }
    const placing = game.mode === 'commander' && !!game.commanderCtl?.placing;
    for (const f of byN.values()) {
      f.padRings.forEach((r, i) => {
        const used = taken.has(`${f.n}:${i}`);
        r.used = used;
        r.ring.material.opacity = used ? 0.12 : placing && f.owner === game.team ? 1 : f.owner === game.team ? 0.8 : 0.5;
        r.pad.visible = true;
      });
    }
    const key = [...taken].sort().join();
    if (key !== padKey) { padKey = key; listKey = ''; }
  }

  function paint(f) {
    f.tint.set(colorOf(f.owner));
    for (const m of f.glow) m.color.copy(f.tint);
  }

  const freeField = (f) => {
    root.remove(f.group);
    for (const m of f.mats) m.dispose();
    f.arc.geometry.dispose();
  };

  // ---------------------------------------------------------------- announcements and cues

  const teamLabel = (t) => (t === 0 || t === 1 ? TEAMS[t].short : 'nobody');
  const mineNow = () => (game.spectating ? -1 : game.team === 0 || game.team === 1 ? game.team : -1);

  function renderBanners() {
    const key = queue.items.map((i) => i.id).join();
    if (key === bannerKey) return;
    bannerKey = key;
    bannersEl.replaceChildren();
    const has = queue.items.length > 0;
    hudRoot.classList.toggle('fld-has', has);
    if (!has) hudRoot.style.removeProperty('--fld-hh');
    const t = now();
    for (const b of queue.items) {
      const k = BANNER_KINDS[b.kind];
      const e = h('div', `fld-banner k-${b.kind}`);
      e.style.setProperty('--c', k.color);
      e.style.setProperty('--t', b.team === 0 || b.team === 1 ? TEAMS[b.team].color : k.color);
      e.style.animationDelay = `0s, ${Math.max(0, b.until - t - 0.6).toFixed(2)}s`;
      const ic = h('span', 'ic');
      if (b.type) ic.innerHTML = iconSvg(b.type, 22, 'currentColor');
      else ic.append(h('i'));
      const tx = h('span', 'tx');
      tx.append(h('b', null, b.title), h('small', null, b.sub));
      e.append(ic, tx);
      bannersEl.append(e);
    }
    if (has) hudRoot.style.setProperty('--fld-hh', `${bannersEl.offsetHeight}px`);
  }

  /** Shows a banner (a repeat within a second or two is dropped) and sounds its cue. */
  function announce(b) {
    if (!b) return;
    const item = queue.push(b, now());
    if (!item) return;
    const cue = cueOf(item.kind);
    if (cue) playCue(cue);
    renderBanners();
  }
  const ctx = {
    get mine() { return mineNow(); },
    field: (n) => { const f = byN.get(n); return f ? { name: f.name, type: f.type, owner: f.owner } : null; },
    teamName: teamLabel,
  };

  function setWindow(f, state, left) {
    if (!f.win || f.win.state !== STATE[state]) f.win = { state: STATE[state], until: 0 };
    f.win.until = now() + left;
  }

  /** Is the viewing soldier within `pad` m of the field's zone? */
  function nearZone(f, pad) {
    const p = game.mode === 'soldier' && game.soldier?.alive ? game.soldier.pos : null;
    return !!p && Math.hypot(p.x - f.x, p.z - f.z) <= f.r + pad;
  }

  function applyRows(rows) {
    const seen = new Set();
    for (const [n, st, left, pct, team, con, n0, n1] of rows || []) {
      const f = byN.get(n);
      if (!f) continue;
      seen.add(n);
      setWindow(f, st, left);
      const was = f.prog.v, wasContested = f.contested;
      f.prog = { team, v: pct / 100 };
      f.contested = !!con;
      f.counts = [n0, n1];
      if (was <= 0 && f.prog.v > 0 && team === mineNow() && st !== 0 && nearZone(f, 12)) playCue('field.tick');
      if (f.contested && !wasContested && st !== 0 && now() - (f.conAt ?? -99) > 15) { f.conAt = now(); announce(contestedBanner(f)); }
    }
    for (const f of byN.values()) {
      if (seen.has(f.n)) continue;
      f.win = null; f.contested = false; f.counts = [0, 0]; f.prog = { team: -1, v: 0 };
    }
  }

  // ---------------------------------------------------------------- HUD

  const me = () => (game.mode === 'soldier' && game.soldier?.alive ? game.soldier.pos : null);
  const teamName = (t) => (t === 0 || t === 1 ? TEAMS[t].short : 'nobody');

  const iconEl = (type) => { const e = h('span', 'fld-ico'); e.innerHTML = iconSvg(type, 13, 'currentColor'); return e; };

  function renderList() {
    const fs = [...byN.values()];
    if (!fs.length) { list.hidden = true; return; }
    const t = now();
    const rows = [];
    for (const f of fs) {
      if (!f.win) continue;
      const left = Math.max(0, f.win.until - t);
      rows.push({ f, left, order: f.win.state === 'announced' ? 1 : 0 });
    }
    rows.sort((a, b) => a.order - b.order || a.left - b.left);
    const own = [0, 0];
    for (const f of fs) if (f.owner === 0 || f.owner === 1) own[f.owner]++;
    const nextLine = next ? `${next.announced ? 'Opens' : 'Next window'} in ${fmt(Math.max(0, next.until - t))}` : '';
    const bonus = bonusLines();
    const cmdr = game.mode === 'commander';
    list.classList.toggle('cmdr', cmdr);
    const key = `${cmdr}|${own}|${nextLine}|${bonus.map((b) => b.join('~')).join('|')}|${padKey}|${rows.map((r) => `${r.f.n}${r.f.win.state}${Math.ceil(r.left)}${r.f.owner}`).join()}`;
    if (key === listKey) return;
    listKey = key;
    list.hidden = false;
    list.replaceChildren();
    const head = h('h3');
    head.append(h('span', null, 'Control Fields'), h('b', null, `${own[0]} : ${own[1]}`));
    head.title = `${TEAMS[0].short} ${own[0]} · ${TEAMS[1].short} ${own[1]} of ${fs.length} fields`;
    list.append(head);
    for (const r of rows) {
      const row = h('div', `fld-row ${r.f.win.state === 'announced' ? 'soon' : 'open'}`);
      row.style.setProperty('--c', colorOf(r.f.owner));
      const nm = h('span');
      nm.append(iconEl(r.f.type), document.createTextNode(`${r.f.name} · ${typeName(r.f.type)}`));
      row.append(nm, h('em', null, r.f.win.state === 'announced' ? `opens ${fmt(r.left)}` : r.f.win.state === 'extended' ? `contested +${fmt(r.left)}` : `OPEN ${fmt(r.left)}`));
      list.append(row);
    }
    if (!rows.length) for (const f of fs) {
      const row = h('div', 'fld-row');
      row.style.setProperty('--c', colorOf(f.owner));
      const nm = h('span');
      nm.append(iconEl(f.type), document.createTextNode(`${f.name} · ${typeName(f.type)}`));
      row.append(nm, h('em', null, f.owner < 0 ? 'neutral' : teamName(f.owner)));
      list.append(row);
    }
    if (nextLine) list.append(h('div', 'fld-next', nextLine));
    for (const [cls, text, tip] of bonus) { const e = h('div', `fld-sec ${cls}`, text); if (tip) e.title = tip; list.append(e); }
  }

  const pct = (v) => `${v > 0 ? '+' : '-'}${Math.round(Math.abs(v) * 100)}%`;

  /** What the held fields give the viewer's team (at their weights), both Bulwarks and dominance: [class, text, tooltip] lines. */
  function bonusLines() {
    if (!dom) return [];
    if (game.spectating) { // no side of their own: both Bulwarks and the score
      const all = TEAMS.map((T) => ['', `${T.short} Bulwark: ${dom.bw[T.id] <= 0 ? 'broken' : `-${Math.round(dom.bw[T.id] * 100)}% damage`}`, 'Strongholds take less damage until the enemy holds most of the fields']);
      return [...all, ['', `Dominance ${dom.d[0]} : ${dom.d[1]}`, `Each held field adds 1 point per ${D.every} s`]];
    }
    const mine = game.team, theirs = 1 - mine, out = [];
    const w = dom.fx?.[mine] ?? {};
    const wt = (v) => (v < 0.995 ? ` x${Math.round(v * 100)}%` : '');
    if (w.flux) out.push(['good', `Flux +${(B.flux.perSecond * w.flux).toFixed(1)}/s`, `Flux fields: ${B.flux.perSecond} flux/s each, weighted${wt(w.flux)}`]);
    if (w.forward) out.push(['good', `Respawn ${(B.forward.respawn * w.forward).toFixed(1)} s`, `Forward fields: respawn ${B.forward.respawn} s, relays there build in ${OUT.forwardRelaySeconds} s${wt(w.forward)}`]);
    if (w.salvage) out.push(['good', `Loot drops ${pct(B.salvage.lootChance * w.salvage)}`, `Salvage fields: kill-drop chance ${pct(B.salvage.lootChance)}${wt(w.salvage)}`]);
    if (w.hive) out.push(['good', `Alien XP ${pct(B.hive.alienXp * w.hive)}`, `Hive fields: alien XP ${pct(B.hive.alienXp)}${wt(w.hive)}`]);
    if (w.uplink) out.push(['good', `Uplink: sight ${B.uplink.reveal} m, powers ${pct(B.uplink.powerCooldown * w.uplink)}`, `Uplink fields: enemies within ${B.uplink.reveal} m of a held field are seen, power cooldowns ${pct(B.uplink.powerCooldown)}${wt(w.uplink)}`]);
    if (dom.mj?.[mine]) out.push(['good', 'Majority: +1 perk card', 'Holding most fields: the commander is offered one more perk card']);
    const bw = (r) => (r <= 0 ? 'broken' : `-${Math.round(r * 100)}% damage`);
    out.push([dom.bw[mine] < BW.reduction ? 'warn' : '', `Your Bulwark: ${bw(dom.bw[mine])}`, 'Strongholds take less damage; holding fields wears the enemy\'s Bulwark down (a majority halves it, every field strips it)']);
    out.push([dom.bw[theirs] < BW.reduction ? 'good' : '', `Enemy Bulwark: ${bw(dom.bw[theirs])}`, 'Hold a majority of the fields to halve it, every field to strip it']);
    const held = [dom.d[0], dom.d[1]];
    out.push(['', `Dominance ${held[mine]} : ${held[theirs]}`, `Each held field adds 1 point per ${D.every} s; a supply cache drops on a held field every ${D.cacheEvery} points (next in ${Math.ceil(dom.cd?.[mine] ?? D.cacheEvery)} points)`]);
    return out;
  }

  function renderCap() {
    const p = me();
    let at = null;
    if (p) for (const f of byN.values()) if (f.win && f.win.state !== 'announced' && Math.hypot(p.x - f.x, p.z - f.z) <= f.r) { at = f; break; }
    if (!at) { cap.hidden = true; capKey = ''; return; }
    const left = Math.max(0, at.win.until - now());
    const pct = Math.round(at.prog.v * 100);
    const mine = game.team;
    let title, note;
    if (at.contested) { title = `${at.name}: contested`; note = 'Both teams are in the zone: the bar is frozen. Clear it out.'; }
    else if (at.prog.team >= 0 && at.prog.v > 0) { title = `${teamName(at.prog.team)} capturing ${at.name}: ${pct}%`; note = at.prog.team === mine ? 'Hold the zone.' : 'The enemy is capturing: stand in the zone to undo it.'; }
    else if (at.owner === mine) { title = `${at.name}: yours`; note = 'Stay in the zone to defend it.'; }
    else { title = `Capture ${at.name}`; note = `Stand in the zone: ${at.counts[mine] >= 3 ? 22 : at.counts[mine] === 2 ? 28 : 40} s with ${Math.min(3, Math.max(1, at.counts[mine]))} soldier${at.counts[mine] >= 2 ? 's' : ''}.`; }
    note += at.win.state === 'extended' ? ` Window extended: ${fmt(left)} at most.` : ` Window closes in ${fmt(left)}.`;
    const key = `${at.n}|${title}|${note}|${at.contested}`;
    cap.hidden = false;
    cap.classList.toggle('contested', at.contested);
    cap.style.setProperty('--c', colorOf(at.prog.team >= 0 ? at.prog.team : mine));
    capFill.style.transform = `scaleX(${at.prog.v})`;
    if (key === capKey) return;
    capKey = key;
    capTitle.textContent = title;
    capNote.textContent = note;
  }

  // ---------------------------------------------------------------- minimap

  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  let patched = null;
  if (origDraw && hud.mctx) {
    patched = function patchedDraw() {
      origDraw.call(this);
      try { drawMinimap(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patched;
  }

  const iconPaths = new Map();
  const iconPath = (type) => {
    const key = lookOf(type).icon;
    if (!iconPaths.has(key)) iconPaths.set(key, typeof Path2D === 'function' ? new Path2D(ICONS[key]) : null);
    return iconPaths.get(key);
  };

  function drawMinimap(m) {
    if (!byN.size) return;
    const ctx = m.mctx, N = m.minimap.width, t = performance.now() / 1000;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const f of byN.values()) {
      const [x, y] = m.map(f.x, f.z, N);
      const r = 5.5;
      if (game.vision?.markState(f.x, f.z, f.radius ?? 0) === 'mem') { // U.4: a remembered field: no holder, no window, no progress
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; ctx[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
        ctx.closePath();
        ctx.globalAlpha = 0.55; ctx.strokeStyle = '#8a8fa6'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.globalAlpha = 1;
        continue;
      }
      if (f.win) {
        const live = f.win.state !== 'announced';
        ctx.beginPath();
        ctx.arc(x, y, r + 3 + (live ? 1.5 * Math.sin(t * 5) : 0), 0, Math.PI * 2);
        ctx.strokeStyle = live ? '#ffe08a' : '#9fe8ff';
        ctx.lineWidth = live ? 2 : 1.4;
        if (!live) ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; ctx[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
      ctx.closePath();
      ctx.fillStyle = colorOf(f.owner);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#0d0820';
      ctx.stroke();
      if (f.prog.v > 0 && f.win) {
        ctx.beginPath();
        ctx.arc(x, y, r + 1.4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f.prog.v);
        ctx.strokeStyle = colorOf(f.prog.team); ctx.lineWidth = 2; ctx.stroke();
      }
      const ic = iconPath(f.type);
      if (ic) {
        ctx.save();
        ctx.translate(x - 4.4, y - 4.4); ctx.scale(8.8 / 24, 8.8 / 24);
        ctx.fillStyle = '#0d0820';
        ctx.fill(ic, 'evenodd');
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- frame

  const t0 = now();
  const _c = new THREE.Color(), _con = new THREE.Color(CONTEST);
  function frame() {
    const t = now() - t0;
    const cam = game.camera.position;
    if (queue.prune(now())) renderBanners();
    for (const f of byN.values()) {
      const open = !!f.win && f.win.state !== 'announced';
      const soon = !!f.win && f.win.state === 'announced';
      const prog = open ? f.prog.v : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 11);          // the contested pulse (fast)
      const con = open && f.contested;
      // The owner's colour, flashing to the contest colour while both teams stand in the zone; the capture glow rises with the bar.
      _c.copy(f.tint);
      if (con) _c.lerp(_con, 0.35 + 0.65 * pulse);
      f.zoneMat.color.copy(_c);
      f.arcMat.color.copy(con ? _c : _c.set(colorOf(f.prog.team >= 0 ? f.prog.team : f.owner)));
      _c.copy(f.tint);
      if (con) _c.lerp(_con, 0.35 + 0.65 * pulse);
      const rest = f.owner === 0 || f.owner === 1 ? 0.9 : 0.55;           // an unowned tower is dim and pale
      const level = (rest + 0.9 * prog + (open ? 0.2 : 0) + (con ? 0.6 * pulse : 0)) * f.look.glow;
      f.accentMat.color.copy(_c).multiplyScalar(level);
      f.beam.material.color.copy(_c);
      f.baseMat.color.copy(_c);
      f.baseMat.opacity = 0.3 + 0.5 * prog + (open ? 0.15 : 0);
      f.haloMat.color.copy(prog > 0 && !con ? _c.set(colorOf(f.prog.team)) : _c);
      f.haloMat.opacity = Math.min(0.75, 0.08 * (open ? 1 : 0) + 0.55 * prog + (con ? 0.3 * pulse : 0) + 0.04 * Math.sin(t * 2 + f.n));
      f.halo.scale.setScalar(1 + 0.5 * prog + (con ? 0.25 * pulse : 0));
      f.zoneMat.opacity = open ? 0.9 : soon ? 0.45 + 0.25 * Math.sin(t * 4) : 0.4;
      f.discMat.opacity = open ? 0.1 + 0.05 * Math.sin(t * 3) + (con ? 0.08 * pulse : 0) : 0;
      f.beam.material.opacity = open ? 0.5 + 0.1 * Math.sin(t * 4) + (con ? 0.25 * pulse : 0) : 0.28;
      if (f.spin) f.spin.rotation.y = t * (f.look.spin === 'dish' ? 0.5 : 0.9) + f.n;
      const show = open && f.prog.v > 0;
      f.arc.visible = show;
      if (show) {
        const frac = Math.round(f.prog.v * 50) / 50;
        if (frac !== f.arcFrac) { f.arcFrac = frac; f.arc.geometry.dispose(); f.arc.geometry = arcGeometry(17.4, 18.6, frac); }
      }
      const dx = f.x - cam.x, dz = f.z - cam.z;
      f.group.visible = dx * dx + dz * dz < 900 * 900;
    }
    paintPads(now());
    renderList();
    renderCap();
  }

  // ---------------------------------------------------------------- system interface

  function flash(f, big) {
    const v = game.effects?.vfx;
    if (!v) return;
    try {
      const y = f.y + 0.2, c = colorOf(f.owner);
      v.pulse(f.x, y, f.z, 0.4, big ? 26 : 14, big ? 1.3 : 0.9, c, 0.9, 0.14);
      v.beam([f.x, y, f.z], [f.x, y + 30, f.z], c, big ? 0.9 : 1.5, 0.6, -0.4, 1.5, 0.7);
    } catch { /* look only */ }
  }

  return {
    id: 'fields',

    onWelcome(d) {
      for (const f of byN.values()) freeField(f);
      byN.clear();
      queue.clear(); bannerKey = ''; bannersEl.replaceChildren();
      next = null;
      dom = d?.dom ?? null;
      fieldArr = [];
      game.fieldPads = null;
      if (!d?.f) { list.hidden = cap.hidden = true; return; }
      d.f.forEach((row, i) => build(row, d.o?.[i] ?? -1));
      fieldArr = [...byN.values()];
      game.fieldPads = rules;
      applyRows(d.w);
      if (d.nx) next = { until: now() + d.nx.in, kind: d.nx.kind, announced: !!d.nx.announced };
    },

    /** U.4: fields discovered later (the `disc` event): the rows and their holders, built like the welcome's. */
    onDiscover(d) {
      if (!d?.f) return;
      d.f.forEach((row, i) => { if (!byN.has(row.n)) build(row, d.o?.[i] ?? -1); });
      fieldArr = [...byN.values()].sort((a, b) => a.n - b.n);
      game.fieldPads = rules;
      applyRows(d.w);
      listKey = '';
    },

    onSnap(d) { if (byN.size) applyRows(d?.w); },

    messages: {
      dom(msg) { dom = msg; listKey = ''; },
      fld(msg) {
        // The banner is made from the state before the message is applied (a flip needs the old owner).
        let b = null;
        try { b = bannerForMessage(msg, ctx); } catch { /* never break the HUD */ }
        if (msg.k === 'ann') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) setWindow(f, 0, msg.in); }
          next = { until: now() + msg.in, kind: msg.w, announced: true };
        } else if (msg.k === 'open') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) { setWindow(f, 1, msg.left); flash(f, false); } }
        } else if (msg.k === 'ext') {
          const f = byN.get(msg.f); if (f) { setWindow(f, 2, msg.left); if (now() - (f.conAt ?? -99) <= 15) b = null; else f.conAt = now(); }
        } else if (msg.k === 'close') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) { f.win = null; f.prog = { team: -1, v: 0 }; f.contested = false; } }
        } else if (msg.k === 'flip') {
          const f = byN.get(msg.f);
          if (f) { f.owner = msg.o; f.prog = { team: -1, v: 0 }; paint(f); flash(f, true); }
        } else if (msg.k === 'own') { // U.4: the holder of a field told silently once it is seen again
          const f = byN.get(msg.f);
          if (f) { f.owner = msg.o; paint(f); }
          b = null;
        } else if (msg.k === 'next') {
          next = { until: now() + msg.in, kind: msg.w, announced: false };
        }
        announce(b);
        listKey = '';
      },
    },

    frame,

    /** For tests and the console: the fields as the client knows them. */
    list: () => [...byN.values()].map((f) => ({
      n: f.n, id: f.id, name: f.name, kind: f.kind, type: f.type, model: f.model, x: f.x, z: f.z, owner: f.owner, window: f.win ? f.win.state : null,
      left: f.win ? Math.max(0, f.win.until - now()) : null, progress: f.prog.v, progressTeam: f.prog.team, contested: f.contested, counts: [...f.counts],
    })),
    get state() { return { fields: byN.size, dominance: dom, pads: [...byN.values()].map((f) => f.padRings.map((r) => !!r.used)), bonusLines: bonusLines().map((b) => b[1]), listShown: !list.hidden, banners: queue.items.map((b) => b.kind), capShown: !cap.hidden, capTitle: capTitle.textContent, next: next ? { in: Math.max(0, next.until - now()), kind: next.kind, announced: next.announced } : null }; },

    dispose() {
      if (game.fieldPads === rules) game.fieldPads = null;
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw;
      for (const f of byN.values()) freeField(f);
      for (const g of Object.values(geo)) g.dispose();
      kit.dispose();
      scene.remove(root);
      list.remove(); cap.remove(); bannersEl.remove();
      hudRoot.classList.remove('fld-has'); hudRoot.style.removeProperty('--fld-hh');
      byN.clear();
    },
  };
}
