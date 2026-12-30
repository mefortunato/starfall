// Team command UI numbers and tables (N.10c, DESIGN §17.10): the quick menu, slash phrases, marker looks, chat filter.
// The rules are in shared/game/comms-data.js; the logic in command-ui.js; the DOM in systems/comms.js.

/** The quick command menu, in order (the digit keys pick while the menu is open). `at`: what the command needs from the world
 * ('aim': a hostile aim, 'aim-or-ground', 'ground', 'none'). */
export const MENU = [
  { k: 'attack',    key: '1', glyph: '✦', color: '#ff6a4a', at: 'aim-or-ground' },
  { k: 'defend',    key: '2', glyph: '◈', color: '#4ab8ff', at: 'aim-or-ground' },
  { k: 'rally',     key: '3', glyph: '⚑', color: '#ffcf5a', at: 'ground' },
  { k: 'retreat',   key: '4', glyph: '«', color: '#c58aff', at: 'none' },
  { k: 'hold',      key: '5', glyph: '■', color: '#9fb0c4', at: 'none' },
  { k: 'follow',    key: '6', glyph: '»', color: '#5dffc8', at: 'none' },
  { k: 'need',      key: '7', glyph: '+', color: '#ff7ab8', at: 'none' },
  { k: 'clearcamp', key: '8', glyph: '◎', color: '#ffa04a', at: 'ground' },
  { k: 'clearnest', key: '9', glyph: '◉', color: '#9aff5a', at: 'ground' },
  { k: 'focus',     key: '0', glyph: '▼', color: '#ff3d6e', at: 'aim' },   // N.10d: also places the sender's focus mark
  { k: 'gather',    key: 'G', glyph: '◆', color: '#7fe9ff', at: 'none' },
];

/** Typed words (after a slash) and what they mean. */
export const PHRASES = {
  attack: 'attack', atk: 'attack', defend: 'defend', def: 'defend', rally: 'rally', retreat: 'retreat', fallback: 'retreat',
  hold: 'hold', follow: 'follow', need: 'need', help: 'need', camp: 'clearcamp', clearcamp: 'clearcamp', nest: 'clearnest', clearnest: 'clearnest', focus: 'focus', mark: 'focus', gather: 'gather', ore: 'gather',
};

/** The key that opens the menu (every letter already has a use). Rebindable as the `commandMenu` command in the key screen. */
export const MENU_KEY = 'Backquote';

/** K.1: the command key has two behaviours. Released within `tapSeconds` it is a tap (attack the fighting target in combat,
 * else rally at my own position); held longer it opens the menu, whose point commands use my own position. `tapCooldown`:
 * minimum seconds between taps (the server rate limits too). */
export const PRESS = { tapSeconds: 0.25, tapCooldown: 0.8 };

export const MARKER = {
  fadeSeconds: 8,          // the marker fades out over the last seconds of the command
  minAlpha: 0.15,
  toastMs: 3500,
  roleColor: { commander: '#ffcf5a', field: '#38f2ff', player: '#d8f6ff', ai: '#b9a5ff', bot: '#9fb0c4' },
  roleName: { commander: 'Commander', field: 'Field commander', player: '', ai: '', bot: '' },
};

/** Chat filter: which bot lines show. `kind` is the server's tag on bot lines (callout / order / ack); people's lines have none. */
export const CHAT_FILTERS = ['all', 'orders', 'off'];
export const CHAT_FILTER_LABEL = { all: 'Chat: all', orders: 'Chat: orders', off: 'Chat: bots off' };
export const CHAT_FILTER_KEY = 'starfall.chatfilter';
export const CHAT_ORDER_KINDS = ['order', 'ack'];

export const PERM_LABEL = { everyone: 'everyone', field: 'field commanders', commander: 'commander only' };
export const PERMS = ['everyone', 'field', 'commander'];
