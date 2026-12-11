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
