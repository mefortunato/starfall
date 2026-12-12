// Test helper (T.2): advance a match until a condition holds or the time budget is spent, whichever comes first.
// For "this happens within N minutes" tests: the assertions that follow are unchanged and still fail when the condition never
// comes true in the budget (the match is deterministic from its seed); a passing run just stops simulating once it has what it asserts.

/** Ticks `m` by 0.05 s up to `seconds` of game time, stopping early when `done(m)` is true or the match is over. Returns the match. */
export function runUntil(m, seconds, done) {
  const n = Math.round(seconds * 20);
  for (let i = 0; i < n && !m.over; i++) {
    m.tick(0.05);
    if (done(m)) break;
  }
  return m;
}
