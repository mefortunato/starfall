// Professions (docs/DESIGN.md §17.1, system shared/game/systems/professions.js). On top of race, every soldier has
// one profession for the whole match: chosen at join (message field `profession`), locked afterwards (death and
// respawn keep it), unknown or missing = DEFAULT_PROFESSION. Bots get one by style (pickBotProfession).
// Professions are not tied to weapons: anyone can use anything. A profession gives passive `stats` (see
// shared/game/stats.js), an `attack` tweak (damage or accuracy depending on the distance to the target) and 2 to 4
// signature actions on the C.2 action bar. Pet professions are data only until work package N.1b.
// Every number lives here, none in the logic. Names and numbers are original.
//
// Contract (do not change after merging): PROFESSIONS (id -> { id, name, role, blurb, actions, pet?, stats, attack }),
// PROFESSION_IDS, DEFAULT_PROFESSION; roster entries carry `prof`; the join message carries `profession`.

export const ROLES = ['tank', 'healer', 'support', 'damage', 'pet'];

export const DEFAULT_PROFESSION = 'ravager';

/**
 * stats: playerStats additions (multipliers multiply; maxHp, def, crit add).
 * attack: close = { range, dmgMul, arMul } applies at or under `range` m to the target; far = { range, dmgMul, arMul }
 *         at or over `range` m (both optional). melee / ranged = { dmgMul?, arMul?, settleMul? } apply by the kind of weapon
 *         used (N.2a: melee weapons are WEAPONS[id].melee; ranged are the rest that settle, see melee-data.js); settleMul
 *         scales the ranged settle time (0.6 = a ranged specialist is ready 40% sooner after stopping).
 */
export const PROFESSIONS = {
  aegis: {
    id: 'aegis', name: 'Aegis', role: 'tank',
    blurb: 'Holds the line: draws enemy attention, takes less damage and hits hard up close.',
    actions: ['prof.aegis.provoke', 'prof.aegis.stance', 'prof.aegis.secondwind'],
    stats: { maxHp: 55, dmgTaken: 0.9, def: 2, speed: 0.97 },
    attack: { close: { range: 12, dmgMul: 1.25, arMul: 1.1 }, melee: { dmgMul: 1.15, arMul: 1.1 } },
  },
  lifewright: {
    id: 'lifewright', name: 'Lifewright', role: 'healer',
    blurb: 'Mends allies, keeps them healing over time and calls fallen allies back.',
    actions: ['prof.lifewright.mend', 'prof.lifewright.renewal', 'prof.lifewright.resurrect'],
    stats: { heal: 1.3, regen: 1.3, maxHp: 16 },
    attack: {},
  },
  herald: {
    id: 'herald', name: 'Herald', role: 'support',
    blurb: 'Strengthens allies with chants and speed, and exposes enemies to more damage.',
    actions: ['prof.herald.chant', 'prof.herald.expose', 'prof.herald.fleet'],
    stats: { speed: 1.04, heal: 1.1 },
    attack: {},
  },
  ravager: {
    id: 'ravager', name: 'Ravager', role: 'damage',
    blurb: 'Burst damage: a savage finishing strike and a frenzy. No passives: the default profession.',
    actions: ['prof.ravager.execute', 'prof.ravager.frenzy'],
    stats: {},   // the default profession: no passives, its burst comes from its actions (so unknown joins stay neutral)
    attack: {},
  },
  deadeye: {
    id: 'deadeye', name: 'Deadeye', role: 'damage',
    blurb: 'Sustained ranged specialist: steady aim and accurate shots from afar.',
    actions: ['prof.deadeye.steady', 'prof.deadeye.pinpoint'],
    stats: { ar: 1.1, crit: 0.04 },
    attack: { far: { range: 30, dmgMul: 1.08, arMul: 1.12 }, ranged: { dmgMul: 1.05, arMul: 1.1, settleMul: 0.6 } },
  },
  beastcaller: {
    id: 'beastcaller', name: 'Beastcaller', role: 'pet', pet: true,
    blurb: 'Summoner: calls a creature companion: a tough melee fighter that follows, guards or attacks your target.',
    actions: ['prof.beastcaller.summon', 'prof.beastcaller.command'],
    stats: { maxHp: 16, regen: 1.1 },
    attack: {},
  },
  dronewright: {
    id: 'dronewright', name: 'Dronewright', role: 'pet', pet: true,
    blurb: 'Summoner: deploys a fragile hovering drone that shoots from range and mends you.',
    actions: ['prof.dronewright.deploy', 'prof.dronewright.command'],
    stats: { ar: 1.03, heal: 1.1 },
    attack: {},
  },
};

export const PROFESSION_IDS = Object.keys(PROFESSIONS);

/** What a pet profession's actions return when the pets system is not loaded (N.1b: shared/game/systems/pets.js). */
export const PET_STUB_ERROR = 'Pets are not available yet.';

/**
 * Timed effects professions put on soldiers. stats: playerStats additions while it lasts. hot: heal over time
 * (hp every `every` s, x the healer's heal stat). Re-applying refreshes the duration.
 */
export const EFFECTS = {
  stance: { name: 'Iron Stance', duration: 10, stats: { dmgTaken: 0.65, speed: 0.85 } },
  renewal: { name: 'Renewal', duration: 12, hot: { every: 1.5, heal: 4 } },   // B.3: was 14 (out-healed any single attacker)
  chant: { name: 'Battle Chant', duration: 15, stats: { dmgPlayers: 1.12, ar: 1.08, crit: 0.03 } },
  fleet: { name: 'Fleetfoot', duration: 6, stats: { speed: 1.25 } },
  exposed: { name: 'Exposed', duration: 10, stats: { dmgTaken: 1.2, def: -3 } },
  steady: { name: 'Steady Aim', duration: 12, stats: { ar: 1.2, crit: 0.1 } },
  frenzy: { name: 'Frenzy', duration: 8, stats: { dmgPlayers: 1.2, fireRate: 1.25, speed: 1.1, dmgTaken: 1.1 } },
};

/** Numbers of the signature actions (the handlers read these; the records below hold cooldowns and casts). */
export const PROF_FX = {
  provoke: { radius: 25, duration: 6, every: 0.2 },   // aliens and enemy bots in reach attack the caster; re-aimed every 0.2 s
  secondWind: { frac: 0.3 },                          // share of max hp restored to the caster
  mend: { heal: [40, 55] },                           // direct heal (x the heal stat; race x profession synergies scale it: synergies-data.js)
  resurrect: { radius: 18, hpFrac: 0.5 },             // the nearest dead ally returns at the caster with this share of hp
  chant: { radius: 20 },                              // allies (the caster too) within reach
  fleet: { radius: 15 },
  execute: { dmgMul: 2.2, arMul: 1.2, lowHp: 0.35, lowMul: 1.5, fallbackDmg: [14, 20] }, // x1.5 more under 35% hp
  pinpoint: { dmgMul: 1.7, critAdd: 0.2, fallbackDmg: [14, 20] }, // never misses
};

const pf = (o) => ({ kind: 'perk', group: 'profession', gcd: true, cast: 0, castBreak: null, cost: {}, los: false, ...o });

/** Action records for match.actions.register (client: the action bar reads ACTION_LIST). */
export const ACTION_LIST = [
  // ---- Aegis (tank)
  pf({ id: 'prof.aegis.provoke', name: 'Provoke', icon: 'taunt', target: 'self', cooldown: 25,
    desc: 'For 6 s aliens and enemy bots within 25 m attack you, and enemy soldiers in reach deal 25% less to anyone else.' }),
  pf({ id: 'prof.aegis.stance', name: 'Iron Stance', icon: 'bulwark', target: 'self', cooldown: 40,
    desc: 'For 10 s take 35% less damage and move 15% slower.' }),
  pf({ id: 'prof.aegis.secondwind', name: 'Second Wind', icon: 'patch', target: 'self', cooldown: 60,
    desc: 'Restore 30% of your health at once.' }),
  // ---- Lifewright (healer)
  pf({ id: 'prof.lifewright.mend', name: 'Mending Touch', icon: 'surge', target: 'friendly', kinds: ['player'], targetOptional: true,
    range: 30, los: true, cooldown: 20, cast: 1.2, castBreak: 'move',
    desc: 'A 1.2 s cast: heal an ally (or yourself) for 40 to 55 hp.' }),
  pf({ id: 'prof.lifewright.renewal', name: 'Renewal', icon: 'stim', target: 'friendly', kinds: ['player'], targetOptional: true,
    range: 30, los: true, cooldown: 24,
    desc: 'Heal an ally over 12 s: 4 hp every 1.5 s.' }),
  pf({ id: 'prof.lifewright.resurrect', name: 'Resurrection', icon: 'revive', target: 'self', cooldown: 180, cast: 5, castBreak: 'both',
    desc: 'A 5 s cast: bring the nearest fallen ally within 18 m back at your position with half health.' }),
  // ---- Herald (support)
  pf({ id: 'prof.herald.chant', name: 'Battle Chant', icon: 'mark', target: 'self', cooldown: 45,
    desc: 'Allies within 20 m deal 12% more damage and have more attack rating and crit for 15 s.' }),
  pf({ id: 'prof.herald.expose', name: 'Expose Weakness', icon: 'suppress', target: 'enemy', kinds: ['player'], range: 45, los: true, cooldown: 20,
    desc: 'The target takes 20% more damage and has less defence for 10 s.' }),
  pf({ id: 'prof.herald.fleet', name: 'Fleetfoot', icon: 'adrenal', target: 'self', cooldown: 30,
    desc: 'Allies within 15 m move 25% faster for 6 s.' }),
  // ---- Ravager (burst damage)
  pf({ id: 'prof.ravager.execute', name: 'Rend', icon: 'overload', target: 'enemy', range: 35, los: true, cooldown: 12,
    desc: 'A savage strike: 2.2x damage, 1.5x more on a target under 35% hp.' }),
  pf({ id: 'prof.ravager.frenzy', name: 'Frenzy', icon: 'overdrive', target: 'self', cooldown: 35,
    desc: 'For 8 s deal 20% more damage and fire 25% faster, but take 10% more.' }),
  // ---- Deadeye (sustained ranged)
  pf({ id: 'prof.deadeye.steady', name: 'Steady Aim', icon: 'called', target: 'self', cooldown: 30,
    desc: 'For 12 s: +20% attack rating and +10% crit chance.' }),
  pf({ id: 'prof.deadeye.pinpoint', name: 'Pinpoint', icon: 'aimed', target: 'enemy', range: 100, los: true, cooldown: 14, cast: 1.2, castBreak: 'both',
    desc: 'A 1.2 s cast: a shot that cannot miss, with 70% more damage and a better crit chance.' }),
  // ---- pet professions (handlers: systems/pets.js; numbers: pets-data.js)
  pf({ id: 'prof.beastcaller.summon', name: 'Call Beast', icon: 'beast', target: 'self', cooldown: 30, cast: 1.5, castBreak: 'both',
    desc: 'A 1.5 s cast: call your Ridgeback to your side (a new call replaces the old one; 45 s wait after it was killed).' }),
  pf({ id: 'prof.beastcaller.command', name: 'Beast Command', icon: 'flare', target: 'any', targetOptional: true, cooldown: 2,
    desc: 'With an enemy targeted: your beast attacks it for 20 s. Otherwise: cycle assist, guard (holds your spot) and follow.' }),
  pf({ id: 'prof.dronewright.deploy', name: 'Deploy Drone', icon: 'drone', target: 'self', cooldown: 30, cast: 1.5, castBreak: 'both',
    desc: 'A 1.5 s cast: deploy your Wisp Drone (a new one replaces the old; 45 s wait after it was shot down).' }),
  pf({ id: 'prof.dronewright.command', name: 'Drone Command', icon: 'flare', target: 'any', targetOptional: true, cooldown: 2,
    desc: 'With an enemy targeted: your drone attacks it for 20 s. Otherwise: cycle assist, guard and follow.' }),
];
export const ACTION_BY_ID = Object.fromEntries(ACTION_LIST.map((a) => [a.id, a]));

/** Which professions bots pick, by bot style (bots.js styles); never a pet profession. */
export const BOT_PROFESSIONS = {
  rifleman: ['ravager', 'aegis', 'deadeye'],
  breacher: ['aegis', 'ravager'],
  marksman: ['deadeye', 'herald', 'ravager'],
  sapper: ['aegis', 'herald', 'deadeye'],
  medic: ['lifewright', 'herald'],
};

/** A 32-bit hash for seeded tie-breaks (no Math.random in shared code). */
function hash(n) {
  let h = (n * 2654435761) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * The profession a new bot takes: from the ones its style likes, the one its team has the fewest of (so each team
 * gets a spread), ties broken by a hash of the player id. `counts` = { professionId: n } of that team's soldiers.
 */
export function pickBotProfession(style, counts, id) {
  const pool = BOT_PROFESSIONS[style] ?? BOT_PROFESSIONS.rifleman;
  const least = Math.min(...pool.map((p) => counts[p] ?? 0));
  const tied = pool.filter((p) => (counts[p] ?? 0) === least);
  return tied[hash(id) % tied.length];
}

/** A valid profession id for a join message's `profession` (unknown or missing = the default). */
export const cleanProfession = (id) => (typeof id === 'string' && Object.hasOwn(PROFESSIONS, id) ? id : DEFAULT_PROFESSION);
