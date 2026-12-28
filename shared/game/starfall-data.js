// Starfalls (DESIGN §17.21): meteor showers that drop rich, short-lived ore. Always a mirrored pair, seeded from the map, announced to
// both teams ahead of time, so the question is who is there with Haulers and an escort when they land. The first ones land on each
// team's own side; later ones land near the middle where either team can take both.
// Logic: systems/starfall.js (match.starfall). The rocks behave like ore seams (kind 'star') for Haulers and soldiers.

export const STARFALL = {
  first: 140,            // s into the match the first shower lands
  every: 190,            // s between landings
  warn: 25,              // s of warning
  life: 160,             // s a rock lasts, mined or not
  homeRounds: 2,         // the first n showers land on each team's own side
  stock: { home: 320, middle: 480 },
  chunk: 80,             // ore per gather: a Hauler fills up in one
  home: { from: 0.18, to: 0.45 },   // how far along a lane from the team's gate (open map: share of the way to the middle)
  middle: { from: 0.62, to: 0.88 },
  steerEvery: 0.25,      // s between two messages about a star that a lodestone drags
  clear: 24,             // m kept from structures and seams
  tries: 40,
  auto: { minStock: 40, maxDist: 330, safe: 38, workers: 2, bonus: 90 }, // idle Haulers: how many go for one rock and how much they prefer it (m)
  salt: 0x57a2fa,
};
export const STARFALL_TEXT = {
  name: 'Starfall ore',
  warn: (s, middle) => `Starfall in ${s} s ${middle ? 'near the middle of the map' : 'on both sides'}: rich ore, first come first served`,
  land: 'Starfall has landed: send Haulers and cover them',
  gone: 'The last of the starfall has burnt out',
};
