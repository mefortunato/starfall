// Client half of Redeploy (shared/game/systems/redeploy.js, R.1): the "Redeploy" prompt next to an own spawn structure
// (stronghold or finished Field Relay), the destination sheet, the channel bar, and the ring and column at both ends.
// Sends rdp { op: 'go', to } and rdp { op: 'cancel' }; the match decides. Receives rdp { k: 'start' | 'cancel' | 'cd' | 'end' }.
//
// Keys (capture phase, through the bindings): `redeploy` (Alt+E) anywhere next to a spawn structure; plain interact (E) also
// opens it at a Field Relay (the stronghold's E is the services screen).

import './redeploy.css';
import { STRUCTURES, structureName } from '../../../shared/game/data.js';
import { REDEPLOY } from '../../../shared/game/redeploy-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';
import { DeployMap } from '../deploy-ui.js';
import { DEPLOY_TEXT } from '../deploy-map-data.js';
import { selectedDestination, mapPick, canGo } from './redeploy-map.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function redeploy(game) {
  const hudRoot = document.getElementById('hud');
  let open = false, panelKey = '', ch = null, cdUntil = 0, picked = null, dmap = null;
  const now = () => performance.now() / 1000;
  const prompt = h('div', 'rdp-prompt');
  const panel = h('div', 'rdp-panel sheet');
  const bar = h('div', 'rdp-bar');
  const fill = h('i');
  const barText = h('span');
  bar.append(barText, fill);
  prompt.hidden = panel.hidden = bar.hidden = true;
  hudRoot.append(panel, bar); placePanel(prompt, 'redeploy-prompt');

  const alive = () => game.mode === 'soldier' && game.soldier.alive;
  const send = (msg) => game.net.send(msg);
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  const vfx = () => game.effects?.vfx;
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  /** The own spawn structure the soldier stands next to, and the others worth going to. */
  function surroundings() {
    if (!alive() || !game.map) return { here: null, options: [] };
    const pts = game.spawnPoints();
    let here = null, bd = Infinity;
    for (const s of pts) {
      const d = flat(game.soldier.pos, s.data) - STRUCTURES[s.data.type].radius;
      if (d <= REDEPLOY.enterRadius && d < bd) { bd = d; here = s; }
    }
    if (!here) return { here: null, options: [] };
    return { here, options: pts.filter((s) => s !== here && flat(s.data, here.data) >= REDEPLOY.minDistance) };
  }

  function setOpen(on) {
    if (on === open) return;
    open = on;
    panelKey = '';
    picked = null;
    panel.hidden = !open;
    if (open) { game.controls.releaseAll(); sfx.ui(); }
  }

  function ring(at, big) {
    const v = vfx();
    if (!v) return;
    const y = game.terrain.heightAt(at[0], at[2]) + 0.15, c = REDEPLOY.fx.color;
    v.pulse(at[0], y, at[2], 0.4, REDEPLOY.fx.ring * (big ? 1.6 : 1), big ? 0.9 : 0.8, c, big ? 0.95 : 0.75, 0.14);
    v.beam([at[0], y, at[2]], [at[0], y + REDEPLOY.fx.column, at[2]], c, big ? 0.9 : 1.5, big ? 0.5 : 0.2, -0.4, 1.5, 0.7);
  }

  function renderPanel(sur) {
    const cd = Math.ceil(Math.max(0, cdUntil - now()));
    // The deploy screen's own map (deploy-ui.js DeployMap), fed with every spawn point so names and numbering match it.
    dmap ||= new DeployMap(game.hud, { isActive: () => open, minimap: false });
    const sel = selectedDestination(sur.options, picked);
    const choose = (id) => { const p = mapPick(sur.options, id); if (p == null) return; picked = p; dmap.hover = null; panelKey = ''; sfx.ui(); };
    dmap.setPoints(game.spawnPoints(), sel, choose);
    const key = `${sur.here?.data.id}|${sur.options.map((s) => s.data.id).join()}|${game.credits >= REDEPLOY.cost}|${cd}|${sel}`;
    if (key === panelKey) return;
    panelKey = key;
    panel.replaceChildren(h('h2', null, 'Redeploy'));
    panel.append(h('p', 'rdp-note', `Stand still ${REDEPLOY.channel} s to be moved to another spawn point, keeping your gear. Costs ¤ ${REDEPLOY.cost}; ${REDEPLOY.cooldown} s between jumps; not in combat. Damage or moving cancels it.`));
    const go = (id) => { send({ t: 'rdp', op: 'go', to: id }); setOpen(false); sfx.confirm(); };
    const list = h('div', 'rdp-list');
    if (!sur.options.length) list.append(h('p', 'rdp-note', 'No other spawn point is ready: the commander can build Field Relays.'));
    const usable = canGo({ channeling: !!ch, cooldown: cd, credits: game.credits, cost: REDEPLOY.cost, selected: sel });
    for (const s of sur.options) {
      const d = Math.round(flat(s.data, sur.here.data));
      const b = h('button', `item ${s.data.id === sel ? 'on' : ''}`);
      b.append(h('b', null, dmap.nameOf(s.data.id) || structureName(s.data.type, game.team)), h('small', null, `${d} m away · ${Math.round(flat(s.data, game.map.bases[1 - game.team]))} m from the enemy`));
      b.disabled = !usable;
      b.dataset.to = s.data.id;
      b.onclick = () => go(s.data.id);
      b.onmouseenter = b.onfocus = () => dmap.setHover(s.data.id);
      b.onmouseleave = b.onblur = () => dmap.setHover(null);
      list.append(b);
    }
    if (sur.options.length) {
      panel.append(h('p', 'dm-hint', DEPLOY_TEXT.hint));
      const at = h('div', 'deploy-at');
      at.append(dmap.mount(), list);
      panel.append(at);
    } else panel.append(list);
    if (cd > 0) panel.append(h('p', 'rdp-note', `Recharging: ${cd} s`));
    const bottom = h('div', 'rdp-actions');
    if (sur.options.length) {
      const goBtn = h('button', 'rdp-go', `Redeploy to ${dmap.nameOf(sel)}`);
      goBtn.disabled = !usable;
      goBtn.onclick = () => go(sel);
      bottom.append(goBtn);
    }
    const done = h('button', 'ghost', 'Close (Esc)');
    done.onclick = () => setOpen(false);
    bottom.append(done);
    panel.append(bottom);
  }

  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat) return;
    if (open) {
      if (e.code === 'Escape') { setOpen(false); e.preventDefault(); }
      return;
    }
    if (ch && (e.code === 'Escape' || matches(game.controls.bindings, 'redeploy', e))) { send({ t: 'rdp', op: 'cancel' }); e.preventDefault(); return; }
    const sur = surroundings();
    if (!sur.here) return;
    const atRelay = sur.here.data.type !== 'stronghold';
    if (matches(game.controls.bindings, 'redeploy', e) || (atRelay && matches(game.controls.bindings, 'interact', e) && !document.querySelector('.inv-prompt:not([hidden])'))) {
      const show = () => setOpen(true);
      if (matches(game.controls.bindings, 'redeploy', e) || !game.constructionUi?.shareKey(show)) show(); // a damaged relay: a short press opens the map, holding E repairs
      e.preventDefault();
    }
  };
  window.addEventListener('keydown', onKey, true);

  return {
    id: 'redeploy',

    messages: {
      rdp(msg) {
        if (msg.k === 'start') {
          ch = { until: now() + msg.dur, dur: msg.dur, to: msg.to };
          const at = [game.soldier.pos.x, game.soldier.pos.y, game.soldier.pos.z];
          ring(at, false);
        } else if (msg.k === 'cancel') {
          ch = null;
        } else if (msg.k === 'cd') {
          ch = null;
          cdUntil = now() + msg.left;
        } else if (msg.k === 'end') {
          ring(msg.at, true);
          ring(msg.to, true);
          if (msg.id === game.myId) game.hud.toast('Redeployed', 'info', 2000);
        }
      },
    },

    frame() {
      const sur = surroundings();
      if (open && (!sur.here || ch || !alive() || game.mode === 'over')) setOpen(false);
      const showPrompt = !open && !ch && !!sur.here && sur.options.length > 0 && !game.chatting;
      if (showPrompt === prompt.hidden) {
        prompt.hidden = !showPrompt;
        if (showPrompt) {
          const atRelay = sur.here.data.type !== 'stronghold';
          const combo = comboLabel(game.controls.bindings.redeploy?.[0]) || 'Alt+E';
          prompt.replaceChildren(h('kbd', null, atRelay ? 'E' : combo), h('span', null, ' Redeploy'));
        }
      }
      if (ch && !alive()) ch = null;
      bar.hidden = !ch;
      if (ch) {
        const left = Math.max(0, ch.until - now());
        barText.textContent = `Redeploying… ${Math.ceil(left)} s · stand still`;
        fill.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 - left / ch.dur))})`;
      }
      if (open) renderPanel(sur);
      dmap?.frame();
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      dmap?.clear();
      for (const e of [prompt, panel, bar]) e.remove();
    },

    get map() { return dmap; },

    get state() { return { map: dmap?.state() ?? null, selected: dmap?.chosen ?? null, open, channeling: !!ch, cooldown: Math.max(0, cdUntil - now()), here: surroundings().here?.data.id ?? null }; },
  };
}
