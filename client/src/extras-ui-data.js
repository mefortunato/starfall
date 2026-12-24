// Looks and texts of the profession extras (systems/extras.js, DESIGN §17.20). Rules: shared/game/extras-data.js.

export const EXTRAS_UI = {
  keys: [{ code: 'KeyQ', label: 'Q' }, { code: 'KeyR', label: 'R' }],            // Duel Yard; in a battle the moves sit on the action bar
  pick: [{ code: 'KeyK', label: 'K' }, { code: 'KeyL', label: 'L' }],            // Duel Yard: my extra, the rival's (with Shift: the rank)
  gunKeys: [['Q', 'Gun / blade'], ['R', 'Reload']],                               // Duel Yard, as a Deadeye
  ranks: ['I', 'II', 'III'],
  colors: { aegis: '#ffb45e', lifewright: '#8df06a', ravager: '#ff5d6c', herald: '#ffe07a', deadeye: '#7fd4ff', beastcaller: '#e69a52', dronewright: '#5fe6d0' },
  chain: { every: 0.03, link: 0.36, width: 0.028, lasts: 0.45, sag: 0.35 },       // s between redraws, m per link
  fault: { rows: 7, puffs: 26, sparks: 26, rise: [2, 7] },
  cloud: { every: 0.10, puffs: 3, rise: 0.5, size: [0.7, 1.9], life: 1.3, alpha: 0.42, dark: '#3d6b35' },
  drip: { every: 0.28 },                                                         // s between motes on a poisoned soldier
  coat: 0.75,                                                                    // strength of the light on a coated blade
  vault: { every: 0.016, width: 0.5, lasts: 0.3 },                               // the streak behind a leap
  banner: { pole: 0.045, cloth: [0.95, 1.25], wave: 5, ring: 0.5, motes: 0.16 },
  hold: { rings: 3, every: 0.12 },
  thrall: { every: 0.4 },
  text: {
    none: 'No extra', charge: 'Charge', doses: (n) => `Poison ×${n}`, slowed: 'Slowed',
    slammed: 'Knocked off balance!', hooked: 'Chained!', caught: 'Got them! Strike now', blocked: 'The hook was guarded', missed: 'The hook missed', stoppedHook: 'You guarded the hook',
    vaulted: 'Behind them!', leapt: 'Behind you!', noVault: 'Nobody to leap over', veiled: 'Veiled', unveiled: 'Seen', lost: 'They vanished',
    held: 'Held in place!', holds: 'Held! Strike now', noHold: 'The Hold found nobody', furled: 'Your Standard fell', compelled: 'It fights for you now',
    tripped: 'Your Tripwire caught someone', stepped: 'A Tripwire!', crouch: 'It is about to leap: guard!', fended: 'You threw it back', pinned: 'Pinned!', pins: 'Pinned! Strike now', cry: 'The cry keeps your guard down',
    noGun: 'No gun', rest: 'Dead Rest: the next shot is critical', rank: (name, n, r) => `${name} ${n} opened. ${r.name}: ${r.text}`,
    slamHit: 'Shockwave! Strike now',
  },
};
