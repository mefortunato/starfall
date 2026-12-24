// Assaults and the late commander powers (DESIGN §17.21). An assault is called at a forward outpost: the team gathers there, and
// everyone present when it goes in hits structures harder for a while. More people there, a bigger bonus, so an outpost near the enemy
// and a prepared team decide the late game. Logic: systems/assault.js (match.assault); costs of the powers: data.js POWERS.

export const MUSTER = {
  cost: 160,
  cooldown: 150,         // s from the end of one to the next
  gather: 35,            // s everyone has to arrive
  gatherForward: 20,     // the same at a Forward Base
  minGather: 6,          // s before the commander may send it in early
  push: 75,              // s the bonus lasts
  radius: 38,            // m from the outpost that counts as present
  minHomeDist: 95,       // m from the own stronghold: an outpost, not the front door
  respawn: 0.6,          // x respawn time of the team while it gathers
  base: 0.1, perSoldier: 0.06, perUnit: 0.03, max: 0.45,  // structure damage bonus of those present
  taken: 0.92, speed: 1.06,                                 // and what else they get
};
export const SCAN = { seconds: 12 };
export const BLACKOUT = { seconds: 10 };

export const ASSAULT_TEXT = {
  over: 'The match is over',
  running: 'An assault is already under way',
  wait: (s) => `Your soldiers need ${s} s before the next assault`,
  poor: (n) => `Not enough flux: an assault costs ${n}`,
  place: 'Call it at one of your finished outposts: a relay or a field structure well away from your stronghold',
  early: 'Give them a moment to arrive',
  none: 'No assault is gathering',
  gather: (name) => `Assault called: gather at the ${name}`,
  push: (n, pct) => `Assault! ${n} went in together: +${pct}% damage to structures`,
  warn: 'War horns: the enemy is launching an assault!',
  lost: 'The outpost fell: the assault is off',
  off: 'Assault called off',
  end: 'The assault is over',
  scanReq: 'Requires a finished lab',
  blackoutReq: 'Requires the Blackout Array research',
};
