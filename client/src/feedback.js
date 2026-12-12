// "Report a bug or idea" form (R0.8): a footer link on the menu and a button on the key-binding screen open it. It
// POSTs to the game server's /feedback. Importing this file starts the error ring buffer, so import it early.

import { getQuality } from './quality.js';
import { versionLabel } from './version.js';
import { FEEDBACK_TEXT as T, FEEDBACK_EVENT, pushRing, feedbackPayload } from './feedback-data.js';
import './feedback.css';

const errors = [], notes = [];
let installed = false;

/** Keeps the last 20 console errors, uncaught errors and rejected promises (text only). */
export function installDiagnostics() {
  if (installed) return;
  installed = true;
  const orig = console.error.bind(console);
  console.error = (...args) => {
    try { pushRing(errors, args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '), 20); } catch { /* never break logging */ }
    orig(...args);
  };
  window.addEventListener('error', (e) => pushRing(errors, `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`, 20));
  window.addEventListener('unhandledrejection', (e) => pushRing(errors, `Unhandled: ${e.reason?.message || e.reason}`, 20));
}
installDiagnostics();

/** The server's `note` toasts (game text such as "Barracks complete."); the form attaches the last 5. */
export const noteSeen = (m) => { if (typeof m === 'string') pushRing(notes, m, 5); };

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Mounts the form. `seed()` gives the running match's map seed (or undefined on the menu). Returns { open, close, el }. */
export function mountFeedback({ seed = () => undefined } = {}) {
  const back = h('div', 'ob-backdrop fb-back');
  back.hidden = true;
  const form = h('form', 'ob-howto fb-form');
  form.noValidate = true;
  back.append(form);
  document.body.append(back);

  const render = () => {
    form.replaceChildren();
    const head = h('header');
    head.append(h('h2', null, T.title));
    form.append(head);
    const body = h('div', 'ob-body fb-body');
    body.append(h('p', null, T.intro));

    const cats = h('div', 'fb-cats');
    cats.setAttribute('role', 'radiogroup');
    T.categories.forEach(([value, label], i) => {
      const l = h('label', 'fb-cat');
      const r = h('input');
      r.type = 'radio'; r.name = 'category'; r.value = value; r.checked = i === 0;
      l.append(r, h('span', null, label));
      cats.append(l);
    });
    body.append(cats);

    const textLabel = h('label', 'fb-field');
    textLabel.append(h('span', null, T.textLabel));
    const text = h('textarea');
    text.name = 'text'; text.rows = 5; text.maxLength = 2000; text.autocomplete = 'off';
    textLabel.append(text);
    body.append(textLabel);

    const contactLabel = h('label', 'fb-field');
    contactLabel.append(h('span', null, T.contactLabel));
    const contact = h('input');
    contact.type = 'text'; contact.name = 'contact'; contact.maxLength = 120; contact.autocomplete = 'off';
    contactLabel.append(contact, h('small', null, T.contactHint));
    body.append(contactLabel);

    const attachLabel = h('label', 'fb-attach');
    const attach = h('input');
    attach.type = 'checkbox'; attach.name = 'attach'; attach.checked = true;
    const attachText = h('span');
    attachText.append(h('b', null, T.attachLabel), h('small', null, T.attachHint));
    attachLabel.append(attach, attachText);
    body.append(attachLabel);

    const status = h('p', 'fb-status');
    status.setAttribute('role', 'status');
    body.append(status);
    form.append(body);

    const foot = h('footer');
    const cancel = h('button', 'ob-btn ghost', T.cancel);
    cancel.type = 'button';
    cancel.onclick = () => api.close();
    const send = h('button', 'ob-btn', T.send);
    send.type = 'submit';
    foot.append(cancel, send);
    form.append(foot);

    form.onsubmit = async (e) => {
      e.preventDefault();
      const value = text.value.trim();
      if (value.length < 3) { status.textContent = T.tooShort; status.dataset.kind = 'error'; text.focus(); return; }
      send.disabled = true;
      status.textContent = T.sending; status.dataset.kind = '';
      const env = { version: versionLabel(), ua: navigator.userAgent, quality: getQuality().name, seed: seed(), errors, notes };
      const category = form.querySelector('input[name=category]:checked').value;
      try {
        const res = await fetch('/feedback', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(feedbackPayload({ category, text: value, contact: contact.value, attach: attach.checked }, env)),
        });
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.ok) {
          form.replaceChildren();
          const done = h('div', 'ob-body fb-body');
          const msg = h('p', 'fb-done', T.thanks);
          msg.setAttribute('role', 'status');
          msg.dataset.kind = 'ok';
          done.append(msg);
          const f = h('footer');
          const close = h('button', 'ob-btn', 'Close');
          close.type = 'button';
          close.onclick = () => api.close();
          f.append(close);
          form.append(h('header', null), done, f);
          close.focus();
        } else {
          status.textContent = j.error || T.offline; status.dataset.kind = 'error';
          send.disabled = false;
        }
      } catch {
        status.textContent = T.offline; status.dataset.kind = 'error';
        send.disabled = false;
      }
    };
  };

  const onKey = (e) => { if (!back.hidden && e.code === 'Escape') { api.close(); e.preventDefault(); e.stopImmediatePropagation(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) api.close(); });
  const onEvent = () => api.open();
  window.addEventListener(FEEDBACK_EVENT, onEvent);
  const api = {
    el: back,
    open() { render(); back.hidden = false; form.querySelector('textarea')?.focus(); },
    close() { back.hidden = true; },
    dispose() { window.removeEventListener('keydown', onKey, true); window.removeEventListener(FEEDBACK_EVENT, onEvent); back.remove(); },
  };
  return api;
}
