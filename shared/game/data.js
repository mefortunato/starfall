// Rules data for a match: teams, structures, weapons and the economy. Shared by the
// simulation (server or in-browser) and the client (menus, ghosts, HUD), so both sides
// always agree on costs, requirements and ranges.

import { mayCarry } from './arms-data.js';
import { unitTier } from './units-data.js';

export const MATCH = {
  arenaRadius: 520,        // play area; cliffs rise at the edge
  baseDistance: 330,       // each stronghold's distance from the centre of the map
  soldiers: 5,             // soldiers per team (humans + bots); commanders are extra
  respawnTime: 8,          // seconds
  firstSpawnTime: 2,
  startFlux: 560,         // a little richer than a no-gathering start: the opening (two hires and a first build after the pre-built base) must not crawl while workers get going
  strongholdIncome: 1.2,   // flux per second (passive; ore delivered by soldiers and workers pays for the rest)
  extractorIncome: 1.0,
  killFlux: 13,            // team flux for an enemy soldier killed (B.3: kills are ~30% rarer at the slower pace)
  startCredits: 160,
  creditsPerSecond: 1,
  killCredits: 65,
  assistCredits: 26,
  structureKillCredits: 60,
  structureDamagePerCredit: 12,
  maxCredits: 2000,
  restartDelay: 20,        // seconds between a victory and the next match (server)
  overtime: 900,           // after 15 minutes structures take +50% damage, and +50% more every
  overtimeStep: 150,       // 2.5 minutes after that, so every match ends
};

export const TEAMS = [
  {
    id: 0, faction: 'aurex', name: 'Aurex Consortium', short: 'Aurex',
    color: '#ffcf5a', light: '#ffe7a6', motto: 'Order. Profit. Tomorrow.',
  },
  {
    id: 1, faction: 'unbound', name: 'The Unbound', short: 'Unbound',
    color: '#ff6a3d', light: '#ffb49a', motto: 'No masters on K-7.',
  },
];
export const otherTeam = (t) => 1 - t;

// Player colours inside a team: shades of the faction colour so allies read as allies.
export const TEAM_SHADES = [
  ['#ffcf5a', '#ffe08a', '#f5b73a', '#fff0b8', '#e8c060', '#ffd970', '#f0a830', '#fff5d0'],
  ['#ff6a3d', '#ff8a5d', '#e8522a', '#ffaa80', '#ff5530', '#f07848', '#ff9470', '#d84a28'],
];

// ------------------------------------------------------------------ Structures
//
// Each structure has a footprint (collision solids in its local frame, facing +Z) and a
// placement radius. Its solids block movement, line of sight and shots, and are what
// weapons damage. `req` lists the structures (complete) a team needs before it can build one.

export const STRUCTURES = {
  stronghold: {
    names: ['Command Spire', 'War Hall'], hp: 5500, cost: 0, time: 0, radius: 15,
    territory: 75, income: MATCH.strongholdIncome, spawn: true, buildable: false,
    solids: [{ kind: 'box', hx: 10, hz: 10, h: 12 }, { kind: 'cyl', r: 5.5, h: 28 }],
    blurb: 'Your team\'s heart. Spawns soldiers and earns flux. Lose it and you lose the match.',
  },
  extractor: {
    names: ['Flux Extractor', 'Flux Rig'], hp: 1000, cost: 120, time: 18, radius: 4.5,
    territory: 24, income: MATCH.extractorIncome, onWell: true,
    solids: [{ kind: 'box', hx: 3.5, hz: 3.5, h: 6 }],
    blurb: 'Must sit on a flux well. +1.0 flux/s. Claims a little ground around it.',
  },
  armory: {
    names: ['Armory', 'Gunworks'], hp: 1800, cost: 200, time: 28, radius: 7.5,
    solids: [{ kind: 'box', hx: 6, hz: 4.5, h: 8 }],
    blurb: 'Unlocks the carbine, scattergun and frag grenades.',
  },
  nanolab: {
    names: ['Nanotech Lab', 'Nano Den'], hp: 1500, cost: 240, time: 32, radius: 6,
    solids: [{ kind: 'cyl', r: 5, h: 9 }],
    blurb: 'Unlocks the Nano Mender (heal and repair). With an Armory: the Rail Lance.',
  },
  siege: {
    names: ['Siege Foundry', 'Wrecking Yard'], hp: 1800, cost: 300, time: 36, radius: 8.5,
    req: ['armory'],
    solids: [{ kind: 'box', hx: 7, hz: 5, h: 9 }],
    blurb: 'Unlocks the Siege Launcher. With Stronghold II the Breach Ram, with III the Bastion Cannon.',
  },
  beacon: {
    names: ['Field Relay', 'Rally Totem'], hp: 800, cost: 150, time: 20, radius: 2.8,
    territory: 42, spawn: true, max: 3,
    solids: [{ kind: 'cyl', r: 1.8, h: 9 }],
    blurb: 'Forward spawn point. Extends your territory.',
  },
  sentry: {
    names: ['Sentry Turret', 'Scrap Sentry'], hp: 650, cost: 90, time: 12, radius: 2.2,
    solids: [{ kind: 'cyl', r: 1.5, h: 3.2 }],
    turret: { range: 40, rate: 4, dmg: 6, muzzle: 3.0 },
    blurb: 'Rapid-fire turret: 40 m range, good against soldiers.',
  },
  cannon: {
    names: ['Bastion Cannon', 'Hellmouth'], hp: 1200, cost: 220, time: 24, radius: 3,
    req: ['siege', 'hold3'],
    solids: [{ kind: 'cyl', r: 2.4, h: 4.4 }],
    turret: { range: 68, rate: 0.6, projectile: 'shell', muzzle: 4.2 },
    blurb: 'Heavy turret: 68 m range, explosive shells.',
  },
  wall: {
    names: ['Barrier Wall', 'Barricade'], hp: 1400, cost: 30, time: 6, radius: 1.2, wall: true,
    solids: [{ kind: 'box', hx: 5, hz: 0.8, h: 4.6 }],
    blurb: '10 m wall. Blocks soldiers and shots. Funnel attackers into your turrets.',
  },
  pylon: {
    names: ['Shield Pylon', 'Ward Pylon'], hp: 600, cost: 160, time: 18, radius: 2,
    req: ['nanolab'], shield: 26,
    solids: [{ kind: 'cyl', r: 1.2, h: 7 }],
    blurb: 'Friendly structures within 26 m take half damage.',
  },
  // N6d: the Ore Depot, a cheap forward drop-off for carried ore (economy-data.js DEPOT: near a seam, no territory needed; the
  // gathering system counts it as a delivery point once finished).
  depot: {
    names: ['Ore Depot', 'Scrap Cache'], hp: 700, cost: 80, time: 14, radius: 3.2, depot: true, max: 3,
    solids: [{ kind: 'box', hx: 2.6, hz: 2.2, h: 3.4 }],
    blurb: 'Forward drop-off for ore: soldiers and workers deliver here. Must be near an ore seam; needs no territory.',
  },
  // The Machine Works (§17.21): trains the commander's Warband units (warband-data.js, systems/production.js).
  works: {
    names: ['Machine Works', 'Scrap Forge'], hp: 1600, cost: 170, time: 24, radius: 7, max: 2,
    solids: [{ kind: 'box', hx: 5.6, hz: 4.6, h: 6.4 }],
    blurb: 'Trains units you command directly: scouts, escorts and siege crawlers. +2 supply.',
  },
  // P4.1: the Vault (DESIGN section 6, vault-data.js): the team's shared stash; soldiers bank and withdraw items standing near it. One
  // per team (also counting one on a field pad), anywhere in territory or on a held field's pad. In BUILD_MENU (P4.2).
  vault: {
    names: ['Vault Uplink', 'Stash Drop'], hp: 1200, cost: 250, time: 24, radius: 3.4, max: 1, unique: true, vault: true,
    solids: [{ kind: 'box', hx: 2.6, hz: 2.6, h: 4.2 }],
    blurb: 'Team stash: soldiers bank items here (4 s at the structure) so they survive the match. Spills its contents if destroyed.',
  },
};
export const STRUCTURE_IDS = Object.keys(STRUCTURES);
export const BUILD_MENU = ['extractor', 'armory', 'nanolab', 'siege', 'beacon', 'sentry', 'cannon', 'wall', 'pylon', 'depot', 'vault', 'works']; // key 0 = the 10th; the ones after it have no digit, client BUILD_EXTRA_KEYS (client/src/vault-view-data.js)
/**
 * Stronghold II and III (DESIGN §17.19 D): researched at the stronghold (production-data.js `hold2`, `hold3`). The team's tech set holds the
 * id while the tier stands, so a `req` list names a tier beside buildings. Names per faction, as in STRUCTURES.
 */
export const STRONGHOLD_TIERS = { hold2: ['Stronghold II', 'War Hall II'], hold3: ['Stronghold III', 'War Hall III'] };
/** The name of a structure type, or of a stronghold tier. */
export const structureName = (type, team) => (STRUCTURES[type]?.names ?? STRONGHOLD_TIERS[type])[TEAMS[team].faction === 'aurex' ? 0 : 1];

/** Circles (in world space) that a structure occupies, for overlap tests and navigation. */
export function footprintCircles(type, x, z, rot) {
  const d = STRUCTURES[type];
  if (!d.wall) return [{ x, z, r: d.radius }];
  const c = Math.cos(rot), s = Math.sin(rot);
  return [-3.75, -1.25, 1.25, 3.75].map((o) => ({ x: x + c * o, z: z - s * o, r: d.radius }));
}

/** World-space collision solids for a structure standing at ground height y. */
export function structureSolids(type, x, y, z, rot, owner) {
  return STRUCTURES[type].solids.map((s) => (s.kind === 'box'
    ? { kind: 'box', x, z, yaw: rot, hx: s.hx, hz: s.hz, y0: y - 2, top: y + s.h, owner }
    : { kind: 'cyl', x, z, r: s.r, y0: y - 2, top: y + s.h, owner }));
}

// ------------------------------------------------------------------ Commander powers
//
// Flux the commander doesn't put into buildings can be spent on the battlefield.

export const POWERS = {
  strike: {
    names: ['Orbital Lance', 'Skyfall Barrage'], cost: 350, cooldown: 70, delay: 3, radius: 10,
    dmg: 225, structDmg: 1100, blurb: 'Marks a spot; 3 s later it is hit from orbit. Wrecks structures.',
  },
  surge: {
    names: ['Nano Surge', 'Patch Wave'], cost: 200, cooldown: 40, radius: 24,
    heal: 160, repair: 450, blurb: 'Instantly heals soldiers and repairs structures around a spot.',
  },
  // §17.21, systems/assault.js. `req`: a structure type; `tech`: a research id (production-data.js).
  scan: {
    names: ['Deep Scan', 'Flare Shot'], cost: 60, cooldown: 45, radius: 45, req: ['nanolab'],
    blurb: 'Shows everything around a spot for 12 s: find targets, spot for your crawlers.',
  },
  blackout: {
    names: ['Blackout', 'Fuse Popper'], cost: 220, cooldown: 110, radius: 28, req: ['siege'], tech: 'blackout',
    blurb: 'Enemy turrets around a spot stop firing for 10 s. Time it with an assault.',
  },
  // systems/requisition.js. `perk`: only a team holding that card has the power.
  supply: {
    names: ['Supply Drop', 'Care Package'], cost: 250, cooldown: 120, delay: 4, radius: 4, perk: 'logistics.requisition',
    blurb: 'Drops a crate of Tier 3 gear on a spot 4 s later. Anyone can loot it.',
  },
};
export const POWER_IDS = Object.keys(POWERS);
export const powerName = (id, team) => POWERS[id].names[TEAMS[team].faction === 'aurex' ? 0 : 1];

// ------------------------------------------------------------------ Weapons
//
// What each weapon is and costs. Its combat numbers (attack interval, damage range, range, AR) are in
// combat-data.js WEAPON_COMBAT. Projectile weapons launch a rocket or grenade at the target (the roll decides
// whether it lands on it or near it). structMul scales damage against structures (bullets barely scratch
// walls, explosives are built for them).

export const WEAPONS = {
  pistol: {
    name: 'Pulse Pistol', slot: 2, mag: 12, reload: 1.95,
    structMul: 0.3, cost: 0, auto: false, tracer: '#9ff4ff',
  },
  carbine: {
    name: 'Assault Carbine', slot: 1, mag: 30, reload: 3,
    structMul: 0.4, cost: 60, req: ['armory'], auto: true, tracer: '#fff0a0',
  },
  scatter: {
    name: 'Scattergun', slot: 1, mag: 6, reload: 3.6,
    structMul: 0.65, cost: 80, req: ['armory'], auto: false, tracer: '#ffc080',
  },
  rail: {
    name: 'Rail Lance', slot: 1, mag: 5, reload: 3.9,
    structMul: 0.4, cost: 160, req: ['armory', 'nanolab'], auto: false, tracer: '#7f9bff',
  },
  launcher: {
    name: 'Siege Launcher', slot: 1, projectile: 'rocket', mag: 3, reload: 4.5,
    cost: 200, req: ['siege'], auto: false,
  },
  mender: {
    name: 'Nano Mender', slot: 3, beam: true, 
    cost: 90, req: ['nanolab'], auto: true,
  },
  grenade: {
    name: 'Frag Grenade', slot: 4, projectile: 'grenade', count: 2, 
    cost: 40, req: ['armory'], auto: false,
  },
  // Melee (N.2a, DESIGN §17.2): short range, no ammo. `melee: true` is what the rules read
  // (shared/game/melee-data.js isMelee); the swing is drawn by the client (effects.swing, viewmodel).
  // The units' own weapons (units-data.js): never bought, always carried. `unit`: the tier. Names here are the Terran ones.
  blade: { name: 'Service Blade', slot: 1, melee: true, unit: 1, hands: 1, structMul: 0.45, cost: 0, req: [], auto: true, tracer: '#c8e8ff' },
  arcblade: { name: 'Arc Blade', slot: 1, melee: true, unit: 2, hands: 1, structMul: 0.5, cost: 0, req: [], auto: true, tracer: '#8fe8ff' },
  breaker: { name: 'Breaker Maul', slot: 1, melee: true, unit: 3, hands: 2, structMul: 0.9, cost: 0, req: [], auto: false, tracer: '#ffb060' },
  // The melee siege weapon (DESIGN §8.7): a piston-driven ram for breaking walls and turrets at a choke point. It wrecks
  // structures faster than the Siege Launcher, but only up close and it is a poor weapon against soldiers. `siege: true`:
  // what the rules read for siege weapons (Breaching Blow, bots' structure work). Numbers in combat-data.js WEAPON_COMBAT.
  ram: {
    name: 'Breach Ram', slot: 1, melee: true, hands: 2, siege: true,
    structMul: 6.5, cost: 180, req: ['siege', 'hold2'], auto: false, tracer: '#ffd27a',
    blurb: 'Two-handed piston ram: tears through walls, turrets and strongholds faster than any rocket. Weak against soldiers.',
  },
};
export const WEAPON_IDS = Object.keys(WEAPONS);
export const PRIMARIES = ['carbine', 'scatter', 'rail', 'launcher', 'ram'];

export const PROJECTILES = {
  rocket: { speed: 55, gravity: 0, dmg: 85, splash: 4.5, structMul: 2.6, life: 5, selfMul: 0.5 },
  shell: { speed: 62, gravity: 4, dmg: 50, splash: 4, structMul: 1.5, life: 3 },
  grenade: { speed: 24, gravity: 22, dmg: 90, splash: 6, structMul: 1.6, life: 3, selfMul: 0.5, fuse: 2.2 },
};

/** Price of a loadout ({ unit, primary, mender, grenades }). */
export function loadoutCost(l) {
  return unitTier(l.unit).cost + (l.primary ? WEAPONS[l.primary].cost : 0) + (l.mender ? WEAPONS.mender.cost : 0) + (l.grenades ? WEAPONS.grenade.cost : 0);
}

/** True if a team with the given completed-structure set can use weapon id. who: the soldier's { prof, rank } where the profession extras decide who carries what (arms-data.js). */
export function weaponUnlocked(id, tech, who = null) {
  return mayCarry(id, who) && (WEAPONS[id].req || []).every((r) => tech.has(r));
}

/** Freeing soldiers caught inside solids (a structure placed on them, a wall...). */
export const STUCK = {
  margin: -0.15,        // m added to the body radius when testing (negative: soldiers pressed against a wall are not "stuck")
  heights: [0.3, 1.2],  // m above the feet where the body is tested
  searchRadius: 40,     // m: how far out to look for a free spot
  searchStep: 1,        // m between search rings
  angles: 16,           // directions tried per ring (nearest to the push direction first)
  checkEvery: 10,       // ticks between safety-net checks per soldier (0.5 s at 20 Hz)
};
