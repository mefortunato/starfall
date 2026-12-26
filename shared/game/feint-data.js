// Feints and Echoes (DESIGN §17.27): a cheap assault that is only noise and holograms. Logic: systems/feint.js.

export const FEINT = {
  cost: 70, cooldown: 110,
  rise: 6,                // s from the call to the war horns: what a wiretap hears first (systems/wiretap.js)
  // Recording: every living soldier's last `keep` s of movement; a run that comes within `contact` m of an enemy building is kept, with `tail` s more.
  rec: { every: 0.5, keep: 36, tail: 8, contact: 55, minLen: 60, library: 10, minTracks: 3 }, // minLen: m a run must cover to be worth keeping
  echoes: 6,
  spread: 1.6,            // s between two Echoes setting out
  hp: 30, defense: 0,     // one good hit bursts one
  // The tell: an Echo never fires, guards or turns to look, and turrets do not shoot at it. An enemy soldier who stands this close with a clear view
  // for this long knows, and so does their team.
  expose: { range: 15, seconds: 1.2 },
  exposedFor: 2.5,        // s the exposed Echoes stay before they fade
};
export const FEINT_TEXT = {
  over: 'The match is over',
  running: 'Your Echoes are already out',
  wait: (s) => `Another feint in ${s} s`,
  poor: (n) => `A feint costs ${n} flux`,
  tracks: (n, need) => `Echoes replay real attacks: ${n} of ${need} runs recorded so far`,
  sent: 'Feint: the Echoes replay your last attack',
  seen: 'Your feint has been seen through',
  exposed: 'It is a feint! Those are Echoes, not soldiers',
};

/** The AI commander (commander-war.js) and what its bots make of war horns. */
export const FEINT_AI = {
  reserve: 90,            // flux it keeps on top of the price
  after: 300,             // s into the match before it bluffs
  divert: 5,              // s after its own assault goes in: the second set of horns
  heed: { seconds: 32, men: 2, share: 0.34, ahead: 40 },  // horns: this many (or this share of its soldiers) wait this far in front of the stronghold
};
