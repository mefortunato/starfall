// The Career page on the menu: your totals, your professions and your match history, the leaderboards, and any player's career
// from them (GET /api/profile, /api/leaderboard, /api/player; server/career.js). Only online matches played while signed in are on it. The top half is DOM-free for node tests.

import { PROFILE_TEXT as T } from './profile-data.js';
import { RACES } from '../../shared/races.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { TEAMS } from '../../shared/game/data.js';

if (globalThis.document) import('./profile.css');

// ---- pure

const count = (n) => (Number(n) || 0).toLocaleString('en-US');

/** '1 h 24 min' or '7 min'. */
export function playTime(seconds) {
  const m = Math.round((Number(seconds) || 0) / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The headline figures as [label, value]. The win rate counts only matches seen to the end. */
export function totalsModel(t) {
  const decided = t.wins + t.losses;
  return [
    [T.matches, count(t.matches)], [T.wins, count(t.wins)], [T.losses, count(t.losses)],
    [T.winRate, decided ? `${Math.round((100 * t.wins) / decided)}%` : '–'],
    [T.time, playTime(t.seconds)], [T.commanded, count(t.commanded)],
    [T.kills, count(t.kills)], [T.deaths, count(t.deaths)], [T.assists, count(t.assists)], [T.damage, count(t.damage)],
    [T.score, count(t.score)], [T.captures, count(t.captures)], [T.defences, count(t.defences)], [T.alienKills, count(t.alienKills)], [T.healed, count(t.healed)],
  ];
}

export const professionName = (id) => PROFESSIONS[id]?.name ?? id ?? '';

/** One line of the history: { outcome, result, title, meta, when, figures }. */
export function matchModel(m) {
  const who = m.role === 'commander' ? T.commander : [RACES[m.race]?.name, professionName(m.prof)].filter(Boolean).join(' ');
  return {
    outcome: m.outcome,
    result: T.outcomes[m.outcome] ?? m.outcome,
    title: String(m.name),
    meta: [TEAMS[m.team]?.name, who, T.size(m.size), T.people(m.people), playTime(m.seconds)].filter(Boolean).join(' · '),
    when: new Date(m.endedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    figures: [m.score === undefined ? '–' : count(m.score), ...[m.kills, m.deaths, m.assists, m.damage].map(count)], // no score on matches from before it was kept
  };
}

/** One row of a leaderboard: [place, username, value, matches]. */
export const boardModel = (by, r) => [String(r.rank), r.username, by === 'winRate' ? `${r.value}%` : count(r.value), count(r.matches)];

// ---- screen

/** Mounts the page into `host`. `account` is the account.js controller. Returns { open(), close() } for the landing pages. */
export function mountProfile(host, account, { onSignIn } = {}) {
  host.classList.add('profile');
  let open = false, asked = 0;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const note = (text) => el('p', 'pf-note', text);

  function history(rows) {
    const table = el('table', 'pf-history'), head = el('tr');
    head.append(...T.columns.map((c) => el('th', null, c)));
    table.append(head);
    for (const row of rows) table.append(matchRow(row));
    return table;
  }

  function matchRow(row) {
    const m = matchModel(row), tr = el('tr', `pf-match ${m.outcome}`);
    const what = el('td');
    what.append(el('b', null, m.title), el('small', null, `${m.meta} · ${m.when}`));
    tr.append(el('td', 'pf-result', m.result), what, ...m.figures.map((v) => el('td', 'pf-num', v)));
    return tr;
  }

  const button = (text, onclick, cls = 'ghost small') => {
    const b = el('button', cls, text); b.type = 'button';
    b.onclick = (e) => { e.stopPropagation(); onclick(e); }; // the page redraws under the click
    return b;
  };

  // What is on screen: your own career, the leaderboards, or one player picked from them.
  let view = 'mine', player = null, board = 'wins', others = false;
  const go = (to, who = null) => { view = to; player = who; render(); };

  function bar() {
    const nav = el('div', 'pf-tabs');
    for (const id of ['mine', 'boards']) {
      const b = button(T[id], () => go(id));
      b.setAttribute('aria-pressed', String((view === 'mine') === (id === 'mine')));
      nav.append(b);
    }
    return nav;
  }
  const show = (...nodes) => host.replaceChildren(bar(), ...nodes);
  /** A wide table scrolls inside its own box on a narrow screen instead of widening the page. */
  const scroll = (table) => { const d = el('div', 'pf-scroll'); d.append(table); return d; };

  /** A career page: yours, or another player's (`who`), who is reached from the leaderboards. */
  function draw(p, who) {
    const head = el('div', 'pf-head');
    head.append(el('h2', null, p.account.username), el('small', null, T.since(new Date(p.account.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' }))));
    const back = who ? [button(T.back, () => go('boards'), 'ghost small pf-back')] : [];
    if (!p.totals.matches) { show(...back, head, note(who ? T.emptyOther : T.empty)); return; }
    const totals = el('dl', 'pf-totals');
    for (const [label, value] of totalsModel(p.totals)) { const d = el('div'); d.append(el('dt', null, label), el('dd', null, value)); totals.append(d); }
    const profs = el('p', 'pf-profs', p.professions.map((x) => T.profession(professionName(x.prof), x.matches, x.wins)).join(' · '));
    const table = history(p.matches);
    let next = p.next;
    const more = button(T.more, async () => {
      more.disabled = true;
      const mine = asked;
      const r = await (who ? account.player(who, next) : account.profile(next));
      more.disabled = false;
      if (mine !== asked) return; // the page was redrawn while we waited
      if (!r.ok) { more.textContent = T.retry; return; }
      for (const row of r.profile.matches) table.append(matchRow(row));
      next = r.profile.next;
      more.textContent = T.more;
      more.hidden = !next;
    });
    more.hidden = !next;
    show(...back, head, totals, profs, el('h3', null, T.history), scroll(table), more, note(who ? T.only : `${T.only} ${T.public}`));
  }

  function drawBoard(data) {
    const picks = el('div', 'pf-picks');
    for (const [id, label] of Object.entries(T.boardNames)) {
      const b = button(label, () => { board = id; render(); });
      b.dataset.board = id;
      b.setAttribute('aria-pressed', String(id === board));
      picks.append(b);
    }
    const only = el('label', 'pf-others'), box = el('input');
    box.type = 'checkbox'; box.checked = others;
    box.onchange = () => { others = box.checked; render(); };
    only.append(box, el('span', null, T.othersOnly));
    const nodes = [picks, only];
    if (!data) { show(...nodes, note(T.loading)); return; }
    if (data.rows.length) {
      const table = el('table', 'pf-board'), head = el('tr');
      head.append(...[T.place, T.player, T.boardNames[data.by], T.played].map((c) => el('th', null, c)));
      table.append(head);
      for (const r of data.rows) {
        const [rank, name, value, matches] = boardModel(data.by, r), tr = el('tr'), who = el('td');
        if (r.username === account.state().username) tr.className = 'you';
        who.append(button(name, () => go('player', name), 'pf-name'));
        tr.append(el('td', 'pf-rank', rank), who, el('td', 'pf-num', value), el('td', 'pf-num', matches));
        table.append(tr);
      }
      nodes.push(scroll(table), note(data.you ? T.yours(data.you.rank, boardModel(data.by, data.you)[2]) : T.unranked));
    } else nodes.push(note(T.noBoard));
    if (data.by === 'winRate') nodes.push(note(T.winRateRule(data.minDecided)));
    show(...nodes);
  }

  async function render() {
    const mine = ++asked;
    const { available, username } = account.state();
    if (available === false) { host.replaceChildren(note(T.off)); return; }
    if (!username) {
      const b = button(T.signIn, () => onSignIn?.());
      host.replaceChildren(note(T.guest), ...(available ? [b] : []));
      return;
    }
    if (view === 'boards') {
      drawBoard(null);
      const r = await account.leaderboard(board, others);
      if (mine !== asked) return;
      if (r.ok) drawBoard(r.board); else show(note(r.error ?? T.guest));
      return;
    }
    const who = view === 'player' ? player : null;
    show(note(T.loading));
    const r = await (who ? account.player(who) : account.profile());
    if (mine !== asked) return;
    if (r.ok) draw(r.profile, who); else show(note(r.error ?? T.guest));
  }

  account.onChange(() => { view = 'mine'; player = null; host.replaceChildren(); if (open) render(); });
  return {
    open() { open = true; render(); },
    close() { open = false; },
  };
}
