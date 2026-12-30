// What the practice yard's panels (systems/duel.js, systems/practice.js) need from the menu's side of the page: a way to start
// the yard afresh, and the signed-in account for its stash. main.js sets it.

let host = null;
export const setYardHost = (h) => { host = h; };
/** Start the yard again: { mode?: 'dummy' | 'duel', profession? }. */
export const openYard = (opts) => host?.open(opts);
export const yardAccount = () => host?.account() ?? null;
