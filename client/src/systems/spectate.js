// Client-only system: watching a match without a seat (DESIGN §17.23). It owns the spectator's camera (behind a player, or free), the
// keys and the mouse, and the spectator's screen: both teams' soldiers at the sides, a card for the one followed, and a badge that says how
// far behind the match the picture is. It runs only when the welcome is a spectator's (systems/index.js spectatorSystems) and sends nothing.
//
// Its key listener is a capture-phase one right after the game menu's, so the keys it does not use never reach a player's own tools
// (inventory, chat). Numbers and words: spectate-data.js; the maths: spectate-logic.js.

import './spectate.css';
import { SPECTATE_VIEW as V, SPECTATE_TEXT as T } from '../spectate-data.js';
import { fieldOrder, stepPlayer, nextFilter, keyOf, placeOfKey, wheelFactor, turn, flyStep } from '../spectate-logic.js';
import { createFollowCam } from '../follow-cam.js';
import { createReplayBar } from '../replay-bar.js';
import { TEAMS, WEAPONS } from '../../../shared/game/data.js';
import { PROFESSIONS } from '../../../shared/game/professions-data.js';
import { getRace } from '../../../shared/races.js';
import { LOOK } from '../look-data.js';
import { placePanel } from '../hud-layout.js';
import { commandFor } from '../keybinds.js';
import { sfx } from '../sfx.js';

const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;
const PASS = new Set(['minimapTurn', 'minimapZoom', 'keybinds']);   // a player's keys that mean the same here
const FLY = { KeyW: ['fwd', 1], ArrowUp: ['fwd', 1], KeyS: ['fwd', -1], ArrowDown: ['fwd', -1], KeyD: ['right', 1], KeyA: ['right', -1], KeyE: ['up', 1], KeyQ: ['up', -1] };
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const set = (e, text) => { if (e.textContent !== text) e.textContent = text; };

export default function spectate(game) {
  let mode = 'follow';            // 'follow' | 'free'
  let who = null;                 // the player followed (kept while in the free camera)
  let team = null;                // which team is cycled through: 0, 1, null = both
  let missing = 0, holdUntil = 0, uiT = 0;
  let captured = false;           // the mouse turns the view
  const held = new Set();
  const rig = createFollowCam(game);
  const replay = game.net.replay ?? null;   // a saved battle (client/src/net.js startReplay), with its own controls on the card
  const free = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: -0.6, speed: V.free.speed };
  let shown = { pos: [0, 0, 0], yaw: 0, pitch: 0 };   // what the camera shows now
  const ground = (x, z) => game.terrain.heightAt(x, z);
  const order = () => fieldOrder(game.roster.values());

  // ---------------------------------------------------------------- whom to follow

  function follow(id) {
    if (id == null || !game.roster.has(id)) return false;
    if (id !== who) { who = id; rig.cut(); }
    mode = 'follow'; missing = 0; uiT = 0;
    return true;
  }
  function step(dir) {
    const list = order(), id = stepPlayer(list, who, dir, team);
    if (id === who && mode === 'follow') return;
    if (follow(id)) sfx.ui();
  }
  function pick(i) { const r = order()[i]; if (r && follow(r.id)) sfx.ui(); }
  /** The first one to show: a person if there is one on the field. */
  function first() {
    const up = order().filter((r) => r.alive);
    return (up.find((r) => !r.bot) ?? up[0])?.id ?? null;
  }

  function fly(on) {
    if (!on) { if (!follow(who ?? first())) return; } else {
      mode = 'free';
      [free.x, free.y, free.z] = shown.pos;
      free.yaw = shown.yaw; free.pitch = shown.pitch;
      free.vx = free.vy = free.vz = 0;
    }
    uiT = 0;
    sfx.ui();
  }

  // ---------------------------------------------------------------- mouse and keys

  const unbind = [];
  const on = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); unbind.push(() => t.removeEventListener(type, fn, opts)); };
  const release = () => { held.clear(); captured = false; game.controls.unlock(); };

  on(game.canvas, 'mousedown', (e) => {
    if (game.mode !== 'spectate') return;
    if (!captured) { captured = true; game.controls.lock(); return; } // the first click only takes the mouse
    if (e.button === 0) step(1); else if (e.button === 2) step(-1);
  });
  on(document, 'mousemove', (e) => {
    if (!captured || (game.controls.noLock && e.target !== game.canvas)) return;
    if (mode === 'free') { turn(free, e.movementX, e.movementY, V.free); return; }
    rig.look(e.movementX, e.movementY);
  });
  on(document, 'pointerlockchange', () => { if (!document.pointerLockElement) captured = false; uiT = 0; });
  on(game.canvas, 'wheel', (e) => {
    if (game.mode !== 'spectate') return;
    e.preventDefault();
    if (mode === 'free') free.speed = Math.max(V.free.min, Math.min(V.free.max, free.speed * wheelFactor(-e.deltaY, V.free.wheelStep)));
    else rig.zoom(e.deltaY);
  }, { passive: false });
  on(window, 'blur', () => held.clear());
  on(window, 'keyup', (e) => held.delete(e.code));
  on(window, 'keydown', (e) => {
    if (game.disposed || TYPING.test(e.target?.tagName || '') || e.target?.isContentEditable || game.keybindScreen?.isOpen) return;
    if (e.ctrlKey || e.metaKey || /^F\d+$/.test(e.code) || PASS.has(commandFor(game.controls.bindings, e))) return;
    if (e.code === 'Tab' || e.code === 'Semicolon') return;                        // the scoreboard (game.js)
    if (e.code === 'Escape') { if (captured && game.controls.noLock) { release(); e.preventDefault(); e.stopImmediatePropagation(); } return; } // the game menu
    if (e.target?.closest?.('#endscreen')) return;                                 // its buttons
    e.stopImmediatePropagation();
    if (game.mode !== 'spectate') return;
    e.preventDefault();
    held.add(e.code);
    if (e.repeat) return;
    if (replay && bar.key(e.code)) return;
    if (e.code === 'Enter' || e.code === 'KeyT') { if (game.net.online) { held.clear(); game.openChat(false); } return; } // to everybody, marked as a spectator (server/spectate.js)
    if (e.code === 'Space') fly(mode === 'follow');
    else if (e.code === 'ArrowRight') step(1);
    else if (e.code === 'ArrowLeft') step(-1);
    else if (e.code === 'KeyF') {
      team = nextFilter(team); uiT = 0;
      if (team !== null && mode === 'follow' && game.roster.get(who)?.team !== team) step(1); else sfx.ui();
    } else if (placeOfKey(e.code) >= 0) pick(placeOfKey(e.code));
  }, true);

  // ---------------------------------------------------------------- the camera

  const keysNow = () => {
    const k = { fwd: 0, right: 0, up: 0, fast: held.has('ShiftLeft') || held.has('ShiftRight') };
    for (const code of held) if (FLY[code]) { const [axis, v] = FLY[code]; k[axis] = Math.max(-1, Math.min(1, k[axis] + v)); }
    return k;
  };

  function camera(cam, dt) {
    const r = game.roster.get(who), b = game.bodies.get(who);
    if (mode === 'follow' && (!r || !b || r.role === 'commander')) { // nobody yet, or they left, or took command
      missing += dt;
      if (missing > V.lostAfter) follow(stepPlayer(order(), who, 1, team) ?? first());
    }
    if (mode === 'free') {
      flyStep(free, keysNow(), dt, { ground, radius: game.map.radius });
      shown = { pos: [free.x, free.y, free.z], yaw: free.yaw, pitch: free.pitch };
    } else if (r && b) {
      shown = rig.step(r, b, dt);
    } else if (who === null) { // an empty field: look over the map until somebody deploys
      const s = game.strongholdOf(0)?.data ?? game.map.bases[0];
      shown = { pos: [s.x + 40, ground(s.x, s.z) + 40, s.z + 40], yaw: Math.PI / 4, pitch: -0.6 };
    }
    cam.position.set(...shown.pos);
    cam.rotation.set(shown.pitch, shown.yaw, 0, 'YXZ');
    // High up the soldier's haze would hide the battle: it thins out towards the commander's.
    const k = Math.min(1, Math.max(0, (shown.pos[1] - ground(shown.pos[0], shown.pos[2]) - 8) / 50)), a = LOOK.fog.soldier, c = LOOK.fog.commander;
    game.scene.fog.near = a.near + (c.near - a.near) * k; game.scene.fog.far = a.far + (c.far - a.far) * k;
  }

  // ---------------------------------------------------------------- the screen

  const badge = h('div', 'spc-badge');
  placePanel(badge, 'spectate-badge');
  const card = h('div', 'spc-card'), cTop = h('div', 'spc-top'), cName = h('b'), cSub = h('small'), cBar = h('div', 'spc-bar'), cFill = h('i'), cHp = h('span');
  const cMeta = h('div', 'spc-meta'), cKeys = h('div', 'spc-keys'), cLook = h('div', 'spc-look', T.look);
  cTop.append(cName, cSub); cBar.append(cFill, cHp);
  const bar = replay ? createReplayBar(replay) : null;
  card.append(...(bar ? [bar.el] : []), cLook, cTop, cBar, cMeta, cKeys);
  placePanel(card, 'spectate-card');
  const lists = TEAMS.map((def) => {
    const box = h('div', 'spc-team'), head = h('h3'), flux = h('em'), rows = h('div', 'spc-rows');
    box.style.setProperty('--c', def.color);
    head.append(h('span', null, def.short), flux);
    box.append(head, rows);
    placePanel(box, `spectate-team${def.id}`);
    return { box, flux, rows, made: new Map() };
  });

  function rowOf(L, id) {
    let r = L.made.get(id);
    if (!r) {
      const el = h('button', 'spc-row'), key = h('kbd'), name = h('b'), kd = h('small'), bar = h('i');
      el.type = 'button';
      el.append(key, name, kd, bar);
      el.onclick = () => { el.blur(); if (game.roster.get(id)?.role !== 'commander' && follow(id)) sfx.ui(); };
      r = { el, key, name, kd, bar };
      L.made.set(id, r);
    }
    return r;
  }
  /** Full health as far as it is known: the unit's, or more if they were seen with more (perks and gear are not sent). */
  const maxOf = (id, b) => Math.round(game.targeting.playerMax(id, getRace(game.roster.get(id)?.race), b.hp));
  const hpOf = (id) => { const b = game.bodies.get(id); return !b?.alive ? 0 : b.hp === undefined ? 1 : Math.max(0, Math.min(1, b.hp / maxOf(id, b))); };

  function render() {
    const now = performance.now(), delay = game.spectating.delay, on = game.mode === 'spectate';
    if (holdUntil) set(badge, T.hold(Math.max(0, Math.ceil((holdUntil - now) / 1000)))); else set(badge, replay ? T.replay(replay.title) : delay ? T.behind(delay) : T.live);
    badge.classList.toggle('hold', !!holdUntil);
    card.hidden = !on;
    const list = order();
    for (const L of lists) {
      const t = lists.indexOf(L), mine = [...list.filter((r) => r.team === t), ...[...game.roster.values()].filter((r) => r.team === t && r.role === 'commander')];
      L.box.hidden = !on;
      L.box.classList.toggle('off', team !== null && team !== t);
      set(L.flux, `◆ ${game.bothFlux?.[t] ?? game.teamInfo[t]?.flux ?? 0}`);
      const els = mine.map((r) => {
        const row = rowOf(L, r.id), cmd = r.role === 'commander';
        set(row.key, cmd ? '★' : keyOf(list.indexOf(r)));
        set(row.name, r.name);
        set(row.kd, cmd ? T.commander : `${r.kills} / ${r.deaths}`);
        row.bar.style.width = `${cmd ? 0 : hpOf(r.id) * 100}%`;
        row.el.classList.toggle('on', mode === 'follow' && r.id === who);
        row.el.classList.toggle('down', !cmd && !r.alive);
        row.el.classList.toggle('person', !r.bot);
        return row.el;
      });
      if (els.length !== L.rows.children.length || els.some((e, i) => L.rows.children[i] !== e)) L.rows.replaceChildren(...els);
      for (const id of [...L.made.keys()]) if (!game.roster.has(id)) L.made.delete(id);
    }
    if (!on) return;
    const r = game.roster.get(who), b = game.bodies.get(who), is = mode === 'follow' && r && b;
    set(cName, is ? r.name : mode === 'free' ? T.free : T.nobody);
    cName.style.color = is ? TEAMS[r.team].color : '';
    set(cSub, is ? [getRace(r.race).name, PROFESSIONS[r.prof]?.name, TEAMS[r.team].name].filter(Boolean).join(' · ') : '');
    cBar.hidden = !is;
    if (is) { cFill.style.width = `${hpOf(who) * 100}%`; set(cHp, b.alive ? `${Math.ceil(b.hp ?? maxOf(who, b))} / ${maxOf(who, b)}` : T.down); }
    set(cMeta, is ? `${WEAPONS[b.weapon]?.name ?? ''} · ${r.kills} kills, ${r.deaths} deaths` : mode === 'free' ? `${Math.round(free.speed)} m/s` : '');
    bar?.render();
    set(cKeys, `${mode === 'free' ? T.keysFree : T.keysFollow}${replay ? T.keysReplay : game.net.online ? T.keysChat : ''}${team === null ? '' : ` · ${T.filter.team(TEAMS[team].short)}`}`);
    cLook.hidden = captured;
  }

  const ctl = {
    camera,
    /** Is the match still on screen (not the end screen)? Then the health bars are drawn. */
    get live() { return game.mode === 'spectate'; },
    get mode() { return mode; },
    get who() { return who; },
    get team() { return team; },
    get shown() { return shown; },
    get yaw() { return shown.yaw; },
    follows: (id) => mode === 'follow' && id === who,
    follow, step, fly,
    /** What the viewer looks at, and putting it back: a jump in a replay builds a new scene (main.js). */
    save: () => ({ mode, who, team, captured, dist: rig.dist, free: { ...free } }),
    restore(s) {
      team = s.team; rig.dist = s.dist; captured = s.captured;
      if (s.who != null) follow(s.who);
      if (s.mode === 'free') { mode = 'free'; Object.assign(free, s.free, { vx: 0, vy: 0, vz: 0 }); }
      uiT = 0;
    },
    /** The minimap: centred on who or what is watched. */
    mapSubject: () => {
      const b = mode === 'follow' && game.bodies.get(who);
      return { pos: b ? b.pos : { x: shown.pos[0], z: shown.pos[2] }, yaw: shown.yaw, shown: true };
    },
    /** A click on the minimap: the free camera goes there. */
    flyTo(x, z) {
      if (mode !== 'free') fly(true);
      const back = V.free.mapHeight;                 // so that the place clicked is in the middle of the picture
      free.pitch = -Math.PI / 4;
      free.x = x + Math.sin(free.yaw) * back; free.z = z + Math.cos(free.yaw) * back; free.y = ground(x, z) + back;
    },
    /** The server holds the broadcast for `s` seconds: a person joined a match that was shown live. */
    hold(s) { holdUntil = performance.now() + s * 1000; game.spectating.delay = s; uiT = 0; },
  };
  game.spectateCtl = ctl;

  return {
    id: 'spectate',
    onSnap() { holdUntil = 0; },
    frame(dt) {
      if (captured && (game.mode !== 'spectate' || game.gameMenu?.open)) release();
      uiT -= dt;
      if (uiT <= 0) { uiT = 0.12; render(); }
    },
    dispose() {
      for (const u of unbind) u();
      for (const e of [badge, card, ...lists.map((L) => L.box)]) e.remove();
      if (game.spectateCtl === ctl) game.spectateCtl = null;
    },
  };
}
