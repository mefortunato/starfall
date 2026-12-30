// The admin's Reports page of the menu: what players reported (server/moderation.js), closing a report, and account bans
// (server/bans.js). Only an account the server marks as admin sees the tab, and the server checks every call again.
// Everything here comes from players, so it is only ever set as text.

import './reports-page.css';
import { REPORT_REASONS } from '../../shared/moderation-data.js';

export const BAN_LENGTHS = [[1, '1 day'], [7, '7 days'], [30, '30 days'], [0, 'No end']];
export const REPORTS_TEXT = {
  open: 'Open reports', all: 'All reports', none: 'No open reports.', noneAll: 'No reports yet.',
  bans: 'Banned accounts', noBans: 'Nobody is banned.', byName: 'Ban an account by name',
  guest: 'This was a guest, so there is no account to ban. The host or a vote can remove a guest from a match.',
  dismiss: 'Dismiss', reopen: 'Reopen', ban: 'Ban account', unban: 'Lift ban', reason: 'Reason (the player is shown this)',
  chat: 'What they said in the match', failed: 'Could not reach the server.',
};

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (text, cls, fn) => { const b = h('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const when = (v) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const reasonLabel = (id) => REPORT_REASONS.find(([r]) => r === id)?.[1] ?? id;
const person = (p) => (!p ? '?' : p.account ? `${p.name} (account ${p.account})` : `${p.name} (guest)`);

/** Returns { open(), close() }. */
export function mountReports(root, account) {
  let all = false, seen = 0;
  const list = h('div', 'ad-list'), banList = h('div', 'ad-list'), status = h('p', 'ad-status');
  const toggle = button(REPORTS_TEXT.all, 'ghost', () => { all = !all; refresh(); });
  const title = h('h2', null, REPORTS_TEXT.open);
  status.setAttribute('role', 'status');

  /** Length and reason, then the button. `name()` says whom. */
  function banForm(name, reportId) {
    const form = h('div', 'ad-form'), days = h('select'), why = h('input');
    days.setAttribute('aria-label', 'Length of the ban');
    days.append(...BAN_LENGTHS.map(([n, label]) => { const o = h('option', null, label); o.value = n; return o; }));
    why.type = 'text'; why.maxLength = 200; why.placeholder = REPORTS_TEXT.reason; why.setAttribute('aria-label', REPORTS_TEXT.reason);
    form.append(days, why, button(REPORTS_TEXT.ban, 'ghost ad-ban', () => {
      const username = name();
      if (username) act('/api/admin/ban', { username, days: Number(days.value), reason: why.value, ...(reportId ? { reportId } : {}) }, `${username} is banned.`);
    }));
    return form;
  }

  function reportCard(r) {
    const card = h('article', 'ad-card');
    card.dataset.id = r.id;
    const head = h('header');
    head.append(h('b', null, reasonLabel(r.reason)), h('small', null, `${when(r.ts)} · ${r.match?.name ?? 'match'}`));
    card.append(head, h('p', null, `${person(r.reporter)} reported ${person(r.reported)}`));
    if (r.note) card.append(h('p', 'ad-note', r.note));
    if (r.chat?.length) {
      const d = h('details'), ul = h('ul');
      ul.append(...r.chat.map((c) => h('li', null, c.m)));
      d.append(h('summary', null, `${REPORTS_TEXT.chat} (${r.chat.length})`), ul);
      card.append(d);
    }
    if (r.review) card.append(h('p', 'ad-done', `${r.review.outcome === 'banned' ? 'Banned' : 'Dismissed'} by ${r.review.by}, ${when(r.review.at)}`));
    if (r.banned) card.append(h('p', 'ad-done', 'This account is banned now.'));
    const name = r.reported?.account;
    if (!r.review && name && !r.banned) card.append(banForm(() => name, r.id));
    if (!r.review && !name) card.append(h('p', 'ad-done', REPORTS_TEXT.guest));
    card.append(button(r.review ? REPORTS_TEXT.reopen : REPORTS_TEXT.dismiss, 'ghost', () => act('/api/admin/reports/dismiss', { id: r.id, dismissed: !r.review })));
    return card;
  }

  function banRow(b) {
    const row = h('div', 'ad-row'), text = h('div');
    text.append(h('b', null, b.username), h('small', null, [b.until === null ? 'No end' : `Until ${day(b.until)}`, b.reason, `by ${b.by}, ${day(b.at)}`].filter(Boolean).join(' · ')));
    row.append(text, button(REPORTS_TEXT.unban, 'ghost', () => act('/api/admin/unban', { username: b.username }, `${b.username} can sign in again.`)));
    return row;
  }

  async function refresh() {
    const n = ++seen;
    const [r, b] = await Promise.all([account.get(`/api/admin/reports${all ? '?all=1' : ''}`), account.get('/api/admin/bans')]);
    if (n !== seen) return;
    title.textContent = all ? REPORTS_TEXT.all : REPORTS_TEXT.open;
    toggle.textContent = all ? REPORTS_TEXT.open : REPORTS_TEXT.all;
    if (!r.ok || !b.ok) { list.replaceChildren(h('p', 'ad-done', r.json?.error ?? REPORTS_TEXT.failed)); banList.replaceChildren(); return; }
    list.replaceChildren(...(r.json.reports.length ? r.json.reports.map(reportCard) : [h('p', 'ad-done', all ? REPORTS_TEXT.noneAll : REPORTS_TEXT.none)]));
    banList.replaceChildren(...(b.json.bans.length ? b.json.bans.map(banRow) : [h('p', 'ad-done', REPORTS_TEXT.noBans)]));
  }

  async function act(path, body, done = '') {
    status.textContent = '';
    const r = await account.post(path, body);
    status.textContent = r.ok ? done : r.json?.error ?? REPORTS_TEXT.failed;
    if (r.ok) refresh();
  }

  const who = h('input');
  who.type = 'text'; who.maxLength = 20; who.placeholder = 'Account name'; who.setAttribute('aria-label', 'Account name'); who.className = 'ad-who';
  const byName = h('div', 'ad-byname');
  byName.append(who, banForm(() => who.value.trim()));
  const head = h('div', 'ad-head');
  head.append(title, toggle);
  root.replaceChildren(head, status, list, h('h3', null, REPORTS_TEXT.bans), banList, h('h3', null, REPORTS_TEXT.byName), byName);
  account.onChange(() => { seen++; list.replaceChildren(); banList.replaceChildren(); status.textContent = ''; });
  return { open: () => { status.textContent = ''; refresh(); }, close() { seen++; } };
}
