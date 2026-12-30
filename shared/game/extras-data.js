// Extra combat per profession (DESIGN §17.20): every number and text. Logic: systems/extras.js (charge, ranks) and extras/*.js
// (what each profession's moves do). Times in seconds, distances in metres, angles in radians, damage in a soldier's health.

/** Charge pays for every move; it comes only from fighting hand to hand. */
export const CHARGE = {
  max: 100, start: 40,
  blow: [7, 13, 19],        // a landed swing of the first, second and top unit
  timed: 15,                // a timed guard
  creature: 12,             // a creature killed with the blade: a cleared camp ring and its boss fill it for the assault
  boss: 40,                 // a camp boss, Broodmother or Tyrant killed with the blade
};

/** What opens each rank in a normal match: the soldier's personal level and a building of their team. Once open it stays open. */
export const RANKS = [{ level: 3, needs: 'armory' }, { level: 8, needs: 'nanolab' }, { level: 11, needs: null }];
/** Provoke against people: x what enemy soldiers in its reach deal to anybody but the Aegis. */
export const PROVOKED = 0.75;

/** An extra never staggers someone who stood staggered this recently. */
export const CALM = 1.5;

/**
 * Per profession: the extra's name, whether it is ready to be played, its two buttons (action ids; null: the rank brings no button) and what each rank brings.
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
  ravager: {
    name: 'Ambush', actions: ['extra.ravager.vault', 'extra.ravager.veil'],
    ranks: [
      { name: 'Vault', text: 'Leap over a foe within 8 m and come down behind them, facing their back. Turn around in time to answer it.' },
      { name: 'Veil', text: 'For 4 s nothing but a faint shimmer: nobody sees you from more than 6 m away. Swinging or being hit ends it.' },
      { name: 'Bloodletting', text: 'Swings from behind or on a staggered foe do 25% more, and half of that heals you.' },
    ],
  },
  herald: {
    name: 'Command', actions: ['extra.herald.standard', 'extra.herald.hold'],
    ranks: [
      { name: 'Standard', text: 'Plant a banner for 12 s: within 10 m you and your allies gain charge and stamina 50% faster and swing a little quicker. It can be cut down.' },
      { name: 'Hold', text: 'Root the enemy in front of you, or your Tab target if it is roughly ahead, up to 15 m away, for 1.5 s. They can still guard and swing. Break the line of sight to stop it. Blades hurt a held soldier 25% more.' },
      { name: 'Compel', text: 'Hold on a creature under half health makes it fight for you for 45 s. One at a time, no bosses. Your Standard quickens swings twice as much.' },
    ],
  },
  deadeye: {
    name: 'Marksmanship', actions: [null, null], ammo: true,
    ranks: [
      { name: 'Guns', text: 'You alone carry guns: the Pulse Pistol, and for credits an Assault Carbine or a Scattergun. Three spare magazines; blows you land return some.' },
      { name: 'Rail Lance', text: 'The Rail Lance, for credits: slow, precise, from far away. A guard halves every shot. You change between gun and blade almost twice as fast.' },
      { name: 'Dead Rest', text: 'After standing still for 2 s with a gun in hand the next shot is a sure critical hit. A glint gives you away. Your shots hurt soldiers 35% more (15% at rank II).' },
    ],
  },
  beastcaller: {
    name: 'The Beast', actions: [null, 'extra.beastcaller.pounce'],
    ranks: [
      { name: 'Call Beast', text: 'A young Ridgeback fights at your side. A raised guard blunts its teeth, a timed one throws it back.' },
      { name: 'Pounce', text: 'The beast crouches, then leaps up to 10 m and pins its prey for 0.8 s. A guard stops it.' },
      { name: 'Great Ridgeback', text: 'The beast is full-grown, and a Shrieker rides on its back: its cry keeps guards within 6 m from going up for a second.' },
    ],
  },
  dronewright: {
    name: 'The Workshop', actions: [null, 'extra.dronewright.tripwire'],
    ranks: [
      { name: 'Wisp Drone', text: 'A small drone hovers at your side, shoots what you fight and mends you a little. Low enough for a blade.' },
      { name: 'Tripwire', text: 'Lay a mine that arms in 2 s: 20 damage and a short stagger. It can be seen from 10 m. Three at most.' },
      { name: 'Siege Rig', text: 'The drone carries a siege launcher and fires it at enemy structures.' },
    ],
  },
};

/** s a pet goes after whoever its owner's blade last met. */
export const FOLLOW_BLOW = 8;
/** Share of its health a landed swing of the owner mends a pet. */
export const PET_MEND = 0.05;

/** What the moves do. windup / interval / recover / fragile: as a swing's in units-data.js. */
export const EXTRA_FX = {
  shockwave: { windup: 0.6, interval: 0.7, recover: 0.05, range: 6, arc: 0.6, dmg: 14, stagger: 0.9, clear: 0.45 },   // clear: feet this high above the ground are out of it
  chain: { windup: 0.5, interval: 0.6, recover: 0.05, fragile: true, range: 14, width: 0.6, to: 3, speed: 34, hold: 0.5 },   // width: half of the target's; speed: how fast it drags; hold: s staggered once there
  bastion: { behind: 3, back: 0.3 },
  envenom: { lasts: 8, doses: 3, dps: 0.52, dose: 5, every: 1 },
  lethargy: { windup: 0.5, interval: 1.1, recover: 0.1, fragile: true, range: 12, aim: 0.5, ahead: 8, flight: 0.35, radius: 3, lasts: 5, after: 4, slow: 1.15 },
  contagion: { radius: 6, heal: 0.25, ally: 12 },
  // near: no leap from closer; behind: lands this far past the foe; rise: top of the arc; and a swing may start the moment it lands
  vault: { windup: 0.2, flight: 0.45, interval: 0.65, recover: 0.4, range: 8, near: 1, aim: 0.6, height: 2, behind: 1.9, rise: 2.4 },
  veil: { lasts: 4 },
  bloodletting: { more: 0.25, heal: 0.5, arc: 1.15 },                             // arc: half-angle at the back that counts as behind
  standard: { lasts: 12, reach: 10, hp: 60, radius: 0.3, height: 2.6, back: 0.6, side: 1.9, gain: 1.5, swing: 0.9, swing3: 0.875 },   // swing3: from the third rank; back, side: planted this far behind and to the left; swing: x swing time
  hold: { windup: 0.6, interval: 0.8, recover: 0.05, range: 15, width: 0.7, pick: 0.8, lasts: 1.5, more: 0.25 },   // pick: rad off the crosshair at which it still takes the target chosen with Tab; more: extra damage of the Herald's side's blades to a held soldier
  deadeye: { stow: [0.6, 0.35, 0.25], draw: [0.35, 0.2, 0.15], swap: [0.7, 0.4, 0.3], more: [0, 0.15, 0.35], primary: ['carbine', 'rail', 'rail'] },   // stow, draw: s before the blade is up after a gun, and the gun after the blade, per rank; swap: x the draw of any weapon (combat-data.js WEAPON_SWITCH), so that draw stays what it was; more: extra damage of its shots at soldiers, per rank; primary: per rank, in the Duel Yard
  rest: { after: 2, still: 0.15 },                          // still: m of drift that count as standing
  pounce: { crouch: 0.6, flight: 0.35, rise: 1.1, range: 10, reach: 2.2, pin: 0.8, dmg: 3 },
  cry: { first: 4, every: 12, tell: 1, radius: 6, stops: 1 },
  tripwire: { windup: 0.4, interval: 0.6, recover: 0.05, arms: 2, lasts: 45, radius: 1.5, high: 1, seen: 10, dmg: 20, stagger: 0.5, most: 3, ahead: 0.8 },   // high: feet this high above it do not touch it
  compel: { lasts: 45, below: 0.5, health: 0.4, guard: 22, heel: 4, spit: 12, dmg: 1 },   // health: least share it stands up with
};

const X = (o) => ({ kind: 'perk', group: 'extra', target: 'self', gcd: false, cast: 0, castBreak: null, cost: {}, los: false, cooldown: 0, ...o });
/** Records for match.actions.register; `charge` is the price. */
export const ACTION_LIST = [
  X({ id: 'extra.aegis.shockwave', name: 'Shockwave', icon: 'bulwark', charge: 50, desc: EXTRAS.aegis.ranks[0].text }),
  X({ id: 'extra.aegis.chain', name: 'Chain', icon: 'taunt', charge: 40, desc: EXTRAS.aegis.ranks[1].text }),
  X({ id: 'extra.lifewright.envenom', name: 'Envenom', icon: 'stim', charge: 30, desc: EXTRAS.lifewright.ranks[0].text }),
  X({ id: 'extra.lifewright.lethargy', name: 'Lethargy', icon: 'suppress', charge: 45, desc: EXTRAS.lifewright.ranks[1].text }),
  X({ id: 'extra.ravager.vault', name: 'Vault', icon: 'dash', charge: 30, desc: EXTRAS.ravager.ranks[0].text }),
  X({ id: 'extra.ravager.veil', name: 'Veil', icon: 'cloak', charge: 60, desc: EXTRAS.ravager.ranks[1].text }),
  X({ id: 'extra.herald.standard', name: 'Standard', icon: 'rally', charge: 50, desc: EXTRAS.herald.ranks[0].text }),
  X({ id: 'extra.herald.hold', name: 'Hold', icon: 'suppress', charge: 35, desc: EXTRAS.herald.ranks[1].text }),
  X({ id: 'extra.beastcaller.pounce', name: 'Pounce', icon: 'beast', charge: 55, desc: EXTRAS.beastcaller.ranks[1].text }),
  X({ id: 'extra.dronewright.tripwire', name: 'Tripwire', icon: 'mine', charge: 40, desc: EXTRAS.dronewright.ranks[1].text }),
];
export const ACTION_BY_ID = Object.fromEntries(ACTION_LIST.map((a) => [a.id, a]));

export const EXTRA_ERRORS = { charge: 'Not enough charge: land hits and time your guard.', busy: 'Not now.', active: 'Your blade is already coated.', noFoe: 'Nobody to leap over.', noPet: 'You have no beast.', noPrey: 'Your beast sees nobody to pounce on.' };

/** Names of damage that is no weapon (kill feed). */
export const EXTRA_WEAPONS = { toxin: 'Toxin', tripwire: 'Tripwire' };

/** How bots use them (bot-extras.js). Pairs are [at skill 0, at skill 1]. */
export const EXTRA_BOT = {
  eager: [0.5, 2.5],        // tries per second when a move fits
  dodge: [0.05, 0.6],       // chance to jump a Shockwave it could see
  jumpAt: 0.22,             // s before the slam that it jumps
  shockwave: { within: 4.6 },
  chain: { from: 5, to: 12 },
  envenom: { within: 5 },
  lethargy: { within: 9 },
  vault: { from: 1.5, to: 7 },
  veil: { from: 4, ring: 3 },          // ring: how wide it walks around the foe
  standard: { within: 9, spare: 85 },     // spare: against creatures a Herald who can Compel keeps the price of a Hold back
  hold: { from: 2.2, to: 13, spare: 80 },
  tripwire: { from: 2.5, to: 8 },
  spend: 90,                // in a battle a bot saves its charge for the move it has in mind next, until it has this much
  weaken: 0.62,             // a Herald winds up a Compel on a creature below this share of health
};
