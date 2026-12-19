// A small tab strip shared by the screens that would otherwise need a scroll bar: the title menu, the deploy sheet, the
// stronghold services screen and the gear window. Each tab is a button with a label and an optional short note (the current
// pick, e.g. "Assault Carbine"); its pane is shown, the others are hidden. Switching only toggles `hidden`, so a screen that
// rebuilds its DOM keeps the open tab by passing it back in `active` (onChange tells it which one that is).
//
//   const t = makeTabs({ tabs: [{ id: 'a', label: 'One', note: 'x' }, ...], active: 'a', onChange: (id) => ..., dragSwitch: true });
//   t.pane('a').append(...); parent.append(t.bar, t.body);
//
// With `stack` (the default) the panes share one grid cell and the hidden ones keep their space (visibility: hidden), so the
// screen keeps its size when you switch tabs instead of jumping. Arrow keys move between tabs (WAI-ARIA tabs pattern). With dragSwitch, holding a dragged item over a tab opens it, so a
// drag can reach a slot that sits in another tab.

import './ui-tabs.css';

const DRAG_OPEN_MS = 350;

export function makeTabs({ tabs, active, onChange, cls = '', dragSwitch = false, stack = true }) {
  const bar = document.createElement('div');
  bar.className = `ui-tabs ${cls}`.trim();
  bar.setAttribute('role', 'tablist');
  const body = document.createElement('div');
  body.className = `ui-tab-body${stack ? ' stack' : ''}`;
  const buttons = new Map(), panes = new Map(), notes = new Map();
  let current = tabs.some((t) => t.id === active) ? active : tabs[0]?.id;

  const select = (id, focus = false) => {
    if (!buttons.has(id)) return;
    const changed = id !== current;
    current = id;
    for (const [k, b] of buttons) {
      const on = k === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      panes.get(k).hidden = !on;
    }
    if (focus) buttons.get(id).focus();
    if (changed) onChange?.(id);
  };

  for (const t of tabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ui-tab';
    b.dataset.tab = t.id;
    b.setAttribute('role', 'tab');
    const label = document.createElement('b');
    label.textContent = t.label;
    const note = document.createElement('small');
    note.textContent = t.note ?? '';
    note.hidden = !t.note;
    b.append(label, note);
    b.onclick = () => select(t.id);
    b.onkeydown = (e) => {
      const ids = [...buttons.keys()].filter((k) => !buttons.get(k).hidden);
      const i = ids.indexOf(t.id);
      let next = null;
      if (e.key === 'ArrowRight') next = ids[(i + 1) % ids.length];
      else if (e.key === 'ArrowLeft') next = ids[(i - 1 + ids.length) % ids.length];
      else if (e.key === 'Home') next = ids[0];
      else if (e.key === 'End') next = ids[ids.length - 1];
      if (next) { e.preventDefault(); select(next, true); }
    };
    if (dragSwitch) {
      let timer = 0;
      b.addEventListener('dragenter', () => { clearTimeout(timer); timer = setTimeout(() => select(t.id), DRAG_OPEN_MS); });
      b.addEventListener('dragover', (e) => e.preventDefault());
      b.addEventListener('dragleave', () => clearTimeout(timer));
      b.addEventListener('drop', (e) => { e.preventDefault(); clearTimeout(timer); select(t.id); });
    }
    const pane = document.createElement('div');
    pane.className = 'ui-tab-pane';
    pane.dataset.tab = t.id;
    pane.setAttribute('role', 'tabpanel');
    bar.append(b);
    body.append(pane);
    buttons.set(t.id, b);
    panes.set(t.id, pane);
    notes.set(t.id, note);
  }
  select(current);

  return {
    bar,
    body,
    pane: (id) => panes.get(id),
    get active() { return current; },
    select: (id) => select(id),
    /** Updates the short note under a tab's label (empty hides it). */
    setNote(id, text) { const n = notes.get(id); if (!n) return; n.textContent = text ?? ''; n.hidden = !text; },
    /** Hides or shows a tab; hiding the open one opens the first visible tab. */
    show(id, on) {
      const b = buttons.get(id);
      if (!b) return;
      b.hidden = !on;
      if (!on && current === id) { const first = [...buttons.keys()].find((k) => !buttons.get(k).hidden); if (first) select(first); }
    },
  };
}
