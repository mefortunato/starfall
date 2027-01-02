// Parties on the page (GET / POST /api/party, server/party.js): one controller that keeps asking while somebody is signed in,
// the Party block of the Friends page, the card on the Play page, and what a battle needs for `/p` chat (systems/party.js).
// The top half is DOM-free for node tests.

import { PARTY_TEXT as T, PARTY_UI } from './party-data.js';
import { muteList } from './social-logic.js';
import { TEAMS } from '../../shared/game/data.js';

export const EMPTY = { party: null, invites: [], battle: null };

/** What the Play page's card says: { kind: 'invite' | 'battle' | 'party', title, from?, join? }, or null for nothing to show. */
export function partyCard(state) {
  if (state.invites.length) return { kind: 'invite', title: T.invited(state.invites[0]), from: state.invites[0] };
  if (state.battle) {
    const b = state.battle;
    return { kind: 'battle', title: T.battle(b.who, TEAMS[b.team]?.name ?? '', b.name), join: { id: b.id, team: b.team } };
  }
  if (!state.party) return null;
  const others = state.party.members.map((m) => m.username).filter((n) => n !== state.party.you);
  return { kind: 'party', title: others.length ? T.together(others.join(', ')) : T.alone };
}

/** Whether "Invite" should be offered for this friend: I lead (or have no party) and they are not in it or asked already. */
export function canInvite(state, name) {
  const p = state.party;
  if (!p) return true;
  return p.leader === p.you && !p.invited.includes(name) && !p.members.some((m) => m.username === name);
}

/** Polls and acts for the signed-in account. subscribe(fn) is called at once and on every change. */
export function createParty(account, { setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t), mutes = muteList() } = {}) {
  let state = EMPTY, who = null, timer = null, asked = 0;
  const subs = new Set();

  function set(next) {
    const chat = (next.party?.chat ?? []).filter((l) => !mutes.has(l.from));
    state = { party: next.party ? { ...next.party, chat } : null, invites: next.invites ?? [], battle: next.battle ?? null };
    for (const fn of subs) fn(state);
  }
  function schedule() {
    clearTimer(timer);
    timer = who ? setTimer(poll, state.party || state.invites.length ? PARTY_UI.fastMs : PARTY_UI.idleMs) : null;
  }
  async function poll() {
    if (!who) return;
    const mine = ++asked;
    const r = await account.get('/api/party');
    if (mine !== asked) return; // signed out, or did something, while we waited
    if (r.ok && r.json) set(r.json);
    schedule();
  }
  /** { ok, message }. */
  async function act(op, extra = {}) {
    const mine = ++asked;
    const r = await account.post('/api/party', { op, ...extra });
    if (r.ok && r.json && mine === asked) set(r.json);
    schedule();
    return { ok: r.ok, message: r.json?.message ?? r.json?.error ?? 'Could not reach the server.' };
  }

  account.onChange(() => {
    const name = account.state().username;
    if (name === who) return;
    who = name; asked++;
    set(EMPTY);
    schedule();
    poll();
  });

  return {
    state: () => state,
    signedIn: () => Boolean(who),
    subscribe(fn) { subs.add(fn); fn(state); return () => subs.delete(fn); },
    act,
    poll,
  };
}

// ---- screens

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (text, onClick, cls = 'ghost small') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); onClick(); }; return b; };

/** The Party block of the Friends page. The chat box stays put while the rest redraws, so a poll never wipes a half-typed line. */
export function mountPartyBlock(party) {
  const root = el('div', 'fr-party'), body = el('div'), log = el('div', 'pt-log'), status = el('p', 'pt-status');
  const form = el('form', 'pt-say'), input = el('input'), send = el('button', 'small', T.send);
  input.maxLength = 200; input.placeholder = T.say; input.setAttribute('aria-label', T.say); input.autocomplete = 'off';
  send.type = 'submit';
  status.setAttribute('role', 'status');
  form.append(input, send);
  root.append(el('h2', null, T.title), body, log, form, status);

  const act = async (op, extra) => { const r = await party.act(op, extra); status.textContent = r.message; return r.ok; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const m = input.value.trim();
    if (!m) return;
    input.value = '';
    if (!(await act('say', { m }))) input.value = m;
  };

  function row(name, line, cls, ...buttons) {
    const r = el('div', `fr-row ${cls}`);
    r.dataset.name = name;
    const what = el('div');
    what.append(el('b', null, name), el('small', null, line));
    r.append(el('i', 'fr-dot'), what, ...buttons);
    return r;
  }

  let drawn = '';
  party.subscribe(({ party: p, invites }) => {
    const key = JSON.stringify([p, invites]);
    if (key === drawn) return;
    drawn = key;
    const leads = p && p.leader === p.you;
    const rows = invites.map((n) => row(n, T.invited(n), 'request pt-invite',
      button(T.accept, () => act('accept', { username: n }), 'small pt-accept'), button(T.decline, () => act('decline', { username: n }))));
    if (p) {
      rows.push(...p.members.map((m) => row(m.username,
        [m.leader ? T.leader : '', m.match ? T.playing(TEAMS[m.match.team]?.name ?? '', m.match.name) : T[m.status]].filter(Boolean).join(' · '),
        m.status === 'away' ? 'offline' : m.status,
        ...(leads && m.username !== p.you ? [button(T.remove, () => act('kick', { username: m.username }))] : []))));
      rows.push(...p.invited.map((n) => row(n, T.waiting, 'request', ...(leads ? [button(T.cancel, () => act('kick', { username: n }))] : []))));
      rows.push(button(T.leave, () => act('leave'), 'ghost small pt-leave'));
    } else if (!invites.length) rows.push(el('p', 'fr-note', T.none));
    body.replaceChildren(...rows);
    log.replaceChildren(...(p?.chat ?? []).map((l) => { const line = el('div'); line.append(el('b', null, `${l.from}: `), l.m); return line; }));
    log.hidden = !p || !p.chat.length;
    form.hidden = !p;
    log.scrollTop = log.scrollHeight;
  });
  return root;
}

/** The card on the Play page: an invite, the battle your party is in, or who you are with. */
export function mountPartyCard(host, party, { onJoin }) {
  let drawn = '';
  party.subscribe((state) => {
    const card = partyCard(state);
    const key = JSON.stringify(card);
    if (key === drawn) return;
    drawn = key;
    host.hidden = !card;
    if (!card) return;
    const parts = [el('b', null, card.title)];
    if (card.kind === 'invite') {
      parts.push(button(T.accept, () => party.act('accept', { username: card.from }), 'invite-join pt-accept'),
        button(T.decline, () => party.act('decline', { username: card.from }), 'ghost'));
    } else {
      if (card.join) parts.push(button(T.join, () => onJoin(card.join), 'invite-join pt-join'));
      const chat = button(T.chat, () => {}, 'ghost');
      chat.dataset.go = 'friends'; // landing.js follows it
      chat.onclick = null;
      parts.push(chat);
    }
    host.replaceChildren(...parts);
  });
}
