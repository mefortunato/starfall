// M.3a: remote bodies are stamped with the server's time, not the moment a snapshot arrived. A steady 8.5 m/s run sent
// as 20 Hz snapshots over a jittery link must be drawn at a steady speed (it was 2-28 m/s with arrival stamping), and a
// solo game's in-page Match must not release bursts of ticks. Pure code (interp.js, net.js planSoloTicks), no browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer, ServerClock } from '../client/src/interp.js';
import { planSoloTicks } from '../client/src/net.js';
import { INTERP } from '../client/src/anim-data.js';

function rng(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

/** Arrival times of 20 Hz ticks over a link with latency jitter and now and then a late one (in order). */
function onlineArrivals(n, seed) {
  const rand = rng(seed), a = [];
  for (let k = 0; k < n; k++) {
    const g = (rand() + rand() + rand() - 1.5) * 10;
    a.push(k * 50 + 40 + Math.abs(g) + (rand() < 1 / 12 ? 40 + rand() * 50 : 0));
    if (k) a[k] = Math.max(a[k], a[k - 1] + 1);
  }
  return a;
}

/** Plays a run at `v` m/s through the buffer at 60 Hz, returns the drawn speed (m/s) per frame after `from` ms. */
function drawnSpeeds(v, arrivals, stamp, from = 3000) {
  const buf = new SnapshotBuffer(), clock = new ServerClock();
  const n = arrivals.length, sp = [];
  let k = 0, prev = null;
  for (let now = 0; now < (n - 4) * 50; now += 1000 / 60) {
    while (k < n && arrivals[k] <= now) {
      const sx = k * 0.05 * v;
      buf.push(stamp ? clock.stamp(k * 50, arrivals[k]) : arrivals[k], { x: sx, y: 0, z: 0, r: 0 }, arrivals[k]);
      k++;
    }
    const o = buf.sample(now);
    if (!o) continue;
    if (prev !== null && now >= from) sp.push(Math.abs(o.x - prev) * 60);
    prev = o.x;
  }
  return sp;
}

test('server-time stamps are evenly spaced however the snapshots arrive', () => {
  const arr = onlineArrivals(400, 3), clock = new ServerClock();
  const stamps = arr.map((a, k) => clock.stamp(k * 50, a));
  const gaps = stamps.slice(40).map((s, i) => s - stamps[39 + i]);
  assert.ok(Math.abs(mean(gaps) - 50) < 0.5, `mean gap ${mean(gaps)}`);
  assert.ok(std(gaps) < 2, `stamp gap sd ${std(gaps).toFixed(2)} ms (arrival gaps sd ${std(arr.slice(1).map((a, i) => a - arr[i])).toFixed(1)})`);
});

test('a steady 8.5 m/s run is drawn at a steady speed through a jittery link (sd < 0.2 m/s), and was not with arrival stamping', () => {
  const arr = onlineArrivals(400, 5);
  const fixed = drawnSpeeds(8.5, arr, true), old = drawnSpeeds(8.5, arr, false);
  assert.ok(Math.abs(mean(fixed) - 8.5) < 0.1, `mean ${mean(fixed)}`);
  assert.ok(std(fixed) < 0.2, `server-time stamping: speed sd ${std(fixed).toFixed(2)}`);
  assert.ok(std(old) > 1, `arrival stamping (the old way) had sd ${std(old).toFixed(2)}`);
});

test('the clock follows the fastest deliveries, climbs back slowly, and restarts when the server time goes back', () => {
  const clock = new ServerClock();
  let off = 0;
  for (let k = 0; k < 60; k++) clock.stamp(k * 50, k * 50 + 100);
  assert.ok(Math.abs(clock.offset - 100) < 1);
  for (let k = 60; k < 80; k++) clock.stamp(k * 50, k * 50 + 100 + 30);   // a congested stretch: the offset stays near the fast ones
  assert.ok(clock.offset < 105, `offset ${clock.offset}`);
  for (let k = 80; k < 100; k++) off = clock.stamp(k * 50, k * 50 + 60) - k * 50;   // a genuinely faster link
  assert.ok(off < 98 && off > 60, `offset after a faster stretch ${off}`);
  // a new match: server time restarts from 0 at an unrelated local time
  const s = clock.stamp(0, 99000);
  assert.equal(s, 99000);
  assert.equal(clock.stamp(undefined, 5), 5, 'no server time: arrival stamping');
});

test('the delay in use changes slowly, so adapting to jitter does not make bodies lurch', () => {
  const buf = new SnapshotBuffer();
  for (let k = 0; k < 20; k++) buf.push(k * 50, { x: k, y: 0, z: 0, r: 0 });
  buf.sample(1000);
  buf.delay = 220;                                   // the wanted delay jumps up
  let prev = buf.shown;
  for (let now = 1016; now < 1400; now += 16) {
    buf.sample(now);
    assert.ok(buf.shown - prev <= INTERP.delaySlewUp * 16 + 1e-6, 'grows no faster than the slew');
    prev = buf.shown;
  }
  buf.delay = 130;
  for (let now = 1400; now < 1800; now += 16) {
    buf.sample(now);
    assert.ok(prev - buf.shown <= INTERP.delaySlewDown * 16 + 1e-6, 'shrinks no faster than the slew');
    prev = buf.shown;
  }
});

test('solo ticks: never a burst in one callback, no drift, a freeze is caught up and a slow device keeps real time', () => {
  const step = 0.05;
  const rand = rng(9);
  let acc = 0, ran = 0, elapsedTotal = 0, maxBurst = 0;
  for (let i = 0; i < 4000; i++) {
    // a timer every 25 ms that now and then fires late behind a 45-90 ms frame
    const elapsed = rand() < 1 / 30 ? 0.045 + rand() * 0.045 : 0.025;
    elapsedTotal += elapsed;
    const p = planSoloTicks(acc, elapsed, step);
    acc = p.acc; ran += p.ticks; maxBurst = Math.max(maxBurst, p.ticks);
  }
  assert.ok(maxBurst <= INTERP.soloCatchUp, `burst of ${maxBurst} ticks`);
  assert.ok(Math.abs(ran * step - elapsedTotal) <= step * (INTERP.soloMaxDebt + 1), `ran ${ran * step} s of ${elapsedTotal.toFixed(1)} s`);
  const frozen = planSoloTicks(0, 0.5, step);
  assert.ok(frozen.acc < step * INTERP.soloLagTicks, 'a half-second freeze is caught up at once (game time keeps up with the clock)');
  // a slow device (a frame every 200 ms) still runs in real time
  let acc2 = 0, ran2 = 0;
  for (let i = 0; i < 100; i++) { const p = planSoloTicks(acc2, 0.2, step); acc2 = p.acc; ran2 += p.ticks; }
  assert.ok(Math.abs(ran2 * step - 20) < step * INTERP.soloLagTicks + 1e-6, `slow device ran ${ran2 * step} s of 20 s`);
});
