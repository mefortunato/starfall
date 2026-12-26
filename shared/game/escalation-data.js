// Escalation numbers (P2.5): threat steps, raids and the Hive Surge. Balance lives here.

export const ESCALATION = {
  maxThreat: 8,
  // Seconds per threat step, by match.settings.pressure.
  stepSeconds: { low: 240, normal: 180, high: 120 },
  raidFrom: 5,             // threat level at which raids start
  raidStreakMax: 2,        // the leader is raided at most this many times in a row; then the other team takes one
  raidEvery: 120,          // seconds between raids
  raidMargin: 40,          // m inside the arena edge where a raid pack appears
  raidSpread: 10,          // m scatter of pack members
  exposedDist: 120,        // m from its base: a structure this far out counts as "exposed" and is the raid target
  surgeAt: 7,              // threat level of the Hive Surge
  surgeDamage: 2,          // structure damage multiplier when the surge starts
  surgeStepSeconds: 90,    // every this many seconds after the surge ...
  surgeStepAdd: 1.5,       // ... structures take this much more damage (additive)
  // Artillery and falling stars (damage sources, match.damageStructure) wear a stronghold down but never finish it: the surge does not
  // multiply them there, and they stop at `floor` of its health. Soldiers strike the last blow (DESIGN §7.4).
  siege: { sources: ['strike', 'star'], floor: 0.15 },
  // Raid pack by threat level: counts per alien type.
  raidPack: (threat) => {
    const t = Math.max(1, threat);
    const pack = [{ type: 'skitter', count: 4 + t }, { type: 'spitter', count: Math.max(0, t - 3) }];
    if (t >= 6) pack.push({ type: 'carapace', count: t - 5 });
    return pack.filter((p) => p.count > 0);
  },
};

export const THREAT_NAMES = ['', 'Quiet', 'Stirring', 'Restless', 'Hostile', 'Swarming', 'Rampant', 'Hive Surge', 'Extinction'];
