// Pure part of the HUD layout (DESIGN §17.15): which panel of a column gives way when the column is too short.
// No DOM here so it can be tested (tests/hud-layout.test.js); client/src/hud-layout.js measures and applies it.

export const FULL = 'full', TITLE = 'title', HIDE = 'hide';

/** The step after `state` for a panel, or null when it cannot give way any more. */
export function nextStep(item, state) {
  const steps = item.steps || [];
  if (state === FULL) {
    if (steps.includes(TITLE) && (item.titleH ?? 0) < item.h) return TITLE;
    return steps.includes(HIDE) ? HIDE : null;
  }
  if (state === TITLE) return steps.includes(HIDE) ? HIDE : null;
  return null;
}

/** Height a panel takes in a state. hideH: what still shows of a hidden one (the chat's input row while someone types). */
export function heightIn(item, state) {
  if (state === HIDE) return item.hideH ?? 0;
  if (state === TITLE) return Math.min(item.titleH ?? item.h, item.h);
  return item.h;
}

/** Total height of a column's panels (hidden ones take nothing, not even a gap). */
export function columnHeight(items, states, gap) {
  let sum = 0, n = 0;
  for (const it of items) {
    const h = heightIn(it, states.get(it.id) || FULL);
    if (h <= 0) continue;
    sum += h;
    n++;
  }
  return sum + gap * Math.max(0, n - 1);
}

/**
 * Decide each panel's state. items: [{ id, h (its full height), priority, steps, titleH, order }] (only panels that
 * take room now); avail: the column's height. The lowest priority gives way first (ties: the one nearer the top of
 * the stack); every panel starts full. Returns Map id -> 'full' | 'title' | 'hide'.
 */
export function planColumn(items, avail, gap) {
  const states = new Map(items.map((it) => [it.id, FULL]));
  for (let guard = 0; guard < items.length * 2 + 1; guard++) {
    if (columnHeight(items, states, gap) <= avail) break;
    let pick = null;
    for (const it of items) {
      if (!nextStep(it, states.get(it.id))) continue;
      if (!pick || it.priority < pick.priority || (it.priority === pick.priority && (it.order ?? 0) < (pick.order ?? 0))) pick = it;
    }
    if (!pick) break; // nothing can give way: the column overflows (tools/hud-overlap.mjs reports it)
    states.set(pick.id, nextStep(pick, states.get(pick.id)));
  }
  return states;
}

/** A panel's region and order in a game mode (PANELS[id].modes overrides the plain entry). */
export function placeFor(def, mode) {
  const o = def.modes?.[mode];
  return { region: o?.region ?? def.region, order: o?.order ?? def.order };
}
