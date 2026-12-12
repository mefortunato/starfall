// Stamina and sprint (N.7, system shared/game/systems/stamina.js, pure step in shared/game/stamina.js). Two gears: the jog
// (JOG_SPEED in constants.js, free) and the sprint (SPRINT_SPEED, hold the sprint key) which drains this meter. Every number
// lives here, none in the logic. Only soldiers use it: pets, aliens and structures are not affected.

export const STAMINA = {
  max: 100,
  drain: 20,             // points/s while actually sprinting (sprint held and moving): 5 s of sprint from full
  regen: 12,             // points/s after the delay while moving (jogging)
  regenStanding: 20,     // points/s after the delay while standing still (faster)
  regenDelay: 1,         // s after the last sprint before the meter refills
  startMin: 0.15,        // fraction of max needed to START a sprint (no stuttering at the empty end); a running sprint lasts until 0
  movingSpeed: 1,        // m/s: horizontal speed above which a soldier counts as moving (drains while sprinting, regens slower)
  exhaustedBelow: 0.15,  // HUD: the bar dims and pulses below this fraction (the sprint cannot start there)
};

// Modifiers by profession id and race id, multiplied together. Keys: drain (x on the drain), regen (x on the moving refill),
// standRegen (x on the standing refill), delay (x on the regen delay), max (x on the meter size).
export const STAMINA_MODS = {
  prof: {
    aegis: { drain: 0.8 },                       // trained to hold the line in plate: the sprint costs less
    deadeye: { standRegen: 1.5 },                // settles fast: recovers quicker when standing still
    herald: { regen: 1.15 },
    ravager: { delay: 0.8 },
  },
  race: {
    kestrel: { drain: 0.85 },                    // the "quick sprint"
    graven: { max: 1.1, regen: 0.9 },
  },
};

// The server's check of a person's reported movement (the sprint speed limit). A soldier may move at most `tolerance` x the
// gear's speed (jog, or sprint while the server has honoured the sprint) on average; short bursts up to `slack` m are free
// (timing jitter, the client slowing down after a sprint ended, lag spikes). Past that the report is rejected (a `correct`).
export const CLAMP = {
  tolerance: 1.12,
  slack: 5,
  staleReport: 0.6,      // s: a person's last report older than this counts as standing still, sprint released
};

// Bots obey the same meter (the match's canSprint hook): they may start a sprint with at least `startAt` of the meter
// (more than a person needs: they save it for closing a gap or running home) and drop to a jog once under `stopAt`.
export const BOT_STAMINA = {
  startAt: 0.55,
  stopAt: 0.12,
};
