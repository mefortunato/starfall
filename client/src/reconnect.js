// A bounded retry sequence for a lost online connection. Pure logic (timers are injected) so tests can drive it:
// begin() waits delays[0] and calls onAttempt(1, n); the caller opens a connection and reports back with
// succeeded() (the server welcomed us) or failed(refusedText) (the socket closed first). A refusal with a reason
// (full, restarting) ends the run at once; running out of attempts ends it too. Either way onGiveUp(why) is called once.

export function createReconnect({ delays, onAttempt, onGiveUp, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let n = 0, timer = null, live = false;
  const total = delays.length;
  const next = () => {
    timer = null;
    if (!live) return;
    if (n >= total) { live = false; onGiveUp(''); return; }
    const wait = delays[n++];
    timer = setTimer(() => { timer = null; if (live) onAttempt(n, total); }, wait);
  };
  return {
    get active() { return live; },
    get attempts() { return n; },
    begin() { if (live) return; live = true; n = 0; next(); },
    succeeded() { live = false; if (timer) clearTimer(timer); timer = null; },
    failed(refused = '') {
      if (!live) return;
      if (refused) { live = false; onGiveUp(refused); return; }
      next();
    },
    cancel() { live = false; if (timer) clearTimer(timer); timer = null; },
  };
}
