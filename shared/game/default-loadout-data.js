// What a soldier carries when nobody picked (H.1, docs/ROADMAP.md follow-ups; DESIGN §17.1): the per-profession preferences
// the pure function in default-loadout.js reads. All numbers and lists are here so a balance pass does not touch logic.
// Original names only.

export const DEFAULT_LOADOUT = {
  // Professions designed around melee: by default they take the best unit they can pay for (units-data.js) and no gun.
  meleeProfessions: ['aegis'],
  // Bots buy a better unit only with this many credits to spare (it pays for their recall and scout beacons).
  unitReserve: 100,
  // Ranged primaries by profession, best first (`default` for the rest). When none is unlocked and affordable the soldier
  // has the Pulse Pistol and its unit's melee weapon (primary null).
  rangedOrder: { default: ['carbine', 'scatter'], deadeye: ['rail', 'carbine'] },
  // Professions of these roles also carry the Nano Mender when it is unlocked and affordable.
  menderRoles: ['healer'],
  // Frag grenades are added when the credits left after the other items still cover their price plus this reserve.
  grenades: true,
  grenadeReserve: 0,
};
