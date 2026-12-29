// In-match game menu (Esc): Resume, Settings, How to play, Report, Leave match. Esc opens it only when the key has
// nothing else to do (a panel to close, an aim to clear, a build to cancel); the browser takes a soldier's first Esc
// to release the mouse, so the second one opens the menu. Solo pauses the in-page match while the menu is open; online
// the battle goes on. Text and the pure decisions live here (tests/game-menu.test.js); the DOM is systems/game-menu.js.

export const GAME_MENU = {
  text: {
    title: 'Game menu',
    paused: 'Paused: the battle waits for you.',
    live: 'Online: the battle goes on while this menu is open.',
    resume: 'Resume',
    settings: 'Settings and controls',
    howTo: 'How to play',
    report: 'Report a bug or idea',
    people: 'Players and invite',
    leave: 'Leave match',
    leaveConfirm: 'Leave the match? Click again to go to the main menu.',
    leaveSure: 'Yes, leave',
    cancel: 'Cancel',
    hint: 'Esc closes this menu',
  },
  leaveConfirmMs: 4000, // the second click on Leave must come within this time
};

/**
 * Whether an Esc that reached the end of the key handling should open the menu. `s`: { mode, chatting, typing, consumed,
 * open } where consumed means another handler already used the key (defaultPrevented) and open that the menu is up.
 */
export function escOpensMenu({ mode, chatting, typing, consumed, open }) {
  if (open || consumed || chatting || typing) return false;
  return mode === 'soldier' || mode === 'dead' || mode === 'commander' || mode === 'spectate'; // 'over' has the end screen with its own Main menu
}

/** Whether the match should be paused while the menu is open: only the in-page solo match can be. */
export const menuPauses = (net) => !!net && !net.online && typeof net.setPaused === 'function';
