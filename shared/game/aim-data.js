// Aim mode (DESIGN §17.17, work package A.1): first-person shooting beside tab-target combat. Every number the rules in
// systems/aim.js use is here, so balance passes (the +10% is tuned from playtests) never touch logic.

export const AIM = {
  // The per-match option `settings.combat` (lobby, solo): 'choice' = each player picks and may switch, 'tab' = tab-target only,
  // 'aim' = aim mode only.
  settings: ['choice', 'tab', 'aim'],
  defaultSetting: 'choice',

  damageBonus: 1.10,      // x damage of every aim-mode attack (on top of the usual multipliers and mitigation)
  switchDelay: 2.5,       // s to change mode: no shots and no actions meanwhile; cannot start during a cast

  // Shot validation (`shot { o, d, ts }`).
  originSlack: 1.5,       // m: the claimed origin must be this close to the soldier's eye (and have a clear line to it)
  dirSlack: 0.05,         // | |d| - 1 | allowed (the direction must be a unit vector)
  rateSlack: 0.04,        // s: a shot may arrive this early against the weapon's attack interval (network jitter, tick granularity)
  rangeMult: 1.0,         // x the weapon's tab-mode range (WEAPON_COMBAT[w].range): a hitscan ray or melee swing in aim mode reaches no further (soldiers, creatures, nests, structures)
  rangeSlack: 0.5,        // m added to the weapon's range for the ray (ranges are to the target's edge)

  // Lag compensation: positions of soldiers and creatures are kept on the server only.
  historySeconds: 1,      // s of position history per soldier and creature (one sample per tick)
  maxRewind: 0.25,        // s: a shot's `ts` is clamped to at most this far in the past (and never to the future)
  teleportGap: 20,        // m: two history samples further apart than this are not interpolated (a respawn or a blink)

  // Weapons.
  scatterWeapons: ['scatter'],
  scatterPellets: 8,      // rays per scatter shot; the weapon's damage roll is split between them
  scatterCone: 0.07,      // rad: half-angle of the pellet cone (about 4 degrees)
  meleeCone: 0.6,         // rad: half-angle of a melee swing's cone in front (the straight ray is tried first)
  meleeSlack: 0.5,        // m added to a melee weapon's range for the ray

  // Review (A.4): accuracy and head-hit rates per player are kept; a player past these is flagged for a look, nothing more.
  flag: { minShots: 40, accuracy: 0.92, headRate: 0.6 },

  // Bots (A.3, A.3b): when the match allows a choice, each team puts round(AIM_BOT.share x its bots) in aim mode (sim knob
  // `settings.aimBots`, 0..1, overrides the share), spread over the professions round-robin in a seeded order, decided once at
  // the first spawn; the skill model is AIM_BOT below, the logic bot-aim.js.
  botFlip: false,         // sim --aim-flip sets it: the groups swap (aim <-> tab within each team) to read balance without the group's make-up
};

// Bots in aim mode (A.3, logic: bot-aim.js). A bot aims like a person: it reacts to a new target after a delay, its aim point
// trails a moving target (tracking lag, partly led by skilled bots), and every shot carries a seeded angular error that grows
// with range, the target's speed and its own speed. All of it is scaled by the bot's skill (0..1; the match skill ± a little).
// "a + (1 - skill) × b" pairs are written [a, b]; "a + skill × b" pairs say so.
export const AIM_BOT = {
  share: 0.4,              // share of bots that fight in aim mode when the match allows a choice (per team, spread over professions; settings.aimBots overrides)
  reaction: [0.4, 0.6],    // s from a new target to the first shot: a + (1 - skill) × b
  flick: [0.04, 0.1],      // rad: how far off the first aim at a new target lands (sd): a + (1 - skill) × b; tracking pulls it in
  lag: [0.1, 0.25],        // s: time constant of the aim point following the target: a + (1 - skill) × b
  velSmooth: 0.15,         // s: time constant of the bot's estimate of the target's velocity (what it leads)
  lead: [0.2, 0.6],        // share of the target's motion the bot leads: a + skill × b (the rest shows as tracking error)
  spread: {                // rad (sd of the shot's angular error), summed, then × skillMul
    base: 0.03,
    perRange: 0.012,       // per 100 m to the target
    perSpeed: 0.005,       // per m/s of the target's speed
    perSelf: 0.01,         // per m/s of the bot's own speed
  },
  skillMul: [0.55, 1.0],   // spread × (a + (1 - skill) × b)
  marksman: 0.42,          // spread x this for a Deadeye with the profession extras on: the one soldier with a gun knows it
  head: [0.08, 0.3],       // share of shots aimed at the head: a + skill × b
  headAt: 0.9,             // head aim height, share of the body (trace() counts a hit above 0.8 as a head hit)
  splashAt: 0.15,          // rockets are aimed this low on the body: a near miss still splashes at the feet
  scatterReach: 0.6,       // the scattergun fires only within this share of its range (pellets spread)
  meleeReach: [0.9, 1.6],  // a melee swing starts within the weapon's range × (a + random × (1 - skill) × b) + AIM.meleeSlack: early swings whiff
  noGoMargin: 1.0,         // m: holds fire when the shot's line passes this close to a reflecting camp boss (or a mob walking home)
  tossWait: 1.5,           // s a grenade throw act() asked for may wait for the weapon timer before it is dropped
  backoff: 0.3,            // s without trying again after the server refused a shot (never spam)
};
