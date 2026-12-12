// Tunable numbers of the Vault (shared/game/systems/vault.js, DESIGN section 6): the team-shared stash where soldiers bank items so they
// are safe whatever the result. Numbers and texts only; the rules are in the system. The structure record (hp, cost, build time,
// footprint, names) is STRUCTURES.vault in data.js.

export const VAULT = {
  // Capacity of a team's Vault: ceil(match.soldiers * slotsPerSoldier) + the team's Secure Freight module (vaultSlots)
  // + the Deep Pockets perk (vaultSlots), at least minSlots and at most maxSlots.
  slotsPerSoldier: 0.6,
  minSlots: 1,
  maxSlots: 12,
  // Seconds a bank or withdraw takes (the soldier stands at the Vault; damage, a stun, a cast, leaving the range or dying breaks it).
  channel: 4,
  // Metres from the edge of the Vault's footprint a soldier may stand to use it.
  range: 5,
  // A channel also breaks when the soldier moves this far (m) from where they started.
  moveTolerance: 2.5,
  // Seconds between two vault messages of one player (anything faster is dropped with an error).
  rateLimit: 0.2,
  // The team is alerted that the Vault is under attack at most once per this many seconds.
  alertEvery: 10,
  // Longest soldier name sent in the vault rows.
  nameLength: 24,
  // The id of the own cast bar (the C.2 `cast` message) while a bank or withdraw channels.
  castId: 'vault',
  // Seed offset of the spill positions (match.seed xor this, then the spill number): the same match spills the same way.
  seed: 0x7a017,
  // Contents of a destroyed Vault lie around it as one crate per item.
  spill: {
    ttl: 240,           // seconds a spilled crate stays (picking it up works for anyone)
    offset: 1.5,        // m beyond the footprint radius of the nearest ring point
    spread: 2.5,        // m of extra random distance
    tries: 12,          // positions tried per crate before it drops on the footprint's edge
    minAboveSea: 0.4,   // m above the sea a crate may lie
  },
};

export const VAULT_TEXT = {
  noVault: 'Your team has no finished Vault.',
  far: 'Get closer to your Vault.',
  dead: 'Only living soldiers can use the Vault.',
  stunned: 'You cannot do that while stunned.',
  casting: 'Finish what you are doing first.',
  busy: 'You are already using the Vault.',
  noItem: 'No such item.',
  notYours: 'You can only withdraw your own items.',
  full: 'The Vault is full.',
  packFull: 'Your pack is full.',
  over: 'The match is over.',
  slow: 'Slow down.',
  cancelled: {
    damage: 'Interrupted: you took damage.',
    move: 'Interrupted: you moved.',
    far: 'Interrupted: you left the Vault.',
    stun: 'Interrupted: you were stunned.',
    cast: 'Interrupted by another action.',
    gone: 'The Vault is gone.',
    full: 'The Vault filled up.',
    packFull: 'Your pack is full.',
    item: 'The item is gone.',
    cancel: 'Cancelled.',
  },
  attacked: (name) => `Your ${name} is under attack!`,
  banked: (who, what) => `${who} banked ${what}.`,
  withdrew: (who, what) => `${who} withdrew ${what}.`,
  destroyed: (name) => `Your ${name} was destroyed: its contents spilled!`,
  ready: (name) => `${name} is ready to use.`,
};

// P4.3: the AI commander and the Vault (commander-vault.js). One per team, built once the core economy stands, rebuilt after a loss.
export const AI_VAULT = {
  think: 5,             // s between the AI commander's vault checks
  afterStep: 10,        // the build order has passed this step (extractors, the first defences, armory and nano lab)
  minTime: 150,         // s of match time before it thinks of a vault at all
  reserve: 60,          // flux it keeps on top of the vault's cost
  rebuildDelay: 60,     // s after a vault was lost (or a site of it) before it places another
  baseQuiet: 10,        // s since the stronghold last took damage before it places one
  saveFor: 45,          // s the build order waits for the flux of a due Vault before it goes on spending (then both share it)
  enemySafe: 45,        // m: no enemy its team sees (soldier or awake Vey) this close to the spot
  // Spots tried around the stronghold (its footprint is 15 m), nearest first: beside it, where soldiers spawn and come home to heal,
  // out of the line of attack (angles in radians from the direction it faces the enemy; pi is right behind it), in its territory.
  ring: { dists: [22, 27, 32, 38], angles: [1.6, -1.6, 2.0, -2.0, 1.2, -1.2, 2.5, -2.5, 3.14] },
  pad: true,            // with no spot at home, a free pad on a held Control Field (the field nearest the stronghold)
  padEnemySafe: 60,     // m: no enemy its team sees this close to that field
};

// P4.3: bots at the Vault (bot-vault.js). A bot passing near its team's finished Vault banks its most valuable found items there, and
// withdraws its own banked items when they would improve its gear (just after a spawn, a redeploy or a trip home). Same rules as people:
// the real bank / withdraw channel, never in a fight, not when hurt recently, never while the Vault is under attack.
export const BOT_VAULT = {
  detour: 60,           // m from the Vault (centre) within which a bot walks over to use it (also from a trip home once it heals)
  hurtQuiet: 6,         // s since it last took damage before it starts
  attacked: 12,         // s since the Vault last took damage during which nobody banks (or a channel is called off)
  enemySafe: 30,        // m: no enemy the bot sees this close to it or the Vault
  giveUp: 25,           // s a walk to the Vault may take before the bot gives up
  retry: 8,             // s after a job (done, refused or given up) before the next
  minRating: 1,         // a pack item is banked only from this gear rating up (tier rating + traits)
  // From this match time (or once the match is in its late game) a bot also secures its best equipped found items of at least
  // `equippedMin` rating, and stops withdrawing: the match may end soon and banked items are safe whatever the result.
  secureAfter: 720,
  equippedMin: 3,
  withdrawMinGain: 1,   // gear rating a banked item must add to the bot's best before it withdraws it
  standOff: 1.6,        // m beyond the Vault's footprint where it stands to channel
};
