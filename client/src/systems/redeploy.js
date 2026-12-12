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
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function redeploy(game) {
  const hudRoot = document.getElementById('hud');
  let open = false, panelKey = '', ch = null, cdUntil = 0;
  const now = () => performance.now() / 1000;
  const prompt = h('div', 'rdp-prompt');
  const panel = h('div', 'rdp-panel sheet');
  const bar = h('div', 'rdp-bar');
  const fill = h('i');
  const barText = h('span');
  bar.append(barText, fill);
  prompt.hidden = panel.hidden = bar.hidden = true;
  hudRoot.append(prompt, panel, bar);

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
    const key = `${sur.here?.data.id}|${sur.options.map((s) => s.data.id).join()}|${Math.floor(game.credits)}|${cd}`;
    if (key === panelKey) return;
    panelKey = key;
    panel.replaceChildren(h('h2', null, 'Redeploy'));
    panel.append(h('p', 'rdp-note', `Stand still ${REDEPLOY.channel} s to be moved to another spawn point, keeping your gear. Costs ¤ ${REDEPLOY.cost}; ${REDEPLOY.cooldown} s between jumps; not in combat. Damage or moving cancels it.`));
    const list = h('div', 'rdp-list');
    if (!sur.options.length) list.append(h('p', 'rdp-note', 'No other spawn point is ready: the commander can build Field Relays.'));
    for (const s of sur.options) {
      const d = Math.round(flat(s.data, sur.here.data));
      const b = h('button', 'item');
      b.append(h('b', null, structureName(s.data.type, game.team)), h('small', null, `${d} m away · ${Math.round(flat(s.data, game.map.bases[1 - game.team]))} m from the enemy`));
      b.disabled = !!ch || cd > 0 || game.credits < REDEPLOY.cost;
      b.dataset.to = s.data.id;
      b.onclick = () => { send({ t: 'rdp', op: 'go', to: s.data.id }); setOpen(false); sfx.confirm(); };
      list.append(b);
    }
    panel.append(list);
    if (cd > 0) panel.append(h('p', 'rdp-note', `Recharging: ${cd} s`));
    const done = h('button', 'ghost', 'Close (Esc)');
    done.onclick = () => setOpen(false);
    panel.append(done);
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
      setOpen(true);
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
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      for (const e of [prompt, panel, bar]) e.remove();
    },

    get state() { return { open, channeling: !!ch, cooldown: Math.max(0, cdUntil - now()), here: surroundings().here?.data.id ?? null }; },
  };
}
