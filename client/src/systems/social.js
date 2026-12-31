// Client-only system (online battles): the "Players and invite" panel of the game menu. Invite links for a friend (my side or
// the other), the people in the match, and for each of them Mute (kept in this browser), Report and Remove / Vote to remove.
// The server side is server/moderation.js; messages: social { op: 'people' | 'report' | 'kick' } up, social { k } down.

import './social.css';
import { REPORT_REASONS, MODERATION } from '../../../shared/moderation-data.js';
import { TEAMS } from '../../../shared/game/data.js';
import { muteList, inviteUrl } from '../social-logic.js';
import { sfx } from '../sfx.js';

const POLL_MS = 2000;
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = (cls, text, onClick) => {
  const b = h('button', cls, text);
  b.type = 'button';
  b.onclick = () => { sfx.ui(); onClick(); };
  return b;
};

export default function social(game) {
  const mutes = muteList();
  const available = !!game.net?.online;
  let data = null, timer = null, reporting = null;

  const back = h('div', 'so-back');
  back.id = 'social-panel';
  back.hidden = true;
  const panel = h('div', 'so-panel');
  const head = h('div', 'so-head');
  head.append(h('h2', null, 'Players and invite'), button('ghost so-close', 'Close', close));
  const invites = h('div', 'so-invite');
  const link = h('input', 'so-link');
  link.readOnly = true;
  link.hidden = true;
  const list = h('div', 'so-list');
  const form = h('form', 'so-report');
  form.hidden = true;
  const status = h('p', 'so-status');
  status.setAttribute('role', 'status');
  panel.append(head, invites, link, list, form, status);
  back.append(panel);
  document.getElementById('hud')?.append(back);

  // -- report form
  const about = h('p', 'so-about');
  const reason = h('select');
  for (const [id, label] of REPORT_REASONS) { const o = h('option', null, label); o.value = id; reason.append(o); }
  const note = h('textarea');
  note.maxLength = MODERATION.maxNote;
  note.rows = 3;
  note.placeholder = 'What happened? (optional)';
  const sendBtn = h('button', 'so-send', 'Send report');
  sendBtn.type = 'submit';
  form.append(about, reason, note, h('p', 'so-hint', 'Their recent chat in this match is sent with the report.'), sendBtn, button('ghost', 'Cancel', () => { form.hidden = true; reporting = null; }));
  form.onsubmit = (e) => {
    e.preventDefault();
    if (reporting === null) return;
    game.net.send({ t: 'social', op: 'report', sid: reporting, reason: reason.value, note: note.value });
    form.hidden = true;
    reporting = null;
  };

  // -- invite
  async function copy(team) {
    if (!data) return;
    const url = inviteUrl(location.origin, data.match.id, team);
    link.value = url;
    link.hidden = false;
    try { await navigator.clipboard.writeText(url); status.textContent = 'Invite link copied. Send it to your friend.'; }
    catch { link.select(); status.textContent = 'Copy the link above and send it to your friend.'; }
  }
  if (game.spectating) invites.append(button('so-copy', 'Copy invite link', () => copy(null)));
  else invites.append(button('so-copy', 'Copy link: join my team', () => copy(game.team)), button('ghost so-rival', 'Copy link: play against me', () => copy(1 - game.team)));

  // -- people (rows are kept by sid and updated in place, so a poll never swaps a button from under the pointer)
  const rows = new Map();
  function row(sid) {
    const el = h('div', 'so-row');
    el.dataset.sid = sid;
    const name = h('b'), tag = h('small'), r = { el, name, tag, p: null };
    r.mute = button('ghost so-mute', 'Mute', () => { mutes.toggle(r.p.name); paint(); });
    r.report = button('ghost so-report-b', 'Report', () => {
      reporting = r.p.sid;
      about.textContent = `Report ${r.p.name}`;
      note.value = '';
      form.hidden = false;
      reason.focus();
    });
    r.kick = button('ghost so-kick', 'Remove', () => game.net.send({ t: 'social', op: 'kick', sid: r.p.sid }));
    r.friend = button('ghost so-friend', 'Add friend', () => game.net.send({ t: 'social', op: 'friend', sid: r.p.sid }));
    el.append(name, tag, r.friend, r.mute, r.report, r.kick);
    return r;
  }
  function paint() {
    if (!data) return;
    const seen = new Set();
    const order = [...data.people].sort((a, b) => Number(a.spec) - Number(b.spec) || (a.team ?? 2) - (b.team ?? 2) || a.sid - b.sid);
    for (const p of order) {
      let r = rows.get(p.sid);
      if (!r) { r = row(p.sid); rows.set(p.sid, r); list.append(r.el); }
      r.p = p;
      seen.add(p.sid);
      const me = p.sid === data.you;
      r.name.textContent = p.name;
      r.name.style.color = p.spec ? '' : TEAMS[p.team]?.color ?? '';
      r.tag.textContent = [me ? 'you' : '', p.host ? 'host' : '', p.spec ? 'spectator' : TEAMS[p.team]?.short ?? '', p.votes ? `${p.votes} of ${p.need} votes to remove` : ''].filter(Boolean).join(' · ');
      r.mute.textContent = mutes.has(p.name) ? 'Unmute' : 'Mute';
      r.mute.hidden = r.report.hidden = me;
      r.friend.hidden = !p.befriend;
      r.kick.hidden = me || (!data.host && (p.host || !!game.spectating));
      r.kick.textContent = data.host ? 'Remove' : p.voted ? 'Voted' : 'Vote to remove';
      r.kick.disabled = !data.host && p.voted;
    }
    for (const [sid, r] of rows) if (!seen.has(sid)) { r.el.remove(); rows.delete(sid); }
  }

  const ask = () => game.net.send({ t: 'social', op: 'people' });
  function open() {
    if (!available) return;
    back.hidden = false;
    form.hidden = true; link.hidden = true; status.textContent = ''; reporting = null;
    game.controls?.releaseAll();
    game.keys?.clear();
    ask();
    clearInterval(timer);
    timer = setInterval(ask, POLL_MS);
  }
  function close() {
    back.hidden = true;
    clearInterval(timer);
    timer = null;
  }
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });

  // While the panel is open the keyboard is its own: typing works, and nothing reaches the game underneath.
  const onKey = (e) => {
    if (back.hidden || game.disposed) return;
    e.stopImmediatePropagation();
    if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); close(); }
  };
  window.addEventListener('keydown', onKey, true);

  const api = {
    available, open, close,
    get isOpen() { return !back.hidden; },
    /** Whether chat and call-outs from this name are hidden. */
    muted: (name) => mutes.has(name),
  };
  game.social = api;

  return {
    id: 'social',
    messages: {
      social(msg) {
        if (msg.k === 'people') { data = msg; paint(); }
        else if (msg.k === 'result') { status.textContent = msg.m || ''; if (back.hidden && msg.m) game.hud.toast(msg.m, msg.ok ? 'info' : 'err', 4000); }
      },
    },
    frame() { if (!back.hidden && game.mode === 'over') close(); },
    dispose() {
      close();
      window.removeEventListener('keydown', onKey, true);
      back.remove();
      if (game.social === api) game.social = null;
    },
  };
}
