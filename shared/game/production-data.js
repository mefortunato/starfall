// Production and the tech tree (DESIGN §17.21): every number, record and text of what a commander queues in a finished structure.
// Three kinds of job, all paid when queued and refunded in full when cancelled:
//   train     a Warband unit (warband-data.js), at the Machine Works
//   research  a team-wide advance, once per match, at the building it names
//   upgrade   Mark II for that one structure
// Logic: systems/production.js (match.production). The AI commander's plan: commander-war-data.js.

import { WARBAND } from './warband-data.js';
import { structureName } from './data.js';

export const PRODUCTION = {
  queue: 5,              // jobs one structure holds
  lostRefund: 0.5,       // share of a job's price paid back when its structure is destroyed
  selfRepair: { calm: 15, perSecond: 0.004 }, // Nanite Seams: s without a hit, then this share of max hp per second
  forward: { range: 24, heal: 0.03 },         // Forward Base: soldiers and units within range heal this share of max hp per second
  syncEvery: 1,          // s between checks that tell a team its state changed for a reason outside the queue (supply)
};

/** Research that excludes the others of its group once one is queued or done. */
export const DOCTRINE = 'doctrine';

export const RESEARCH = {
  // ---- stronghold: its own tiers (`tier`: announced to both teams and shown on the building), then the economy and the command tier.
  // `any`: one of these structures besides `req`. What a tier opens: the `req` lists in data.js and units-data.js.
  hold2: { at: 'stronghold', cost: 600, time: 60, req: ['armory'], tier: 2, names: ['Stronghold II', 'War Hall II'], fx: {},
    blurb: 'Opens the second unit, and the Breach Ram with a Siege Foundry. The enemy is told.' },
  hold3: { at: 'stronghold', cost: 1200, time: 90, any: ['nanolab', 'siege'], after: ['hold2'], tier: 3, names: ['Stronghold III', 'War Hall III'], fx: {},
    blurb: 'Opens the top unit, and the Bastion Cannon with a Siege Foundry. The enemy is told.' },
  deepbore: { at: 'stronghold', cost: 180, time: 40, names: ['Deep Bores', 'Longer Straws'], fx: { extractorIncome: 0.25 },
    blurb: 'Extractors earn 25% more flux.' },
  cargo: { at: 'stronghold', cost: 140, time: 30, names: ['Cargo Frames', 'Bigger Sacks'], fx: { carry: 30, haulerSpeed: 0.1 },
    blurb: 'Haulers carry 30 more ore and walk 10% faster.' },
  command: { at: 'stronghold', cost: 300, time: 50, req: ['armory', 'nanolab'], names: ['Forward Command', 'War Council'], fx: { supply: 3 },
    blurb: '+3 supply. Opens the three doctrines: a team follows one.' },
  industry: { at: 'stronghold', cost: 240, time: 40, after: ['command'], group: DOCTRINE, names: ['Doctrine: Industry', 'Creed: Hoarders'],
    fx: { extractorIncome: 0.2, workerCap: 2, buildTime: -0.2 }, blurb: 'Extractors +20%, two more Haulers, structures build 20% faster.' },
  vanguard: { at: 'stronghold', cost: 240, time: 40, after: ['command'], group: DOCTRINE, names: ['Doctrine: Vanguard', 'Creed: Raiders'],
    fx: { supply: 4, trainTime: -0.25, muster: 0.1 }, blurb: '+4 supply, units train 25% faster, assaults hit 10% harder.' },
  breach: { at: 'stronghold', cost: 240, time: 40, after: ['command'], group: DOCTRINE, names: ['Doctrine: Breach', 'Creed: Wreckers'],
    fx: { powerCost: -0.2, crawlerRange: 8 }, blurb: 'Powers cost 20% less and Siege Crawlers reach 8 m farther.' },
  // ---- armory: the fighters
  plating: { at: 'armory', cost: 160, time: 35, names: ['Composite Plating', 'Double Plate'], fx: { unitHp: 0.25 },
    blurb: 'Warband units have 25% more health.' },
  drills: { at: 'armory', cost: 200, time: 40, names: ['Field Drills', 'Hard Lessons'], fx: { soldierTaken: -0.05 },
    blurb: 'Your soldiers take 5% less damage.' },
  // ---- nanolab: the base
  optics: { at: 'nanolab', cost: 180, time: 40, names: ['Long Optics', 'Better Eyes'], fx: { turretRange: 0.1 },
    blurb: 'Turrets reach 10% farther.' },
  nanites: { at: 'nanolab', cost: 200, time: 45, names: ['Nanite Seams', 'Crawling Welds'], fx: { selfRepair: 1 },
    blurb: 'Structures left alone for 15 s repair themselves slowly.' },
  // ---- siege foundry: breaking the enemy
  charges: { at: 'siege', cost: 220, time: 45, names: ['Shaped Charges', 'Mean Rockets'], fx: { crawlerDamage: 0.3 },
    blurb: 'Siege Crawlers do 30% more damage.' },
  blackout: { at: 'siege', cost: 240, time: 40, names: ['Blackout Array', 'Fuse Popper'], fx: {},
    blurb: 'Unlocks the Blackout power: enemy turrets in an area go dark.' },
};
export const RESEARCH_IDS = Object.keys(RESEARCH);

/** Mark II: one per structure. hp multiplies its max hp. */
export const UPGRADES = {
  extractor: { cost: 110, time: 20, names: ['Twin Bore', 'Second Straw'], fx: { income: 0.5 }, blurb: 'This extractor earns 50% more flux.' },
  beacon: { cost: 140, time: 25, names: ['Forward Base', 'War Camp'], fx: { hp: 2, supply: 2 },
    blurb: 'Twice the health, +2 supply, heals soldiers and units within 24 m, and assaults gather here faster.' },
  sentry: { cost: 80, time: 15, names: ['Twin Barrels', 'Extra Barrel'], fx: { hp: 1.3, turretDamage: 0.35 },
    blurb: '30% more health and 35% more damage.' },
  cannon: { cost: 150, time: 25, names: ['Reinforced Mount', 'Bolted Down'], fx: { hp: 1.5, turretDamage: 0.2 },
    blurb: '50% more health and 20% more damage.' },
};

/** Every job by its wire id: 'train.skimmer', 'tech.cargo', 'mk2'. */
export const jobKind = (id) => (id === 'mk2' ? 'upgrade' : id.startsWith('train.') ? 'train' : id.startsWith('tech.') ? 'research' : null);
/** The record of a job for a structure of `type`, or null when that structure does not offer it. */
export function jobDef(id, type) {
  if (typeof id !== 'string') return null;
  const kind = jobKind(id), key = id.slice(id.indexOf('.') + 1);
  if (kind === 'upgrade') return Object.hasOwn(UPGRADES, type) ? { kind, key: type, ...UPGRADES[type] } : null;
  if (kind === 'train') return type === 'works' && Object.hasOwn(WARBAND, key) ? { kind, key, ...WARBAND[key] } : null;
  if (kind === 'research') return Object.hasOwn(RESEARCH, key) && RESEARCH[key].at === type ? { kind, key, ...RESEARCH[key] } : null;
  return null;
}
/** The names of the structures a job still lacks (`req` all of them, `any` one), or null. tech: the team's Set. */
export function missingStructures(def, tech, team) {
  const out = (def.req ?? []).filter((r) => !tech.has(r)).map((r) => structureName(r, team));
  if (def.any && !def.any.some((r) => tech.has(r))) out.push(def.any.map((r) => structureName(r, team)).join(PRODUCTION_TEXT.or));
  return out.length ? out.join(', ') : null;
}
/** The job ids a structure type offers, in menu order. */
export function jobsAt(type) {
  const out = [];
  if (type === 'works') for (const k of Object.keys(WARBAND)) out.push(`train.${k}`);
  for (const k of RESEARCH_IDS) if (RESEARCH[k].at === type) out.push(`tech.${k}`);
  if (Object.hasOwn(UPGRADES, type)) out.push('mk2');
  return out;
}
export const jobName = (id, type, team) => jobDef(id, type)?.names[team === 0 ? 0 : 1] ?? id;

export const PRODUCTION_TEXT = {
  over: 'The match is over',
  unknown: 'That structure cannot do that',
  building: 'Finish building it first',
  full: 'The queue is full',
  known: 'Already researched or under way',
  exclusive: 'Your team already follows another doctrine',
  marked: 'Already upgraded',
  poor: (n) => `Not enough flux: it costs ${n}`,
  needs: (what) => `Requires ${what}`,
  or: ' or ',
  enemyTier: (name) => `The enemy has raised a ${name}`,
  supply: (n) => `Not enough supply (${n} needed): build relays, hold fields or research Forward Command`,
  done: (name) => `${name} complete.`,
};
