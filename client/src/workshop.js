// The Workshop screen (P6.3): merge, fuse, reroll and salvage stash items with catalysts (DESIGN §11.2). A full-screen sheet in the
// menu, like the match browser. This file renders and wires events; the logic is workshop-view-logic.js and the rules are the
// server's (previews come from POST /api/workshop/preview). Item names come from data and are always set with textContent.

import { MODES, MODE_INFO, WORKSHOP_TEXT as T } from './workshop-data.js';
import { createWorkshopController, catalystModel, gridModel, traitChoices, familyName, itemOf, cardModel, traitText } from './workshop-view-logic.js';
import { itemCard } from './item-card.js';

if (globalThis.document) import('./workshop.css');

/**
 * Mounts the sheet into `host`. `account` is the account controller (state(), onChange(), stash(), post()).
 * Returns { open(), close(), isOpen() }; `onBack` runs when the Back button is pressed.
 */
export function mountWorkshop(host, account, { onBack, onSignIn, embedded = false } = {}) {
  host.className = `workshop${embedded ? ' embedded' : ''}`;
  host.hidden = true;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const btn = (cls, text, onclick) => { const b = el('button', cls, text); b.type = 'button'; if (onclick) b.onclick = onclick; return b; };

  const sheet = el('div', 'lob-sheet ws-sheet');
  host.append(sheet);
  let ctl = null;

  const signedIn = () => Boolean(account.state().username);

  function header() {
    const head = el('div', 'lob-head');
    head.append(el('h2', null, T.title));
    if (embedded) return head;               // a page of the menu: the navigation leads away from it
    head.append(btn('lob-back', T.back, () => { close(); onBack?.(); }));
    head.querySelector('button').id = 'workshop-back';
    return head;
  }

  function renderGate() {
    sheet.replaceChildren(header());
    const { available } = account.state();
    const p = el('p', 'ws-note', available === false ? T.noAccounts : T.guest); p.id = 'workshop-gate';
    sheet.append(p);
    if (available && onSignIn) sheet.append(btn('lob-go', T.signIn, onSignIn));
  }

  function render() {
    if (host.hidden) return;
    if (!signedIn()) { ctl = null; renderGate(); return; }
    if (!ctl) {
      ctl = createWorkshopController({ api: account, onChange: render });
      sheet.replaceChildren(header(), el('p', 'ws-note', T.loading));
      ctl.load();
      return;
    }
    const st = ctl.state;
    sheet.replaceChildren(header());
    if (!st.loaded) {
      const p = el('p', 'ws-note', st.error || T.loading); p.id = 'workshop-status';
      sheet.append(p);
      if (st.error) { const r = btn('ghost', T.refresh, () => ctl.load()); sheet.append(r); }
      return;
    }
    sheet.append(catalysts(st), tabs(st));
    const body = el('div', 'ws-body');
    body.append(panel(st), stash(st));
    sheet.append(body);
  }

  function catalysts(st) {
    const box = el('div', 'ws-cats'); box.id = 'workshop-catalysts';
    box.append(el('h3', null, T.catalystTitle));
    const row = el('div', 'ws-cat-row');
    for (const c of catalystModel(st.stash)) {
      const chip = el('span', `ws-cat${c.n ? '' : ' none'}${c.full ? ' full' : ''}`); chip.dataset.family = c.family;
      chip.append(el('b', null, c.name), el('i', null, `${c.n}/${c.cap}`));
      row.append(chip);
    }
    box.append(row);
    return box;
  }

  function tabs(st) {
    const row = el('div', 'ws-tabs'); row.setAttribute('role', 'tablist');
    for (const m of MODES) {
      const b = btn(`ws-tab${st.sel.mode === m ? ' on' : ''}`, MODE_INFO[m].label, () => ctl.selectMode(m));
      b.dataset.mode = m; b.setAttribute('aria-pressed', st.sel.mode === m ? 'true' : 'false');
      row.append(b);
    }
    return row;
  }

  function cardNode(card, tag = 'div') {
    const n = el(tag, 'ws-card'); n.style.setProperty('--tier', card.color);
    if (card.item) {
      n.append(itemCard(card.item, { compact: true }));
    } else {
      const top = el('div', 'ws-card-top');
      top.append(el('b', null, card.name), el('span', null, `${card.tierName} · ${card.rating}`));
      n.append(top);
      for (const t of card.traits) { const line = el('small', `ws-trait${t.drawback ? ' bad' : ''}`, t.text); line.title = t.familyName; n.append(line); }
    }
    return n;
  }

  function stash(st) {
    const box = el('div', 'ws-stash'); box.id = 'workshop-stash';
    const g = gridModel(st.stash, st.sel, st.locked);
    box.append(el('h3', null, `${T.stashTitle}: ${g.count} of ${g.cap}`));
    if (!g.count) box.append(el('p', 'ws-note', T.empty));
    const grid = el('div', 'ws-grid');
    for (const cell of g.cells) {
      if (cell.empty) { const e = el('div', 'ws-empty'); e.setAttribute('aria-hidden', 'true'); grid.append(e); continue; }
      const b = cardNode(cell.card, 'button'); b.type = 'button'; b.dataset.uid = cell.card.uid;
      if (cell.slot) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); b.append(el('em', 'ws-slot', MODE_INFO[st.sel.mode].slots.find(([id]) => id === cell.slot)?.[1] || '')); }
      if (cell.locked) { b.classList.add('locked'); b.append(el('em', 'ws-lock', T.locked)); }
      b.onclick = () => ctl.pick(cell.card.uid);
      grid.append(b);
    }
    box.append(grid);
    return box;
  }

  function panel(st) {
    const box = el('div', 'ws-panel'); box.id = 'workshop-panel';
    const info = MODE_INFO[st.sel.mode];
    box.append(el('p', 'ws-blurb', info.blurb));
    // the picked items
    const slots = el('div', 'ws-slots');
    for (const [id, label] of info.slots) {
      const uid = st.sel.picks[id], it = uid ? itemOf(st.stash, uid) : null;
      const row = el('div', `ws-slotrow${it ? ' full' : ''}`); row.dataset.slot = id;
      row.append(el('span', 'ws-slotname', label));
      if (it) {
        const c = cardNode(cardModel(it)); c.classList.add('mini');
        row.append(c, btn('ghost small', T.clear, () => ctl.clear(id)));
      } else row.append(el('span', 'ws-slotempty', T.slotEmpty));
      slots.append(row);
    }
    box.append(slots);

    // the trait to move / reroll
    if (st.sel.mode === 'fuse' || st.sel.mode === 'reroll') {
      const traits = traitChoices(st.sel, st.stash);
      if (traits.length) {
        const g = choiceGroup(T.traitTitle, 'ws-traits');
        for (const t of traits) {
          const b = btn(`ws-choice${st.sel.trait === t.id ? ' on' : ''}`, `${t.name} ${Number(t.roll).toFixed(2)}`, () => ctl.chooseTrait(t.id));
          b.dataset.trait = t.id; b.title = t.familyName; b.setAttribute('aria-pressed', st.sel.trait === t.id ? 'true' : 'false');
          g.append(b);
        }
        box.append(g.parentNode);
      } else if (st.sel.picks[st.sel.mode === 'fuse' ? 'donor' : 'item']) box.append(el('p', 'ws-note', 'That item has no traits.'));
    }

    const pv = st.preview.data;
    // merge: the traits to keep and the family to pay with, from what the preview reported
    if (st.sel.mode === 'merge' && pv) {
      if (st.keepOptions.length && st.keepCount) {
        const g = choiceGroup(T.keepTitle(st.keepCount), 'ws-keep');
        for (const t of st.keepOptions) {
          const on = st.sel.keep.includes(t.id);
          const b = btn(`ws-choice${on ? ' on' : ''}`, traitText(t), () => ctl.chooseKeep(t.id));
          b.dataset.trait = t.id; b.setAttribute('aria-pressed', on ? 'true' : 'false');
          g.append(b);
        }
        box.append(g.parentNode);
      }
      if ((pv.families || []).length > 1) {
        const g = choiceGroup(T.familyTitle, 'ws-families');
        for (const f of pv.families) {
          const on = (st.sel.family || pv.family) === f;
          const b = btn(`ws-choice${on ? ' on' : ''}`, familyName(f), () => ctl.chooseFamily(f));
          b.dataset.family = f; b.setAttribute('aria-pressed', on ? 'true' : 'false');
          g.append(b);
        }
        box.append(g.parentNode);
      }
    }

    // preview
    const pre = el('div', 'ws-preview'); pre.id = 'workshop-preview'; pre.dataset.state = st.preview.status;
    if (st.busy) pre.append(el('p', null, T.working));
    else if (st.preview.status === 'loading' && !st.preview.model) pre.append(el('p', 'ws-dim', T.previewing));
    else if (st.preview.status === 'error') pre.append(el('p', 'ws-err', st.preview.error));
    else if (st.preview.model) {
      const m = st.preview.model;
      for (const line of m.lines) pre.append(el('p', null, line));
      pre.append(el('p', 'ws-cost', m.cost));
      if (m.spend) pre.append(el('p', 'ws-dim', m.spend));
      if (m.problem) pre.append(el('p', 'ws-err', m.problem));
    } else pre.append(el('p', 'ws-dim', T.pickHint));
    box.append(pre);

    const go = btn('lob-go ws-go', info.confirm, () => ctl.confirm()); go.id = 'workshop-confirm';
    go.disabled = !ctl.canConfirm();
    box.append(go);
    const res = el('p', 'ws-result', st.result); res.id = 'workshop-result'; res.setAttribute('role', 'status');
    box.append(res);
    return box;
  }

  function choiceGroup(title, cls) {
    const wrap = el('div', 'ws-group');
    wrap.append(el('span', 'ws-group-title', title));
    const row = el('div', `ws-choices ${cls}`);
    wrap.append(row);
    // `.parentNode` of the returned row is the wrapper (callers append it)
    return row;
  }

  account.onChange(() => { if (!host.hidden && !signedIn()) ctl = null; render(); });

  function open() { host.hidden = false; ctl = null; render(); }
  function close() { host.hidden = true; ctl = null; }
  return { open, close, isOpen: () => !host.hidden };
}
