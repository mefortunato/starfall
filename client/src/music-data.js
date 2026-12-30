// The soundtrack's rules, as data and pure helpers (no WebAudio, no DOM), so tests import them in Node. Played by
// systems/music.js. The files in client/public/music/ were generated for this game (docs/ASSETS.md) and made
// into loops by tools/music/make-loops.py.

export const MUSIC = {
  path: '/music/',
  // The base score follows the threat level (shared/game/escalation-data.js): the first tier whose `from` it has reached.
  tiers: [{ from: 1, track: 'base-calm' }, { from: 4, track: 'base-gathering' }, { from: 7, track: 'base-extinction' }],
  // Battle tracks by who you are fighting, the most important first: it wins when you are fighting several.
  battles: [
    { kind: 'team', track: 'battle-team', hold: 9 },   // hold: seconds the music stays after the last blow
    { kind: 'camp', track: 'battle-camp', hold: 8 },
    { kind: 'aliens', track: 'battle-aliens', hold: 7 },
  ],
  volume: { floor: 0.6, maxThreat: 8, level: 0.55 }, // the base score swells from floor to full as the threat climbs; level: all music against the effects
  fade: { battleIn: 0.6, battleOut: 4, tier: 6 },   // seconds
  near: 3,      // m: a creature's attack that lands this close to you is an attack on you
  cache: 2,     // decoded tracks kept in memory, the newest ones (a 3 minute track is about 70 MB)
};

/** The base track for a threat level. */
export const baseTrack = (level) => MUSIC.tiers.filter((t) => level >= t.from).at(-1)?.track ?? MUSIC.tiers[0].track;

/** How loud the base score is at a threat level, 0..1. */
export function swell(level) {
  const { floor, maxThreat } = MUSIC.volume;
  return floor + (1 - floor) * Math.min(1, Math.max(0, (level - 1) / (maxThreat - 1)));
}

/** Who an attack target or attacker id is: 'team' (soldiers, structures, pets), or 'camp' / 'aliens' by creature type. */
export function foeKind(id, isCampCreature) {
  if (typeof id !== 'string') return null;
  if (!/^a\d+$/.test(id)) return 'team';
  return isCampCreature(id) ? 'camp' : 'aliens';
}

/** What to play: the battle track of the most important fight still going on, else the base track. last: { kind: time of the last blow }. */
export function pickTrack(level, last, now) {
  const b = MUSIC.battles.find((x) => last[x.kind] !== undefined && now - last[x.kind] < x.hold);
  return b ? { track: b.track, battle: true, gain: 1 } : { track: baseTrack(level), battle: false, gain: swell(level) };
}
