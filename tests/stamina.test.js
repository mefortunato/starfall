// Stamina and sprint (N.7): the pure step, the profession modifiers, the server's honouring and speed clamp, client prediction
// agreeing with the match, and bots obeying the same meter.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { STAMINA, STAMINA_MODS, BOT_STAMINA } from '../shared/game/stamina-data.js';
import { newStamina, stepStamina, canSprint, modsFor, fraction, NEUTRAL_MODS } from '../shared/game/stamina.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { getRace } from '../shared/races.js';
import { SYSTEMS } from '../shared/game/systems/index.js';

const DT = 0.05;
const run = (st, want, moving, seconds, mods = NEUTRAL_MODS, dt = DT) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) stepStamina(st, want, moving, dt, mods);
  return st;
};
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);

test('drain: sprinting while moving costs the data rate; standing still or only holding the key costs nothing', () => {
  const st = newStamina();
  assert.equal(st.v, STAMINA.max);
  run(st, true, true, 1);
  near(st.v, STAMINA.max - STAMINA.drain, 0.01, 'one second of sprint');
  assert.equal(st.sprinting, true);
  const st2 = newStamina();
  run(st2, true, false, 3); // key held, not moving
  assert.equal(st2.v, STAMINA.max);
  assert.equal(st2.sprinting, false);
  const st3 = newStamina();
  run(st3, false, true, 3); // jogging is free
  assert.equal(st3.v, STAMINA.max);
});

test('the sprint auto-stops at 0 and cannot restart until the start threshold', () => {
  const st = newStamina();
  let stops = 0, was = false;
  for (let i = 0; i < 20 * 8; i++) { const s = stepStamina(st, true, true, DT); if (was && !s) stops++; was = s; }
  assert.equal(stops, 1, 'one stop, no stuttering while the key stays held');
  assert.ok(st.v < STAMINA.max * 0.5);
  // Right after exhaustion it stays a jog for the regen delay plus the time to refill to the start threshold.
  const e = newStamina();
  run(e, true, true, STAMINA.max / STAMINA.drain + 0.2);
  assert.equal(e.v, 0);
  assert.equal(e.sprinting, false);
  let t = 0;
  while (!stepStamina(e, true, true, DT) && t < 10) t += DT;
  const expect = STAMINA.regenDelay + (STAMINA.startMin * STAMINA.max) / STAMINA.regen;
  near(t, expect - 0.2, 0.3, 'seconds until the sprint may start again');
});

test('start threshold: below 15% a sprint cannot begin, at 15% it can, and a running sprint continues down to 0', () => {
  const low = { v: STAMINA.startMin * STAMINA.max - 1, sprinting: false, idle: 1e9 };
  assert.equal(canSprint(low, true), false);
  const ok = { v: STAMINA.startMin * STAMINA.max, sprinting: false, idle: 1e9 };
  assert.equal(canSprint(ok, true), true);
  const going = { v: 2, sprinting: true, idle: 0 };
  assert.equal(canSprint(going, true), true);
  assert.equal(canSprint(going, false), false);
});

test('regen: nothing during the delay, then the moving rate; faster while standing', () => {
  const st = { v: 40, sprinting: false, idle: 0 };
  run(st, false, true, STAMINA.regenDelay - 0.1);
  assert.equal(st.v, 40, 'nothing during the delay');
  run(st, false, true, 0.1 + 2);
  near(st.v, 40 + 2 * STAMINA.regen, 0.7, 'two seconds of jogging regen');
  const sd = { v: 40, sprinting: false, idle: 0 };
  run(sd, false, false, STAMINA.regenDelay + 2);
  near(sd.v, 40 + 2 * STAMINA.regenStanding, 0.7, 'two seconds standing');
  assert.ok(STAMINA.regenStanding > STAMINA.regen);
  run(sd, false, false, 30);
  assert.equal(sd.v, STAMINA.max, 'capped at the maximum');
});

test('a sprint resets the regen delay', () => {
  const st = newStamina();
  run(st, true, true, 1); // 80
  run(st, false, true, 0.8);
  assert.equal(st.v, 80);
  run(st, true, true, 0.5); // sprint again: back in the delay
  run(st, false, true, 0.9);
  near(st.v, 70, 0.01);
});

test('profession and race modifiers (data): Aegis drains slower, Deadeye regenerates faster when standing', () => {
  const aegis = modsFor('aegis', 'terran'), dead = modsFor('deadeye', 'terran'), plain = modsFor('ravager', 'terran');
  assert.equal(aegis.drain, STAMINA_MODS.prof.aegis.drain);
  assert.ok(aegis.drain < 1);
  const a = run(newStamina(aegis), true, true, 2, aegis), b = run(newStamina(plain), true, true, 2, plain);
  assert.ok(a.v > b.v, 'Aegis keeps more after the same sprint');
  const d = { v: 10, sprinting: false, idle: 9 }, r = { v: 10, sprinting: false, idle: 9 };
  run(d, false, false, 2, dead); run(r, false, false, 2, plain);
  assert.ok(d.v > r.v, 'Deadeye recovers more standing');
  const dm = { v: 10, sprinting: false, idle: 9 }, rm = { v: 10, sprinting: false, idle: 9 };
  run(dm, false, true, 2, dead); run(rm, false, true, 2, plain);
  assert.equal(dm.v, rm.v, 'but not while moving');
  assert.deepEqual(modsFor('nobody', 'nowhere'), { ...NEUTRAL_MODS }, 'unknown ids are neutral');
});

// ---------------------------------------------------------------- the match

function person(profession = 'ravager', race = 'terran', systems = SYSTEMS) {
  const msgs = [];
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0, systems });
  const c = m.addClient((msg) => msgs.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'T', race, team: 0, role: 'soldier', profession });
  for (let i = 0; i < 80; i++) m.tick(DT);
  const p = [...m.players.values()].find((q) => !q.bot);
  assert.ok(p.alive);
  msgs.length = 0;
  const me = { x: p.pos.x, z: p.pos.z, dir: p.team === 0 ? 1 : -1 };
  // Moves the person at `speed` m/s along a straight line for `seconds`, reporting sprint flag `sp`; one report per tick.
  const go = (speed, sp, seconds) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      me.x += me.dir * speed * DT;
      m.message(c, { t: 's', p: [me.x, m.terrain.heightAt(me.x, me.z), me.z], r: 0, pi: 0, a: 2, ...(sp ? { sp: 1 } : null) });
      // A rejected report makes the server send `correct`: continue from where it says we are.
      const fix = msgs.filter((g) => g.t === 'correct').pop();
      if (fix) { me.x = fix.p[0]; me.z = fix.p[2]; msgs.length = 0; corrections++; }
      m.tick(DT);
    }
  };
  let corrections = 0;
  return { m, p, c, msgs, go, me, corrections: () => corrections };
}

test('server: a sprint the meter allows is honoured and drains the meter; no correction is sent', () => {
  const s = person();
  const sp = SPRINT_SPEED * getRace('terran').speed;
  s.go(sp, true, 2);
  assert.equal(s.corrections(), 0);
  near(s.p.sta.st.v, STAMINA.max - 2 * STAMINA.drain, 4, 'two seconds of server-side drain');
  assert.equal(s.p.sta.st.sprinting, true);
  const snap = s.msgs.filter((g) => g.t === 'snap').pop();
  assert.equal(typeof snap.sys.stamina, 'number');
});

test('server clamp: sprint speed without the sprint flag, or with an empty meter, is corrected', () => {
  const sp = SPRINT_SPEED * getRace('terran').speed;
  const a = person();
  a.go(sp, false, 3); // claims a jog but moves at the sprint
  assert.ok(a.corrections() > 0, 'no flag, no sprint speed');
  const b = person();
  b.p.sta.st.v = 0; b.p.sta.st.idle = 0;
  b.go(sp, true, 3); // asks for the sprint on an empty meter
  assert.ok(b.corrections() > 0, 'an empty meter honours no sprint');
  const c = person();
  c.go(JOG_SPEED * getRace('terran').speed, false, 4);
  assert.equal(c.corrections(), 0, 'the jog is always fine');
});

test('server clamp: the absolute limit still holds (a teleport is corrected)', () => {
  const s = person();
  s.me.x += s.me.dir * 60;
  s.go(0, false, DT);
  assert.ok(s.corrections() > 0);
});

test('server: the sprint is not honoured on gear that forbids it (canSprint hook, e.g. no-sprint items)', () => {
  const s = person('ravager', 'terran', [...SYSTEMS, () => ({ id: 'nosprint', canSprint: (ok) => ok && false })]);
  s.go(SPRINT_SPEED * getRace('terran').speed, true, 3);
  assert.ok(s.corrections() > 0, 'the sprint speed is refused');
  assert.equal(s.p.sta.st.v, STAMINA.max, 'and nothing was drained');
});

test('prediction: the client meter stepped every frame agrees with the match meter', () => {
  const s = person('aegis');
  const mods = modsFor('aegis', 'terran');
  const client = newStamina(mods);
  const sp = SPRINT_SPEED * getRace('terran').speed;
  // The client runs at 60 fps and reports at 20 Hz; the same sequence: 3 s sprint, 3 s jog, 2 s sprint, 2 s still.
  const frames = [[3, true, true], [3, false, true], [2, true, true], [2, false, false]];
  let speedNow = 0;
  for (const [secs, sprintKey, moving] of frames) {
    for (let t = 0; t < secs - 1e-9; t += 1 / 60) {
      stepStamina(client, sprintKey, speedNow > STAMINA.movingSpeed, 1 / 60, mods);
      speedNow = moving ? (client.sprinting ? sp : JOG_SPEED) : 0;
    }
    // The match: same movement at the speeds the client reached.
    s.go(moving ? (sprintKey ? sp : JOG_SPEED * getRace('terran').speed) : 0, sprintKey, secs);
  }
  assert.equal(s.corrections(), 0, 'the match never fought the predicted speed');
  near(s.p.sta.st.v, client.v, 6, 'client and server meters');
  const snap = s.msgs.filter((g) => g.t === 'snap').pop();
  near(snap.sys.stamina, client.v, 6, 'what the snapshot reports');
});

test('welcome carries the soldier modifiers; pets and aliens have no meter', () => {
  const got = [];
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0 });
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'kestrel', team: 0, role: 'soldier', profession: 'aegis' });
  const w = got.find((g) => g.t === 'welcome');
  assert.deepEqual(w.sys.stamina.mods, modsFor('aegis', 'kestrel'));
  for (const e of m.entities.values()) assert.equal(e.sta, undefined);
});

// ---------------------------------------------------------------- bots

test('bots obey the same meter: they sprint, run out, and never sprint on an empty one', () => {
  const m = new Match({ settings: { lanes: false }, seed: 11, soldiers: 5 });
  let freeSprint = 0, sprinting = 0;
  const sprintSpeed = (p) => JOG_SPEED * getRace(p.race).speed * m.statsOf(p).speed * 1.25;
  for (let i = 0; i < 20 * 240; i++) {
    m.tick(DT);
    for (const p of m.players.values()) {
      if (!p.bot || !p.alive || !p.sta) continue;
      const st = p.sta.st;
      assert.ok(st.v >= 0 && st.v <= 125, 'meter stays in range');
      if (Math.hypot(p.vel.x, p.vel.z) > sprintSpeed(p) && p.onGround) { sprinting++; if (st.v <= 0 && !st.sprinting && st.idle > 0.5) freeSprint++; }
    }
  }
  const s = m.stamina.stats;
  assert.ok(s.botSprints > 0, 'bots sprinted');
  assert.ok(s.sprintSeconds > 5);
  assert.equal(freeSprint, 0, 'no sprint speed while the meter was empty and resting');
  assert.ok(sprinting > 0);
});

test('bots only start a sprint with enough meter and stop when it runs low (hysteresis)', () => {
  const m = new Match({ settings: { lanes: false }, seed: 5, soldiers: 1 });
  const bot = [...m.players.values()].find((q) => q.bot);
  for (let i = 0; i < 400 && !bot.sta; i++) m.tick(DT);
  assert.ok(bot.sta, 'the bot spawned with a meter');
  const f = (v, sprinting) => { bot.sta.st.v = v; bot.sta.st.sprinting = sprinting; return m.stamina.botMay(bot); };
  assert.equal(f(100, false), true);
  assert.equal(f(100 * BOT_STAMINA.startAt - 1, false), false, 'not enough to start');
  assert.equal(f(100 * BOT_STAMINA.startAt - 1, true), true, 'but a running sprint carries on');
  assert.equal(f(100 * BOT_STAMINA.stopAt - 1, true), false, 'and stops when low');
  assert.ok(fraction(bot.sta.st, bot.sta.mods) <= 1);
});
