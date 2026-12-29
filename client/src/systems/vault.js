// Client half of the Vault (shared/game/systems/vault.js, DESIGN section 6, P4.2). A soldier within reach of the own finished Vault sees
// an "E Use Vault" prompt (the interact binding, or a tap on the prompt) that opens a sheet: the pack and equipped items with a Bank
// button, and the team's Vault contents with Withdraw on one's own items. A bank or withdraw is a 4 s channel (the action bar shows the
// C.2 `cast` bar with id `vault`; the sheet repeats it with a Cancel button, Escape cancels too). The commander gets a "Vault (n/cap)"
// button in the module panel that opens the same sheet read-only (contents and capacity). Refusals are `err` toasts (game.js); the team
// `note` and `alert` messages are toasts already.
// Sends bank { uid }, withdraw { id }, vcancel {}. Receives vault { k: 'state', up, cap, slots, items } and welcome.sys.vault (the same
// plus channel, range, cost), and cast { id: 'vault' } through game.vaultUi.onCast (a small hook in game.js).

import './vault.css';
import { STRUCTURES } from '../../../shared/game/data.js';
import { VAULT } from '../../../shared/game/vault-data.js';
import { getBase, MODULE_SLOTS } from '../../../shared/game/items.js';
import { itemCard } from '../item-card.js';
import { matches, comboLabel } from '../keybinds.js';
import { VAULT_UI as U } from '../vault-view-data.js';
import { bankable, splitItems, inReach, channelFill, channelLeft, slotsText } from '../vault-view-logic.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function vault(game) {
  const hudRoot = document.getElementById('hud');
  let state = { up: 0, cap: 0, slots: { base: 0, module: 0, perk: 0, total: 0 }, items: [], channel: VAULT.channel, range: VAULT.range };
  let open = false, key = '';
  let ch = null;          // my channel: { op, start, dur }
  let pending = 'bank';   // what I asked for last (the cast message does not say)
  const now = () => performance.now() / 1000;

  const prompt = h('button', 'vt-prompt');
  const panel = h('div', 'vt-panel sheet');
  const tip = h('div', 'inv-tip vt-tip');
  prompt.hidden = panel.hidden = tip.hidden = true;
  hudRoot.append(prompt, panel, tip);

  const send = (msg) => game.net.send(msg);
  const commander = () => game.mode === 'commander';
  const alive = () => game.mode === 'soldier' && !!game.soldier?.alive;
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  const inventory = () => game.systems.find((s) => s.id === 'inventory');
  const structure = () => (state.up ? game.structures.get(state.up)?.data ?? null : null);
  const reach = (extra = 0) => alive() && inReach(game.soldier.pos, structure(), STRUCTURES.vault.radius, (state.range ?? VAULT.range) + extra);
  const blocked = () => U.yieldTo.some((sel) => document.querySelector(`${sel}:not([hidden])`));

  function wornFor(item) {
    const inv = inventory()?.state.inv;
    const slot = getBase(item?.base)?.slot;
    if (!slot || !inv) return undefined;
    if (MODULE_SLOTS.includes(slot)) return inv.mods?.[slot] || null;
    const arr = inv.eq?.[slot];
    if (!arr) return undefined;
    return arr.length === 1 ? (arr[0] || null) : arr;
  }

  function showTip(item, e) {
    tip.replaceChildren(itemCard(item, { worn: wornFor(item) }));
    tip.hidden = false;
    const w = tip.offsetWidth || 220, hh = tip.offsetHeight || 120;
    tip.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX + 14))}px`;
    tip.style.top = `${Math.max(4, Math.min(window.innerHeight - hh - 4, e.clientY + 14))}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  function itemName(item) {
    const n = itemCard(item, { compact: true, maxLines: 1, worn: wornFor(item), className: 'vt-card' });
    n.addEventListener('mousemove', (e) => showTip(item, e));
    n.addEventListener('mouseleave', hideTip);
    return n;
  }

  function row(item, sub, btn) {
    const r = h('div', 'vt-row');
    const info = h('div', 'vt-info');
    info.append(itemName(item));
    if (sub) info.append(h('small', null, sub));
    r.append(info);
    if (btn) r.append(btn);
    return r;
  }

  function act(label, cls, fn, disabled, why) {
    const b = h('button', cls, label);
    b.disabled = !!disabled;
    if (disabled && why) b.title = why;
    b.onclick = () => { fn(); sfx.ui(); };
    return b;
  }

  function render() {
    const cmd = commander();
    const inv = cmd ? null : inventory()?.state.inv;
    const mine = bankable(inv);
    const k = JSON.stringify([state, mine.map((m) => m.item.uid), cmd, game.myId, ch?.op ?? null]);
    if (k === key) return;
    key = k;
    hideTip();
    panel.replaceChildren();
    const used = state.items.length, full = used >= state.cap, busy = !!ch;

    const head = h('div', 'vt-head');
    head.append(h('h2', null, U.title));
    const close = h('button', 'ghost small', U.close);
    close.onclick = () => setOpen(false);
    head.append(close);
    panel.append(head);
    const cap = h('div', 'vt-cap');
    cap.append(h('b', full ? 'full' : null, slotsText(used, state.cap)), h('small', null, U.slotsDetail(state.slots)));
    panel.append(cap, h('p', 'vt-note', cmd ? U.commanderNote : U.note(state.channel)));

    if (ch) {
      const bar = h('div', 'vt-chan');
      bar.append(h('span', 'vt-chan-text'), h('i'));
      const stop = h('button', 'small vt-stop', U.cancel);
      stop.onclick = () => { send({ t: 'vcancel' }); sfx.ui(); };
      bar.append(stop);
      panel.append(bar);
    }

    if (!cmd) {
      panel.append(h('h3', null, U.yours));
      const list = h('div', 'vt-list vt-mine');
      if (!mine.length) list.append(h('p', 'vt-empty', U.noItems));
      for (const m of mine) {
        const bank = act(U.bank, 'vt-bank', () => { pending = 'bank'; send({ t: 'bank', uid: m.item.uid }); }, busy || full, full ? 'The Vault is full' : '');
        list.append(row(m.item, m.where === 'eq' ? U.equipped : '', bank));
      }
      panel.append(list);
    }

    panel.append(h('h3', null, `${U.team} (${used})`));
    const list = h('div', 'vt-list vt-held');
    if (!used) list.append(h('p', 'vt-empty', U.emptyVault));
    for (const e of splitItems(state.items, game.myId).all) {
      const own = e.by === game.myId;
      const btn = !cmd && own ? act(U.withdraw, 'vt-take', () => { pending = 'withdraw'; send({ t: 'withdraw', id: e.id }); }, busy) : null;
      list.append(row(e.item, U.from(e.name, own), btn));
    }
    panel.append(list);
  }

  function setOpen(want) {
    if (open === want) return;
    open = want;
    key = '';
    panel.hidden = !open;
    if (open) { game.controls?.releaseAll?.(); sfx.ui(); } else hideTip();
  }

  // The commander's button: put back into the host whenever it rebuilds its children.
  const button = h('button', 'vt-open ghost small');
  button.onclick = () => setOpen(!open);
  function updateButton() {
    const host = commander() && state.up ? document.querySelector(U.buttonSelector) : null;
    if (!host) { if (button.parentNode) button.remove(); return; }
    const text = U.button(state.items.length, state.cap);
    if (button.textContent !== text) button.textContent = text;
    if (button.parentNode !== host) host.append(button);
  }

  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat) return;
    if (e.code === 'Escape') {
      if (open) { setOpen(false); e.preventDefault(); } else if (ch) { send({ t: 'vcancel' }); e.preventDefault(); }
      return;
    }
    if (open || !alive() || !reach()) return;
    const b = game.controls.bindings;
    const show = () => setOpen(true);
    if (matches(b, 'vault', e)) show();
    else if (blocked() || !matches(b, 'interact', e)) return;
    else if (!game.constructionUi?.shareKey(show)) show(); // a damaged Vault: a short press opens it, holding E repairs
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey, true);
  prompt.onclick = () => { if (!open && alive() && reach()) setOpen(true); };

  const api = {
    id: 'vault',

    onWelcome(data) { if (data) state = { ...state, ...data }; },

    messages: {
      vault(msg) {
        if (msg.k !== 'state') return;
        state = { ...state, up: msg.up, cap: msg.cap, slots: msg.slots, items: msg.items ?? [] };
        key = '';
      },
    },

    onCast(msg) {
      if (msg.id !== VAULT.castId) return;
      if (msg.until === null || msg.until === undefined) {
        if (ch && msg.why === 'done') sfx.confirm();
        ch = null;
      } else ch = { op: pending, start: now(), dur: state.channel ?? VAULT.channel };
      key = '';
    },

    frame() {
      const cmd = commander();
      if (open && (game.mode === 'over' || (cmd ? !state.up : !alive() || !reach(U.closeExtra)))) setOpen(false);
      if (ch && !alive() && !cmd) ch = null;
      if (ch && now() > ch.start + ch.dur + 1.5) ch = null; // a lost cast-end message must not stick
      updateButton();
      const show = !open && !cmd && alive() && !!state.up && reach() && !game.chatting;
      const alt = show && blocked(); // another prompt owns E here: the Vault has its own key
      if (show === prompt.hidden || prompt.classList.contains('alt') !== alt) {
        prompt.hidden = !show;
        prompt.classList.toggle('alt', alt);
        if (show) prompt.replaceChildren(h('kbd', null, comboLabel(game.controls.bindings[alt ? 'vault' : 'interact']?.[0]) || (alt ? 'Alt+V' : 'E')), h('span', null, ` ${U.promptBank}`));
      }
      if (open) {
        render();
        const t = panel.querySelector('.vt-chan-text');
        if (t && ch) {
          t.textContent = U.channel(ch.op, channelLeft(ch.start, ch.dur, now()));
          panel.querySelector('.vt-chan i').style.transform = `scaleX(${channelFill(ch.start, ch.dur, now())})`;
        }
      }
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      if (game.vaultUi === api) delete game.vaultUi;
      for (const e of [prompt, panel, tip, button]) e.remove();
    },

    get state() { return { open, promptShown: !prompt.hidden, channeling: ch?.op ?? null, ...state }; },
    toggle: setOpen,
  };
  game.vaultUi = api;
  return api;
}
