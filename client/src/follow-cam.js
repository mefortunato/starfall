// The camera behind another player: for spectators and replays (systems/spectate.js), and for a soldier who watches a team mate while waiting
// to respawn (systems/team-view.js). The maths is followStep in spectate-logic.js, the numbers SPECTATE_VIEW.follow.

import { SPECTATE_VIEW as V } from './spectate-data.js';
import { followStep, wheelFactor, wrap } from './spectate-logic.js';
import { getRace } from '../../shared/races.js';

export function createFollowCam(game) {
  const C = V.follow;
  const s = { dist: C.dist, actual: C.dist, offYaw: 0, offPitch: 0, idle: 99, yaw: 0, tilt: C.pitch };
  const env = { ground: (x, z) => game.terrain.heightAt(x, z), wall: (from, dir, dist) => game.trace(from, dir, dist, false, true).t };
  return {
    get dist() { return s.dist; }, set dist(v) { s.dist = v; },
    /** The next step is a cut to wherever the player is. */
    cut() { s.x = undefined; },
    look(dx, dy) {
      s.offYaw = wrap(s.offYaw - dx * V.sens);
      s.offPitch = Math.max(C.pitchMin - s.tilt, Math.min(C.pitchMax - s.tilt, s.offPitch - dy * V.sens));
      s.idle = 0;
    },
    zoom(dy) { s.dist = Math.max(C.min, Math.min(C.max, s.dist * wheelFactor(dy, C.zoomStep))); },
    /** One frame behind roster entry r with body b: { pos, yaw, pitch }. */
    step(r, b, dt) {
      // (their body turns with its own drawing, so it is the snapshots' facing that is followed; a fallen one keeps their last)
      return followStep(s, { x: b.pos.x, y: b.pos.y, z: b.pos.z, yaw: b.alive ? b.snap.out.r : s.yaw, pitch: b.alive ? b.snap.out.pi : 0, height: getRace(r.race).height }, dt, env);
    },
  };
}
