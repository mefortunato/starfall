// Test helper (C.1): there is one construction mode (structures are sites a builder works on), so tests that only need a structure to
// STAND call this instead of waiting for builders. It is not a game option: the placement, cost and site rules stay the real ones.

/** Completes every open construction site of `match` (optionally of one team) at once. Returns how many it finished. */
export function finishSites(match, team) {
  let n = 0;
  for (const s of match.construction.openSites(team)) {
    s.progress = 1;
    match.completeStructure(s);
    n++;
  }
  return n; // the construction system books the finished sites on the match's next tick
}
