// The damage-direction indicator (hud.js hurt()): a short red arc around the soldier that points at where the hit came from.
// It used to be a 260 px circle's whole top edge pinned to the middle of the screen, which in third person read as a stray
// red curve sweeping past the targets (found in the smoke screenshot target-switched.png, F.1). Pure helpers, tested.

export const DAMAGE_DIR = Object.freeze({
  size: 150,       // px: diameter of the ring the arc sits on
  spanDeg: 70,     // degrees of the ring that are drawn
  color: '#ff3030cc',
  holdMs: 700,
  chestFrac: 0.55, // height of the ring's centre on the body, as a share of its height
});

/** Angle (radians, clockwise from the top of the ring) at which the arc sits: where `from` [x, z] is relative to the facing yaw. */
export function damageAngle(pos, yaw, from) {
  const ang = Math.atan2(from[0] - pos.x, from[1] - pos.z);
  const rel = ang - Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
  return Math.atan2(Math.sin(-rel), Math.cos(-rel));
}

/**
 * Where the ring is centred on screen: on the soldier's body in third person (projected: `body` = {x, y} px or null when it is
 * off screen), the middle of the screen in first person or when the body cannot be projected.
 */
export function damageCenter(firstPerson, body, width, height) {
  if (firstPerson || !body) return { x: width / 2, y: height / 2 };
  return { x: body.x, y: body.y };
}
