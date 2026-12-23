// Extra combat per profession (DESIGN §17.20): every number and text. Logic: systems/extras.js (charge, ranks) and extras/*.js
// (what each profession's moves do). Times in seconds, distances in metres, angles in radians, damage in a soldier's health.

/** Charge pays for every move; it comes only from fighting hand to hand. */
export const CHARGE = {
  max: 100, start: 40,
  blow: [7, 13, 19],        // a landed swing of the first, second and top unit
  timed: 15,                // a timed guard
};

/** An extra never staggers someone who stood staggered this recently. */
export const CALM = 1.5;

/**
 * Per profession: the extra's name, whether it is ready to be played, its two buttons (action ids) and what each rank brings.
 * timed: charge for a timed guard when it is not CHARGE.timed.
 */
export const EXTRAS = {
  aegis: {
    name: 'Retaliation', timed: 25, actions: ['extra.aegis.shockwave', 'extra.aegis.chain'],
    ranks: [
      { name: 'Shockwave', text: 'Slam the ground: 14 damage and a short stagger in front of you, straight through a guard. Jump over it.' },
      { name: 'Chain', text: 'Throw a hook 14 m and drag whoever it catches to you. A guard stops it.' },
      { name: 'Bastion', text: 'Your guard also covers allies close behind you, and 30% of what it stops goes back.' },
    ],
  },
  lifewright: {
    name: 'Toxins', actions: ['extra.lifewright.envenom', 'extra.lifewright.lethargy'],
    ranks: [
      { name: 'Envenom', text: 'For 8 s each hit leaves a dose of poison, up to three. A guarded swing leaves none.' },
      { name: 'Lethargy', text: 'Throw a vial: swings are 15% slower in its cloud and for 4 s after.' },
      { name: 'Contagion', text: 'Doses jump to enemies nearby when the victim dies, and a quarter of the poison heals you and your nearest ally.' },
    ],
  },
};

/** What the moves do. windup / interval / recover / fragile: as a swing's in units-data.js. */
export const EXTRA_FX = {
  shockwave: { windup: 0.6, interval: 0.7, recover: 0.05, range: 6, arc: 0.6, dmg: 14, stagger: 0.9, clear: 0.45 },   // clear: feet this high above the ground are out of it
  chain: { windup: 0.5, interval: 0.6, recover: 0.05, fragile: true, range: 14, width: 0.6, to: 3, speed: 34, hold: 0.5 },   // width: half of the target's; speed: how fast it drags; hold: s staggered once there
  bastion: { behind: 3, back: 0.3 },
  envenom: { lasts: 8, doses: 3, dps: 0.6, dose: 5, every: 1 },
  lethargy: { windup: 0.5, interval: 1.1, recover: 0.1, fragile: true, range: 12, aim: 0.5, ahead: 8, flight: 0.35, radius: 3, lasts: 5, after: 4, slow: 1.15 },
  contagion: { radius: 6, heal: 0.25, ally: 12 },
};

const X = (o) => ({ kind: 'perk', group: 'extra', target: 'self', gcd: false, cast: 0, castBreak: null, cost: {}, los: false, cooldown: 0, ...o });
/** Records for match.actions.register; `charge` is the price. */
export const ACTION_LIST = [
  X({ id: 'extra.aegis.shockwave', name: 'Shockwave', icon: 'bulwark', charge: 50, desc: EXTRAS.aegis.ranks[0].text }),
  X({ id: 'extra.aegis.chain', name: 'Chain', icon: 'taunt', charge: 40, desc: EXTRAS.aegis.ranks[1].text }),
  X({ id: 'extra.lifewright.envenom', name: 'Envenom', icon: 'stim', charge: 30, desc: EXTRAS.lifewright.ranks[0].text }),
  X({ id: 'extra.lifewright.lethargy', name: 'Lethargy', icon: 'suppress', charge: 45, desc: EXTRAS.lifewright.ranks[1].text }),
];
export const ACTION_BY_ID = Object.fromEntries(ACTION_LIST.map((a) => [a.id, a]));

export const EXTRA_ERRORS = { charge: 'Not enough charge: land hits and time your guard.', busy: 'Not now.', active: 'Your blade is already coated.' };

/** Names of damage that is no weapon (kill feed). */
export const EXTRA_WEAPONS = { toxin: 'Toxin' };

/** How bots use them (bot-extras.js). Pairs are [at skill 0, at skill 1]. */
export const EXTRA_BOT = {
  eager: [0.5, 2.5],        // tries per second when a move fits
  dodge: [0.05, 0.6],       // chance to jump a Shockwave it could see
  jumpAt: 0.22,             // s before the slam that it jumps
  shockwave: { within: 4.6 },
  chain: { from: 5, to: 12 },
  envenom: { within: 5 },
  lethargy: { within: 9 },
};
