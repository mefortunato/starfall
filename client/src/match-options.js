// Match setup options on the title screen (N.6d): the economy (gathered / classic) and construction (sites / auto) toggles,
// built from shared/game/economy-data.js MATCH_OPTIONS and remembered in localStorage. settings() is what a solo Match gets;
// the online server reads its own ECONOMY / CONSTRUCTION environment variables (server/config.js), so these apply to solo play.

import { MATCH_OPTIONS } from '../../shared/game/economy-data.js';

const KEY = (k) => `starfall.${k}`;
const load = (k, d, allowed) => { try { const v = JSON.parse(localStorage.getItem(KEY(k))); return allowed.includes(v) ? v : d; } catch { return d; } };

/** Mounts one toggle row per option into `host` (the menu's solo options). Returns { settings(), value(id), set(id, v) }. */
export function mountMatchOptions(host) {
  const state = {};
  const rows = {};
  for (const [id, o] of Object.entries(MATCH_OPTIONS)) {
    state[id] = load(o.store, o.default, o.options.map(([v]) => v));
    const wrap = document.createElement('div');
    wrap.className = 'match-opt';
    wrap.dataset.opt = id;
    const h = document.createElement('h4');
    h.textContent = o.title;
    const box = document.createElement('div');
    box.className = 'opts';
    box.id = `opt-${id}`;
    wrap.append(h, box);
    host.append(wrap);
    rows[id] = box;
  }
  function render(id) {
    const o = MATCH_OPTIONS[id], box = rows[id];
    const shown = id === 'construction' && state.economy === 'classic' ? 'auto' : state[id];
    box.replaceChildren();
    for (const [value, label, sub] of o.options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `opt ${shown === value ? 'on' : ''}`;
      b.dataset.value = value;
      b.innerHTML = '<b></b><span></span>';
      b.querySelector('b').textContent = label;
      b.querySelector('span').textContent = sub;
      // Sites need workers, which need a gathered economy: classic falls back to automatic construction (systems/construction.js).
      if (id === 'construction' && state.economy === 'classic') { b.disabled = value !== 'auto'; if (b.disabled) b.dataset.off = '1'; b.title = 'A classic economy has no workers: structures build themselves'; }
      b.onclick = () => set(id, value);
      box.append(b);
    }
  }
  function set(id, value) {
    if (!MATCH_OPTIONS[id]?.options.some(([v]) => v === value)) return;
    state[id] = value;
    localStorage.setItem(KEY(MATCH_OPTIONS[id].store), JSON.stringify(value));
    for (const k of Object.keys(rows)) render(k);
  }
  for (const k of Object.keys(rows)) render(k);
  return {
    settings: () => ({ economy: state.economy, construction: state.economy === 'classic' ? 'auto' : state.construction }),
    value: (id) => state[id],
    set,
  };
}
