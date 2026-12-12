// Movable HUD windows (Track U.2, DESIGN §17.15): every number of the dragging, snapping and saving lives here.
// Which panels move is declared in hud-layout-data.js (`movable: true`); what each window's title bar, size limits and fold
// look like is WINDOWS below. The action bar, vitals, minimap, target frame and modal sheets are never movable.

export const SNAP = {
  on: true,
  dist: 12,            // px: an edge within this distance of a target line snaps (a touch screen multiplies it by touchScale)
  touchScale: 1.6,
  gap: 4,              // px left between two windows that attach flush (edges never overlap)
  reach: 56,           // px: a window only snaps to one whose span on the other axis is at most this far away
  edgePad: 6,          // px kept free between a window and the viewport edge (phones: edgePadPhone)
  edgePadPhone: 3,
  dragStart: 4,        // px the pointer must travel before a title-bar press becomes a drag (a click still folds or presses)
};

export const LAYOUT_KEY = 'starfall.hudlayout';
export const LAYOUT_VERSION = 1;

/** Viewport classes: the saved layout is kept per class so a phone and a desktop never share offsets. */
export const VIEW_CLASS = { phoneMaxWidth: 760, phoneMaxCoarseHeight: 520 };

/** Touch screens: windows move only after "Unlock layout" (Controls screen), and lock again after this many ms idle. */
export const TOUCH = { relockMs: 45000 };

export const TEXT = {
  grip: 'Drag to move, double-click to fold',
  resize: 'Drag to resize',
  fold: 'Fold',
  unfold: 'Unfold',
  unlock: 'Unlock layout',
  lock: 'Lock layout',
  unlockHint: 'Touch screens: unlock first, then drag a window by its title bar.',
  reset: 'Reset layout',
  resetNote: 'Windows are back in their default places.',
};

// handle:   selector of the title bar inside the window ('self' = the panel itself, whose own ::before is the grip, see
//           hud-windows.css; used where the panel has no title bar of its own and its body must stay click-through)
// resize:   { minW, minH, defW, defH, heightEl } windows the player may resize; heightEl is the child whose height is set
// tab:      where the title tab of a 'self' handle sits ('right' for the kill feed; default left)
// fold:     the window can be folded to its title bar (double-click on it); the CSS of the folded look is hud-windows.css
// foldBtn:  inject a fold button into the header
// widthOnFloat: freeze the width in px when the window leaves its column (its CSS width is relative to the column)
export const WINDOWS = {
  'combat-log': {
    title: 'Combat log', handle: 'header', fold: true, foldBtn: true, widthOnFloat: true,
    resize: { minW: 200, minH: 70, defW: 300, defH: 118 },
  },
  'team-window': { title: 'Team', handle: '.tw-head', fold: false },
  'fields-list': { title: 'Control Fields', handle: 'h3', fold: true },
  chat: {
    title: 'Chat', handle: 'self', fold: true, widthOnFloat: true,
    resize: { minW: 200, minH: 60, defW: 360, defH: null, heightEl: '#chat-log' },
  },
  killfeed: { title: 'Kill feed', handle: 'self', fold: true, tab: 'right' },
};
