// Desktop-first notice on touch-only devices (decision and text in desktop-only-data.js). Lives on <body> above the menu.
import { DESKTOP_ONLY, shouldShowDesktopOnly } from './desktop-only-data.js';
import './desktop-only.css';

export function mountDesktopOnly() {
  const mm = (q) => !!globalThis.matchMedia?.(q).matches;
  let stored = false;
  try { stored = localStorage.getItem(DESKTOP_ONLY.storageKey) === '1'; } catch { /* private mode */ }
  const show = shouldShowDesktopOnly({
    coarse: mm('(pointer: coarse)'), anyFine: mm('(any-pointer: fine)'), webdriver: !!navigator.webdriver,
    params: new URLSearchParams(location.search), stored,
  });
  if (!show) return null;
  const t = DESKTOP_ONLY.text;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const back = el('div', 'do-backdrop');
  back.id = 'desktop-only';
  const card = el('div', 'do-card');
  const copy = el('button', 'do-btn', t.copy);
  const go = el('button', 'do-btn ghost', t.tryAnyway);
  const row = el('div', 'do-row');
  row.append(copy, go);
  card.append(el('small', '', t.kicker), el('h2', '', t.title), el('p', '', t.body), row, el('p', 'do-note', t.note));
  back.append(card);
  document.body.append(back);
  copy.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}`;
    try { await navigator.clipboard.writeText(url); copy.textContent = t.copied; } catch { copy.textContent = url; }
  });
  go.addEventListener('click', () => {
    try { localStorage.setItem(DESKTOP_ONLY.storageKey, '1'); } catch { /* private mode: shown again next visit */ }
    back.remove();
  });
  return back;
}
