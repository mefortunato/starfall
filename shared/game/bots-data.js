// Tunables of the soldier bots' combat brain and of alien hunting (C.5 + P2.8). Logic: bots.js (soldiers) and
// commander.js (the AI commander's hunting parties and raid defence). Gear generation, loot detours and the
// program/utility triggers live in bot-gear.js. Distances in m, times in s, hp as a fraction of max hp.

/** Thinking: how often a bot looks around and decides, and how skill (0..1) shapes it. */
export const BOT = {
  lineStep: 4,            // m between samples when a bot checks that a straight walk stays off a lane map's cliffs (bots.js walkableLine)
  think: [0.22, 0.1],     // s between decisions: first + random × second ...
  thinkSlow: 0.35,        // ... + (1 - skill) × this (slow reactions)
  view: 85,               // m: how far bots notice enemies (× viewSkill[0] + skill × viewSkill[1])
  viewSkill: [0.8, 0.3],
  structView: 50,         // m: enemy structures this close (to the edge) are candidates
  losChecks: 3,           // line-of-sight tests per decision (best candidates first)
  losMemory: 2.5,         // s: keep a target that went out of sight this long (and move to see it again)
  forcedHold: 0.45,       // s: a target set from outside (a Taunt) overrides the bot's own choice this long
  actChance: [0.45, 0.55], // chance per decision to consider actions: first + skill × second
  strafe: [0.55, 0.45],   // sideways share of the wish while fighting: first + skill × second
  strafeFlip: [0.7, 1.6], // s between strafe direction flips: first + random × second
  jumpChance: 0.15,       // × skill, per strafe flip
  keepBand: 5,            // m around the wanted range where the bot only strafes
  meleeBand: 0.9,         // m: the same for melee weapons (they have to stay inside ~3 m)
  backOff: 0.8,           // speed share when backing off (kiting)
  healRange: 40,          // m: medics look this far for hurt allies
  healHp: 0.75,           // an ally below this is worth healing
  mendRange: [22, 45],    // m: medics mend friendly structures this far (other roles / support role)
  retreatThreat: 2,       // s: a foe that hurt the bot this recently counts as a threat
};

/** Target scoring (higher = better). Applies to every style; STYLE_COMBAT adds per-style weights. */
export const TARGETING = {
  base: { player: 100, decoy: 100, alien: 70, structure: 30, wall: -10 },
  dist: 0.55,             // score lost per m
  lowHp: 35,              // × (1 - hp share) of the target (soldiers, aliens)
  healer: 18,             // a soldier holding a Nano Mender
  threat: 28,             // the target is attacking this bot
  teamThreat: 12,         // the target is attacking a teammate or one of our structures
  ar: 1.2,                // × the threat of the target's weapon (dangerous weapons first)
  turret: 30,             // turrets shoot back
  ram: { structure: 45, wall: 70 }, // §8.7: a Breach Ram carrier goes for structures, walls first (it breaks the chokes)
  finish: { score: 130, dist: 32 }, // the enemy stronghold this near (m) in an assault once the Hive has surged
  goal: 30,               // the structure the bot was sent to
  blocking: 70,           // an enemy structure blocking the bot's path
  stick: 14,              // the current target (do not flip-flop)
  noise: 40,              // ± (1 - skill) × this / 2 random noise per candidate
  smart: [0.3, 0.7],      // low-hp / healer / weapon weights count × (first + skill × second)
  huntNest: 45,           // an alien of the nest the bot is hunting
  core: 25,               // the nest's Broodmother (killing it clears the nest)
  raid: 35,               // a raiding alien near our base
  alienNotice: 8,         // m beyond an alien's aggro radius: close enough to deal with it anyway (when not on the way)
  buddy: 25,              // m: on the way to an order, aliens attacking a teammate this close (structure: × 1.6) count
};

/**
 * Per style: weapons it buys (first affordable), how it weighs targets (added to TARGETING), its view, when it
 * retreats, and which personal-perk line it prefers.
 */
export const STYLE_COMBAT = {
  rifleman: { primary: ['carbine', 'scatter'], weights: { threat: 10, player: 10 }, retreatHp: 0.25 },
  breacher: { primary: ['scatter', 'carbine'], weights: { structure: 45, turret: 10, alien: 5 }, retreatHp: 0.2 },
  marksman: { primary: ['rail', 'carbine'], weights: { lowHp: 25, healer: 20, player: 5 }, retreatHp: 0.4, view: 115 },
  sapper: { primary: ['launcher', 'carbine'], weights: { structure: 50, turret: 15 }, retreatHp: 0.3 },
  medic: { primary: ['carbine', 'scatter'], mender: true, weights: { threat: 15, healer: 10 }, retreatHp: 0.35 },
};

/**
 * Who fights with its unit's melee weapon (N.2a, units-data.js): a bot is a melee fighter if a hash of its id falls under its
 * share, taken from its profession if listed there, else from its style. It buys the best unit it can and no gun. The others
 * carry a gun and draw the unit's weapon when a foe stands within `bladeUse` m.
 */
export const BOT_MELEE = {
  styleShare: { rifleman: 0.3, breacher: 0.55, marksman: 0, sapper: 0, medic: 0.1 },
  profShare: { aegis: 0.85, ravager: 0.5, deadeye: 0 },
  bladeUse: 3.6,
  // N.2b, by situation: a melee fighter draws its pistol against a target it cannot close on: one farther than
  // `pistolBeyond` m that is itself a ranged attacker holding its distance (a spitter, a soldier with a ranged weapon)
  // while the melee fighter is hurt below `pistolHp` (else it keeps charging).
  grenadeReserve: 40,   // a bot buys grenades only with this much to spare (default-loadout.js)
  // The Breach Ram (DESIGN §8.7): a bot of these styles takes it first, when its team has a Siege Foundry, if a hash of its id
  // (salted apart from the melee one) falls under the share. A ram carrier uses it on structures only.
  ramShare: { sapper: 0.5, breacher: 0.5 },
  pistolBeyond: 22,
  pistolHp: 0.45,
};

/**
 * Kiting (N.2b). A bot holding a ranged weapon whose foe is a melee fighter (a soldier
 * with a melee weapon in hand, or a melee alien) closer than min[weapon] m (edge) disengages: it sprints away for up to
 * `run` s or until the foe is `resume` m off, picking among `dirs` directions within ±`spread` rad of straight away the one
 * with the best score (cos of the turn + `coverBonus` when the spot `probe` m out is partly hidden from the foe, the cover
 * heights of combat.js), then fights for at least `hold` s before it may run again. Only foes slower than
 * `outrun` x its own sprint speed are worth running from (a Skitter is not).
 */
export const BOT_KITE = {
  min: { pistol: 7, carbine: 8, rail: 12, launcher: 10, scatter: 0 },
  resume: 16,
  run: 2.4,
  hold: 1.8,
  outrun: 0.7,
  dirs: 7,
  spread: 1.3,
  probe: 10,
  coverBonus: 0.8,
};

/** AI commander flux sink: with this much flux banked, the build caps rise by `extraCaps` so it keeps spending. */
export const COMMANDER_BANK = { flux: 500, extraCaps: { sentry: 2, cannon: 1, wall: 8 } };

/**
 * Range keeping by held weapon: the distance (to the target) a bot tries to hold. Rail kites at long range, scatter
 * closes in. vsStructure: distance from a structure's edge.
 */
export const KEEP = {
  pistol: 32, carbine: 38, scatter: 6, rail: 82, launcher: 48, grenade: 22, mender: 7, blade: 1.4, arcblade: 1.4, breaker: 1.6, ram: 1.6,
  vsStructure: { pistol: 18, carbine: 20, scatter: 8, rail: 36, launcher: 44, grenade: 18, mender: 3, blade: 1.2, arcblade: 1.2, breaker: 1.4, ram: 1.4 },
  charge: 4,              // m from a structure's edge with Charge Placement ready
  scatterUse: 16,         // m: switch to the scattergun under this
  railUse: 22,            // m: switch to the rail lance over this
  launcherUse: [8, 70],   // m: launcher band against soldiers and aliens
};

/** When bots use actions (match.actions.use). Checked on a decision (see BOT.actChance). */
export const BOT_ACTIONS = {
  // Considered in this order; one action per decision except those without a global cooldown.
  priority: [
    'perk.medic.revive', 'gear.field_patch', 'utility.stim', 'perk.vanguard.bulwark', 'gear.adrenal_surge',
    'perk.medic.triage', 'mender.surge', 'perk.vanguard.taunt', 'gear.shockwave', 'program.cloak', 'program.blink',
    'program.wall', 'scatter.pointblank', 'scatter.concuss', 'perk.breacher.charge', 'perk.breacher.overpressure',
    'launcher.demolition', 'melee.breach', 'launcher.shrapnel', 'grenade.throw', 'perk.marksman.mark', 'perk.marksman.called',
    'rail.aimed', 'rail.overload', 'carbine.suppress', 'carbine.burst', 'pistol.quickdraw', 'program.overdrive',
    'program.jack', 'program.scan', 'program.beacon', 'melee.dash', 'melee.stagger', 'utility.mine', 'utility.decoy', 'utility.flare',
    'utility.repair', 'basic.reload',
  ],
  dashMin: 6,             // m (to the foe): Lunge at a foe farther than this (and within the action's range)
  staggerHp: 0.35,        // Stagger a foe above this share of its hp (stunning one about to die wastes it)
  reloadBelow: 0.4,       // manual reload with no foe when the magazine is below this share
  burstHp: 0.55,          // Burst Volley / Quick Draw on a target below this hp (or any soldier with skill)
  suppressAr: 11,         // Suppress the enemy soldier with the most dangerous weapon in sight, if its threat is at least this
  pointBlank: 7.5,        // m (edge): Point Blank
  concussRange: 12,       // m: Concussive Blast on a soldier this close ...
  concussHp: 0.6,         // ... when the bot is below this hp or the soldier holds a scattergun
  aimedSafe: 35,          // m: Aimed Shot only when nothing within this is attacking the bot
  aimedHp: 0.6,
  overloadBelow: 1,       // Overload when its attacks on the target are worth less than this (a high DEF), or it is under 50% hp
  cluster: 2,             // enemies (soldiers or aliens) around a point for grenades / Shrapnel
  clusterRadius: 6,
  grenadeRange: 36,
  surgeHp: 0.55,          // Surge Heal on an ally (or a structure) below this
  patchHp: 0.5,           // Field Patch below this
  stimGap: 8,             // s: no second stim this soon (the first one is still healing)
  adrenalHp: 0.55,        // Adrenal Surge in a fight below this, or when fleeing
  shockwave: 5.5,         // m: Shockwave with an enemy soldier this close
  charge: 7.5,            // m (edge): Charge Placement on an enemy structure this close
  markHp: 0.4,            // Mark Target on a target above this hp with an ally fighting near
  markAllies: 30,         // m: allies this close count
  calledHp: 0.7,          // Called Shot on a non-structure target below this hp (or any with skill)
  triageHp: 0.7,          // Triage Field with this many hurt allies (incl. self) under triageHp near
  triageCount: 2,
  triageRange: 11,
  reviveRange: 16,        // m: a fallen ally this close
  bulwarkFocus: 2,        // Bulwark when this many foes are attacking the bot ...
  bulwarkHp: 0.45,        // ... or hp below this with one
  tauntRange: 22,         // Taunt when foes attack a medic (or tauntCount allies) this close
  tauntCount: 2,
  tauntHp: 0.5,           // and the bot has this much hp
  blinkFlee: 12,          // m: blink this far away from a foe when fleeing
  mineAhead: 3,           // m: mines go this far ahead
};

/** Profession role AI (N.1d, replacing N.1a's PROFESSION_AI rule table): shared/game/bot-roles.js, numbers in bots-roles-data.js. */

/** Alien hunting and raid defence (P2.8). */
export const BOT_HUNT = {
  think: 2,               // s between hunt decisions (bots) / party checks (commander)
  // Expected team alien level by match time: level = 1 + time / levelPace (the team "lags" below it or below
  // the other team's level).
  levelPace: 150,
  levelCap: 7,            // the expected level stops here (above it only the other team's level counts)
  huntThreat: 7,          // no hunting from this threat level (the Hive Surge: strongholds matter now)
  selfHunters: 2,         // bots per team hunting on their own (no party) at most
  selfHp: 0.6,            // and only with this much hp
  selfKinds: ['home'],    // nests a lone bot hunts
  party: { home: 1, flank: 3, lair: 4 },   // hunting party size by nest kind (the AI commander; N.5c: one soldier with the Lure for a home nest)
  partyTime: 150,         // s: a party gives up after this long
  partyCooldown: 25,      // s between parties
  minTime: 30,            // s into the match before the first party
  tyrantThreat: 4,        // the lair only from this threat level ...
  tyrantGroup: 4,         // ... with at least this many soldiers alive on the team
  tyrantLevel: 4,         // ... and a team alien level of at least this
  arrive: 25,             // m from a nest: the hunters are there and fight its aliens
  done: 30,               // m: a cleared nest with no aliens left this close ends the hunt
  // Raid defence: aliens without a nest marching on (or attacking) our structures.
  raidNear: 70,           // m from one of our structures
  raidMin: 3,             // aliens before the commander sends defenders
  raidPer: 3,             // one defender per this many raiders ...
  raidParty: [2, 3],      // ... at least / at most this many (the rest keep attacking)
  raidAllIn: 8,           // this many raiders inside the base: everyone defends (not after the Hive Surge)
  raidView: 110,          // m: bots defending see raiders this far from the defend point
};

/**
 * How bots draft personal perk cards (shared/game/bot-perks.js, DESIGN §16.5 "Bots"). A card's score adds up:
 * role (the card carries the bot's profession role), style (a tag its style favours, per tag), synergy (per owned
 * copy of each of the card's tags, capped), the card's own `ai` weight x aiWeight, a bonus for actions and combos,
 * and seeded noise in [0, noise). The bot rerolls when the best card scores under rerollBelow and it has a token.
 */
export const BOT_PERKS = {
  role: 1.5,
  style: 1.8,
  synergy: 0.4, synergyCap: 4,
  aiWeight: 1,
  action: 0.4,
  combo: 1.2,
  keystone: 0.4,
  noise: 1.6,
  rerollBelow: 1.6,
  // Off-role pet cards are worth little to a soldier without a pet.
  petWithoutPet: -2.5,
  styleTags: {
    rifleman: ['damage', 'ranged', 'sustain'],
    breacher: ['siege', 'melee', 'tank'],
    sapper: ['siege', 'alien', 'mobility'],
    marksman: ['damage', 'crit', 'ranged'],
    medic: ['healer', 'support', 'sustain'],
  },
};

/**
 * The AI commander's assaults (M.4, commander.js assaultThink): every so often the whole team but a home guard drops its other
 * errands (fields, camps, hunts, gathering), forms up in its own half and goes for the enemy stronghold together.
 */
/** Enemy soldiers at the base (M.4): the commander calls everyone home, also from fields, camps and an assault of its own. */
export const HOME_ALARM = {
  range: 115,             // m around the stronghold in which seen enemy soldiers count
  count: 2,               // so many of them raise it; a single one does when the stronghold was hit ...
  hit: 8,                 // ... in the last so many s
  stand: 30,              // s it lasts after a Last Stand's shield is down (before the surge)
  hold: 10,               // s it lasts after the last sight, so the defence does not turn round when an attacker hides
};
export const ASSAULT = {
  from: 420,              // s into the match: the first one (units and a camp or two come before it)
  every: 210,             // s from the end of one to the start of the next
  lateEvery: 20,          // the same once the Hive has surged (match.lateGame)
  minAlive: 0.75,         // of the team's bots alive and healthy enough to start
  homeGuard: 1,           // bots left behind on a team of at least `guardFrom`
  guardFrom: 4,
  shortShare: 0.65,       // the rally point is this share of the way short of the enemy base: in the team's own half, so it crosses the middle together
  wait: 80,               // s at the rally point for the others
  push: 150,              // s the push lasts at most
  opening: 2,             // once the Hive has surged: this many more soldiers standing than the enemy has, and everybody goes in at once
  pushAhead: 240,         // ... and while more of them are left than enemies stand
  giveUp: 0.3,            // it ends once at most this share of its members is left
};

/** The AI commander's attack waves (commander.js gatherWave): soldiers meet at a rally point short of the goal, then push together. */
export const WAVE = {
  short: 95,              // the rally point is at least this many m short of the goal ...
  shortShare: 0.45,       // ... and this share of the way from home: a far target is rallied for near the middle, not under its turrets
  near: 35,               // m from it: arrived
  share: 0.6,             // the wave goes in once this share of the free soldiers (at least 2) is there ...
  wait: 75,               // ... or after this many s
  push: 120,              // s a push lasts before the commander regroups and rethinks
};
