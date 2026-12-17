// Client half of the end-of-match draft (shared/game/systems/draft.js, P5.3): a sheet over the end screen with the pool, the order
// of turns with a clock, the pick buttons (only on your turn) and, once the server saved the match, what you kept, lost, banked
// and picked. Sends `draft { pick }`; receives `draft { k: 'start' | 'turn' | 'pick' | 'done' | 'result' }` and welcome.sys.draft.
// The pure parts (the models and DRAFT_UI texts) are in client/src/draft-view-logic.js.

import './draft.css';
import { DRAFT_UI, poolModel, orderModel, resultModel } from '../draft-view-logic.js';
import { itemCard } from '../item-card.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};
const tierLine = (l) => `${l.name} (${l.tierName})`;

export default function draft(game) {
  const hudRoot = document.getElementById('hud');
  const panel = h('div', 'dft');
  const tab = h('button', 'dft-tab', DRAFT_UI.show);
  tab.type = 'button';
  panel.hidden = tab.hidden = true;
  panel.id = 'draft';
  hudRoot.append(panel, tab);
  let st = null; // { winner, pool, order, turn, picks, deadline (performance ms) | null, phase: 'wait' | 'draft' | 'done' }
  let result = null, hidden = false;

  const me = () => game.myId;
  const mine = () => st && st.phase === 'draft' && st.turn === me();

  function begin(d, phase) {
    st = { winner: d.winner, pool: d.pool || [], order: d.order || [], turn: d.turn ?? null, picks: d.picks || [], phase, deadline: null };
    setClock(phase === 'wait' ? d.left : phase === 'draft' ? d.left ?? d.pick : null);
    result = null;
    hidden = false;
    render();
  }
  const setClock = (s) => { if (st) st.deadline = typeof s === 'number' ? performance.now() + s * 1000 : null; };
  const left = () => (st?.deadline ? Math.max(0, Math.ceil((st.deadline - performance.now()) / 1000)) : 0);

  function render() {
    if (!st) { panel.hidden = tab.hidden = true; return; }
    panel.hidden = hidden; tab.hidden = !hidden;
    panel.replaceChildren();
    const won = st.winner === game.team;
    panel.append(h('h2', null, won ? DRAFT_UI.won : DRAFT_UI.lost));
    const turn = h('p', `dft-turn${mine() ? ' mine' : ''}`); turn.id = 'draft-turn';
    panel.append(turn);
    const clock = h('span', 'dft-clock'); clock.id = 'draft-clock';
    const row = st.order.find((o) => o.id === st.turn);
    if (st.phase === 'wait') turn.append(h('span', null, `${DRAFT_UI.starting} `), clock, h('span', null, ` ${DRAFT_UI.starting2}`));
    else if (st.phase === 'draft') turn.append(h('span', null, mine() ? DRAFT_UI.yourTurn : DRAFT_UI.waiting(row?.name ?? '...')), h('span', null, ' '), clock);
    else turn.append(h('span', null, st.picks.length ? DRAFT_UI.over : DRAFT_UI.empty));
    tickClock();

    panel.append(h('h3', null, `${DRAFT_UI.poolTitle} (${st.pool.length})`));
    const grid = h('div', 'dft-pool'); grid.id = 'draft-pool';
    for (const r of poolModel(st.pool, mine())) {
      const b = h('button', `dft-item${r.pickable ? ' mine' : ''}`); b.type = 'button';
      b.dataset.id = String(r.id); b.disabled = !r.pickable;
      b.style.setProperty('--tier', r.label.color);
      if (r.item) b.append(itemCard(r.item, { compact: true, extra: [DRAFT_UI.src[r.src] || r.src] }));
      else {
        b.append(h('b', null, r.label.name), h('span', null, `${r.label.tierName} | rating ${r.label.rating} | ${DRAFT_UI.src[r.src] || r.src}`));
        for (const line of r.label.lines.slice(0, 1)) b.append(h('small', null, line));
      }
      b.onclick = () => { if (!mine()) return; game.net.send({ t: 'draft', pick: r.id }); for (const x of grid.children) x.disabled = true; };
      grid.append(b);
    }
    panel.append(grid);

    panel.append(h('h3', null, DRAFT_UI.orderTitle));
    const ol = h('ol', 'dft-order'); ol.id = 'draft-order';
    for (const o of orderModel(st.order, st.phase === 'draft' ? st.turn : null, st.picks, me())) {
      const li = h('li', `${o.state === 'now' ? 'now' : ''}${o.me ? ' me' : ''}`.trim());
      li.append(h('b', null, `${o.name}${o.bot ? ' (AI)' : ''}`), h('span', null, o.pick ? `${tierLine(o.pick)}${o.auto ? ` (${DRAFT_UI.auto})` : ''}` : `${o.score}`));
      ol.append(li);
    }
    panel.append(ol);

    const res = resultModel(result);
    const box = h('div', 'dft-result'); box.id = 'draft-result';
    if (res) {
      box.append(h('h3', null, DRAFT_UI.resultTitle));
      box.append(h('p', 'dft-note', res.saved ? DRAFT_UI.saved : `${DRAFT_UI.notSaved} ${res.why}`));
      const list = (title, items, cls) => {
        if (!items.length) return;
        box.append(h('b', cls, title));
        const ul = h('ul');
        for (const l of items) ul.append(h('li', cls, `${tierLine(l)}${l.fate ? ` - ${DRAFT_UI.fate[l.fate] || l.fate}` : ''}`));
        box.append(ul);
      };
      list(DRAFT_UI.kept, res.kept, 'kept'); list(DRAFT_UI.lostTitle, res.lost, 'lost'); list(DRAFT_UI.banked, res.banked, 'kept'); list(DRAFT_UI.picked, res.picked, 'kept');
      if (!res.kept.length && !res.lost.length && !res.banked.length && !res.picked.length) box.append(h('p', 'dft-note', `${DRAFT_UI.picked}: ${DRAFT_UI.nothing}`));
      if (res.dropped) box.append(h('p', 'dft-note', DRAFT_UI.dropped(res.dropped)));
    } else if (st.phase === 'done' && game.net.online) box.append(h('p', 'dft-note', DRAFT_UI.waitingSave));
    panel.append(box);

    const actions = h('div', 'dft-actions');
    const hide = h('button', null, DRAFT_UI.hide); hide.type = 'button'; hide.id = 'draft-hide';
    hide.onclick = () => { hidden = true; render(); };
    actions.append(hide);
    panel.append(actions);
  }
  tab.onclick = () => { hidden = false; render(); };

  function tickClock() {
    const c = panel.querySelector('#draft-clock');
    if (c) c.textContent = `${left()} s`;
  }

  return {
    id: 'draft',
    onWelcome(d) { if (d) begin(d, d.phase === 'draft' ? 'draft' : d.phase === 'done' ? 'done' : 'wait'); },
    messages: {
      draft(msg) {
        switch (msg.k) {
          case 'start': begin(msg, msg.turn === null && !msg.order?.length ? 'done' : 'wait'); break;
          case 'turn':
            if (!st) break;
            st.phase = 'draft'; st.turn = msg.turn; setClock(msg.left); render();
            break;
          case 'pick':
            if (!st) break;
            st.pool = st.pool.filter((x) => x.id !== msg.pool);
            st.picks.push({ id: msg.id, name: msg.name, pool: msg.pool, item: msg.item, auto: msg.auto });
            render();
            break;
          case 'done':
            if (!st) break;
            st.phase = 'done'; st.turn = null; st.deadline = null; st.picks = msg.picks || st.picks; render();
            break;
          case 'result':
            result = msg;
            if (!st) st = { winner: msg.won ? game.team : 1 - game.team, pool: [], order: [], turn: null, picks: [], phase: 'done', deadline: null };
            render();
            break;
          default:
        }
      },
    },
    frame() { if (st?.deadline) tickClock(); },
    dispose() { panel.remove(); tab.remove(); },
  };
}
