// A.4: server-side logging of aim-mode accuracy and head-hit flags (privacy-light: no player names or IPs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../server/log.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';
import { AIM } from '../shared/game/aim-data.js';

test('createLogger.aimFlag emits privacy-light aim_flag event', () => {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l) });
  log.aimFlag({
    seed: 42,
    id: 'p1',
    name: 'ShouldBeStripped',
    shots: 50,
    hits: 48,
    heads: 35,
    rejected: 1,
    accuracy: 0.96,
    headRate: 0.729,
  });
  assert.equal(lines.length, 1);
  const ev = JSON.parse(lines[0]);
  assert.equal(ev.ev, 'aim_flag');
  assert.equal(ev.seed, 42);
  assert.equal(ev.id, 'p1');
  assert.equal(ev.shots, 50);
  assert.equal(ev.hits, 48);
  assert.equal(ev.heads, 35);
  assert.equal(ev.rejected, 1);
  assert.equal(ev.accuracy, 0.96);
  assert.equal(ev.headRate, 0.729);
  assert.equal(ev.name, undefined);
});

test('lobby logs aim_flag once when a flagged human leaves or the match ends', () => {
  const events = [];
  const log = {
    matchStart() {},
    matchEnd(info) { events.push({ ev: 'match_end', ...info }); },
    aimFlag(info) { events.push({ ev: 'aim_flag', ...info }); },
    error() {},
    event() {},
  };
  const cfg = loadConfig({}, { port: 0, soldiers: 2 });
  const lobby = createLobby({ cfg, log });

  const conn1 = { addr: '10.0.0.1', send() {} };
  const conn2 = { addr: '10.0.0.2', send() {} };
  const e = lobby.ensureMain();
  lobby.quickJoin(conn1);
  lobby.quickJoin(conn2);
  lobby.route(conn1, { t: 'join', name: 'Aimer', race: 'terran', role: 'soldier' });
  lobby.route(conn2, { t: 'join', name: 'Normal', race: 'terran', role: 'soldier' });

  const p1 = conn1.client.player;
  const p2 = conn2.client.player;
  assert.ok(p1 && p2);

  // Stub aim.report() on the match to simulate p1 exceeding AIM.flag thresholds and p2 + bots below them.
  e.match.aim.report = () => ({
    setting: 'choice',
    players: [
      { id: p1.id, name: p1.name, bot: false, aim: true, shots: AIM.flag.minShots, hits: AIM.flag.minShots, heads: 30, rejected: 0, dmg: 1200, flagged: true },
      { id: p2.id, name: p2.name, bot: false, aim: true, shots: AIM.flag.minShots, hits: 15, heads: 2, rejected: 0, dmg: 400, flagged: false },
      { id: 'bot1', name: 'Bot', bot: true, aim: true, shots: 100, hits: 99, heads: 80, rejected: 0, dmg: 3000, flagged: false },
    ],
    totals: { aimPlayers: 3, players: 3, shots: 180, hits: 154, heads: 112, rejected: 0, aimDmg: 4600, tabDmg: 0 },
  });

  // Leaving before match end still logs the flag once.
  lobby.leave(conn1);
  let flags = events.filter((x) => x.ev === 'aim_flag');
  assert.equal(flags.length, 1);
  assert.equal(flags[0].id, p1.id);
  assert.equal(flags[0].accuracy, 1);
  assert.equal(flags[0].headRate, 0.75);

  // Ending the match does not duplicate p1's flag and does not log p2 or bots.
  e.match.over = { winner: 0, time: 120 };
  e.match.reported = false;
  lobby.step();
  flags = events.filter((x) => x.ev === 'aim_flag');
  assert.equal(flags.length, 1);
  assert.equal(events.filter((x) => x.ev === 'match_end').length, 1);
});
