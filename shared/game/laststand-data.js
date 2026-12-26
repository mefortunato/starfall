// Last Stand (DESIGN §17.29): a stronghold that is worn down raises a shield, and its commander says what pays for it. Logic: systems/laststand.js.

export const LAST_STAND = {
  stages: [0.66, 0.33],       // stronghold health shares that open a choice, once each
  decide: 8,                 // s a person has to choose what pays for it; then the match chooses for them
  aiDecide: 1.5,              // s the AI commander takes
  shield: { seconds: 10, taken: 0.35 },  // from the moment the stage is crossed; the stronghold takes this share of all damage
  respawnAdd: 5,              // s: every respawn takes this much longer once the reserves are given up
  minTurrets: 2,              // finished turrets a team needs before their power is worth anything to give up
  // What the AI thinks each one is worth now (it gives up the cheapest).
  ai: { turret: 1, turretHome: 1.5, home: 70, respawn: 5, elite: 1.1, eliteBase: 2 },
};
/** In the order the cards stand in. */
export const STAND_IDS = ['guns', 'reserves', 'elite'];
export const STAND = {
  guns: { names: ['Turret power', 'Turret power'], cost: 'Every turret you own goes dark for the rest of the battle', gone: 'turrets are dark' },
  reserves: { names: ['Reserves', 'Reserves'], cost: `Every respawn takes ${LAST_STAND.respawnAdd} s longer for the rest of the battle`, gone: 'reinforcements are slower' },
  elite: { names: ['Top unit', 'Top unit'], cost: 'Nobody can deploy as the top unit for the rest of the battle', gone: 'the top unit is gone' },
};
export const STAND_TEXT = {
  title: 'Last Stand: give up one',
  open: (pct) => `The stronghold is at ${pct}%: its shield is up. Choose what pays for it`,
  up: (own) => `${own ? 'Last Stand! Our' : 'Last Stand! The enemy'} stronghold is shielded for ${LAST_STAND.shield.seconds} s`,
  raised: (id) => `The shield is paid for: ${STAND[id].gone}`,
  enemy: (id) => `The enemy paid for its shield: ${STAND[id].gone}. Your next assault is ready`,
  none: 'There is nothing left to give up',
  closed: 'There is nothing to decide now',
  locked: { guns: `Needs ${LAST_STAND.minTurrets} finished turrets`, elite: 'Your team has no top unit to give up', reserves: '', gone: 'Already given up' },
};
