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

  // Bots: until the aim bots of A.3 exist, a bot in aim mode fires straight at its engaged target (no skill model).
  // Sim-only knob: `settings.aimBots` (0..1) puts that share of bots in aim mode when the match allows a choice.
  botRollStep: 0.6180339887, // a bot's mode is a fixed roll on its id: (id x step) mod 1 < share
};
