// The pure parts of the end-of-match draft screen (client/src/systems/draft.js): texts and the row models. No DOM, no three.js,
// so tests/draft-client.test.js runs them in Node.

import { itemLabel } from './item-label.js';

export const DRAFT_UI = {
  title: 'Draft',
  won: 'Victory: the winners draft the loot',
  lost: 'Defeat: your side watches the draft',
  yourTurn: 'Your pick: choose one item',
  waiting: (name) => `${name} is picking`,
  starting: 'The draft starts in',
  starting2: 'seconds',
  over: 'The draft is over',
  empty: 'Nothing was left to draft.',
  poolTitle: 'Loot pool',
  orderTitle: 'Pick order',
  resultTitle: 'Your result',
  kept: 'Kept (brought gear that survived or was banked)',
  lostTitle: 'Lost',
  banked: 'Banked finds, kept',
  picked: 'You picked',
  nothing: 'nothing',
  saved: 'Saved to your stash.',
  notSaved: 'Not saved.',
  dropped: (n) => `${n} item${n === 1 ? '' : 's'} did not fit in your full stash.`,
  waitingSave: 'Saving the result...',
  hide: 'Hide', show: 'Show draft',
  auto: 'auto',
  src: { found: 'found', brought: 'brought' },
  fate: { lost: 'lost', forfeit: 'lost: you left', spent: 'used up', kept: 'kept', banked: 'banked' },
};

/** Rows for the pool: [{ id, item, label, src, pickable (can be picked right now) }]. */
export function poolModel(pool, canPick) {
  return (pool || []).map((x) => ({ id: x.id, item: x.item, label: itemLabel(x.item, 2), src: x.src, pickable: !!canPick }));
}

/** Rows for the order: [{ id, name, score, bot, state: 'done' | 'now' | 'wait', pick: label | null, auto, me }]. */
export function orderModel(order, turn, picks, me) {
  const byPid = new Map((picks || []).map((p) => [p.id, p]));
  return (order || []).map((o) => {
    const p = byPid.get(o.id);
    return {
      id: o.id, name: o.name, score: o.score, bot: !!o.bot, me: o.id === me, state: p ? 'done' : o.id === turn ? 'now' : 'wait',
      pick: p ? itemLabel(p.item, 0) : null, auto: !!p?.auto,
    };
  });
}

/** What the result sheet lists, from a `result` message (own items only; the server sends nothing about others). */
export function resultModel(r) {
  if (!r) return null;
  const name = (x) => itemLabel(x.item ?? x, 0);
  return {
    saved: !!r.saved, why: r.why || '', dropped: r.dropped || 0, won: !!r.won, abandoned: !!r.abandoned,
    kept: (r.kept || []).map(name), lost: (r.lost || []).map((x) => ({ ...name(x), fate: x.fate })),
    banked: (r.banked || []).map(name), picked: (r.picked || []).map(name),
  };
}
