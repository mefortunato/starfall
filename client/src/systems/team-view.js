// Client-only system: watching a team mate while you wait to respawn (DESIGN §17.25). A button on the deploy sheet (or V) folds the sheet away and
// puts the camera behind a living soldier of your team; a card says who it is and when you can deploy, and Space deploys as on the sheet. You see
// what your team sees and no more: the match only learns whose surroundings to send (`view`, Match.viewPos), and the fog of war stays as it is.
// It stays on for your next deaths in the same battle until you turn it off.

import './team-view.css';
import { TEAM_VIEW_TEXT as T, SPECTATE_VIEW as V } from '../spectate-data.js';
import { fieldOrder, stepPlayer } from '../spectate-logic.js';
import { createFollowCam } from '../follow-cam.js';
import { TEAMS, WEAPONS } from '../../../shared/game/data.js';
import { PROFESSIONS } from '../../../shared/game/professions-data.js';
import { getRace } from '../../../shared/races.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const set = (e, text) => { if (e.textContent !== text) e.textContent = text; };

export default function teamView(game) {
  let on = false;       // the player wants it
  let who = null, told = null, missing = 0, uiT = 0, drag = null, wasDead = false;
  const rig = createFollowCam(game);
  const mates = () => fieldOrder(game.roster.values()).filter((r) => r.team === game.team && r.id !== game.myId);
  const can = () => game.mode === 'dead' && !game.quickRespawn && !game.scripted && !game.spectating;
  const active = () => on && can();

  /** The match sends what is near the one we watch. */
  function tell(id) { if (told !== id) { told = id; game.net.send({ t: 'view', id }); } }
  function follow(id) { if (id !== who) rig.cut(); who = id; missing = 0; uiT = 0; tell(id); }
  const step = (dir) => { const id = stepPlayer(mates(), who, dir); if (id !== null && id !== who) { follow(id); sfx.ui(); } };
  function toggle(want = !on) {
    if (!can() || want === on) return;
    on = want;
    if (on) follow(game.roster.get(who)?.alive ? who : stepPlayer(mates(), who, 1)); else tell(null);
    game.hud.respawnPanel();
    render();
    sfx.ui();
  }

  // ---- the button on the sheet, the card
  const open = h('button', 'tv-open ghost', T.open);
  open.type = 'button'; open.title = T.openTitle; open.onclick = () => toggle(true);
  document.getElementById('respawn')?.append(open);
  const card = h('div', 'spc-card tv-card'), top = h('div', 'spc-top'), name = h('b'), sub = h('small'), bar = h('div', 'spc-bar'), fill = h('i'), hp = h('span'), meta = h('div', 'spc-meta');
  const row = h('div', 'tv-row'), deploy = h('button', 'tv-deploy'), back = h('button', 'ghost', T.back), keys = h('div', 'spc-keys', T.keys);
  deploy.type = back.type = 'button';
  deploy.onclick = () => { deploy.blur(); game.hud.toggleDeploy(); render(); };
  back.onclick = () => toggle(false);
  top.append(name, sub); bar.append(fill, hp); row.append(deploy, back);
  card.append(top, bar, meta, row, keys);
  card.hidden = true;
  placePanel(card, 'team-view');

  function render() {
    card.hidden = !active();
    open.hidden = !can();
    if (card.hidden) return;
    const r = game.roster.get(who), b = game.bodies.get(who), is = !!(r && b);
    set(name, is ? r.name : T.nobody);
    name.style.color = is ? TEAMS[r.team].color : '';
    set(sub, is ? [getRace(r.race).name, PROFESSIONS[r.prof]?.name].filter(Boolean).join(' · ') : '');
    bar.hidden = !is;
    if (is) {
      const max = Math.round(game.targeting.playerMax(who, getRace(r.race), b.hp)), now = b.alive ? Math.ceil(b.hp ?? max) : 0;
      fill.style.width = `${Math.min(1, now / max) * 100}%`;
      set(hp, b.alive ? `${now} / ${max}` : T.down);
    }
    set(meta, is ? WEAPONS[b.weapon]?.name ?? '' : '');
    const d = game.hud.deployState();
    set(deploy, d.text);
    deploy.classList.toggle('ready', d.ready); deploy.classList.toggle('queued', d.queued);
  }

  // ---- mouse and keys
  const unbind = [];
  const listen = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); unbind.push(() => t.removeEventListener(type, fn, opts)); };
  listen(window, 'keydown', (e) => {
    if (!can() || game.chatting || game.gameMenu?.open || TYPING.test(e.target?.tagName || '') || game.keybindScreen?.isOpen || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'KeyV') { if (!e.repeat) toggle(); } else if (active() && e.code === 'ArrowRight') step(1); else if (active() && e.code === 'ArrowLeft') step(-1); else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // A click goes to the next one (the right button back); dragging turns the view.
  listen(game.canvas, 'mousedown', (e) => { if (active()) drag = { button: e.button, moved: 0 }; });
  listen(document, 'mousemove', (e) => { if (drag && active()) { drag.moved += Math.abs(e.movementX) + Math.abs(e.movementY); rig.look(e.movementX, e.movementY); } });
  listen(window, 'mouseup', () => { if (drag && active() && drag.moved < V.dragPx) step(drag.button === 2 ? -1 : 1); drag = null; });
  listen(game.canvas, 'wheel', (e) => { if (active()) { e.preventDefault(); rig.zoom(e.deltaY); } }, { passive: false });

  const ctl = {
    get on() { return active(); },
    get who() { return who; },
    toggle, step,
    /** The camera behind the team mate. False when there is nobody to show: the usual view of the base then. */
    camera(cam, dt) {
      if (!active()) return false;
      const r = game.roster.get(who), b = game.bodies.get(who);
      missing = b?.alive && r?.alive && r.role !== 'commander' ? 0 : missing + dt;
      if (missing > V.mateLostAfter || who === null) { const id = stepPlayer(mates(), who, 1); if (id !== who) { follow(id); return ctl.camera(cam, 0); } }
      if (!r || !b) return false;
      const s = rig.step(r, b, dt);
      cam.position.set(...s.pos);
      cam.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
      return true;
    },
    /** The minimap is centred on them. */
    mapSubject() { const b = active() && game.bodies.get(who); return b ? { pos: b.pos, yaw: b.snap.out.r, shown: true } : null; },
  };
  game.teamView = ctl;

  return {
    id: 'teamView',
    frame(dt) {
      const dead = can();
      if (dead !== wasDead) { wasDead = dead; uiT = 0; if (dead && on) { told = null; who = null; } if (!dead) { drag = null; told = null; } } // each death starts afresh, with somebody who is alive
      uiT -= dt;
      if (uiT <= 0) { uiT = 0.15; render(); }
    },
    dispose() { for (const u of unbind) u(); card.remove(); open.remove(); if (game.teamView === ctl) game.teamView = null; },
  };
}
