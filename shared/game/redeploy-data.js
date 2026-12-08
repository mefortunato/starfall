// Numbers and texts of Redeploy (R.1, DESIGN §17.14; system: systems/redeploy.js, bots: bot-redeploy.js). A living soldier
// standing at one of their team's spawn structures (the stronghold or a finished Field Relay) may channel to be moved to
// another of them, keeping loadout, ammo, gear and hp. Every tunable lives here.

export const REDEPLOY = {
  // Entering: a living soldier within this many metres of the EDGE of an own complete spawn structure.
  enterRadius: 10,
  // Price and abuse limits. The price is paid when the channel completes (a cancelled channel costs nothing).
  cost: 25,              // credits per redeploy
  channel: 4,            // s standing still next to the structure
  cooldown: 20,          // s after an arrival before the next redeploy may start (stops hopping back and forth)
  combatWindow: 6,       // s after taking or dealing damage during which the start is refused (plus: engaged on a target)
  minDistance: 40,       // m between two spawn structures: closer than that, walking is as good (not listed)
  // What cancels the channel: damage, a stun, another cast, a recall channel, death, and walking away.
  moveTolerance: 1.5,    // m the soldier may drift before the channel breaks
  // Arrival: scattered around the target structure like a spawn (edge + offset + random spread).
  arrive: { offset: 3, spread: 6, tries: 12 },
  // Visuals (client): ring colour and size, column height.
  fx: { color: '#ffe08a', ring: 3, column: 14 },
};

/** Bot rules (bot-redeploy.js): a bot at a spawn structure, out of combat, goes where its goal is clearly nearer. */
export const BOT_REDEPLOY = {
  minGain: 70,      // m the goal must be nearer to the best spawn point than to the bot's position
  retry: 4,         // s between decisions
  reserve: 40,      // credits left over after the price (bots need a little for their next loadout)
};

export const REDEPLOY_TEXT = {
  over: 'The match is over',
  dead: 'Only living soldiers can redeploy',
  busy: 'You are already redeploying',
  here: 'Stand next to your stronghold or a Field Relay to redeploy',
  target: 'That spawn point is not available',
  same: 'You are already there',
  near: 'That spawn point is too close: walk',
  stunned: 'You are stunned',
  casting: 'You are busy casting',
  recalling: 'You are recalling',
  engaged: 'You are in combat: leave the fight first (Q), then wait a few seconds',
  combat: (s) => `You are in combat: wait ${s} s`,
  cooldown: (s) => `Redeploy is recharging: ${s} s`,
  credits: (c) => `Not enough credits: redeploying costs ¤ ${c}`,
  cancelled: {
    damage: 'Redeploy interrupted: you were hit', stun: 'Redeploy interrupted: stunned', cast: 'Redeploy interrupted by another cast',
    move: 'Redeploy interrupted: you moved', cancel: 'Redeploy cancelled', gone: 'Redeploy failed: that spawn point is gone',
    credits: 'Redeploy failed: not enough credits', dead: '', over: '',
  },
};
