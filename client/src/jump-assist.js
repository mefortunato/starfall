// A jump forgives the player's timing: pressed a moment before landing it happens on landing, and pressed a moment after running off an edge it still counts.
// This only decides when the wish to jump is handed to the shared movement (physics.js moveBody); how high and how far stays the match's. Bots need none of
// it: they jump from the ground on the frame they mean to. Pure; numbers in controls-data.js `jump`; tests/view-feel.test.js.

export function makeJumpAssist() { return { was: false, asked: Infinity, off: 0, left: false }; }

/** One frame. `down`: the key is held; `onGround`, `vy`: the body before it moves. Returns { jump, ground }: `ground` = let it push off although it just left the ground. */
export function stepJumpAssist(s, { down, onGround, vy, dt }, C) {
  s.asked = down && !s.was ? 0 : s.asked + dt;
  s.was = down;
  if (onGround) { s.off = 0; s.left = false; } else { s.off += dt; if (vy > 0) s.left = true; }   // going up: it jumped or was thrown
  const late = !onGround && !s.left && s.asked === 0 && s.off <= C.late;
  const jump = late || (onGround && (down || s.asked <= C.early));
  if (jump) { s.asked = Infinity; s.left = true; }
  return { jump, ground: late };
}
