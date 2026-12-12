// M.2: the gait clock. Both legs share one phase (right = left + half a cycle), the arms swing from the same clock, and
// the numbers of the stride (flight, double support, thigh range, foot lift, cadence, pelvis bob, hand height) stay in
// the ranges of a real walk and run. Runs the real client locomotion (pure math) with each race's measured leg
// dimensions (tests/fixtures/gait-dims.json, from artifacts/stepM2/capture.mjs) at 120 Hz, so the phase is not
// blurred by the frame quantisation of a 0.35 s cycle.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Locomotion, gait } from '../client/src/locomotion.js';
import { REF_LEG } from '../client/src/anim-data.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { RACES } from '../shared/races.js';

const DIMS = JSON.parse(fs.readFileSync(new URL('./fixtures/gait-dims.json', import.meta.url), 'utf8'));
const DT = 1 / 120;
const RACE_IDS = Object.keys(DIMS);
const legOf = (race) => DIMS[race].thigh + DIMS[race].shin;
// arm segment lengths of the rigs (m) at REF_LEG, scaled with the leg
const UPPER = 0.3, FORE = 0.27;

/** Runs a speed profile (speed(t) m/s, straight ahead) and records the gait. */
function run(race, profile, seconds, { dt = DT, aim = 0 } = {}) {
  const loco = new Locomotion(DIMS[race], race);
  const d = DIMS[race], rows = [];
  let z = 0, v = profile(0);
  const prev = [true, true];
  const lifts = [[], []], lands = [[], []];
  for (let f = 0, n = Math.round(seconds / dt); f < n; f++) {
    const t = f * dt;
    v += (profile(t) - v) * (1 - Math.exp(-dt * 12));            // the ground ease of shared/game/physics.js moveBody
    z += v * dt;
    const pose = loco.update(dt, { x: 0, y: 0, z, aim, airborne: false });
    for (let i = 0; i < 2; i++) {
      const pl = loco.legs[i].planted;
      if (prev[i] && !pl) lifts[i].push(t);
      if (!prev[i] && pl) lands[i].push(t);
      prev[i] = pl;
    }
    rows.push({
      t, v, pl: [loco.legs[0].planted, loco.legs[1].planted],
      thigh: pose.legs.map((g) => -(g.hip + d.thighRest)),          // + forward
      lift: loco.legs.map((g) => g.lift), y: pose.pelvisY,
      sh: pose.arms.map((a) => a.shoulder), el: pose.arms.map((a) => a.elbow), lean: pose.lean,
    });
  }
  return { loco, rows, lifts, lands, dt };
}
const steady = (race, v, seconds = v < 2 ? 14 : 8) => run(race, () => v, seconds);
const after = (r, t0) => r.rows.filter((x) => x.t > t0);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const frac = (rows, fn) => rows.filter(fn).length / rows.length;
const deg = (r) => (r * 180) / Math.PI;

/** Right leg's lift-off phase after the left one's (deg), averaged over the cycles after t0, and the touchdown rhythm. */
function phases(r, t0) {
  const a = r.lifts[0].filter((t) => t > t0), b = r.lifts[1].filter((t) => t > t0);
  assert.ok(a.length > 3 && b.length > 3, 'steps');
  const out = [];
  for (let k = 0; k + 1 < a.length; k++) {
    const cycle = a[k + 1] - a[k];
    const tb = b.find((t) => t > a[k] && t < a[k + 1] + 1e-9);
    if (tb !== undefined) out.push({ deg: ((tb - a[k]) / cycle) * 360, cycle, sep: Math.min(tb - a[k], a[k + 1] - tb) });
  }
  const td = [...r.lands[0].map((t) => [t, 0]), ...r.lands[1].map((t) => [t, 1])].filter(([t]) => t > t0).sort((p, q) => p[0] - q[0]);
  const iv = [[], []];
  for (let i = 1; i < td.length; i++) if (td[i][1] !== td[i - 1][1]) iv[td[i - 1][1]].push(td[i][0] - td[i - 1][0]);
  const rhythm = Math.min(mean(iv[0]), mean(iv[1])) / Math.max(mean(iv[0]), mean(iv[1]));
  return { deg: mean(out.map((x) => x.deg)), cycle: mean(out.map((x) => x.cycle)), minSep: Math.min(...out.map((x) => x.sep)), rhythm, n: out.length };
}

test('both legs share one clock: right lifts off 180 deg after left, at every speed 1-16 m/s, every race', () => {
  for (const race of RACE_IDS) {
    for (let v = 1; v <= 16; v += 0.75) {
      const r = steady(race, v), p = phases(r, 4);
      assert.ok(Math.abs(p.deg - 180) <= 10, `${race} ${v} m/s: lift-off phase ${p.deg.toFixed(0)}`);
      assert.ok(p.rhythm >= 0.9, `${race} ${v} m/s: step rhythm ${p.rhythm.toFixed(2)}`);
      assert.ok(p.minSep > 2 * DT * 1.01 + 0.02, `${race} ${v} m/s: lift-offs ${p.minSep.toFixed(3)} s apart (unison)`);
      assert.equal(r.loco.debug.pulled, 0, `${race} ${v} m/s: a planted foot was pulled past the leg's reach`);
    }
  }
});

test('standing starts and gear changes keep the legs alternating', () => {
  for (const race of RACE_IDS) {
    const k = RACES[race].speed, jog = JOG_SPEED * k, sprint = SPRINT_SPEED * k;
    const profiles = {
      'start to jog': () => jog, 'start to sprint': () => sprint,
      'jog to sprint': (t) => (t < 4 ? jog : sprint), 'sprint to jog': (t) => (t < 4 ? sprint : jog),
      'jog, stop, sprint': (t) => (t < 3 ? jog : t < 5 ? 0 : sprint),
      'ramp': (t) => 1 + t * 1.2,
    };
    for (const [name, fn] of Object.entries(profiles)) {
      const r = run(race, fn, name === 'ramp' ? 12 : 10);
      // every lift-off of one leg is followed by the other's before it lifts again, at roughly half a cycle
      const ev = [...r.lifts[0].map((t) => [t, 0]), ...r.lifts[1].map((t) => [t, 1])].sort((a, b) => a[0] - b[0]);
      let alt = 0, bad = 0;
      for (let i = 1; i < ev.length; i++) { if (ev[i][1] === ev[i - 1][1]) bad++; else alt++; }
      assert.ok(alt > 8, `${race} ${name}: steps`);
      assert.ok(bad <= (name.includes('stop') ? 2 : 1), `${race} ${name}: the same leg stepped twice in a row ${bad} times`);   // a stop ends in a settle step, and the start picks the lagging foot
      const seps = [];
      for (let i = 1; i < ev.length; i++) seps.push(ev[i][0] - ev[i - 1][0]);
      assert.ok(Math.min(...seps) > 0.04, `${race} ${name}: two lift-offs only ${Math.min(...seps).toFixed(3)} s apart`);
    }
    // steady phase after the change
    const r = run(race, (t) => (t < 4 ? jog : sprint), 12), p = phases(r, 7);
    assert.ok(Math.abs(p.deg - 180) <= 10 && p.rhythm >= 0.9, `${race} after jog->sprint: ${p.deg.toFixed(0)} deg, rhythm ${p.rhythm.toFixed(2)}`);
  }
});

test('a walk has no flight and 10-30 % double support; a run has the flight the table asks for', () => {
  for (const race of RACE_IDS) {
    for (let v = 1; v <= 16; v += 1) {
      const r = steady(race, v), rows = after(r, 4);
      const flight = frac(rows, (x) => !x.pl[0] && !x.pl[1]), dbl = frac(rows, (x) => x.pl[0] && x.pl[1]);
      if (v < 3.5) {
        assert.equal(flight, 0, `${race} ${v} m/s walk: flight ${flight}`);
        assert.ok(dbl >= 0.1 && dbl <= 0.3, `${race} ${v} m/s walk: double support ${dbl.toFixed(2)}`);
      }
      const want = Math.max(0, 1 - 2 * gait('duty', v));
      assert.ok(Math.abs(flight - want) <= 0.1, `${race} ${v} m/s: flight ${flight.toFixed(2)}, table ${want.toFixed(2)}`);
      // upper bound 0.65 -> 0.68: the Kestrel is the bounding race; its sprint (14.6 m/s) flies a little longer than the table (M.2e)
      if (v >= 8) assert.ok(flight >= 0.25 && flight <= 0.68, `${race} ${v} m/s: flight ${flight.toFixed(2)}`);
    }
  }
});

test('stride numbers stay in the ranges of a real run: thigh swing, foot lift, cadence, pelvis bob', () => {
  for (const race of RACE_IDS) {
    const L = legOf(race), k = RACES[race].speed;
    for (const v of [3, 5.6, JOG_SPEED * k, SPRINT_SPEED * k]) {
      const r = steady(race, v), p = phases(r, 4), rows = after(r, 4);
      const fwd = deg(Math.max(...rows.map((x) => Math.max(...x.thigh)))), back = -deg(Math.min(...rows.map((x) => Math.min(...x.thigh))));
      const lift = Math.max(...rows.map((x) => Math.max(...x.lift)));
      const spm = 120 / p.cycle;
      const bob = Math.max(...rows.map((x) => x.y)) - Math.min(...rows.map((x) => x.y));
      const tag = `${race} ${v.toFixed(1)} m/s`;
      assert.ok(spm >= 120 && spm <= 345, `${tag}: cadence ${spm.toFixed(0)} spm`);
      if (v >= 5.6) {
        assert.ok(fwd >= 40 && fwd <= 80, `${tag}: thigh forward ${fwd.toFixed(0)} deg`);
        assert.ok(back >= 5 && back <= 45, `${tag}: thigh back ${back.toFixed(0)} deg`);
        assert.ok(bob >= 0.04 && bob <= 0.1 * (L / REF_LEG), `${tag}: pelvis bob ${bob.toFixed(3)} m`);
      }
      if (v >= 8) assert.ok(lift >= 0.3 * L, `${tag}: foot lift ${lift.toFixed(2)} m (leg ${L.toFixed(2)})`);
      if (v <= 3) assert.ok(bob >= 0.02 && bob <= 0.1 * (L / REF_LEG), `${tag}: walk bob ${bob.toFixed(3)} m`);
    }
  }
});

test('cadence is scaled by leg length: the tall races take slower steps than the Terran at the same speed', () => {
  for (const v of [5.6, 8.5]) {
    const cad = (race) => 120 / phases(steady(race, v), 4).cycle;
    const t = cad('terran');
    assert.ok(cad('graven') <= 0.85 * t, `graven ${cad('graven').toFixed(0)} vs terran ${t.toFixed(0)} spm at ${v} m/s`);
    assert.ok(cad('lumen') <= 1.0 * t, `lumen ${cad('lumen').toFixed(0)} vs terran ${t.toFixed(0)} spm at ${v} m/s`);   // M.3f: the Lumen's legs were shortened to its 2.2 m model (was 0.92)
  }
});

/** Hand height relative to the shoulder joint (m, + above) for a shoulder swing s, elbow bend e and torso lean. */
function handY(s, e, lean, k) {
  const a = s - lean;                                              // arm angle from straight down, + backwards
  return -UPPER * k * Math.cos(a) - FORE * k * Math.cos(a - e);
}

test('arms swing from the gait clock: 180 deg apart, shoulder 15-50 fwd / 45-80 back (M.3c), elbow 40-100, hands below the shoulder', () => {
  for (const race of RACE_IDS) {
    const k = legOf(race) / REF_LEG, kr = RACES[race].speed;
    for (const v of [JOG_SPEED * kr, SPRINT_SPEED * kr, 6]) {
      const r = steady(race, v), rows = after(r, 4), p = phases(r, 4);
      // arm phase: the right shoulder's peak comes half a cycle after the left's
      const cyc = Math.round(p.cycle / DT);
      let best = -Infinity, lag = 0;
      const a = rows.map((x) => x.sh[0]), b = rows.map((x) => x.sh[1]), ma = mean(a), mb = mean(b);
      for (let q = 0; q < cyc; q++) { let s = 0; for (let i = 0; i + q < a.length; i++) s += (a[i] - ma) * (b[i + q] - mb); if (s > best) { best = s; lag = q; } }
      const phase = (360 - (lag / cyc) * 360) % 360;
      assert.ok(Math.abs(phase - 180) <= 10, `${race} ${v.toFixed(1)} m/s: arm phase ${phase.toFixed(0)}`);
      const fwd = deg(-Math.min(...a)), back = deg(Math.max(...a)), elbow = deg(mean(rows.map((x) => x.el[0])));
      assert.ok(fwd <= deg(0.8) && back <= deg(1.4), `${race} ${v.toFixed(1)}: shoulder ${fwd.toFixed(0)} fwd / ${back.toFixed(0)} back`);
      if (v > 7 && (race === 'terran' || race === 'kestrel')) {            // (the races' own arm amplitudes are tuned in M.2e)
        assert.ok(fwd >= 15 && fwd <= 50 && back >= 45 && back <= 80, `${race} ${v.toFixed(1)}: shoulder ${fwd.toFixed(0)} fwd / ${back.toFixed(0)} back`);
        assert.ok(elbow >= 40 && elbow <= 100, `${race} ${v.toFixed(1)}: elbow ${elbow.toFixed(0)} deg`);
      }
      for (const x of rows) for (let i = 0; i < 2; i++) {
        assert.ok(handY(x.sh[i], x.el[i], x.lean, k) <= (v > 7 ? -0.04 : 0.01), `${race} ${v.toFixed(1)} m/s: hand ${handY(x.sh[i], x.el[i], x.lean, k).toFixed(2)} m above the shoulder`);
      }
    }
  }
});

test('feet still do not slide, and the clock stops cleanly when the character stops', () => {
  const r = run('terran', (t) => (t < 4 ? 8.5 : 0), 7);
  const end = r.rows[r.rows.length - 1];
  assert.ok(end.pl[0] && end.pl[1], 'both feet down after stopping');
  assert.equal(r.loco.clockOn, false);
  assert.ok(Math.abs(end.y) < 0.03, `pelvis back to standing height (${end.y.toFixed(3)})`);
});
