// Soldier movement, shared by the local player (client prediction) and the bots (simulation),
// so a bot runs, jumps and collides exactly like a person does.

import { SEA_LEVEL, JOG_SPEED, SPRINT_SPEED, JUMP_VELOCITY, GRAVITY } from '../constants.js';
import { settleBody, PLAYER } from '../collision.js';
import { NEUTRAL_STATS } from './stats.js';
import { LANES } from './lanes-data.js';

/**
 * Lane maps: the cliffs between lanes are walls. A step from (px, pz) that ends more than LANES.block m past the walkable edge,
 * and deeper than it started, is not taken; the body slides along the cliff instead (one axis at a time). A body already up
 * there (thrown by a blast) can always walk out. Mutates pos and vel (vel may be null). Used by soldiers (moveBody), aliens,
 * pets and workers. Returns true if the step was cut.
 */
export function cliffStop(pos, vel, px, pz, terrain) {
  const shape = terrain.lanes;
  if (!shape) return false;
  const e1 = shape.edge(pos.x, pos.z);
  if (e1 <= LANES.block) return false;
  const e0 = shape.edge(px, pz);
  if (e1 <= e0) return false;
  const nx = pos.x, nz = pos.z;
  const ex = shape.edge(nx, pz), ez = shape.edge(px, nz);
  if (ex <= LANES.block || ex <= e0) { pos.z = pz; if (vel) vel.z = 0; return true; }
  if (ez <= LANES.block || ez <= e0) { pos.x = px; if (vel) vel.x = 0; return true; }
  pos.x = px; pos.z = pz;
  if (vel) { vel.x = 0; vel.z = 0; }
  return true;
}

/**
 * Advances a body one step. b: { pos, vel, onGround } with {x, y, z} vectors (mutated).
 * wishX/wishZ: desired direction (unit or zero). sprint: the sprint gear (N.7: only when the stamina step allowed it, see
 * stamina.js; otherwise the free jog). race: race record (speed/jump/gravity).
 * stats: the soldier's stats (speed and jump multipliers; see stats.js). Returns the horizontal speed.
 */
export function moveBody(b, wishX, wishZ, sprint, jump, dt, race, terrain, colliders, body = PLAYER, arenaRadius = 0, stats = NEUTRAL_STATS) {
  const ground = terrain.heightAt(b.pos.x, b.pos.z);
  const wading = ground < SEA_LEVEL - 0.6;
  const speed = (sprint ? SPRINT_SPEED : JOG_SPEED) * race.speed * (wading ? 0.55 : 1) * stats.speed;
  const k = 1 - Math.exp(-dt * (b.onGround ? 12 : 2.5));
  b.vel.x += (wishX * speed - b.vel.x) * k;
  b.vel.z += (wishZ * speed - b.vel.z) * k;
  if (b.onGround && jump) { b.vel.y = JUMP_VELOCITY * race.jump * stats.jump; b.onGround = false; }
  b.vel.y -= GRAVITY * race.gravity * dt;
  const steps = Math.max(1, Math.ceil(Math.hypot(b.vel.x, b.vel.z) * dt / 0.3));
  for (let i = 0; i < steps; i++) {
    const px = b.pos.x, pz = b.pos.z;
    b.pos.x += b.vel.x * dt / steps;
    b.pos.y += b.vel.y * dt / steps;
    b.pos.z += b.vel.z * dt / steps;
    cliffStop(b.pos, b.vel, px, pz, terrain);
    b.onGround = settleBody(b.pos, b.vel, b.onGround, (x, z) => terrain.heightAt(x, z), colliders, px, pz, body);
  }
  if (arenaRadius) {
    const d = Math.hypot(b.pos.x, b.pos.z), max = arenaRadius - 40;
    if (d > max) { b.pos.x *= max / d; b.pos.z *= max / d; }
  }
  return Math.hypot(b.vel.x, b.vel.z);
}

/** Collision body for a race (matches its hitbox). */
export function raceBody(race) {
  return { radius: Math.min(0.7, race.radius), height: race.height, step: PLAYER.step };
}
