// Client half of stronghold services (shared/game/systems/services.js): the "E: Stronghold
// services" prompt near the own stronghold, the services screen (the respawn screen's weapon
// pickers via hud.loadoutShop plus the gear panel of the inventory system), and the heal indicator.
// Sends intents only: svc { on }, swap { unit, primary, mender, grenades }; the match decides.
// Receives svc { on, why }, arsenal { items, cur, ammo, credits } and heal { s }.
//
// Keys are read in a capture-phase keydown listener through the player's bindings (interact).

import './services.css';
import { placePanel } from '../hud-layout.js';
import { STRUCTURES } from '../../../shared/game/data.js';
import { makeArsenal } from '../../../shared/game/arsenal.js';
import { SERVICES, swapCost, loadoutOfItems } from '../../../shared/game/services-data.js';
import { matches, comboLabel } from '../keybinds.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

const HEAL_TEXT = { 1: 'Healing', 2: 'Healing blocked: enemies nearby', 3: '' };

export default function services(game) {
  const hudRoot = document.getElementById('hud');
  let open = false, heal = 0, draft = null, panelKey = '';

  const prompt = h('div', 'svc-prompt');
  const indicator = h('div', 'svc-heal');
  const panel = h('div', 'svc-panel sheet');
  prompt.hidden = indicator.hidden = panel.hidden = true;
  hudRoot.append(panel);
  placePanel(prompt, 'services-prompt'); placePanel(indicator, 'services-heal');

  const aliveSoldier = () => game.mode === 'soldier' && game.soldier.alive && !!game.soldier.arsenal;
  const send = (msg) => game.net.send(msg);
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  const inventory = () => game.systems.find((s) => s.id === 'inventory');

  /** Metres from the soldier to the edge of the own stronghold (Infinity before the map is known). */
  function distance() {
    const b = game.map?.bases?.[game.team];
    if (!b) return Infinity;
    return Math.hypot(game.soldier.pos.x - b.x, game.soldier.pos.z - b.z) - STRUCTURES.stronghold.radius;
  }
  const canOpen = () => aliveSoldier() && distance() <= SERVICES.enterRadius;
  const crateNear = () => document.querySelector('.inv-prompt:not([hidden])') !== null;

  function setOpen(want) {
    if (want === open) return;
    open = want;
    panelKey = '';
    panel.hidden = !open;
    if (open) {
      game.controls.releaseAll();
      draft = loadoutOfItems(game.soldier.arsenal.items);
      sfx.ui();
    }
  }

  function close() { if (open) send({ t: 'svc', on: false }); setOpen(false); }

  // ---------------------------------------------------------------- panel

  function renderPanel() {
    const a = game.soldier.arsenal;
    if (!a) return;
    const have = loadoutOfItems(a.items);
    const q = swapCost(have, draft);
    const same = have.unit === draft.unit && have.primary === draft.primary && have.mender === draft.mender && have.grenades === draft.grenades;
    const afford = q.net <= game.credits;
    const line = same ? 'No change' : q.net >= 0 ? `Cost ¤ ${q.net}` : `Refund ¤ ${-q.net}`;
    const costText = `${line} · you have ¤ ${Math.floor(game.credits)}${afford ? '' : ' — you can\'t afford this'}`;
    // Credits tick up every second: rebuild only when what you can afford changes, and just retext the cost line otherwise, so the
    // tabs and buttons are not swapped out under the pointer.
    const offer = game.gatherUi?.packOffer();
    const key = `${JSON.stringify(draft)}|${a.items.join()}|${afford}|${[...game.tech].join()}|${offer?.key}`;
    if (key === panelKey) {
      const cost = panel.querySelector('.svc-head .cost');
      if (cost && cost.textContent !== costText) cost.textContent = costText;
      return;
    }
    panelKey = key;
    // The buttons and the cost sit in a header; the weapon pickers (two tabs) fit under it, and only scroll on a small screen (U.2).
    const scrollTop = panel.querySelector('.svc-scroll')?.scrollTop ?? 0;
    panel.replaceChildren();
    const head = h('div', 'svc-head');
    const body = h('div', 'svc-scroll');
    panel.append(head, body);
    const row = h('div', 'svc-actions');
    const apply = h('button', 'svc-apply', same ? 'Nothing to change' : 'Apply loadout');
    apply.disabled = same || !afford;
    apply.onclick = () => { send({ t: 'swap', ...draft }); sfx.confirm(); };
    const gear = h('button', 'ghost', 'Gear & pack (I)');
    gear.onclick = () => inventory()?.toggle(true);
    const done = h('button', 'ghost', 'Close (Esc)');
    done.onclick = close;
    row.append(apply, gear, done);
    const top = h('div', 'svc-head-row');
    top.append(h('h2', null, 'Stronghold services'), row);
    head.append(top, h('p', `cost ${afford ? '' : 'short'}`, costText));
    head.append(h('p', 'svc-note', 'You are safe while this is open: you cannot be hurt, and cannot attack. Stay near the stronghold.'));
    if (offer) {
      const pack = h('div', 'svc-pack');
      pack.append(h('span', null, offer.text));
      if (offer.button) {
        const b = h('button', 'svc-buy-pack', offer.button);
        b.disabled = offer.disabled;
        b.onclick = offer.buy;
        pack.append(b);
      }
      head.append(pack);
    }
    game.hud.loadoutShop(body, draft, (patch) => { Object.assign(draft, patch); panelKey = ''; sfx.buy(); });
    body.scrollTop = scrollTop; // a pick rebuilds the screen: keep the place in the list
  }

  // ---------------------------------------------------------------- input

  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat) return;
    if (open) {
      if (e.code === 'Escape' && !inventory()?.state.open) { close(); e.preventDefault(); }
      return;
    }
    if (matches(game.controls.bindings, 'interact', e) && canOpen() && !crateNear()) {
      const show = () => send({ t: 'svc', on: true });
      if (!game.constructionUi?.shareKey(show)) show(); // at a damaged stronghold a short press opens this and holding E repairs
      e.preventDefault();
    }
  };
  window.addEventListener('keydown', onKey, true);

  return {
    id: 'services',

    messages: {
      svc(msg) {
        setOpen(!!msg.on);
        if (!msg.on && msg.why === 'left') game.hud.toast('You left the stronghold: services closed', 'info', 2500);
      },
      arsenal(msg) {
        const s = game.soldier;
        if (!s.arsenal) return;
        const a = makeArsenal({ ...loadoutOfItems(msg.items), limited: !!game.extrasOn }, s.stats);
        if (a.reserve && s.arsenal.reserve) for (const id in a.reserve) a.reserve[id] = msg.reserve?.[id] ?? s.arsenal.reserve[id] ?? a.reserve[id];
        for (const id of a.items) if (msg.ammo?.[id] !== undefined && msg.ammo[id] !== null) a.ammo[id] = msg.ammo[id];
        if (a.items.includes(msg.cur)) a.cur = msg.cur;
        s.arsenal = a;
        s.viewModel.set(a.cur);
        game.actionBar?.refreshLayout();
        panelKey = '';
        sfx.ui();
      },
      heal(msg) { heal = msg.s; },
    },

    frame() {
      const alive = aliveSoldier();
      if (open && (!alive || game.mode === 'over')) setOpen(false);
      const showPrompt = !open && canOpen() && !crateNear();
      if (showPrompt === prompt.hidden) {
        prompt.hidden = !showPrompt;
        if (showPrompt) {
          prompt.replaceChildren(h('kbd', null, comboLabel(game.controls.bindings.interact[0]) || 'E'), h('span', null, ' Stronghold services'));
        }
      }
      const text = alive && heal ? HEAL_TEXT[heal] : '';
      indicator.hidden = !text;
      if (text) {
        indicator.textContent = text;
        indicator.classList.toggle('blocked', heal === 2);
      }
      if (open) renderPanel();
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      for (const e of [prompt, indicator, panel]) e.remove();
    },

    get state() { return { open, heal }; },
  };
}
