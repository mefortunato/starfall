// Numbers, keys and texts of the commander's war room on screen (DESIGN §17.21): systems/production.js, warband.js, starfall.js, assault.js
// and advisor.js. The rules live in shared/game (production-data.js, warband-data.js, starfall-data.js, assault-data.js).

export const POWER_KEYS = {
  strike: { code: 'KeyQ', label: 'Q' }, surge: { code: 'KeyX', label: 'X' }, scan: { code: 'KeyY', label: 'Y' }, blackout: { code: 'KeyU', label: 'U' }, supply: { code: 'Period', label: '.' },
};
export const POWER_COLORS = { strike: '#ff6a4a', surge: '#7dffb0', scan: '#7fd8ff', blackout: '#b48cff', supply: '#ffc04a' };
export const WAR_KEYS = { all: 'KeyN', hold: 'KeyH', escort: 'KeyF', assault: 'KeyM', feint: 'KeyJ', lie: 'KeyK' };
export const GROUPS = 4;       // Alt+1..4 stores, Shift+1..4 recalls
export const DRAG_PX = 8;      // px the mouse moves with the button down before it is a selection box

export const BAND_VIEW = {
  interpDelay: 110, staleAfter: 700, dropAfter: 5000,   // ms: like the Haulers
  farRange: 240, farRangeCommander: 460,
  pickPx: 38,
  commanderScale: 1.5,                                   // units are drawn this much larger from above, so they read at a distance
  hurtFlash: 0.18, deathTime: 0.5, barWidth: 1.8,
  minimap: { own: 4, enemy: 3.4 },
  shellArc: 26,                                          // m a crawler's shell rises
  markColors: { attack: '#ff6a4a', escort: '#9fffb0', advance: '#ffcf5a', move: '#ffffff', hold: '#6ab8ff', rally: '#ffcf5a' },
};
export const STAR_VIEW = { warn: '#ffd36a', rock: '#ffb84a', core: '#fff1c2', beamHeight: 170, beamRadius: 1.6, fallHeight: 260, fallFor: 1.2, gatherRing: 4, glide: 8 };
export const ASSAULT_VIEW = { gather: '#ffcf5a', push: '#ff6a4a', dark: '#b48cff', scan: '#7fd8ff' };

export const WAR_UI = {
  production: 'Production', queue: 'Queue', empty: 'Nothing queued', cancel: 'Click to cancel (full refund)',
  supply: (u, c) => `Supply ${u}/${c}`,
  supplyTip: 'Room for Warband units. More from Machine Works, relays, Forward Bases, Control Fields and Forward Command.',
  rally: 'Right-click the ground: rally point for new units',
  done: 'Researched', busy: 'Under way', mark: 'Mark II',
  band: 'Warband', bandHint: 'Right-click: attack, escort or advance · Shift: move without fighting · H hold · F escort · Alt+1-4 store, Shift+1-4 recall',
  noUnit: 'Select units first', noWard: 'Point at one of your soldiers, Haulers, units or structures',
  assault: 'Assault', assaultCall: 'Call assault', assaultGo: 'Send it in',
  assaultTip: (cost) => `Gather the team at your forward outpost, then go in together: everyone there hits structures harder for a while, more with every soldier and unit present. Costs ${cost} flux.\nKey: M (again to send it in early)`,
  gathering: (s, n, pct) => `Assault gathering · ${s} s · ${n} here · +${pct}%`,
  pushing: (s, pct) => `Assault under way · ${s} s · +${pct}% to structures`,
  callOff: 'Call off',
  starWarn: (s) => `Starfall in ${s} s`,
  darkOwn: 'Blackout! Your turrets there are down', darkFoe: 'Blackout: their turrets are down, go!',
};

/** The advisor (advisor.js, war-room.js advise): when the game counts as which phase, and how it speaks. */
export const ADVISOR = {
  show: 3,                 // suggestions at once
  haulers: 4,              // it asks for this many
  extractors: 3,           // and this many extractors before the tech phase
  fluxIdle: 450,           // flux lying around
  relayAt: 300,            // s: from here it asks for a forward relay
  minHomeDist: 95,         // m, as in assault-data.js MUSTER
  phases: {
    economy: { name: 'Economy', goal: 'Claim wells, hire Haulers, win the starfalls' },
    tech: { name: 'Technology', goal: 'Open the tech tree and pick a doctrine' },
    war: { name: 'War', goal: 'Hold outposts, launch assaults, break the stronghold' },
  },
};
