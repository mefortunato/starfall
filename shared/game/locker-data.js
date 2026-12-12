// Tunable numbers of the Team Locker (shared/game/systems/locker.js, DESIGN §17.12): a shared
// stash at each team's stronghold where soldiers leave found items for teammates. Numbers only;
// the rules are in the system, the bot and AI-commander behaviour in bot-locker.js.

export const LOCKER = {
  // Most items a team's locker holds. A put into a full locker expires the oldest unreserved item;
  // when every item is reserved the put is refused.
  capacity: 12,
  // Put and take work within SERVICES.enterRadius of the own stronghold (services-data.js) plus this
  // slack in metres.
  rangeSlack: 0,
  // Seconds between two locker messages of one player (anything faster is dropped with an error).
  rateLimit: 0.2,
  // Rules the commander can set: 'anyone' = anyone may take an unreserved item (a reserved one only its holder);
  // 'reserved' = only reserved items can be taken, and only by their holder.
  rules: ['anyone', 'reserved'],
  defaultRule: 'anyone',
  // Longest soldier name sent in lockerstate rows.
  nameLength: 24,
};

/** Bots and the AI commander (bot-locker.js). */
export const BOT_LOCKER = {
  // Seconds between locker checks of a bot standing in the services range, and of the AI commander.
  botThink: 2,
  commanderThink: 5,
  // The AI commander releases a reservation nobody has taken after this many seconds (so a locker of reserved items cannot stick).
  reserveTtl: 240,
  // A bot takes an item only when it adds at least this much gear rating (itemGain).
  minGain: 1,
  // Most puts and takes a bot does per check.
  perThink: 2,
  // Gear families of an item, by the profession role that wants them (professions-data.js roles). The AI commander
  // reserves an item for a profession of the first role (in roleOrder) with a family among the item's families.
  roleFamilies: {
    healer: ['support'],
    tank: ['bulwark'],
    support: ['field', 'mobility'],
    damage: ['assault', 'precision', 'breach', 'hunter'],
    pet: ['hunter'],
  },
  roleOrder: ['healer', 'tank', 'damage', 'support', 'pet'],
};
