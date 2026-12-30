// Focus mark looks (N.10d, DESIGN §17.10 item 5): the chevron, the ring and the minimap blip of a team focus mark. The
// rules are in shared/game/focus-data.js; the DOM and meshes in systems/focus-marks.js.

export const FOCUS_UI = {
  key: 'Alt+KeyQ',          // default of the `markFocus` key
  squadKey: 'Alt+KeyF',     // default of the `markSquad` key (only your squad sees it)
  color: '#ff3d6e',         // the chevron, ring and blip of a team mark
  ownColor: '#ffd23d',      // my own mark
  squadColor: '#3dffc8',    // a mark for my squad only
  ring: { radius: 1.25, width: 0.18, lift: 0.15, pulse: 0.12, opacity: 0.85 }, // m; the ring at the target's feet (seen through walls)
  chevronLift: 2.4,         // m above the target's chest point (clear of its nameplate)
  fadeSeconds: 5,           // the chevron fades over the last seconds of the mark
  minAlpha: 0.3,
  maxLabelDistance: 400,    // m: the marker's name and distance show within this (the chevron always does)
  toastMs: 2200,
  pick: { px: 24, tie: 4 }, // commander view: an enemy soldier or creature within this many px of the cursor can be marked (ties: the nearer, then the first listed)
  buttonHint: 'Point at an enemy soldier, creature or structure (or click one), then mark it.',
  mini: { radius: 5.5, dot: 2 }, // minimap blip (× the minimap scale)
};
