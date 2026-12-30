// Tunables of the bots' profession role AI (work package N.1d; logic: shared/game/bot-roles.js, hooked into bots.js).
// Every bot plays its profession's role (professions-data.js `role`): tanks lead and draw fire, healers keep the group
// up from behind, supports buff before fights and debuff the focus target, damage dealers burst at the right moment,
// pet professions keep their pet out and in the right mode. Any bot also makes short trips home to the stronghold
// services (N.4) to heal and re-equip. Distances in m, times in s, hp as a share of max hp.
// Names and numbers are original.

/**
 * Per role (and per profession where two share a role). Each action block names the trigger numbers its decision
 * function reads (bot-roles.js decide*). Movement numbers: keepMax / keepMin clamp the distance kept from an enemy
 * soldier or alien, strafe multiplies the sideways share while fighting (0 = stand still).
 */
export const ROLE_AI = {
  settle: 0.4,            // s a bot stands still before a cast that moving would break (Mend, Resurrection, Pinpoint, summons)
  tank: {
    provoke: { range: 22, min: 2, minHp: 0.5, guardRange: 25 }, // 2+ foes near with an ally within guardRange to shield, or a foe on an ally healer that close
    stance: { focus: 2, lowHp: 0.5 },                           // foes attacking the tank, or one and hp below lowHp
    secondWind: { below: 0.45 },                                // with a foe in sight
    keepMax: 12,          // fights up close (the Aegis close-range bonus), unless hurt below keepHp
    keepHp: 0.35,
    protectRange: 25,     // an attacked squishier ally this close: stand between it and its attacker ...
    protectShare: 0.45,   // ... at this share of the way from the ally to the attacker
    protectBand: 4,       // m off that spot before the tank walks to it
    leadAllies: 30,       // going for an enemy structure with an ally this close ...
    leadRange: 120,       // ... and the structure this near: sprint ahead (leads the push)
    leadDist: 12,         // m from the goal under which it stops sprinting
  },
  healer: {
    // Resurrection: cast on a fallen ally within range with no foe within safe and its respawn >= minWait s away (the cast
    // is 5 s); walk to one within seek that can still be reached in time.
    resurrect: { range: 17, safe: 8, minWait: 5.1, seek: 32 },
    mend: { range: 28, below: 0.6, tankBonus: 0.12, again: 0.78 }, // lowest-hp ally (tanks count as this much lower)
    renewal: { range: 28, below: 0.95, fightBelow: 1, idleBelow: 0 }, // HoT on an ally in a fight before the burst (or out of one below idleBelow; 0 = never)
    keepMin: 26,          // stays at least this far from an enemy (behind the group)
    trail: 7,             // out of a fight: stays this far behind the group (towards home) ...
    joinRange: 200,       // nobody to look after near it: it goes to the nearest teammate in a fight this close
    groupRange: 40,       // ... the allies this close
    aloneRange: 35,       // no ally this close with a foe on it: retreat
  },
  support: {
    chant: { radius: 18, allies: 2, preFight: 60 },  // allies within radius (itself included) and an enemy within preFight
    expose: { range: 42, focus: 2 },                  // the enemy soldier this many allies attack (or its own soldier foe)
    fleet: { radius: 14, hp: 0.4, hurtAllies: 2 },     // disengage: itself under hp, or this many allies under hp near
    keepMin: 18,
  },
  damage: {
    ravager: {
      frenzy: { range: 25, foeHp: 0.35 },          // open a fight with a foe this close above this hp
      rend: { range: 33, lowHp: 0.35, early: 0.7 }, // finish under lowHp; with Frenzy up on anything under `early`
    },
    deadeye: {
      steady: { range: 80 },
      pinpoint: { range: 95, safe: 18 },            // a cast: no foe on it this close, standing still
      keepMin: 34,          // beyond the Deadeye far bonus (30 m)
      strafe: 0,            // stands still to aim while in range (ranged weapons will not fire on the move)
      backOff: 12,          // m: closer than this it still backs off
    },
  },
  pet: {
    resummonSafe: 20,     // m: no summon (a cast) with a foe this close or anything attacking it
    guardHold: 25,        // m from the hold point it defends: the pet guards there
    beastKeep: 14,        // a Beastcaller fights this close (next to its melee beast)
  },
};

/**
 * Trips home to the stronghold services (DESIGN §17.4): below `hp` (or with better gear in the pack after looting) and
 * no enemy within `safe`, a bot not in a hunting party or a raid defence walks home, re-equips once there
 * (match.services.requestSwap with the best affordable loadout its tech allows, plus its pack gear) and stays in the
 * auto-heal zone until `leaveHp` (or `stay` s at most), then returns to the front.
 */
export const BOT_SERVICES = {
  hp: 0.35,
  gear: true,             // also go home to equip looted gear
  safe: 45,               // m: no enemy soldier or alien this close (the auto-heal's own enemy radius)
  maxDist: 260,           // m from the stronghold: farther than this it is not worth the walk
  minHp: 0.12,            // so hurt that it would not make it: keep fighting (the retreat logic takes over)
  cooldown: 45,           // s between trips
  giveUp: 50,             // s: abandon a trip that has not arrived by then
  stay: 15,               // s at most in the heal zone
  leaveHp: 0.8,
  holdOffset: 4,          // m beyond the stronghold's edge, on the side of the front, where it waits
  arrive: 9,              // m from that spot (inside the heal zone) counts as arrived
  refitWait: 5,           // s it waits to get close enough to re-equip before leaving healed
  grenadeMargin: 40,      // credits kept after buying grenades
};

/**
 * Recall (bot-roles.js recalled): with a defend order while the base is hit, a bot farther than `range` from its
 * stronghold stops attacking enemy structures and goes home, unless its stronghold's hp share is above the enemy's
 * by more than `margin` (then winning the base race is the better bet).
 */
export const BOT_RECALL = {
  range: 120,
  margin: 0.1,
  // Recall Beacon (N.9, bot-roles.js thinkRecall): a luxury a bot buys at spawn only with `reserve` credits to spare after its loadout.
  buy: { reserve: 20 },  // B.3: 600 → 450, P3.2: → 400, units: → 60, X.7: → 20 (better units cost credits; bots answering field windows walk farther and fight more; the N.9 sim check needs a few recalls)
  // It uses the beacon instead of the long walk home: farther than `far` m from the stronghold and out of combat, when called
  // home to defend (see recalled above), or hurt below `hp` of its health with no enemy within `safe` m. A bot that may use it
  // in combat (the exception pair) also does when below `panicHp` with threats around. `retry` s between attempts.
  use: { far: 55, hp: 0.95, safe: 25, panicHp: 0.3, retry: 3 },
};

/**
 * Team composition for bot professions (picked at join by bot-roles.js pickRoleProfession, falling back to
 * pickBotProfession by style). A team keeps one healer per `healerEvery` bots and one tank per `tankEvery`; with the pets system loaded up to `pets`
 * bots per team take a pet profession (from the `petAfter`-th bot on), by style.
 */
export const BOT_COMPOSITION = {
  healerEvery: 4,
  tankEvery: 5,
  pets: 1,
  petAfter: 2,
  gunEvery: 4,             // one Deadeye per this many bots of a team; the others of its styles take one of `noGun`
  noGun: ['ravager', 'herald', 'aegis'],
  petStyles: { rifleman: 'beastcaller', breacher: 'beastcaller', marksman: 'dronewright', sapper: 'dronewright' },
};

/**
 * Race by profession (N.8c, DESIGN §17.8; bot-roles.js pickBotRace): a bot picks its profession first, then a race that
 * suits it. With one seeded roll in [0, 1): below `core` a natural-fit race (synergies-data.js tier 'core'), then up to
 * `core + niche` a specialist race, then up to `core + niche + terran` Terran, the rest any race (mismatches included,
 * so they still turn up now and then). A profession without a core race gives that share to its specialists. The lists
 * name the races; tests/bot-roles.test.js checks them against the synergy table (core = the core pairs, niche = niche
 * pairs that are not flagged `mismatch`).
 */
export const BOT_RACE = {
  core: 0.6,
  niche: 0.25,
  terran: 0.1,
  byProf: {
    aegis: { core: ['graven'], niche: ['lumen'] },
    lifewright: { core: ['lumen'], niche: ['kestrel', 'graven'] },
    herald: { core: [], niche: ['lumen', 'kestrel', 'graven'] },
    ravager: { core: ['kestrel'], niche: ['graven', 'lumen'] },
    deadeye: { core: ['kestrel'], niche: ['lumen', 'graven'] },
    beastcaller: { core: ['lumen'], niche: ['graven', 'kestrel'] },
    dronewright: { core: ['lumen'], niche: ['kestrel', 'graven'] },
  },
};

/**
 * Gathering (N.6a, DESIGN §17.7; bot-gather.js): when the team is poor, a few bots walk to a seam on their side of the map,
 * gather until full (or the seam is spent), carry the ore to the stronghold (it pays the team's flux on arrival) and go back to
 * their orders. Who volunteers is a deterministic roll on the bot id against `roleWeight` + `styleWeight` (supports and
 * medics first, front-line fighters rarely). At most `maxPerTeam` gather at once; a threat ends the job (a loaded bot heads home).
 */
export const BOT_GATHER = {
  minTime: 40,            // s of match time before any bot volunteers
  poorFlux: 330,          // team flux below this: bots gather
  maxPerTeam: 2,          // bots on a gather job at once
  roleWeight: { support: 0.45, healer: 0.3, pet: 0.35, damage: 0.1, tank: 0.05 },
  styleWeight: { medic: 0.25, sapper: 0.2, marksman: 0.1, rifleman: 0.08, breacher: 0.04 },
  kinds: ['safe', 'flank'],  // seam kinds a bot uses (the guarded rich seams stay a human choice for now)
  minHp: 0.55,            // hp share to start a job
  safe: 38,               // m: no enemy within this of the seam to go there
  maxDist: 230,           // m: the seam may not be farther from the stronghold than this
  cooldown: 35,           // s between a bot's jobs
  checkEvery: 3,          // s between a bot's start checks
  giveUp: 75,             // s: a job that has not finished by then ends
  minLoad: 40,            // ore: a spent seam sends the bot home only with at least this much; else it quits
  homeOffset: 5,          // m beyond the stronghold's edge it walks to (inside the delivery range)
  richness: 0.04,         // seam choice: distance minus stock x this
  // N6d: every team has at least this many volunteers (its bots with the highest weight over their roll), so one team's line-up
  // cannot leave it with no gatherers at all (the seed 3 / 7 / 11 imbalance of N6a-c).
  minVolunteers: 2,
  // N6d: the rich camp seams, in a group. A gatherer may pick a camp seam (once the camp beside it is cleared) only when it can take `minEscorts` escorts along (idle team
  // bots within `recruitDist` m of it whose fixed roll on their id is under their escort weight: role + style). Escorts walk to the
  // seam, stand guard `guard` m off it and fight what comes; they leave when the gatherer's job ends.
  camp: {
    escorts: 2, minEscorts: 1, recruitDist: 90, guard: 7, maxDist: 280, richness: 0.06,
    campNear: 45,         // m: a camp seam is used only while no living camp stands within this (cleared camps regrow later)
    roleWeight: { tank: 0.5, damage: 0.45, support: 0.2, healer: 0.25, pet: 0.3 },
    styleWeight: { breacher: 0.25, rifleman: 0.2, marksman: 0.1, sapper: 0.05, medic: 0.1 },
  },
};

/**
 * Bots and Control Fields (P3.2, DESIGN §8.2; logic: shared/game/bot-fields.js, hooked into Bot.goal). Shortly before and
 * during a capture window a share of a team's idle bots walks to the field and holds its zone, each on its own spot so they
 * spread out instead of clumping. Which bots answer is a seeded roll per (bot, window) times the role's weight. The AI
 * commander's planning around windows is P3.6.
 */
export const FIELD_AI = {
  joinBefore: 90,         // s: bots start walking this long before an announced window opens
  maxDist: 700,           // m: only bots this near a field answer its window (the whole map: M.4 wants both teams at the centre field)
  share: { attack: 0.4, defend: 0.25 }, // of the team's bots, for a window of a field the enemy holds (or nobody) / the team's own
  roleWeight: { tank: 1.25, damage: 1, support: 0.9, healer: 0.9, pet: 0.8 }, // times the share (tanks hold the zone, pets lag)
  minSend: 2,             // a team sends at least this many if it has them
  slotRadius: [2.5, 11],  // m from the tower: a bot's holding spot (by its id, spread over the zone)
  hpMin: 0.5,             // below this hp share a bot does not walk to a zone (it heals first)
  stayBack: 4,            // m kept inside the zone edge: a bot holds this far inside the ring, not on the line
};
