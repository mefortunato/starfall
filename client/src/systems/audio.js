// Client-only audio system (R0.9): the sounds that come from watching the game state rather than from a message.
// Footsteps, jump and landing follow the soldier's motion (sfx-data.js stepGait, pure and tested), the low-health heartbeat,
// death and respawn follow the seat's mode, and a finished structure of my team chimes. Presentation only.

import { sfx } from '../sfx.js';
import { FOOTSTEP, makeGait, stepGait } from '../sfx-data.js';

export default function audio(game) {
  const gait = makeGait();
  let lastMode = game.mode, beat = 0, scan = 0;
  const done = new Map(); // structure id -> was complete

  return {
    id: 'audio',
    frame(dt) {
      const s = game.soldier, mode = game.mode;
      if (mode !== lastMode) {
        if (mode === 'dead') sfx.death();
        else if (mode === 'soldier' && lastMode === 'dead') sfx.respawn();
        lastMode = mode;
      }
      if (mode === 'soldier' && s.alive) {
        for (const e of stepGait(gait, { speed: s.speed, onGround: s.onGround, vy: s.vel.y, sprinting: !!game.stamina?.sprinting, dt })) {
          if (e.ev === 'step') sfx.step(e.scale);
          else if (e.ev === 'jump') sfx.jump();
          else sfx.land(e.hard);
        }
        beat -= dt;
        if (game.hp > 0 && game.hp < game.race.hp * FOOTSTEP.lowHpFrac && beat <= 0) { beat = 1.1; sfx.lowHp(); }
      }
      scan -= dt;
      if (scan <= 0) {
        scan = 0.3;
        for (const [id, st] of game.structures) {
          const d = st.data, complete = d.progress >= 1;
          if (done.get(id) === false && complete && d.team === game.team) sfx.built([d.x, d.y, d.z]);
          done.set(id, complete);
        }
        for (const id of done.keys()) if (!game.structures.has(id)) done.delete(id);
      }
    },
  };
}
