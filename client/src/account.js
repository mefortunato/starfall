// Accounts on the menu (P5.4): sign in, register, sign out, over the HTTP API of server/api.js. The session token is kept
// in localStorage and sent on the WebSocket `join` / `lobby` message; guests (no token) play as before. When the server
// reports no database (`/api/status` -> { accounts: false }, or no API at all on a static host) the panel says
// "guests only" and nothing else is offered.
//
// The top half is DOM-free (storage, validation, the controller) so node tests can import it; mountAccount() is the panel.

import { SESSION_KEY, USERNAME, PASSWORD, ACCOUNT_TEXT } from './lobby-data.js';

if (globalThis.document) import('./lobby.css');

// ---- pure

/** The saved session { token, username } or null (missing, malformed or expired). */
export function readSession(storage, now = Date.now()) {
  try {
    const s = JSON.parse(storage.getItem(SESSION_KEY));
    if (!s || typeof s.token !== 'string' || !s.token || typeof s.username !== 'string') return null;
    if (typeof s.expiresAt === 'number' && s.expiresAt <= now) return null;
    return { token: s.token, username: s.username, expiresAt: s.expiresAt ?? null };
  } catch { return null; }
}
export function saveSession(storage, s) { try { storage.setItem(SESSION_KEY, JSON.stringify({ token: s.token, username: s.username, expiresAt: s.expiresAt ?? null })); } catch { /* storage full or blocked: the session lasts this page only */ } }
export function clearSession(storage) { try { storage.removeItem(SESSION_KEY); } catch { /* nothing to clear */ } }

/** The first problem with a username and password (the server checks again, and also refuses common passwords), or null. */
export function checkCredentials(username, password, { register = false } = {}) {
  if (typeof username !== 'string' || !username.trim()) return ACCOUNT_TEXT.badUsername;
  if (register) {
    if (username.length < USERNAME.min || username.length > USERNAME.max || !USERNAME.pattern.test(username)) return ACCOUNT_TEXT.badUsername;
    if (typeof password !== 'string' || password.length < PASSWORD.min || password.length > PASSWORD.max) return ACCOUNT_TEXT.badPassword;
  } else if (typeof password !== 'string' || !password) return ACCOUNT_TEXT.badPassword;
  return null;
}

/**
 * The account controller. `fetchFn` and `storage` are injected for tests. Methods never throw: they resolve to
 * { ok: true } or { ok: false, error: text }.
 *   state(): { available: bool|null (null = not asked yet), username: string|null }
 */
export function createAccount({ fetchFn = (...a) => globalThis.fetch(...a), storage = globalThis.localStorage, now = Date.now } = {}) {
  let available = null, session = readSession(storage, now());
  let admin = false; // from the server each time, never stored: the report screen is its to give
  const listeners = new Set();
  const changed = () => { for (const f of listeners) f(); };

  async function call(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetchFn(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let json = null;
    try { json = await res.json(); } catch { /* an empty or non-JSON body */ }
    return { status: res.status, ok: res.ok, json, retryAfter: Number(res.headers?.get?.('Retry-After')) || 0 };
  }
  const problem = (r) => (r.json && typeof r.json.error === 'string' ? r.json.error : ACCOUNT_TEXT.failed);

  async function init() {
    try {
      const r = await call('/api/status');
      available = Boolean(r.ok && r.json?.accounts);
    } catch { available = false; }
    if (!available) { if (session) { clearSession(storage); session = null; } changed(); return; }
    if (session) { // is the saved token still good?
      try {
        const r = await call('/api/me', { token: session.token });
        if (r.ok && r.json?.account) { session = { ...session, username: r.json.account.username }; admin = Boolean(r.json.account.admin); }
        else if (r.status === 401) { clearSession(storage); session = null; }
      } catch { /* offline right now: keep the token, the server decides on join */ }
    }
    changed();
  }

  async function enter(path, username, password, register) {
    const bad = checkCredentials(username, password, { register });
    if (bad) return { ok: false, error: bad };
    try {
      const r = await call(path, { method: 'POST', body: { username, password } });
      if (!r.ok || !r.json?.token) return { ok: false, error: problem(r) };
      session = { token: r.json.token, username: r.json.account?.username ?? username, expiresAt: r.json.expiresAt ?? null };
      saveSession(storage, session);
      admin = Boolean(r.json.account?.admin);
      changed();
      return { ok: true };
    } catch { return { ok: false, error: ACCOUNT_TEXT.network }; }
  }

  /** An authenticated GET: { ok: true, [as]: body } when the body has `field`, else { ok: false, error }. */
  async function read(path, params, field, as) {
    if (!session) return { ok: false, error: null };
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    try {
      const r = await call(q ? `${path}?${q}` : path, { token: session.token });
      if (r.ok && r.json?.[field]) return { ok: true, [as]: r.json };
      if (r.status === 401) { session = null; clearSession(storage); changed(); }
      return { ok: false, error: problem(r) };
    } catch { return { ok: false, error: ACCOUNT_TEXT.network }; }
  }

  return {
    init,
    login: (u, p) => enter('/api/login', u, p, false),
    register: (u, p) => enter('/api/register', u, p, true),
    async logout() {
      const token = session?.token;
      session = null; clearSession(storage); changed(); // signed out here at once, whatever the server says
      if (token) { try { await call('/api/logout', { method: 'POST', token }); } catch { /* the token expires on its own */ } }
      return { ok: true };
    },
    /** The server said our token is no good (acct ok: false): drop it. */
    expire() { if (!session) return; session = null; clearSession(storage); changed(); },
    state: () => ({ available, username: session?.username ?? null, ...(session && admin ? { admin: true } : {}) }),
    token: () => session?.token ?? null,
    /** An authenticated POST (the workshop): { ok, status, json, retryAfter } or { ok: false, status: 0, json: null } when the server cannot be reached. */
    async post(path, body) {
      if (!session) return { ok: false, status: 401, json: null, retryAfter: 0 };
      try {
        const r = await call(path, { method: 'POST', body: body ?? {}, token: session.token });
        if (r.status === 401) { session = null; clearSession(storage); changed(); }
        return r;
      } catch { return { ok: false, status: 0, json: null, retryAfter: 0 }; }
    },
    /** An authenticated GET, answered like post(). */
    async get(path) {
      if (!session) return { ok: false, status: 401, json: null, retryAfter: 0 };
      try {
        const r = await call(path, { token: session.token });
        if (r.status === 401) this.expire();
        return r;
      } catch { return { ok: false, status: 0, json: null, retryAfter: 0 }; }
    },
    /** GET /api/stash for the signed-in account: { ok, stash } or { ok: false, error }. */
    async stash() {
      if (!session) return { ok: false, error: null };
      try {
        const r = await call('/api/stash', { token: session.token });
        if (r.ok && r.json) return { ok: true, stash: r.json };
        if (r.status === 401) this.expire();
        return { ok: false, error: problem(r) };
      } catch { return { ok: false, error: ACCOUNT_TEXT.network }; }
    },
    /** GET /api/friends: { ok, list } or { ok: false, error }. Changes go through post('/api/friends'). */
    async friends() {
      if (!session) return { ok: false, error: null };
      try {
        const r = await call('/api/friends', { token: session.token });
        if (r.ok && r.json?.friends) return { ok: true, list: r.json };
        if (r.status === 401) this.expire();
        return { ok: false, error: problem(r) };
      } catch { return { ok: false, error: ACCOUNT_TEXT.network }; }
    },
    /** GET /api/profile (your career and match history): { ok, profile } or { ok: false, error }. `before` pages back. */
    async profile(before) { return read('/api/profile', { before }, 'totals', 'profile'); },
    /** Another player's career, by username. */
    async player(name, before) { return read('/api/player', { name, before }, 'totals', 'profile'); },
    /** A leaderboard: { ok, board }. `others` counts only matches with a second person in them. */
    async leaderboard(by, others) { return read('/api/leaderboard', { by, people: others ? 'others' : undefined }, 'rows', 'board'); },
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}

// ---- panel

/** Mounts the account panel into `host`; it re-renders whenever the controller changes. */
export function mountAccount(host, account) {
  let form = null; // null | 'login' | 'register'
  let note = '';
  host.className = 'acct';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (label, onclick, cls = 'ghost small') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = onclick; return b; };

  function render() {
    const { available, username } = account.state();
    host.replaceChildren();
    host.dataset.state = available === null ? 'checking' : !available ? 'off' : username ? 'in' : 'out';
    if (available === null) { host.hidden = true; return; }
    host.hidden = false;
    const row = el('div', 'acct-row');
    if (!available) {
      row.append(el('span', 'acct-line', ACCOUNT_TEXT.guestsOnly));
      host.append(row);
      return;
    }
    if (username) {
      row.append(el('span', 'acct-line', ACCOUNT_TEXT.signedIn(username)), button('Sign out', async () => { note = ''; await account.logout(); }));
      host.append(row);
    } else {
      row.append(el('span', 'acct-line', ACCOUNT_TEXT.signedOut));
      if (!form) row.append(button('Sign in', () => { form = 'login'; note = ''; render(); }), button('Create account', () => { form = 'register'; note = ''; render(); }));
      host.append(row);
      if (form) { const pop = el('div', 'acct-pop'); pop.append(el('p', 'acct-why', ACCOUNT_TEXT.why), formEl()); host.append(pop); }
    }
    if (note) (host.querySelector('.acct-pop') ?? host).append(el('p', 'acct-note', note));
  }

  function formEl() {
    const register = form === 'register';
    const f = el('form', 'acct-form');
    const u = el('input'); u.name = 'username'; u.placeholder = 'Username'; u.maxLength = USERNAME.max; u.autocomplete = 'username'; u.autocapitalize = 'off'; u.spellcheck = false;
    const p = el('input'); p.name = 'password'; p.type = 'password'; p.placeholder = 'Password'; p.maxLength = PASSWORD.max; p.autocomplete = register ? 'new-password' : 'current-password';
    const go = el('button', 'acct-go', register ? 'Create account' : 'Sign in'); go.type = 'submit';
    const cancel = button('Cancel', () => { form = null; note = ''; render(); });
    f.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel.click(); } };
    f.append(u, p, go, cancel);
    if (register) f.append(el('small', 'acct-hint', `${ACCOUNT_TEXT.username}. ${ACCOUNT_TEXT.password}.`));
    f.onsubmit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      // Drop the last attempt's error first: on success the controller's change event re-renders before we get here.
      note = '';
      f.parentElement?.querySelector('.acct-note')?.remove();
      const r = await (register ? account.register(u.value.trim(), p.value) : account.login(u.value.trim(), p.value));
      if (r.ok) { form = null; render(); return; }
      go.disabled = false;
      note = r.error;
      let n = f.parentElement.querySelector('.acct-note');
      if (!n) { n = el('p', 'acct-note'); f.parentElement.append(n); }
      n.textContent = note;
    };
    queueMicrotask(() => u.focus());
    return f;
  }

  account.onChange(render);
  render();
  return {
    render,
    setNote(text) { note = text; render(); },
    /** Opens the form ('login' or 'register'); false when there is nothing to sign in to, or someone already is. */
    ask(which = 'login') {
      const { available, username } = account.state();
      if (!available || username) return false;
      form = which; note = ''; render();
      return true;
    },
  };
}
