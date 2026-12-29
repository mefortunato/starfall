// Two ways to reach a match, with the same interface ({ send(msg), close() }, messages
// delivered to onMessage):
//  - online: a WebSocket to the game server, which runs the match for everyone;
//  - solo: the match simulation runs right here in the page, with bots on both teams.

import { TICK_RATE } from '../../shared/constants.js';
import { INTERP } from './anim-data.js';
import { createPlayback } from '../../shared/game/replay.js';
import { PLAYBACK } from '../../shared/game/replay-data.js';
import { keepMatch } from './replay-files.js';

/**
 * How many simulation ticks a solo timer callback runs. The timer fires every half tick; ticks that fell behind (a long
 * frame held the timer up) are caught up at most `soloCatchUp` per callback (unless the backlog is `soloLagTicks` or more:
 * a slow device or a stalled tab keeps real time) and at most `soloMaxDebt` ticks of lag are kept, so a hitch no longer releases a burst of snapshots into one callback (they would all arrive at the same
 * instant and the bodies would be drawn lurching). Returns { ticks, acc } (acc: the remaining debt in seconds).
 */
export function planSoloTicks(acc, elapsed, step, cfg = INTERP) {
  acc = Math.min(acc + elapsed, step * cfg.soloMaxDebt);
  let ticks = 0;
  while (acc >= step && (ticks < cfg.soloCatchUp || acc >= step * cfg.soloLagTicks)) { acc -= step; ticks++; }   // a real backlog is still caught up at once
  return { ticks, acc };
}

export function connectOnline(onMessage, onClose) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  const queue = [];
  ws.onopen = () => { for (const m of queue.splice(0)) ws.send(JSON.stringify(m)); };
  ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
  ws.onclose = () => onClose?.();
  ws.onerror = () => onClose?.();
  return {
    online: true,
    send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
      else if (ws.readyState === WebSocket.CONNECTING) queue.push(msg);
    },
    close() { ws.onclose = null; ws.close(); },
  };
}

export async function startSolo({ seed, soldiers, skill, settings, duel, units, extras, gap, training, practice, watch }, onMessage) {   // practice: what the training dummy's yard starts with   // duel: a level 1..5 (units: mine and the rival's), for the Duel Yard instead of a battle; training: the training match; watch: no seat, a spectator of a bots-only battle
  const { Match } = await import('../../shared/game/match.js');
  const log = (m) => console.log(m);
  const match = new Match(training ? (await import('../../shared/game/systems/training.js')).trainingOptions({ seed, log }) : practice ? (await import('../../shared/game/systems/practice.js')).practiceOptions({ seed, setup: practice, log }) : duel ? (await import('../../shared/game/systems/duel.js')).yardOptions({ seed, level: duel, units, extras, gap, log }) : { seed, soldiers, skill, settings, log });
  // Deliver asynchronously, like a network would, so handlers never re-enter the simulation.
  const inbox = [];
  let scheduled = false;
  const flush = () => { scheduled = false; for (const m of inbox.splice(0)) onMessage(m); };
  const deliver = (msg) => {
    inbox.push(msg);
    if (!scheduled) { scheduled = true; queueMicrotask(flush); }
  };
  const recording = duel || training || practice ? null : keepMatch(match, { name: watch ? 'Bots against bots' : 'Solo battle' });   // the battle as a replay, once it is over (replay-files.js)
  const client = watch ? match.addObserver(deliver) : match.addClient(deliver);
  if (watch) setTimeout(() => deliver({ ...match.observerWelcome(client), spectator: { delay: 0 } }), 0); // (once the caller holds the connection) only bots play: nobody to keep secrets from
  let last = performance.now(), acc = 0, paused = false;
  const step = 1 / TICK_RATE;
  const timer = setInterval(() => {
    const now = performance.now();
    if (paused) { last = now; acc = 0; return; } // the game menu (systems/game-menu.js) holds the solo match
    const plan = planSoloTicks(acc, Math.min((now - last) / 1000, 0.5), step); // a throttled background tab doesn't fast-forward
    last = now; acc = plan.acc;
    for (let i = 0; i < plan.ticks; i++) match.tick(step);
  }, 1000 / TICK_RATE / 2);
  return {
    online: false,
    match,
    recording,
    send(msg) { match.message(client, msg); },
    /** Hold or release the solo match (the Esc game menu). Messages are still handled; time does not pass. */
    setPaused(on) { paused = !!on; },
    get paused() { return paused; },
    close() { clearInterval(timer); if (!recording?.ready) recording?.stop(); },
  };
}

/** Plays a saved battle (readReplay) as if it were a match being watched. Nothing arrives before `replay.seek(0)`. */
export function startReplay(replay, title, onMessage) {
  const play = Object.assign(createPlayback(replay, onMessage), { title });
  let last = performance.now(), held = false;
  const timer = setInterval(() => {
    const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000);   // (a page in the background does not run ahead)
    last = now;
    if (!held) play.step(dt);
  }, PLAYBACK.tickMs);
  return { online: false, replay: play, send() {}, setPaused(on) { held = !!on; }, close() { clearInterval(timer); } };
}
