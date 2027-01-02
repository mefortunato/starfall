// The Friends page on the menu (GET / POST /api/friends, server/friends.js): requests, who is around, and Join for a friend in a
// battle. While somebody is signed in it keeps asking, which is also what shows them as online to their friends.
// The top half is DOM-free for node tests.

import { FRIENDS_TEXT as T, FRIENDS_UI } from './friends-data.js';
import { canInvite, mountPartyBlock } from './party.js';
import { PARTY_TEXT } from './party-data.js';
import { TEAMS } from '../../shared/game/data.js';

if (globalThis.document) import('./friends.css');

// ---- pure

const RANK = { match: 0, online: 1, offline: 2 };

/** Friends as rows { name, status, line, join: { id, team } | null }: those you can join first, then online, then the rest. */
export function friendRows(friends) {
  return [...friends]
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.username.localeCompare(b.username))
    .map((f) => ({
      name: f.username,
      status: f.status,
      line: f.match ? T.playing(TEAMS[f.match.team]?.name ?? '', f.match.name) : T[f.status],
      join: f.match ? { id: f.match.id, team: f.match.team } : null,
    }));
}

// ---- screen

/**
 * Mounts the page into `host`. `account` is the account.js controller. onJoin({ id, team }) enters a friend's match;
 * onPending(count, text) says how many requests wait; `party`
 * (party.js) puts the Party block above the list and "Invite" beside friends who are around. Returns { open(), close() } for the landing pages.
 */
export function mountFriends(host, account, { onSignIn, onJoin, onPending, party } = {}) {
  const partyBlock = party ? mountPartyBlock(party) : null;
  host.classList.add('friends');
  let open = false, timer = null, asked = 0, who = null, list = null, sure = null;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (text, onClick, cls = 'ghost small') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); onClick(); }; return b; };

  // The form and the status line stay put; only the lists are redrawn, so a poll never wipes a half-typed name.
  const form = el('form', 'fr-add'), input = el('input'), send = el('button', 'small', T.add), status = el('p', 'fr-status'), lists = el('div', 'fr-lists');
  input.placeholder = T.name;
  input.setAttribute('aria-label', T.name);
  input.maxLength = 20;
  input.autocomplete = 'off';
  input.spellcheck = false;
  send.type = 'submit';
  status.setAttribute('role', 'status');
  form.append(input, send);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (name && await change('add', name)) input.value = '';
  };

  async function change(op, username) {
    const mine = ++asked;
    const r = await account.post('/api/friends', { op, username });
    status.textContent = r.json?.message ?? r.json?.error ?? 'Could not reach the server.';
    if (!r.ok || mine !== asked) return r.ok;
    list = r.json;
    sure = null;
    draw();
    return true;
  }

  function row(name, line, status_, ...buttons) {
    const r = el('div', `fr-row ${status_}`);
    r.dataset.name = name;
    const what = el('div');
    what.append(el('b', null, name), el('small', null, line));
    r.append(el('i', 'fr-dot'), what, ...buttons);
    return r;
  }

  function section(title, rows) {
    if (!rows.length) return [];
    return [el('h3', null, title), ...rows];
  }

  function draw() {
    onPending?.(list?.incoming.length ?? 0, T.waiting(list?.incoming.length ?? 0));
    if (!list) return;
    const friends = friendRows(list.friends).map((f) => row(f.name, f.line, f.status,
      ...(party && f.status !== 'offline' && canInvite(party.state(), f.name) ? [button(PARTY_TEXT.invite, () => party.act('invite', { username: f.name }).then((r) => { status.textContent = r.message; }), 'ghost small fr-invite')] : []),
      ...(f.join ? [button(T.join, () => onJoin?.(f.join), 'small fr-join')] : []),
      button(sure === f.name ? T.sure : T.remove, () => { if (sure === f.name) change('remove', f.name); else { sure = f.name; draw(); } }, 'ghost small fr-remove')));
    lists.replaceChildren(
      ...section(T.incoming, list.incoming.map((n) => row(n, '', 'request', button(T.accept, () => change('add', n), 'small fr-accept'), button(T.decline, () => change('remove', n))))),
      ...section(T.friends, friends),
      ...section(T.outgoing, list.outgoing.map((n) => row(n, '', 'request', button(T.cancel, () => change('remove', n))))),
      ...(friends.length || list.incoming.length ? [] : [el('p', 'fr-note', T.empty)]),
    );
  }

  function render() {
    const { available, username } = account.state();
    if (username !== who) { who = username; list = null; sure = null; asked++; status.textContent = ''; input.value = ''; lists.replaceChildren(); onPending?.(0, ''); }
    if (available === false) { host.replaceChildren(el('p', 'fr-note', T.off)); return; }
    if (!username) {
      host.replaceChildren(el('p', 'fr-note', T.guest), ...(available ? [button(T.signIn, () => onSignIn?.())] : []));
      return;
    }
    if (form.parentElement !== host) host.replaceChildren(...(partyBlock ? [partyBlock] : []), el('h2', null, T.friends), form, status, lists);
    if (!list) lists.replaceChildren(el('p', 'fr-note', T.loading));
    else draw();
  }

  async function poll() {
    if (!account.state().username) return;
    const mine = ++asked;
    const r = await account.friends();
    if (mine !== asked) return; // signed out, or changed something, while we waited
    if (r.ok) { list = r.list; draw(); }
    else if (r.error && !list) lists.replaceChildren(el('p', 'fr-note', r.error));
  }

  function schedule() {
    clearInterval(timer);
    timer = account.state().username ? setInterval(poll, open ? FRIENDS_UI.openMs : FRIENDS_UI.pollMs) : null;
  }

  // Who can be invited changes with the party; redraw the rows only then.
  let invitable = '';
  party?.subscribe(({ party: p }) => {
    const key = JSON.stringify(p && [p.leader, p.members.map((m) => m.username), p.invited]);
    if (key !== invitable) { invitable = key; if (list) draw(); }
  });
  account.onChange(() => { render(); schedule(); poll(); });
  render();
  return {
    open() { open = true; status.textContent = ''; sure = null; render(); schedule(); poll(); },
    close() { open = false; schedule(); },
  };
}
