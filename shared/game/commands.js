// Pure command rules (N.10a, DESIGN §17.10): priority, lock, permission, obedience and shape checks. No state, no
// Math.random (the obedience roll takes the caller's seeded rng). The server half is systems/comms.js.

import { COMMANDS, PRIORITY, PERMISSIONS, COMMS, OBEDIENCE } from './comms-data.js';

const R = COMMS.refusals;

export const priorityOf = (role) => PRIORITY[role] ?? 0;

/** The role of a sender: 'commander' | 'field' | 'player' | 'bot'. */
export function roleOf({ isCommander, isField, isBot }) {
  return isCommander ? 'commander' : isField ? 'field' : isBot ? 'bot' : 'player';
}

/** null if `role` may command under `permission`, else the refusal text. */
export function permissionError(permission, role) {
  if (!PERMISSIONS.includes(permission)) permission = COMMS.defaultPermission;
  if (permission === 'everyone') return null;
  if (role === 'commander') return null;
  if (permission === 'field' && role === 'field') return null;
  return R.permission[permission];
}

/**
 * Shape check of a command intent. `arena` is the arena radius; `resolve(id, k)` returns { x, z } for a valid target id
 * or null (the server looks things up). `self` ({ x, z }) fills the place of hold, need and follow.
 * Returns { ok: true, cmd: { k, x, z, id } } or { ok: false, why }.
 */
export function checkCommand(msg, arena, resolve, self) {
  const def = Object.hasOwn(COMMANDS, msg?.k) ? COMMANDS[msg.k] : null;
  if (!def) return { ok: false, why: R.kind };
  const k = msg.k;
  const hasPos = msg.x !== undefined && msg.x !== null && msg.z !== undefined && msg.z !== null;
  let x = hasPos ? Number(msg.x) : NaN, z = hasPos ? Number(msg.z) : NaN;
  const id = msg.id === undefined ? null : msg.id;
  if (hasPos && !(Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) <= arena)) return { ok: false, why: R.place };
  if (id !== null) {
    const at = resolve ? resolve(id, k) : null;
    if (!at) return { ok: false, why: R.target };
    if (!hasPos) { x = at.x; z = at.z; }
  }
  if (def.needs === 'target' && id === null) return { ok: false, why: R.target };
  if ((def.needs === 'pos' && !hasPos) || (def.needs === 'place' && !Number.isFinite(x))) return { ok: false, why: R.place };
  if (!Number.isFinite(x) && self && (k === 'hold' || k === 'need' || k === 'follow')) { x = self.x; z = self.z; }
  const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
  return { ok: true, cmd: { k, x: r1(x), z: r1(z), id } };
}

/** Is the command still in force at `now`? */
export const isActive = (active, now) => !!active && now < active.until;

/**
 * What happens when `incoming` ({ priority }) meets the team's `active` command at time `now`.
 * Returns { ok: true, action: 'set' | 'replace' } or { ok: false, action: 'ignore', why }.
 * Lower priority is ignored while a higher one is active; equal priority replaces only after the lock;
 * higher priority replaces at once.
 */
export function resolveConflict(active, incoming, now, lock = COMMS.lockSeconds) {
  if (!isActive(active, now)) return { ok: true, action: 'set' };
  if (incoming.priority < active.priority) return { ok: false, action: 'ignore', why: R.higher };
  if (incoming.priority === active.priority && now - active.since < lock) return { ok: false, action: 'ignore', why: R.locked };
  return { ok: true, action: 'replace' };
}

/** Builds the active-command record (it records who gave it). */
export function makeActive(cmd, by, role, now) {
  return { ...cmd, by: by.id, name: by.name, role, priority: priorityOf(role), since: now, until: now + COMMS.expireSeconds };
}

/** Sliding-window limiter on a list of timestamps: true (and records `now`) when under the cap. */
export function rateAllow(stamps, now, { count, window }) {
  while (stamps.length && stamps[0] <= now - window) stamps.shift();
  if (stamps.length >= count) return false;
  stamps.push(now);
  return true;
}

/** Chance an AI soldier obeys. ctx: { role (of the sender), k, hpFrac, midFight, campLocked, inAiSquad }. */
export function obedienceChance(ctx) {
  const O = OBEDIENCE;
  let c = O.base + (O.byPriority[ctx.role] ?? 0);
  if (ctx.inAiSquad) c += O.aiSquadBonus;
  const hurt = ctx.hpFrac !== undefined && ctx.hpFrac < O.hurtBelow;
  if (hurt) c *= O.hurtMul;
  if (ctx.midFight) c *= O.midFightMul;
  if (ctx.campLocked) c *= O.campLockedMul;
  if (hurt && (ctx.k === 'retreat' || ctx.k === 'need')) c *= O.retreatHurtMul;
  return Math.min(O.max, Math.max(O.min, c));
}

/** Rolls obedience with the caller's seeded rng (a function returning [0, 1)). Returns { obey, chance }. */
export function obeys(ctx, rng) {
  const chance = obedienceChance(ctx);
  return { obey: rng() < chance, chance };
}
