// Client half of the feints (shared/game/systems/feint.js, DESIGN §17.27): the Echoes, drawn with the look of the soldier whose run they replay, and the
// commander's Feint button (key J). Your own Echoes, and the enemy's once your team has seen through them, wear a holo shell.
// Receives welcome.sys.feint, `fnt` and snap.sys.feint; sends `feint`. Published as game.feintUi { key(code), press() }.

import * as THREE from 'three';
import './war-room.css';
import { getRace } from '../../../shared/races.js';
import { FEINT } from '../../../shared/game/feint-data.js';
import { PROFESSIONS } from '../../../shared/game/professions-data.js';
import { TEAMS } from '../../../shared/game/data.js';
import { unitInfo, tierOfWeapon, unitTier } from '../../../shared/game/units-data.js';
import { makeCharacter } from '../q-character.js';
import { gunModel } from '../viewmodel.js';
import { SnapshotBuffer } from '../interp.js';
import { COLORS, SIZES } from '../minimap-data.js';
import { ECHO_VIEW as V, FEINT_UI as U } from '../gambits-data.js';
import { WAR_KEYS } from '../war-room-data.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function feint(game) {
  const echoes = new Map();   // id -> { id, pid, team, body, snap, holo, seen, at, race, name }
  let st = { ready: 0, n: 0, need: FEINT.rec.minTracks, on: 0 };
  const holoGeo = new THREE.CapsuleGeometry(0.7, 1.3, 3, 10), holoMat = new THREE.MeshBasicMaterial({ color: V.holo, transparent: true, opacity: 0.35, wireframe: true, depthWrite: false });

  function make([id, x, z, yaw, pid, weapon, team]) {
    const who = game.roster.get(pid), race = getRace(who?.race);
    const ally = team === game.team;
    const body = makeCharacter(race.id, who?.color ?? TEAMS[team].color, ally || game.spectating ? who?.name ?? null : null, { seed: pid, look: who?.look, worn: game.wornGear?.get(pid) ?? {}, prof: who?.prof, cosmetics: who?.cosmetics });
    body.setWeapon(gunModel(weapon, team));
    body.group.position.set(x, game.terrain.heightAt(x, z), z);
    const holo = new THREE.Mesh(holoGeo, holoMat);
    holo.position.y = race.height / 2;
    body.group.add(holo);
    game.scene.add(body.group);
    const e = { id, pid, team, body, holo, snap: new SnapshotBuffer(), race, unit: tierOfWeapon(weapon) || 1, name: who?.name ?? 'Soldier', prof: who?.prof, bot: who?.bot, x, z };
    echoes.set(id, e);
    void yaw;
    return e;
  }
  function gone(e, fade) {
    echoes.delete(e.id);
    game.scene.remove(e.body.group);
    e.body.group.remove(e.holo);
    e.body.dispose();
    if (fade) { const y = game.terrain.heightAt(e.x, e.z); game.effects.vfx.pulse(e.x, y + 1, e.z, 0.3, 2.2, 0.5, V.holo, 0.9, 0.1); }
  }

  const commander = () => game.mode === 'commander';
  function press() { game.net.send({ t: 'feint' }); sfx.ui(); }
  game.feintUi = { get state() { return st; }, press, key(code) { if (code !== WAR_KEYS.feint || !commander()) return false; press(); return true; } };

  // The button joins the powers of the command bar, after the Assault button.
  const btn = el('button', 'bb wr-assault'), label = el('b', null, U.label), cost = el('span');
  btn.append(el('kbd', null, U.key), label, cost);
  btn.dataset.gambit = 'feint';
  btn.title = U.tip(FEINT.cost, FEINT.echoes);
  btn.onclick = press;
  const hud = game.hud, orig = hud?.commandBar;
  const patched = function patchedCommandBar() { orig.call(this); const box = document.getElementById('cmd-powers'); if (box && !btn.isConnected) box.append(btn); };
  if (orig) hud.commandBar = patched;
  function button() {
    const wait = Math.max(0, Math.ceil(st.ready - game.time)), few = st.n < st.need;
    const text = st.on ? U.on : wait ? `${wait} s` : few ? U.runs(st.n, st.need) : `◆ ${FEINT.cost}`;
    if (cost.textContent !== text) cost.textContent = text;
    btn.classList.toggle('on', !!st.on);
    btn.classList.toggle('locked', !st.on && (wait > 0 || few));
    btn.classList.toggle('poor', !st.on && game.flux < FEINT.cost);
    if (!btn.isConnected) document.getElementById('cmd-powers')?.append(btn);
  }

  // The enemy's Echoes show on the minimap like its soldiers; my own as rings.
  const origMap = hud?.drawMinimap;
  let patchedMap = null;
  if (origMap && hud.mctx) {
    patchedMap = function patchedMinimap() { origMap.call(this); try { minimap(this); } catch { /* never break the HUD */ } };
    hud.drawMinimap = patchedMap;
  }
  function minimap(hh) {
    const ctx = hh.mctx, N = hh.minimap.width, s = hh.mmScale || 1;
    for (const e of echoes.values()) {
      const [x, y] = hh.map(e.x, e.z, N), known = e.team === game.team || e.seen || game.spectating;
      ctx.beginPath(); ctx.arc(x, y, known ? V.minimap : SIZES.enemy * s, 0, Math.PI * 2);
      if (known) { ctx.lineWidth = 1.4; ctx.strokeStyle = V.holo; ctx.stroke(); } else { ctx.fillStyle = COLORS.enemy; ctx.fill(); ctx.lineWidth = SIZES.dotOutline * s; ctx.strokeStyle = COLORS.enemyEdge; ctx.stroke(); }
    }
  }

  return {
    id: 'feint',
    onWelcome(d) { for (const e of [...echoes.values()]) gone(e, false); if (d) st = d; },
    messages: { fnt(m) { if (m.seen) { for (const e of echoes.values()) if (e.team !== game.team) e.seen = true; } else st = m; } },
    onSnap(rows) {
      const now = performance.now();
      for (const r of rows ?? []) {
        const e = echoes.get(r[0]) ?? make(r);
        e.at = now; e.seen = !!r[7];
        e.snap.push(now, { x: r[1], y: game.terrain.heightAt(r[1], r[2]), z: r[2], r: r[3], pi: 0, a: 0 });
      }
    },
    /** Under the crosshair they are what they look like: soldiers. */
    targets() {
      return [...echoes.values()].map((e) => ({
        id: e.id, name: e.name, kind: 'soldier', team: e.team, x: e.x, y: game.terrain.heightAt(e.x, e.z), z: e.z, radius: e.race.radius, height: e.race.height,
        hp: 1, max: e.race.hp + unitTier(e.unit).hp,
        sub: `${TEAMS[e.team].short}${e.bot ? ' · bot' : ''}${PROFESSIONS[e.prof] ? ` · ${PROFESSIONS[e.prof].name}` : ''} · ${e.race.name || e.race.id} ${unitInfo(e.race.id, e.unit).name}`,
      }));
    },
    frame(dt) {
      const now = performance.now();
      for (const e of [...echoes.values()]) {
        if (now - e.at > V.staleAfter) { gone(e, true); continue; }
        const s = e.snap.sample(now);
        if (!s) continue;
        e.x = s.x; e.z = s.z;
        e.body.group.position.set(s.x, game.terrain.heightAt(s.x, s.z), s.z);
        e.body.group.rotation.set(0, s.r + Math.PI, 0);
        e.body.animate(dt, 0, false, { real: true, groundAt: game.groundAt, pitch: 0 });
        e.holo.visible = e.team === game.team || e.seen || game.spectating;
      }
      if (commander()) button();
    },
    dispose() {
      if (hud && hud.commandBar === patched) hud.commandBar = orig;
      if (hud && patchedMap && hud.drawMinimap === patchedMap) hud.drawMinimap = origMap;
      for (const e of [...echoes.values()]) gone(e, false);
      holoGeo.dispose(); holoMat.dispose();
      btn.remove();
      delete game.feintUi;
    },
    get state() { return { ...st, echoes: [...echoes.values()].map((e) => ({ id: e.id, team: e.team, x: e.x, z: e.z, name: e.name, holo: e.holo.visible })), button: btn.isConnected ? cost.textContent : null }; },
  };
}
