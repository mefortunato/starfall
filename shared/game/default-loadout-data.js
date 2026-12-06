// What a soldier carries when nobody picked (H.1, docs/ROADMAP.md follow-ups; DESIGN §17.1): the per-profession preferences
// the pure function in default-loadout.js reads. All numbers and lists are here so a balance pass does not touch logic.
// Original names only.

export const DEFAULT_LOADOUT = {
  // Professions designed around melee: their default primary is always a melee weapon (never the pistol); the pistol is
  // only the secondary there. The free Service Blade is the floor, so it is always possible.
  meleeProfessions: ['aegis'],
  // Melee primaries, best first: the first one the team has unlocked and the soldier can afford is taken.
  meleeOrder: ['breaker', 'arcblade', 'blade'],
  // Ranged primaries by profession, best first (`default` for the rest). When none is unlocked and affordable the soldier
  // starts with the free Pulse Pistol (primary null), the ranged floor.
  rangedOrder: { default: ['carbine', 'scatter'], deadeye: ['rail', 'carbine'] },
  // Professions of these roles also carry the Nano Mender when it is unlocked and affordable.
  menderRoles: ['healer'],
  // Frag grenades are added when the credits left after the other items still cover their price plus this reserve.
  grenades: true,
  grenadeReserve: 0,
};
