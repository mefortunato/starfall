// Client half of the Duel Yard (shared/game/systems/duel.js, DESIGN §17.19 M.1): the ring, the score, the two action keys and the
// rival's level. Everything else is an ordinary match with guard on (systems/guard.js).

import './duel.css';
import * as THREE from 'three';
import { YARD } from '../../../shared/game/duel-data.js';
import { loadoutOfItems } from '../../../shared/game/services-data.js';
import { makeArsenal } from '../../../shared/game/arsenal.js';
import { UNIT_TIERS, TOP_TIER, unitTier, unitInfo } from '../../../shared/game/units-data.js';
import { EXTRAS } from '../../../shared/game/extras-data.js';
import { EXTRAS_UI } from '../extras-ui-data.js';
import { DUEL_UI as U, GUARD_UI } from '../guard-ui-data.js';
import { ringWalls } from '../../../shared/game/duel-ring.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export default function duel(game) {
  let S = null;                    // the welcome's data, kept up to date by `duel` messages
  let big = null, bigT = 0, countUntil = 0, onKey = null;
  const built = []; let walls = [];

  // ---------------------------------------------------------------- the ring

  function buildRing(ring) {
    for (const w of walls) game.colliders.remove(w);
    for (const m of built.splice(0)) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
    walls = ringWalls(ring, (x, z) => game.terrain.heightAt(x, z));
    const ground = (x, z) => game.terrain.heightAt(x, z);
    const wallMat = new THREE.MeshStandardMaterial({ color: U.wall.color, roughness: 0.85, metalness: 0.2, emissive: U.wall.glow });
    const lightMat = new THREE.MeshBasicMaterial({ color: U.wall.edge });
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); game.scene.add(m); built.push(m); return m; };
    for (const w of walls) {
      game.colliders.add(w);
      const height = w.top - w.y0, box = add(new THREE.BoxGeometry(w.hx * 2, height, w.hz * 2), wallMat);
      box.position.set(w.x, w.y0 + height / 2, w.z); box.rotation.y = w.yaw; box.castShadow = box.receiveShadow = true;
      const edge = add(new THREE.BoxGeometry(w.hx * 2, U.wall.edgeHeight, w.hz * 2.1), lightMat);
      edge.position.set(w.x, w.top + U.wall.edgeHeight / 2, w.z); edge.rotation.y = w.yaw;
    }
    // A thin circle on the ground, half way out: it shows distance and slope.
    const r = ring.r / 2, n = 72, pos = [], idx = [];
    for (let i = 0; i <= n; i++) for (const d of [0, U.floor.width]) {
      const a = i / n * Math.PI * 2, x = ring.x + Math.sin(a) * (r + d), z = ring.z + Math.cos(a) * (r + d);
      pos.push(x, ground(x, z) + 0.05, z);
    }
    for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    add(g, new THREE.MeshBasicMaterial({ color: U.floor.color, transparent: true, opacity: U.floor.opacity, side: THREE.DoubleSide, depthWrite: false }));
  }

  // ---------------------------------------------------------------- the panel

  const panel = h('div'), title = h('b', 'dy-title'), score = h('span', 'dy-score'), streak = h('span', 'dy-streak'), foeHp = h('div', 'dy-hp'), pills = h('div', 'dy-levels'), units = [h('div', 'dy-levels dy-units'), h('div', 'dy-levels dy-units')], keys = h('div', 'dy-keys');
  panel.id = 'duel-panel';
  const top = h('div', 'dy-top');
  top.append(title, score, streak);
  foeHp.append(h('i'));
  foeHp.title = 'Your rival\'s health';
  panel.append(top, foeHp, ...units, pills);
  const keyEl = {};
  for (const [k, name] of [[U.breaker, 'Guard break'], [U.lunge, 'Lunge']]) {
    const e = h('span', 'dy-key'), cd = h('i');
    e.append(h('kbd', null, k.label), h('span', null, name), cd);
    keyEl[k.code] = { e, cd };
    keys.append(e);
  }
  keys.id = 'duel-keys';

  function setLevel(n) {
    S.level = n;
    try { localStorage.setItem('starfall.duelLevel', JSON.stringify(n)); } catch { /* private window */ }
    game.net.send({ t: 'duellevel', n });
    sfx.ui();
  }

  /** Which unit I (0) or my rival (1) fight as. */
  function setUnit(side, tier) {
    const want = [...S.units];
    want[side] = tier;
    try { localStorage.setItem('starfall.duelUnits', JSON.stringify(want)); } catch { /* private window */ }
    game.net.send({ t: 'duelunits', me: want[0], foe: want[1] });
    sfx.ui();
  }

  /** What I (0) or my rival (1) fight with besides the blade: { prof, rank } or null. */
  function setExtra(side, e) {
    const want = [...S.extras];
    want[side] = e;
    try { localStorage.setItem('starfall.duelExtras', JSON.stringify(want)); } catch { /* private window */ }
    game.net.send({ t: 'duelextras', me: want[0], foe: want[1] });
    sfx.ui();
  }
  const PROFS = [null, ...Object.keys(EXTRAS)], profName = (id) => game.professionName?.(id) ?? id[0].toUpperCase() + id.slice(1);
  const nextExtra = (side) => { const e = S.extras[side], p = PROFS[(PROFS.indexOf(e?.prof ?? null) + 1) % PROFS.length]; setExtra(side, p && { prof: p, rank: e?.rank ?? 1 }); };
  function extraPills(side) {
    const e = S.extras[side], b = h('button', e ? 'on' : '', e ? `${profName(e.prof)} · ${EXTRAS[e.prof].name}` : EXTRAS_UI.text.none);
    b.type = 'button'; b.onclick = () => { nextExtra(side); b.blur(); };
    b.title = e ? EXTRAS[e.prof].ranks.slice(0, e.rank).map((r) => `${r.name}: ${r.text}`).join('\n') : '';
    return [h('kbd', null, EXTRAS_UI.pick[side].label), b, ...(e ? EXTRAS_UI.ranks.map((name, i) => {
      const r = h('button', e.rank === i + 1 ? 'on' : '', name);
      r.type = 'button'; r.title = `${EXTRAS[e.prof].ranks[i].name}: ${EXTRAS[e.prof].ranks[i].text}`;
      r.onclick = () => { setExtra(side, { ...e, rank: i + 1 }); r.blur(); };
      return r;
    }) : [])];
  }

  /** Metres between the two when a round starts. */
  function setGap(n) {
    try { localStorage.setItem('starfall.duelGap', JSON.stringify(n)); } catch { /* private window */ }
    game.net.send({ t: 'duelgap', n });
    sfx.ui();
  }

  /** My hands get what the match gave me. */
  function arm() {
    const s = game.soldier;
    if (!s.arsenal || !S.items || (`${s.arsenal.items}` === `${S.items}` && !s.arsenal.reserve)) return;
    s.arsenal = makeArsenal({ ...loadoutOfItems(S.items), limited: true }, s.stats);
    s.viewModel.set(s.arsenal.cur);
    game.actionBar?.refreshLayout();
  }

  function render() {
    title.textContent = U.text.goal(S.rounds, S.target);
    score.replaceChildren(h('em', 'me', `You ${S.wins[game.team]}`), h('em', 'foe', `${S.wins[1 - game.team]} ${S.levels[S.level - 1]}`));
    streak.textContent = S.streak > 1 ? U.text.streak(S.streak) : '';
    pills.replaceChildren(h('kbd', null, U.level.label), ...S.levels.map((name, i) => {
      const b = h('button', i + 1 === S.level ? 'on' : '', `${i + 1} ${name}`);
      b.type = 'button';
      b.onclick = () => { setLevel(i + 1); b.blur(); };
      return b;
    }), h('i', 'dy-gap'), h('kbd', null, U.gap.label), ...YARD.gaps.map((n) => {
      const b = h('button', n === S.gap ? 'on' : '', U.text.apart(n));
      b.type = 'button'; b.title = 'How far apart a round starts';
      b.onclick = () => { setGap(n); b.blur(); };
      return b;
    }));
    const races = [game.race.id, game.roster.get(rival()?.id)?.race ?? 'terran'];
    units.forEach((row, side) => row.replaceChildren(h('kbd', null, (side ? U.foeUnit : U.unit).label), h('span', side ? 'foe' : 'me', side ? U.text.foe : U.text.you), ...UNIT_TIERS.map((T) => {
      const info = unitInfo(races[side], T.tier), b = h('button', S.units[side] === T.tier ? 'on' : '', `${info.name} · ${T.style}`);
      b.type = 'button'; b.title = `${info.weapon}: ${info.text}`;
      b.onclick = () => { setUnit(side, T.tier); b.blur(); };
      return b;
    }), h('i', 'dy-gap'), ...extraPills(side)));
  }

  function shout(text, tone = '', ms = 900) {
    big.textContent = text;
    big.className = `on ${tone}`;
    clearTimeout(bigT);
    bigT = setTimeout(() => { big.className = tone; }, ms);
  }

  function onDuel(m) {
    Object.assign(S, { level: m.level, units: m.units ?? S.units, extras: m.extras ?? S.extras, wins: m.wins, streak: m.streak, rounds: m.rounds, gap: m.gap ?? S.gap, items: m.items ?? S.items });
    if (m.r && m.r !== S.ring.r) { S.ring = { ...S.ring, r: m.r }; buildRing(S.ring); }
    game.duelExtras = S.extras;
    render();
    if (m.k === 'ready') {
      game.systems.find((s) => s.id === 'extras')?.clear();
      arm();
      game.soldier.yaw = m.yaw;
      game.systems.find((s) => s.id === 'guard')?.clear();
      if (game.stamina) game.stamina.reset();
      countUntil = performance.now() + (m.until - game.time) * 1000;
    } else if (m.k === 'fight') { countUntil = 0; shout(U.text.fight, 'good', 700); sfx.engage(); }
    else shout(m.winner === null ? U.text.double : m.winner === game.team ? U.text.won : U.text.lost, m.winner === game.team ? 'good' : 'bad', 2000);
  }

  const rival = () => [...game.roster.values()].find((p) => p.id !== game.myId && p.role === 'soldier' && p.team !== game.team);

  function onDown(e) {
    if (game.disposed || game.chatting || e.repeat || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    if (e.code === U.level.code) { setLevel(S.level % S.levels.length + 1); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.code === U.gap.code) { setGap(YARD.gaps[(YARD.gaps.indexOf(S.gap) + 1) % YARD.gaps.length]); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const side = [U.unit.code, U.foeUnit.code].indexOf(e.code);
    if (side >= 0) { setUnit(side, S.units[side] % TOP_TIER + 1); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const x = EXTRAS_UI.pick.findIndex((k) => k.code === e.code);
    if (x >= 0) {
      const c = S.extras[x];
      if (!e.shiftKey) nextExtra(x); else if (c) setExtra(x, { ...c, rank: c.rank % 3 + 1 });
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (e.code !== U.lunge.code && e.code !== U.breaker.code) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const foe = rival();
    if (foe && game.mode === 'soldier') game.net.send({ t: 'action', id: e.code === U.lunge.code ? 'melee.dash' : 'melee.stagger', target: `p${foe.id}` });
  }

  return {
    id: 'duel',

    onWelcome(data) {
      if (!data) return;
      S = { ...data };
      game.duelExtras = S.extras;
      game.helpText = U.text.help;
      game.myBody?.setProfession?.(null);   // seen from behind, a banner on my own back would hide the rival
      game.freeView = true;           // a duel may be watched from behind: the wheel zooms (systems/aim.js)
      const rig = game.soldier.rig, cam = GUARD_UI.camera;
      rig.zoomTarget = rig.dist = cam.zoom; rig.shoulder = cam.shoulder; rig.pitch = cam.pitch;
      game.quickRespawn = true;       // no deploy sheet, no flight back to the base, the saved action bar stays as it is
      game.deathAt = new THREE.Vector3(data.ring.x, game.terrain.heightAt(data.ring.x, data.ring.z), data.ring.z);
      document.body.classList.add('duel-yard');
      game.world.clearing = { x: data.ring.x, z: data.ring.z, r: Math.max(...YARD.gaps) / 2 + YARD.room + U.wall.clear };        // for the widest ring: the ground is drawn once
      buildRing(data.ring);
      big = h('div'); big.id = 'duel-shout';
      placePanel(panel, 'duel-panel'); placePanel(keys, 'duel-keys');
      document.getElementById('hud').append(big);
      onKey = onDown;
      window.addEventListener('keydown', onKey, true);
      render();
    },

    messages: { duel: onDuel },

    /** The countdown, and the two actions' cooldowns as the match last said. */
    frame() {
      if (!S) return;
      const now = performance.now();
      if (countUntil) {
        const left = Math.ceil((countUntil - now) / 1000);
        if (left > 0) { big.textContent = `${left}`; big.className = 'on'; }
      }
      const foe = rival(), body = foe && game.bodies.get(foe.id), full = YARD.hp + unitTier(S.units[1]).hp;
      foeHp.firstChild.style.width = `${body?.alive ? Math.max(0, Math.min(100, (body.hp ?? full) / full * 100)) : 0}%`;
      const at = game.actionBar?.server;
      for (const [code, id] of [[U.lunge.code, 'melee.dash'], [U.breaker.code, 'melee.stagger']]) {
        const total = unitTier(S.units[0]).cooldowns[id], left = Math.max(0, (at?.get(id) ?? 0) - game.time);
        keyEl[code].cd.style.width = `${Math.min(100, left / total * 100)}%`;
        keyEl[code].e.classList.toggle('wait', left > 0);
      }
    },

    dispose() {
      if (onKey) window.removeEventListener('keydown', onKey, true);
      clearTimeout(bigT);
      document.body.classList.remove('duel-yard');
      panel.remove(); keys.remove(); big?.remove();
      for (const m of built) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
    },
  };
}
