// Aim target and fighting target on the client (DESIGN §16.8). Pure state and rules, importable in node for tests;
// targeting.js owns one TargetSlots and does the drawing and the messages.
//
//   aim       what Tab, clicks, F1-F6 and the target frame select; actions act on it (falling back to the fighting
//             target); never attacked automatically. With no manual aim it follows the fighting target; a manual aim
//             stays until it is cleared (its target dies or becomes invalid, a click on empty ground, Esc). No timeout.
//   engaged   the fighting target, owned by the match (snap.me[4]); only the auto-attack and "in combat" use it.

export class TargetSlots {
  constructor() {
    this.manual = null;  // a manual aim (breaks the link to the fighting target) or null
    this.engaged = null; // the fighting target as the match last said
  }

  /** The aim: the manual one, else the fighting target. */
  get aim() { return this.manual ?? this.engaged; }

  /** Does the aim follow the fighting target? */
  get linked() { return this.manual === null; }

  /** Tab, a click, F1-F6: a manual aim (null clears it). */
  select(id) { this.manual = typeof id === 'string' && id ? id : null; }

  /** A click on empty ground, Esc, or the aimed target is gone: the aim follows the fighting target again. */
  clearAim() { this.manual = null; }

  /** The fighting target from the match. */
  setEngaged(id) { this.engaged = typeof id === 'string' && id ? id : null; }

  /** My soldier died: no aim and no fighting target are carried into the next life. */
  onDeath() { this.manual = null; this.engaged = null; }

  /** Drop a manual aim for which valid(id) is false (dead, gone). True when it was dropped. */
  validate(valid) {
    if (this.manual === null || valid(this.manual)) return false;
    this.manual = null;
    return true;
  }
}

/**
 * What the combat key (Q) does, DESIGN §16.8:
 *   not in combat, an aim            → engage the aim
 *   not in combat, no aim            → engage the closest valid enemy (closest(): Tab's nearest-first, line of sight)
 *   in combat, the aim is another    → switch the fighting target to the aim (stay in combat)
 *   in combat, the aim is the fight or empty → leave combat
 * Returns the `combat` message fields: { on: 1, id } or { on: 0 }, or null when there is nothing to engage. `self` (my own
 * id) never counts as an aim here: you cannot fight yourself.
 */
export function qIntent({ engaged = null, aim = null, closest = () => null, self = null }) {
  const a = aim && aim !== self ? aim : null;
  if (!engaged) {
    const id = a ?? closest() ?? null;
    return id ? { on: 1, id } : null;
  }
  if (a && a !== engaged) return { on: 1, id: a };
  return { on: 0 };
}

/**
 * A left click: on nothing → 'clear' (the aim follows the fighting target again); on a target → 'select' it as the aim;
 * the second click on the same target within `window` seconds → 'engage' it (double-click, DESIGN §16.8).
 * last: { id, t } of the previous click; returns { kind, id, last } with the new `last` to keep.
 */
export function classifyClick(last, id, now, window) {
  if (!id) return { kind: 'clear', id: null, last: { id: null, t: 0 } };
  const again = !!last && last.id === id && now - last.t < window;
  return { kind: again ? 'engage' : 'select', id, last: { id, t: again ? 0 : now } };
}

/**
 * The target id an action is sent with (the match validates range and line of sight again). kind: the action record's
 * `target` ('self', 'enemy', 'friendly', 'ground', 'any'). Hostile actions take the aim, falling back to the fighting
 * target; friendly ones an aimed friend, else a friendly fighting target (a Mender fight), else yourself.
 * hostile(id) → true / false, or null when unknown here.
 */
export function actionTarget(kind, { aim = null, engaged = null, self = null, hostile = () => null }) {
  if (kind === 'self') return self;
  if (kind === 'ground') return null;
  const slots = [aim, engaged].filter(Boolean);
  if (kind === 'enemy') return slots.find((id) => id !== self && hostile(id) === true) ?? null;
  if (kind === 'friendly') return slots.find((id) => id === self || hostile(id) === false) ?? self;
  return slots[0] ?? null;
}
