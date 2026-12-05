// Two ways to reach a match, with the same interface ({ send(msg), close() }, messages
// delivered to onMessage):
//  - online: a WebSocket to the game server, which runs the match for everyone;
//  - solo: the match simulation runs right here in the page, with bots on both teams.

import { TICK_RATE } from '../../shared/constants.js';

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

export async function startSolo({ seed, soldiers, skill, settings }, onMessage) {
  const { Match } = await import('../../shared/game/match.js');
  const match = new Match({ seed, soldiers, skill, settings, log: (m) => console.log(m) });
  // Deliver asynchronously, like a network would, so handlers never re-enter the simulation.
  const inbox = [];
  let scheduled = false;
  const flush = () => { scheduled = false; for (const m of inbox.splice(0)) onMessage(m); };
  const client = match.addClient((msg) => {
    inbox.push(msg);
    if (!scheduled) { scheduled = true; queueMicrotask(flush); }
  });
  let last = performance.now(), acc = 0;
  const step = 1 / TICK_RATE;
  const timer = setInterval(() => {
    const now = performance.now();
    acc = Math.min(acc + (now - last) / 1000, 0.5); // a throttled background tab doesn't fast-forward
    last = now;
    while (acc >= step) { match.tick(step); acc -= step; }
  }, 1000 / TICK_RATE / 2);
  return {
    online: false,
    match,
    send(msg) { match.message(client, msg); },
    close() { clearInterval(timer); },
  };
}
