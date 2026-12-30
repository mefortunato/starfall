// HUD layout data (Track U, DESIGN §17.15): which region every panel stands in, in what order, and how it gives way
// when the region runs out of room. This is the one place a new panel declares itself: never its own coordinates.
//
// Regions (client/src/hud-layout.css lays them out on a grid; panels inside stack by flow, so two cannot overlap):
//   top     banner strip across the top: clock and score, threat badge, perk bar
//   left    column under the strip, above the bottom row: target frame, then (bottom-aligned) log, chat
//   centre  column between the side columns: toasts and banners at the top, prompts and pop-up panels at the bottom
//   right   column under the strip, beside the bottom row: kill feed, team window, minimap at the corner
//   bottom  never shared: action bar (or the commander's build bar), vitals row, key hints
//
// Panel fields:
//   region, order   where it stands and its place in the stack (CSS `order`; 50 is the spacer: below it, panels stick
//                   to the bottom of a column). Break entries (BREAKS) end a row in the wrapping regions.
//   modes           per game mode overrides ({ commander: { region, order } })
//   priority        who keeps room: when the column is too short, the lowest priority gives way first
//   steps           how it gives way, in order: 'title' (only its title bar stays), 'hide' (gone). [] = never gives way
//   titleH          height of its title bar in px (a first guess; measured once it has been folded)
//   movable         the player may drag it out of its region (U.2; the window's title bar and limits: hud-windows-data.js)
//   sel             a selector for panels that already exist in index.html (moved at start); other panels call placePanel(el, id)
// Where the folded look of a panel is written: hud-layout.css, rules `[data-hl="title"]` / `[data-hl="hide"]`.

export const HL = {
  gap: 6,          // px between stacked panels in a column
  regionOrderSpacer: 50, // `order` of the flexible spacer inside left and right
  resizeDebounceMs: 0,
};

export const REGIONS = ['top', 'left', 'centre', 'right', 'bottom'];
/** The regions whose panels give way to each other by height (columns; the centre column folds toasts and banners first). */
export const COLUMN_REGIONS = ['left', 'centre', 'right'];

export const PANELS = {
  // ---- top strip
  topbar: { sel: '#topbar', region: 'top', order: 10, priority: 100, steps: [] },
  'threat-badge': { region: 'top', order: 30, priority: 60, steps: [] },
  'perk-xp': { region: 'top', order: 31, priority: 60, steps: [] },

  'assault-chip': { region: 'top', order: 32, priority: 60, steps: [] },   // an assault gathering or under way (systems/assault.js)

  'raid-chip': { region: 'top', order: 32, priority: 58, steps: [] },     // the Vey raid that is coming, a carried brood gland (systems/scent.js)
  'gambit-chip': { region: 'top', order: 33, priority: 60, steps: [] },   // a star that a lodestone drags, a Last Stand's shield (systems/lodestone.js, laststand.js)
  'stand-chip': { region: 'top', order: 34, priority: 60, steps: [] },

  'duel-panel': { region: 'top', order: 11, priority: 100, steps: [] },   // Duel Yard only: score and rival level (systems/duel.js)

  'practice-panel': { region: 'top', order: 11, priority: 100, steps: [] },   // Practice yard only: the dummy's health and the damage meter (systems/practice.js)

  'training-card': { region: 'top', order: 12, priority: 100, steps: [] },   // training only: the step at hand (systems/training.js)

  'spectate-badge': { region: 'top', order: 13, priority: 100, steps: [] },   // spectators only (systems/spectate.js): how far behind the match the picture is

  // ---- left column
  'spectate-team0': { region: 'left', order: 10, priority: 90, steps: ['title'], titleH: 24 },   // spectators: one team's soldiers
  'target-frame': { region: 'left', order: 10, priority: 100, steps: [] },
  'fields-list': { region: 'left', order: 20, priority: 20, steps: ['title', 'hide'], titleH: 22, movable: true, modes: { commander: { region: 'right', order: 15 } } },
  advisor: { region: 'left', order: 11, priority: 70, steps: ['title', 'hide'], titleH: 26 },      // the commander's phase and next steps (systems/advisor.js)
  production: { region: 'left', order: 12, priority: 80, steps: ['title'], titleH: 26 },           // jobs of the selected structure (systems/production.js)
  wiretap: { region: 'left', order: 24, priority: 45, steps: ['title', 'hide'], titleH: 26 },      // what the enemy commander says (systems/wiretap.js)
  modules: { region: 'left', order: 25, priority: 60, steps: ['title', 'hide'], titleH: 30 },
  'combat-log': { region: 'left', order: 60, priority: 35, steps: ['title', 'hide'], titleH: 30, movable: true },
  chat: { sel: '#chat', region: 'left', order: 70, priority: 50, steps: ['hide'], movable: true },

  // ---- right column
  killfeed: { sel: '#killfeed', region: 'right', order: 10, priority: 10, steps: ['hide'], movable: true },
  workers: { region: 'right', order: 20, priority: 30, steps: ['title'], titleH: 26 },
  warband: { region: 'right', order: 21, priority: 40, steps: ['title'], titleH: 26 },             // the commander's units (systems/warband.js)
  'team-window': { region: 'right', order: 30, priority: 25, steps: ['title', 'hide'], titleH: 24, movable: true },
  'spectate-team1': { region: 'right', order: 12, priority: 90, steps: ['title'], titleH: 24 },
  minimap: { sel: '#side', region: 'right', order: 90, priority: 100, steps: [] },

  // ---- centre column (start: toasts and banners; end, from order 60: prompts)
  toasts: { sel: '#toasts', region: 'centre', order: 10, priority: 30, steps: ['hide'] },
  'field-banners': { region: 'centre', order: 20, priority: 40, steps: ['hide'] },
  'field-capture': { region: 'centre', order: 60, priority: 100, steps: [] },
  'services-prompt': { region: 'centre', order: 61, priority: 100, steps: [] },
  'build-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },      // systems/construction.js
  'gather-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },     // systems/gathering.js
  'scent-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },      // systems/scent.js
  'lode-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },       // systems/lodestone.js
  'tap-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },        // systems/wiretap.js
  'redeploy-prompt': { region: 'centre', order: 62, priority: 100, steps: [] },   // systems/redeploy.js
  'profession-panel': { region: 'centre', order: 63, priority: 90, steps: [] },
  'stand-picker': { region: 'centre', order: 65, priority: 100, steps: [] },  // the commander's Last Stand cards (systems/laststand.js)
  'perk-picker': { region: 'centre', order: 64, priority: 100, steps: [] },   // the commander's team perk cards (systems/perks.js)

  // ---- bottom row (never shared)
  'spectate-card': { region: 'bottom', order: 10, priority: 100, steps: [] },   // spectators: who is followed, and the keys
  'team-view': { region: 'bottom', order: 10, priority: 100, steps: [] },   // a soldier who waits to respawn and watches a team mate (systems/team-view.js)
  'action-bar': { region: 'bottom', order: 10, priority: 100, steps: [] },
  'duel-keys': { region: 'bottom', order: 12, priority: 100, steps: [] },   // Duel Yard only: guard break and Lunge, with their cooldowns
  'extra-bar': { region: 'bottom', order: 13, priority: 100, steps: [] },   // charge and the moves of the profession's extra (systems/extras.js)
  'command-bar': { sel: '#cmdbar', region: 'bottom', order: 11, priority: 100, steps: [] },
  'profession-badge': { region: 'bottom', order: 21, priority: 100, steps: [] },
  vitals: { sel: '#vitals', region: 'bottom', order: 22, priority: 100, steps: [] },
  'services-heal': { region: 'bottom', order: 23, priority: 100, steps: [] },
  'pperk-strip': { region: 'bottom', order: 24, priority: 100, steps: [] }, // personal level, XP and the "perk ready" pip (pperks-panel.js)
  help: { sel: '#help', region: 'bottom', order: 31, priority: 0, steps: [] },
};

/** Row breaks inside the wrapping regions (an empty full-width item at that `order`). */
export const BREAKS = {
  top: [20],
  bottom: [20, 30],
};
