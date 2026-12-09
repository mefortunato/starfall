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

import './fields.css';
import * as THREE from 'three';
import { TEAMS } from '../../../shared/game/data.js';
import { BONUSES as B, BULWARK as BW, DOMINANCE as D, OUTPOSTS as OUT } from '../../../shared/game/fields-data.js';
import { padRules } from '../../../shared/game/field-pads.js';

const NEUTRAL = '#cfe8ff';
const GLYPH = { flux: 'F', forward: 'R', salvage: 'S', hive: 'H', uplink: 'U' };
const TYPE_NAME = { flux: 'Flux', forward: 'Forward', salvage: 'Salvage', hive: 'Hive', uplink: 'Uplink' };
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
  hudRoot.append(list, cap);

  const byN = new Map();
  let dom = null;                   // the last `dom` state
  let fieldArr = [];                // field records for the pad rules
  let padKey = '';
  let padAt = 0;
  let next = null;                  // { until (now() s), kind, announced }
  let listKey = '', capKey = '';
  const geo = {
    base: new THREE.CylinderGeometry(2.6, 3.1, 1.1, 10),
    shaft: new THREE.CylinderGeometry(0.85, 1.45, 1, 10),
    crystal: new THREE.OctahedronGeometry(1.5),
    torus: new THREE.TorusGeometry(1.5, 0.12, 6, 20),
    beam: new THREE.CylinderGeometry(0.45, 0.45, 80, 10, 1, true),
    pad: new THREE.CylinderGeometry(1, 1.06, 0.34, 8),
    padRing: new THREE.RingGeometry(0.8, 1, 32),
    zone: new THREE.RingGeometry(19.2, 20, 96),
    disc: new THREE.CircleGeometry(20, 64),
  };
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a94a8, roughness: 0.5, metalness: 0.35, emissive: 0x1a2230 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x5a6378, roughness: 0.8, metalness: 0.2, emissive: 0x10141c });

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
    f.towerH = g;
    const tint = () => { const m = new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); f.glow.push(m); return m; };
    const base = new THREE.Mesh(geo.base, metal); base.position.y = 0.45; grp.add(base);
    const shaft = new THREE.Mesh(geo.shaft, metal); shaft.scale.y = g; shaft.position.y = g / 2 + 0.6; grp.add(shaft);
    const crystalMat = new THREE.MeshBasicMaterial({ color: NEUTRAL }); f.glow.push(crystalMat); f.crystalMat = crystalMat;
    const crystal = new THREE.Mesh(geo.crystal, crystalMat); crystal.position.y = g + 2.4; grp.add(crystal); f.crystal = crystal;
    for (const ty of [g * 0.35, g * 0.7]) { const t = new THREE.Mesh(geo.torus, tint()); t.rotation.x = Math.PI / 2; t.position.y = ty; t.material.opacity = 0.9; grp.add(t); }
    const beamMat = tint(); beamMat.opacity = 0.3; beamMat.side = THREE.DoubleSide;
    const beam = new THREE.Mesh(geo.beam, beamMat); beam.position.y = g + 40; grp.add(beam); f.beam = beam;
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
    for (const [px, pz, pr] of row.pads) {
      const pad = new THREE.Mesh(geo.pad, padMat);
      pad.scale.set(pr, 1, pr);
      pad.position.set(px - f.x, game.terrain.heightAt(px, pz) - y + 0.17, pz - f.z);
      grp.add(pad);
      const ring = new THREE.Mesh(geo.padRing, tint()); ring.material.opacity = 0.6;
      ring.scale.set(pr, pr, 1); ring.rotation.x = -Math.PI / 2; ring.position.set(px - f.x, pad.position.y + 0.2, pz - f.z); grp.add(ring);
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
    const c = new THREE.Color(colorOf(f.owner));
    for (const m of f.glow) m.color.copy(c);
  }

  function setWindow(f, state, left) {
    if (!f.win || f.win.state !== STATE[state]) f.win = { state: STATE[state], until: 0 };
    f.win.until = now() + left;
  }

  function applyRows(rows) {
    const seen = new Set();
    for (const [n, st, left, pct, team, con, n0, n1] of rows || []) {
      const f = byN.get(n);
      if (!f) continue;
      seen.add(n);
      setWindow(f, st, left);
      f.prog = { team, v: pct / 100 };
      f.contested = !!con;
      f.counts = [n0, n1];
    }
    for (const f of byN.values()) {
      if (seen.has(f.n)) continue;
      f.win = null; f.contested = false; f.counts = [0, 0]; f.prog = { team: -1, v: 0 };
    }
  }

  // ---------------------------------------------------------------- HUD

  const me = () => (game.mode === 'soldier' && game.soldier?.alive ? game.soldier.pos : null);
  const teamName = (t) => (t === 0 || t === 1 ? TEAMS[t].short : 'nobody');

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
    const key = `${own}|${nextLine}|${bonus.map((b) => b.join('~')).join('|')}|${padKey}|${rows.map((r) => `${r.f.n}${r.f.win.state}${Math.ceil(r.left)}${r.f.owner}`).join()}`;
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
      nm.append(h('i'), document.createTextNode(`${r.f.name} · ${TYPE_NAME[r.f.type] ?? r.f.type}`));
      row.append(nm, h('em', null, r.f.win.state === 'announced' ? `opens ${fmt(r.left)}` : r.f.win.state === 'extended' ? `contested +${fmt(r.left)}` : `OPEN ${fmt(r.left)}`));
      list.append(row);
    }
    if (!rows.length) for (const f of fs) {
      const row = h('div', 'fld-row');
      row.style.setProperty('--c', colorOf(f.owner));
      const nm = h('span');
      nm.append(h('i'), document.createTextNode(`${f.name} · ${TYPE_NAME[f.type] ?? f.type}`));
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
      ctx.fillStyle = '#0d0820';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(GLYPH[f.type] ?? '?', x, y + 0.5);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- frame

  const t0 = now();
  function frame() {
    const t = now() - t0;
    const cam = game.camera.position;
    for (const f of byN.values()) {
      const open = !!f.win && f.win.state !== 'announced';
      const soon = !!f.win && f.win.state === 'announced';
      f.zoneMat.opacity = open ? 0.9 : soon ? 0.45 + 0.25 * Math.sin(t * 4) : 0.4;
      f.discMat.opacity = open ? 0.1 + 0.05 * Math.sin(t * 3) : 0;
      f.beam.material.opacity = open ? 0.5 + 0.1 * Math.sin(t * 4) : 0.28;
      f.crystal.rotation.y = t * 0.8;
      f.crystal.position.y = f.towerH + 2.4 + 0.25 * Math.sin(t * 1.6 + f.n);
      const show = open && f.prog.v > 0;
      f.arc.visible = show;
      if (show) {
        const frac = Math.round(f.prog.v * 50) / 50;
        if (frac !== f.arcFrac) { f.arcFrac = frac; f.arc.geometry.dispose(); f.arc.geometry = arcGeometry(17.4, 18.6, frac); }
        f.arcMat.color.set(colorOf(f.prog.team));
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
      for (const f of byN.values()) { root.remove(f.group); f.group.traverse((o) => { if (o.material && o.material !== metal && o.material !== padMat) o.material.dispose(); }); }
      byN.clear();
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

    onSnap(d) { if (byN.size) applyRows(d?.w); },

    messages: {
      dom(msg) { dom = msg; listKey = ''; },
      fld(msg) {
        if (msg.k === 'ann') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) setWindow(f, 0, msg.in); }
          next = { until: now() + msg.in, kind: msg.w, announced: true };
        } else if (msg.k === 'open') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) { setWindow(f, 1, msg.left); flash(f, false); } }
        } else if (msg.k === 'ext') {
          const f = byN.get(msg.f); if (f) setWindow(f, 2, msg.left);
        } else if (msg.k === 'close') {
          for (const n of msg.f || []) { const f = byN.get(n); if (f) { f.win = null; f.prog = { team: -1, v: 0 }; f.contested = false; } }
        } else if (msg.k === 'flip') {
          const f = byN.get(msg.f);
          if (f) { f.owner = msg.o; f.prog = { team: -1, v: 0 }; paint(f); flash(f, true); }
        } else if (msg.k === 'next') {
          next = { until: now() + msg.in, kind: msg.w, announced: false };
        }
        listKey = '';
      },
    },

    frame,

    /** For tests and the console: the fields as the client knows them. */
    list: () => [...byN.values()].map((f) => ({
      n: f.n, id: f.id, name: f.name, kind: f.kind, type: f.type, x: f.x, z: f.z, owner: f.owner, window: f.win ? f.win.state : null,
      left: f.win ? Math.max(0, f.win.until - now()) : null, progress: f.prog.v, progressTeam: f.prog.team, contested: f.contested, counts: [...f.counts],
    })),
    get state() { return { fields: byN.size, dominance: dom, pads: [...byN.values()].map((f) => f.padRings.map((r) => !!r.used)), bonusLines: bonusLines().map((b) => b[1]), listShown: !list.hidden, capShown: !cap.hidden, capTitle: capTitle.textContent, next: next ? { in: Math.max(0, next.until - now()), kind: next.kind, announced: next.announced } : null }; },

    dispose() {
      if (game.fieldPads === rules) game.fieldPads = null;
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw;
      for (const f of byN.values()) f.group.traverse((o) => { if (o.material && o.material !== metal && o.material !== padMat) o.material.dispose(); });
      for (const g of Object.values(geo)) g.dispose();
      metal.dispose(); padMat.dispose();
      scene.remove(root);
      list.remove(); cap.remove();
      byN.clear();
    },
  };
}
