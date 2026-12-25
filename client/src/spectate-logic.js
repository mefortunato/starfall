// The rules behind the spectator's camera (systems/spectate.js): who can be followed, who comes next, and where the camera goes.
// Pure and importable in node for tests (tests/spectate-view.test.js).

import { SPECTATE_VIEW } from './spectate-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The share of the way to go in dt at `rate` (1/s), the same at any frame rate. */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/** The soldiers in the order they are listed and cycled: team by team, each in the order they joined. Commanders are not on the field. */
export function fieldOrder(roster) {
  return [...roster].filter((r) => r.role !== 'commander').sort((a, b) => a.team - b.team || a.id - b.id);
}

/** The next player to follow after `current` (dir 1 or -1), skipping the dead and the other team (`team`: 0, 1 or null for both). Null when there is nobody. */
export function stepPlayer(order, current, dir, team = null) {
  const n = order.length, ok = (r) => r.alive && (team === null || r.team === team);
  const at = order.findIndex((r) => r.id === current);
  for (let i = 1; i <= n; i++) {
    const r = order[(((at < 0 && dir < 0 ? 0 : at) + dir * i) % n + n) % n];
    if (ok(r)) return r.id;
  }
  return null;
}

/** Both teams, then each alone, then both again. */
export const nextFilter = (team) => (team === null ? 0 : team === 0 ? 1 : null);

/** The number key of a place in the list: 1 to 9, then 0 for the tenth; none after that. */
export const keyOf = (i) => (i < 9 ? String(i + 1) : i === 9 ? '0' : '');
export function placeOfKey(code) {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  return m ? (+m[1] + 9) % 10 : -1;
}

/** One wheel event as a factor: dy > 0 is towards you. */
export const wheelFactor = (dy, step) => (dy > 0 ? step : 1 / step);

/** Turn a view by a mouse move of dx, dy pixels. */
export function turn(view, dx, dy, lim, sens = SPECTATE_VIEW.sens) {
  view.yaw = wrap(view.yaw - dx * sens);
  view.pitch = clamp(view.pitch - dy * sens, lim.pitchMin, lim.pitchMax);
  return view;
}

/** The unit vector a camera at yaw, pitch looks along. */
export function forward(yaw, pitch) {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
}

/**
 * One step of the free camera. `s`: { x, y, z, vx, vy, vz, yaw, pitch, speed }, changed in place; `keys`: { fwd, right, up } each
 * -1..1 and `fast`; `ground`: heightAt(x, z); `radius`: the map's.
 */
export function flyStep(s, keys, dt, { ground, radius }, C = SPECTATE_VIEW.free) {
  const f = forward(s.yaw, s.pitch), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
  let x = f[0] * keys.fwd + rx * keys.right, y = f[1] * keys.fwd + keys.up, z = f[2] * keys.fwd + rz * keys.right;
  const len = Math.hypot(x, y, z), v = len > 0 ? s.speed * (keys.fast ? C.fast : 1) / Math.max(1, len) : 0, k = ease(C.ease, dt);
  x *= v; y *= v; z *= v;
  s.vx += (x - s.vx) * k; s.vy += (y - s.vy) * k; s.vz += (z - s.vz) * k;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  const d = Math.hypot(s.x, s.z), max = radius * C.radius;
  if (d > max) { s.x *= max / d; s.z *= max / d; }
  const g = ground(s.x, s.z);
  s.y = clamp(s.y, g + C.floor, g + C.ceiling);
  return s;
}

/**
 * One step of the camera behind a player. `s`: { x, y, z (pivot), yaw, tilt, offYaw, offPitch, idle, dist, actual }, changed in place;
 * `at`: { x, y, z, yaw, pitch, height } of the player; `wall(from, dir, dist)`: the free distance along a ray. Returns
 * { pos, yaw, pitch }: where the camera stands and looks.
 */
export function followStep(s, at, dt, { wall, ground }, C = SPECTATE_VIEW.follow) {
  const py = at.y + at.height * C.pivot, tilt = C.pitch + at.pitch * C.pitchFromAim;
  if (s.x === undefined || Math.hypot(at.x - s.x, py - s.y, at.z - s.z) > C.snap) {
    Object.assign(s, { x: at.x, y: py, z: at.z, yaw: at.yaw, tilt, offYaw: 0, offPitch: 0, actual: s.dist });
  }
  const km = ease(C.moveRate, dt), kt = ease(C.turnRate, dt);
  s.x += (at.x - s.x) * km; s.y += (py - s.y) * km; s.z += (at.z - s.z) * km;
  s.yaw = wrap(s.yaw + wrap(at.yaw - s.yaw) * kt);
  s.tilt += (tilt - s.tilt) * kt;
  s.idle += dt;
  if (s.idle > C.orbitHold) { const kr = 1 - ease(C.orbitReturn, dt); s.offYaw *= kr; s.offPitch *= kr; }
  const yaw = wrap(s.yaw + s.offYaw), pitch = clamp(s.tilt + s.offPitch, C.pitchMin, C.pitchMax);
  const f = forward(yaw, pitch), back = [-f[0], -f[1], -f[2]], from = [s.x, s.y, s.z];
  const want = Math.max(C.minDist, Math.min(s.dist, wall(from, back, s.dist + C.wall) - C.wall));
  s.actual += (want - s.actual) * ease(want < s.actual ? C.pullIn : C.pullOut, dt);
  const pos = from.map((v, i) => v + back[i] * s.actual);
  pos[1] = Math.max(pos[1], ground(pos[0], pos[2]) + C.floor);
  return { pos, yaw, pitch };
}
