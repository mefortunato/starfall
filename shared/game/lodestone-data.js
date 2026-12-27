// Lodestones (DESIGN §17.26): a stone out of a fallen star that drags the next one to whoever carries it. Logic: systems/lodestone.js.

export const LODESTONE = {
  offset: 11,            // m beside the fallen rock where the stone lies (out of reach of the ore prompt)
  max: 3,                // stones in the world at once
  take: { range: 3.2, cast: 1.2 },
  throw: { dist: 15, cooldown: 1 },
  carry: { speed: 0.88, sprint: false },
  fizzle: 40,            // s a stone that was carried lies about with no star coming before it goes dead
  pull: 11,              // m a second the star's landing point is dragged toward the stone
  lock: 2.5,             // s before the landing the point stops moving: the last chance to run
  reach: 330,            // m: a stone farther from the star than this does not catch it
  // The landing of a dragged star, on both sides' people and buildings alike.
  blast: { radius: 14, dmg: 130, structDmg: 1500, stronghold: 0.3 },
  tell: { calm: 2, warn: 0.25 },   // s between two position messages: before a star is announced (own team only) and during the warning (everyone)
  near: 25,              // m: an enemy building this close to the landing counts as a hit for the message
};

export const LODE_TAKE = 'item.lodestone';
export const LODE_THROW = 'item.lodethrow';

export const ACTION_LIST = [
  {
    id: LODE_TAKE, name: 'Take Lodestone', kind: 'perk', icon: 'lodestone', target: 'self', gcd: false, cooldown: 0, cast: LODESTONE.take.cast, castBreak: 'both',
    desc: `Pick up a lodestone. The next falling star is dragged toward whoever holds it: carry it to the enemy's walls. You walk ${Math.round((1 - LODESTONE.carry.speed) * 100)}% slower, cannot sprint, and everyone sees you while a star is coming.`,
  },
  {
    id: LODE_THROW, name: 'Throw Lodestone', kind: 'perk', icon: 'lodethrow', target: 'self', gcd: false, cooldown: LODESTONE.throw.cooldown,
    desc: `Throw the lodestone ${LODESTONE.throw.dist} m ahead. It keeps pulling the star from where it lies, until somebody takes it away.`,
  },
];

export const LODE_TEXT = {
  born: 'The fallen star left a lodestone: it will drag the next star to whoever carries it',
  take: 'Take the lodestone',
  drop: 'Throw the lodestone',
  far: 'Move to a lodestone',
  held: 'You already carry a lodestone',
  none: 'You carry no lodestone',
  taken: (who) => `${who} carries a lodestone`,
  caught: 'A star is caught! Bring it to their walls',
  danger: 'A lodestone is dragging a star onto your base: carry it away!',
  dead: 'The lodestone has gone dead',
  hit: (n) => (n === 1 ? 'The star struck an enemy building!' : `The star struck ${n} enemy buildings!`),
  struck: (n) => (n === 1 ? 'A falling star struck one of your buildings!' : `A falling star struck ${n} of your buildings!`),
};

/** How bots use them (bot-errands.js). */
export const BOT_LODE = {
  lead: 75,              // s before a landing a bot goes for a stone
  maxDist: 260,          // m it walks for one
  hold: 72,              // m short of the target where it waits for the star to be announced
  at: 11,                // m from the target: close enough to throw it
  throwLeft: 3.6,          // s before the landing it throws what it still holds
  hurt: 0.25,            // health share at which it throws it ahead rather than lose it
  minHp: 0.6,
  rescue: 70,            // m: a stone this near an own building while a star comes is carried off
  rescuers: 2, rescueDist: 130,   // bots that go for it, and from how far
  away: 60,              // m from its nearest own building a rescuer brings it
};
