// Client half of the Duel Yard (shared/game/systems/duel.js, DESIGN §17.19 M.1): the ring, the score, the two action keys and the
// rival's level. Everything else is an ordinary match in aim mode with guard on (systems/guard.js).

import './duel.css';
import * as THREE from 'three';
import { GUARD } from '../../../shared/game/guard-data.js';
import { DUEL_UI as U } from '../guard-ui-data.js';
import { ringWalls } from '../../../shared/game/duel-ring.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export default function duel(game) {
  let S = null;                    // the welcome's data, kept up to date by `duel` messages
  let big = null, bigT = 0, countUntil = 0, onKey = null;
  const built = [];

  // ---------------------------------------------------------------- the ring

  function buildRing(ring) {
    const ground = (x, z) => game.terrain.heightAt(x, z);
    const wallMat = new THREE.MeshStandardMaterial({ color: U.wall.color, roughness: 0.85, metalness: 0.2, emissive: U.wall.glow });
    const lightMat = new THREE.MeshBasicMaterial({ color: U.wall.edge });
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); game.scene.add(m); built.push(m); return m; };
    for (const w of ringWalls(ring, ground)) {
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

  const panel = h('div'), title = h('b', 'dy-title'), score = h('span', 'dy-score'), streak = h('span', 'dy-streak'), foeHp = h('div', 'dy-hp'), pills = h('div', 'dy-levels'), keys = h('div', 'dy-keys');
  panel.id = 'duel-panel';
  const top = h('div', 'dy-top');
  top.append(title, score, streak);
  foeHp.append(h('i'));
  foeHp.title = 'Your rival\'s health';
  panel.append(top, foeHp, pills);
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

  function render() {
    title.textContent = U.text.goal(S.rounds, S.target);
    score.replaceChildren(h('em', 'me', `You ${S.wins[game.team]}`), h('em', 'foe', `${S.wins[1 - game.team]} ${S.levels[S.level - 1]}`));
    streak.textContent = S.streak > 1 ? U.text.streak(S.streak) : '';
    pills.replaceChildren(h('kbd', null, U.level.label), ...S.levels.map((name, i) => {
      const b = h('button', i + 1 === S.level ? 'on' : '', `${i + 1} ${name}`);
      b.type = 'button';
      b.onclick = () => { setLevel(i + 1); b.blur(); };
      return b;
    }));
  }

  function shout(text, tone = '', ms = 900) {
    big.textContent = text;
    big.className = `on ${tone}`;
    clearTimeout(bigT);
    bigT = setTimeout(() => { big.className = tone; }, ms);
  }

  function onDuel(m) {
    Object.assign(S, { level: m.level, wins: m.wins, streak: m.streak, rounds: m.rounds });
    render();
    if (m.k === 'ready') {
      game.soldier.yaw = m.yaw; game.soldier.rig.orbit = 0;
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
      game.helpText = U.text.help;
      game.quickRespawn = true;       // no deploy sheet, no flight back to the base, the saved action bar stays as it is
      game.deathAt = new THREE.Vector3(data.ring.x, game.terrain.heightAt(data.ring.x, data.ring.z), data.ring.z);
      document.body.classList.add('duel-yard');
      game.world.clearing = { x: data.ring.x, z: data.ring.z, r: data.ring.r + U.wall.clear };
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
      const foe = rival(), body = foe && game.bodies.get(foe.id);
      foeHp.firstChild.style.width = `${body?.alive ? Math.max(0, Math.min(100, (body.hp ?? GUARD.hp) / GUARD.hp * 100)) : 0}%`;
      const at = game.actionBar?.server;
      for (const [code, id] of [[U.lunge.code, 'melee.dash'], [U.breaker.code, 'melee.stagger']]) {
        const total = GUARD.cooldowns[id], left = Math.max(0, (at?.get(id) ?? 0) - game.time);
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
