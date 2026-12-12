// Feats and catalysts (DESIGN §11.1, work package P6.1; rules in systems/feats.js). Numbers and texts only: a balance pass edits
// this file, not the logic.
//
// A feat is "a counter reaches a goal". `metric` names a counter the feats system keeps per player (see METRICS in
// systems/feats.js for what feeds each one); `life: true` counters restart when the player dies (the goal is the best single life).
// Every feat belongs to a catalyst family (CATALYST_FAMILIES in server/account-data.js has the same nine ids).
// DESIGN's examples mention headshots and rail shots; combat is tab-target now (DESIGN §16), so Precision uses critical hits and
// long-range kills instead.

export const FAMILIES = ['assault', 'breach', 'precision', 'bulwark', 'support', 'hunter', 'field', 'mobility', 'command'];

export const FEATS = [
  { id: 'assault.kills',     family: 'assault',   metric: 'kills',        goal: 10,   name: 'Frontliner',        text: 'Kill 10 enemy soldiers' },
  { id: 'assault.streak',    family: 'assault',   metric: 'streak',       goal: 3,    name: 'Unbroken',          text: 'Kill 3 enemy soldiers without dying', life: true },
  { id: 'breach.damage',     family: 'breach',    metric: 'structDamage', goal: 2000, name: 'Wall Breaker',      text: 'Deal 2000 damage to enemy structures' },
  { id: 'breach.turrets',    family: 'breach',    metric: 'turrets',      goal: 3,    name: 'Turret Sweeper',    text: 'Destroy 3 enemy turrets' },
  { id: 'precision.crits',   family: 'precision', metric: 'crits',        goal: 30,   name: 'Keen Eye',          text: 'Land 30 critical hits' },
  { id: 'precision.far',     family: 'precision', metric: 'farKills',     goal: 1,    name: 'Long Shot',         text: 'Kill an enemy soldier from 40 m or more' },
  { id: 'bulwark.life',      family: 'bulwark',   metric: 'takenLife',    goal: 500,  name: 'Unmoved',           text: 'Survive 500 damage in one life', life: true },
  { id: 'bulwark.hold',      family: 'bulwark',   metric: 'fieldHeld',    goal: 1,    name: 'Last Man Standing', text: 'Be at a Control Field you hold when its window closes' },
  { id: 'support.heal',      family: 'support',   metric: 'healed',       goal: 1000, name: 'Field Medic',       text: 'Heal 1000 hp on teammates' },
  { id: 'support.repair',    family: 'support',   metric: 'repaired',     goal: 3000, name: 'Fixer',             text: 'Repair 3000 hp on friendly structures' },
  { id: 'hunter.mothers',    family: 'hunter',    metric: 'broodmothers', goal: 3,    name: 'Brood Breaker',     text: 'Kill 3 Broodmothers' },
  { id: 'hunter.tyrant',     family: 'hunter',    metric: 'tyrant',       goal: 1,    name: 'Tyrant Slayer',     text: 'Land the kill blow on the Hive Tyrant' },
  { id: 'field.captures',    family: 'field',     metric: 'captures',     goal: 2,    name: 'Standard Bearer',   text: 'Take part in 2 Control Field captures' },
  { id: 'field.alone',       family: 'field',     metric: 'fieldAlone',   goal: 20,   name: 'Lone Holdout',      text: 'Stand alone in a Control Field zone for 20 s of a window' },
  { id: 'mobility.bank',     family: 'mobility',  metric: 'banked',       goal: 3,    name: 'Quartermaster',     text: 'Bank 3 items in the Vault' },
  { id: 'mobility.backpack', family: 'mobility',  metric: 'backpacks',    goal: 1,    name: 'Salvager',          text: 'Recover a dropped backpack' },
  { id: 'command.win',       family: 'command',   metric: 'commandWin',   goal: 1,    name: 'Victorious Command', text: 'Win as commander' },
  { id: 'command.lean',      family: 'command',   metric: 'leanWin',      goal: 1,    name: 'Lean Campaign',     text: 'Win as commander with fewer than 10 buildings' },
  { id: 'command.level',     family: 'command',   metric: 'alienLevel',   goal: 8,    name: 'Hive Lord',         text: 'Command a team that reaches alien level 8', best: true },
];

export const FEAT_RULES = {
  maxFeatCatalysts: 3,      // catalysts a player earns from feats in one match
  winCatalysts: 1,          // plus this many for winning (its family = the player's best family by feat progress)
  leanBuildings: 10,        // command.lean: the winning team placed fewer than this many structures
  farKillMeters: 40,        // precision.far
  catalystSalt: 0x3f7a91,   // seeds the tie break between equally progressed families
  tickSeconds: 0.5,         // how often the polled counters (field presence, vault, backpacks, alien level) are looked at
  backpackReach: 4,         // metres: a backpack crate that vanished before its time was picked up by a soldier within this reach
  aiCommander: { name: 'AI commander' }, // the AI commander is not a player: it is tracked as a pseudo player per team
};

export const FEATS_TEXT = {
  earned: (n) => (n === 1 ? 'You earned 1 catalyst' : `You earned ${n} catalysts`),
  none: 'No catalysts this match',
  win: 'Victory bonus',
  saved: 'Added to your workshop',
  full: 'Some families were already at the cap',
};
