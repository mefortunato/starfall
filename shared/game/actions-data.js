// Numbers and records of the action system (shared/game/actions.js, contract docs/contracts/combat.md "Wave 2").
// Every tunable of an action lives here: the global cooldown, each action's cooldown, cast time, range and
// effect numbers (`params`), the status effects specials apply, and the error texts. Logic never holds numbers.
// (How gear changes a special - Burst Converter, Overcharge, Piercing Coil, Cluster Warhead, headshot - is in
// weapon-mods-data.js `specials`.)
//
// Record fields (see the contract): id, name, kind ('weapon'|'program'|'utility'|'perk'|'gear'|'basic'), icon,
// target ('enemy'|'friendly'|'self'|'ground'|'any'), range (m; null = the weapon's range for a weapon action, no
// check otherwise), los, cooldown (s), gcd, cast (s), castBreak ('move'|'damage'|'both'|null), cost { ammo?, charge? },
// requires { weapon?, item?, perk?, tech?, carry?, melee? } (melee: any melee weapon in hand), desc.
// Extensions: kinds (what a target may be: 'player' | 'structure' | 'entity'), targetOptional (works without a
// target: forward / nearest), params (the numbers the effect reads), requires.carry (a weapon in the arsenal,
// held or not: grenades).

export const ACTION_CONFIG = {
  gcd: 1.5,               // s: global cooldown between actions with gcd: true
  castMoveTolerance: 0.8, // m: a cast breaks when the caster is this far from where it started (castBreak move/both)
  castBreakDamage: 10,    // hp: a single hit this big breaks a cast (castBreak damage/both)
};

// Error texts for the codes use() returns (a string from abilities.js passes through as it is).
export const ACTION_ERRORS = {
  over: 'The match is over',
  dead: 'Only living soldiers can do that',
  unknown: 'Unknown action',
  unavailable: 'You cannot use that now',
  casting: 'You are busy casting',
  drawing: 'Your weapon is not out yet',
  gcd: 'Not ready yet',
  cooldown: 'Still recharging',
  no_target: 'Select a target first',
  bad_target: 'Invalid target',
  range: 'Out of range',
  los: 'No line of sight',
  ammo: 'Not enough ammo',
  reloading: 'Reloading',
  charge: 'No charges left',
  no_reload: 'Magazine is full',
  bad_ground: 'Cannot target that spot',
  need_heal: 'Nothing to heal there',
  moving: 'Stand still to use a ranged weapon',
  stunned: 'You are stunned',
  no_room: 'No room to dash',
};

// Status effects the actions apply to soldiers: `stats` are combined with the soldier's stats while the status lasts
// (multipliers multiply; def, crit and maxHp add). duration in seconds.
export const STATUSES = {
  suppressed: { name: 'Suppressed', duration: 6, stats: { ar: 0.7 } },
  concussed: { name: 'Concussed', duration: 2.5, stats: { speed: 0.55 } },
  shrapnel: { name: 'Shrapnel', duration: 3, stats: { speed: 0.6 } },
  shockwaved: { name: 'Staggered', duration: 2, stats: { speed: 0.5 } },
  adrenal: { name: 'Adrenal Surge', duration: 4, stats: { speed: 1.3, dmgTaken: 0.85 } },
};

export const ACTION_NUMBERS = {
  pushUp: 0.5,            // a knock-back's upward part, as a fraction of its horizontal speed
  blinkStopShort: 1.5,    // m: a blink aimed at a target stops this far short of its edge
  groundMargin: 0.2,      // m above the terrain that a thrown grenade is aimed at
};

// Defaults for a record (a registered record may omit these).
export const ACTION_DEFAULTS = {
  kind: 'perk', icon: 'generic', target: 'self', range: null, los: false, cooldown: 0, gcd: true, cast: 0,
  castBreak: null, cost: {}, requires: {}, desc: '', params: {},
};

export const ACTIONS = {
  // ---- basics
  'basic.reload': {
    id: 'basic.reload', name: 'Reload', kind: 'basic', icon: 'reload', target: 'self', gcd: false, cooldown: 0,
    desc: 'Reload the weapon in hand.',
  },

  // ---- weapon specials
  'carbine.burst': {
    id: 'carbine.burst', name: 'Burst Volley', kind: 'weapon', icon: 'burst', target: 'enemy', range: null, los: true,
    cooldown: 6, cost: { ammo: 3 }, requires: { weapon: 'carbine' },
    params: { rolls: 3, arMul: 1.1, dmgMul: 1 },
    desc: 'Three quick shots at the target.',
  },
  'carbine.suppress': {
    id: 'carbine.suppress', name: 'Suppress', kind: 'weapon', icon: 'suppress', target: 'enemy', kinds: ['player'], range: null, los: true,
    cooldown: 14, cost: { ammo: 2 }, requires: { weapon: 'carbine' },
    params: { dmgMul: 0.6, arMul: 1, status: 'suppressed' },
    desc: 'A suppressing burst: on a hit the target deals 15% less damage for 6 s.',
  },
  'scatter.pointblank': {
    id: 'scatter.pointblank', name: 'Point Blank', kind: 'weapon', icon: 'pointblank', target: 'enemy', range: 8, los: true,
    cooldown: 8, cost: { ammo: 1 }, requires: { weapon: 'scatter' },
    params: { dmgMul: 3, arMul: 1.3 },
    desc: 'Huge damage to a target under 8 m.',
  },
  'scatter.concuss': {
    id: 'scatter.concuss', name: 'Concussive Blast', kind: 'weapon', icon: 'concuss', target: 'enemy', range: 14, los: true,
    cooldown: 12, cost: { ammo: 1 }, requires: { weapon: 'scatter' },
    params: { dmgMul: 0.5, arMul: 1.2, push: 9, status: 'concussed' },
    desc: 'Knocks a soldier back and slows it briefly.',
  },
  'rail.aimed': {
    id: 'rail.aimed', name: 'Aimed Shot', kind: 'weapon', icon: 'aimed', target: 'enemy', range: null, los: true,
    cooldown: 15, cast: 2, castBreak: 'both', cost: { ammo: 1 }, requires: { weapon: 'rail' },
    params: { dmgMul: 1.6, arMul: 1.2, critAdd: 0.35 },
    desc: '2 s cast (breaks on moving or a big hit): a high-crit shot.',
  },
  'rail.overload': {
    id: 'rail.overload', name: 'Overload', kind: 'weapon', icon: 'overload', target: 'enemy', range: null, los: true,
    cooldown: 10, cost: { ammo: 1 }, requires: { weapon: 'rail' },
    params: { dmgMul: 1.25, arMul: 1.5 },
    desc: 'An overcharged shot: about half again the usual damage.',
  },
  'launcher.demolition': {
    id: 'launcher.demolition', name: 'Demolition Round', kind: 'weapon', icon: 'demolition', target: 'enemy', range: null, los: true,
    cooldown: 10, cost: { ammo: 1 }, requires: { weapon: 'launcher' },
    params: { dmgMul: 1, arMul: 1, structMul: 2 },
    desc: 'A rocket that does double damage to structures.',
  },
  'launcher.shrapnel': {
    id: 'launcher.shrapnel', name: 'Shrapnel', kind: 'weapon', icon: 'shrapnel', target: 'enemy', range: null, los: true,
    cooldown: 12, cost: { ammo: 1 }, requires: { weapon: 'launcher' },
    params: { dmgMul: 0.7, arMul: 1, splashMul: 1.3, status: 'shrapnel' },
    desc: 'A wide blast that slows every enemy soldier it touches.',
  },
  'pistol.quickdraw': {
    id: 'pistol.quickdraw', name: 'Quick Draw', kind: 'weapon', icon: 'quickdraw', target: 'enemy', range: null, los: true,
    cooldown: 5, cost: { ammo: 2 }, requires: { weapon: 'pistol' },
    params: { rolls: 2, arMul: 1.15, dmgMul: 1 },
    desc: 'Two instant, accurate shots.',
  },
  'mender.surge': {
    id: 'mender.surge', name: 'Surge Heal', kind: 'weapon', icon: 'surge', target: 'friendly', kinds: ['player', 'structure'], range: 14, los: true,
    cooldown: 12, requires: { weapon: 'mender' },
    params: { heal: [55, 70], repair: [180, 220], lumenBoost: 1.5 },
    desc: 'One big burst of healing (or repair) on a friendly target.',
  },
  'grenade.throw': {
    id: 'grenade.throw', name: 'Throw Grenade', kind: 'weapon', icon: 'grenade', target: 'any', range: 40, los: false,
    cooldown: 2.5, cost: { ammo: 1 }, requires: { carry: 'grenade' },
    desc: 'Lob a frag grenade at a target or a spot on the ground (uses a grenade).',
  },

  // ---- programs and utilities (effects in systems/abilities.js; cooldowns and charges come from the item)
  'program.cloak': { id: 'program.cloak', name: 'Phase Cloak', kind: 'program', icon: 'cloak', target: 'self', requires: { item: 'program.cloak' }, desc: 'Near-invisible for a few seconds; ends when you attack.' },
  'program.blink': { id: 'program.blink', name: 'Blink', kind: 'program', icon: 'blink', target: 'any', targetOptional: true, requires: { item: 'program.blink' }, desc: 'Teleport toward the target (or forward).' },
  'program.wall': { id: 'program.wall', name: 'Bastion Wall', kind: 'program', icon: 'wall', target: 'ground', targetOptional: true, requires: { item: 'program.wall' }, desc: 'Deploy cover toward the target or forward.' },
  'program.scan': { id: 'program.scan', name: 'Pulse Scan', kind: 'program', icon: 'scan', target: 'self', requires: { item: 'program.scan' }, desc: 'Reveal enemies nearby to your team.' },
  'program.jack': { id: 'program.jack', name: 'Turret Jack', kind: 'program', icon: 'jack', target: 'enemy', kinds: ['structure'], targetOptional: true, requires: { item: 'program.jack' }, desc: 'Disable the targeted enemy turret (or the nearest in range).' },
  'program.overdrive': { id: 'program.overdrive', name: 'Overdrive', kind: 'program', icon: 'overdrive', target: 'self', requires: { item: 'program.overdrive' }, desc: 'Faster movement and fire rate.' },
  'program.beacon': { id: 'program.beacon', name: 'Field Beacon', kind: 'program', icon: 'beacon', target: 'self', requires: { item: 'program.beacon' }, desc: 'Count extra in a capture zone.' },
  'utility.stim': { id: 'utility.stim', name: 'Stim', kind: 'utility', icon: 'stim', target: 'self', cost: { charge: 1 }, requires: { item: 'utility.stim' }, desc: 'Heal over time.' },
  'utility.mine': { id: 'utility.mine', name: 'Proximity Mine', kind: 'utility', icon: 'mine', target: 'ground', targetOptional: true, cost: { charge: 1 }, requires: { item: 'utility.mine' }, desc: 'Place a mine toward the target or forward.' },
  'utility.decoy': { id: 'utility.decoy', name: 'Decoy', kind: 'utility', icon: 'decoy', target: 'ground', targetOptional: true, cost: { charge: 1 }, requires: { item: 'utility.decoy' }, desc: 'Place a decoy toward the target or forward.' },
  'utility.flare': { id: 'utility.flare', name: 'Target Flare', kind: 'utility', icon: 'flare', target: 'any', targetOptional: true, cost: { charge: 1 }, requires: { item: 'utility.flare' }, desc: 'Mark a target or spot for your turrets.' },
  'utility.repair': { id: 'utility.repair', name: 'Repair Kit', kind: 'utility', icon: 'repair', target: 'friendly', kinds: ['structure'], cost: { charge: 1 }, requires: { item: 'utility.repair' }, desc: 'Repair the targeted friendly structure.' },

  // ---- gear-granted (the item base names the action in its `action` field, items-data.js)
  'gear.adrenal_surge': {
    id: 'gear.adrenal_surge', name: 'Adrenal Surge', kind: 'gear', icon: 'adrenal', target: 'self', cooldown: 45,
    requires: { item: 'implant.adrenal' }, params: { status: 'adrenal' },
    desc: 'Flood the body: +30% speed and 15% less damage taken for 4 s.',
  },
  'gear.field_patch': {
    id: 'gear.field_patch', name: 'Field Patch', kind: 'gear', icon: 'patch', target: 'self', cooldown: 30,
    requires: { item: 'implant.mender' }, params: { heal: 40 },
    desc: 'Restore 40 hp at once.',
  },
  'gear.shockwave': {
    id: 'gear.shockwave', name: 'Shockwave', kind: 'gear', icon: 'shockwave', target: 'self', cooldown: 40,
    requires: { item: 'armor.graven.chest' }, params: { radius: 6, push: 8, status: 'shockwaved' },
    desc: 'Stomp: enemy soldiers within 6 m are thrown back and staggered.',
  },
};
