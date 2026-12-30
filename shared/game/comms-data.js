// Team commands, permissions and obedience numbers (N.10a, DESIGN §17.10). Pure numbers and tables; the rules are in
// commands.js, the server half in systems/comms.js.

/** The fixed command set. needs: 'pos' (x, z required), 'place' (x, z or a target id), 'target' (an id), 'none'. */
export const COMMANDS = {
  attack:    { label: 'Attack',     needs: 'place',  hint: 'a place or a target (x, z or id)' },
  defend:    { label: 'Defend',     needs: 'place',  hint: 'a place or a structure' },
  rally:     { label: 'Rally',      needs: 'pos',    hint: 'gather here' },
  retreat:   { label: 'Retreat',    needs: 'none',   hint: 'fall back to the stronghold' },
  hold:      { label: 'Hold',       needs: 'none',   hint: 'stay put (the sender\'s position)' },
  follow:    { label: 'Follow me',  needs: 'none',   hint: 'follow the sender (or the teammate id)' },
  focus:     { label: 'Focus',      needs: 'target', hint: 'an enemy everyone should fight' },
  need:      { label: 'Need help',  needs: 'none',   hint: 'help or a heal at the sender\'s position' },
  clearcamp: { label: 'Clear camp', needs: 'pos',    hint: 'a Brood camp at x, z' },
  clearnest: { label: 'Clear nest', needs: 'pos',    hint: 'an alien nest at x, z' },
  gather:    { label: 'Gather ore', needs: 'none',   hint: 'work the ore seams (x, z: the seam there)' },
};
export const COMMAND_KINDS = Object.keys(COMMANDS);

/**
 * Who gave a command. Higher wins a conflict. `ai` is the AI commander's seat (N.10b): above bots, below every person, so
 * a person on a team with an AI commander (solo play) can still command the bots.
 */
export const PRIORITY = { commander: 3, field: 2, player: 1, ai: 0.5, bot: 0 };

export const PERMISSIONS = ['everyone', 'field', 'commander']; // who may command: all / field commanders (and the commander) / only the commander
export const COMMS = {
  defaultPermission: 'everyone',
  lockSeconds: 6,            // a new command of equal priority replaces the active one only after this long (higher priority at once)
  expireSeconds: 90,         // an active command stops counting after this long (the marker is cleared)
  maxFieldCommanders: 2,
  rate: { perSender: { count: 4, window: 10 }, perTeam: { count: 12, window: 10 } }, // commands accepted per `window` seconds
  fcmdRate: { count: 6, window: 10 },
  refusals: {
    permission: { field: 'Only field commanders may give commands.', commander: 'Only the commander may give commands.' },
    locked: 'Another command was just given.',
    higher: 'Commander order is active.',
    rate: 'Too many commands. Wait a moment.',
    sender: 'You cannot give commands now.',
    kind: 'Unknown command.',
    place: 'That place is outside the arena.',
    target: 'That target is not valid.',
    to: 'Give that to a teammate soldier.',
    over: 'The match is over.',
    fcmd: 'Only the commander can do that.',
    fcmdTarget: 'Pick a teammate.',
    fcmdMax: 'Too many field commanders.',
    fcmdPerm: 'Unknown permission.',
  },
};

/** Obedience of an AI soldier to a command (a chance 0..1). Multipliers apply for each condition that holds. */
export const OBEDIENCE = {
  base: 0.85,
  byPriority: { commander: 0.1, field: 0.05, player: 0, ai: 0.1, bot: -0.2 }, // added to base
  hurtBelow: 0.3, hurtMul: 0.5,   // hp fraction under this
  midFightMul: 0.7,               // engaged or recently hurt
  campLockedMul: 0.5,             // committed to a camp or nest party
  aiSquadBonus: 0.1,              // soldier in the AI commander's own party/squad
  retreatHurtMul: 1.4,            // retreat and need are easier to accept when hurt (applied after hurtMul)
  min: 0.05, max: 0.98,
};

/** How the AI commander picks its field commanders (same permission model as a person). */
export const AI_COMMS = {
  think: 5,                      // seconds between looks
  fieldCommanders: 1,            // how many it appoints
  permission: 'everyone',
  rating: { kills: 1, assists: 0.5, deaths: -0.75, damage: 0.002 }, // best bot by this score (ties: lowest id)
};
