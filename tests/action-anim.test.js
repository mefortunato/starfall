// Character action animations (M.3d): pure timing and curve logic of client/src/action-anim.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { swingTime, swingStyle, sampleKeys, stepSpring, flinchAmp, flinchEnv, fallCurve, buckleCurve, deathParams, fallDirection, toLocal, ActionLayer, clonePose, strikeTime } from '../client/src/action-anim.js';
import { SWING, RECOIL, FLINCH, DEATH } from '../client/src/action-anim-data.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';

const pose = () => ({
  legYaw: 0, legs: [{ hip: 0, knee: 0, ankle: 0, abd: 0, yaw: 0 }, { hip: 0, knee: 0, ankle: 0, abd: 0, yaw: 0 }],
  arms: [{ shoulder: -0.2, elbow: 0.3 }, { shoulder: -0.8, elbow: 1.3 }], lean: 0.1, sway: 0, headPitch: 0, pelvisY: 0, pelvisRoll: 0, chestYaw: 0,
});

test('swing time follows the weapon interval from data, clamped', () => {
  assert.ok(swingTime('breaker', 'heavy') > swingTime('blade', 'slash'), 'the slow weapon swings slowly');
  assert.ok(swingTime('blade', 'slash') <= swingTime('arcblade', 'slash'), 'the first unit\'s blade is not slower');
  for (const w of ['blade', 'arcblade', 'breaker']) {
    const t = swingTime(w, swingStyle(w));
    assert.ok(t >= SWING.dur.min && t <= SWING.dur.max && t < WEAPON_COMBAT[w].interval, `${w} ${t}`);
  }
  assert.ok(swingTime('arcblade', 'lunge') < swingTime('arcblade', 'stagger'), 'lunge is a quick thrust, stagger a slow blow');
  assert.equal(swingStyle('breaker'), 'heavy');
  assert.equal(swingStyle('unknown'), SWING.fallback);
});

test('every swing style winds up, strikes and recovers: starts and ends at the walking pose, peaks in between', () => {
  for (const [style, keys] of Object.entries(SWING.keys)) {
    const o = { arm: [0, 0] };
    assert.equal(sampleKeys(keys, 0, o).w, 0, style);
    assert.equal(sampleKeys(keys, 1, o).w, 0, style);
    const st = strikeTime(style);
    const wind = sampleKeys(keys, st - 0.12, { arm: [0, 0] }), hit = sampleKeys(keys, st, { arm: [0, 0] });
    assert.ok(wind.w > 0.9 && hit.w > 0.9, style);
    assert.ok(hit.lean > wind.lean, `${style}: leans into the blow`);
    // the strike is the fastest part: the shoulder moves more in the 0.1 before the strike than in the 0.1 after the key before
    const a = sampleKeys(keys, st - 0.1, { arm: [0, 0] }).arm[0], b = sampleKeys(keys, st, { arm: [0, 0] }).arm[0];
    assert.ok(Math.abs(b - a) > 0.15, `${style} strike speed`);
    let prev = 0;
    for (let k = 0; k <= 1.0001; k += 0.02) { const w = sampleKeys(keys, k, { arm: [0, 0] }).w; assert.ok(Number.isFinite(w) && w >= -1e-9 && w <= 1 + 1e-9); prev = w; }
    assert.ok(prev < 0.05);
  }
});

test('the layer plays a swing for its time and then leaves the pose alone', () => {
  const L = new ActionLayer('terran'), base = pose();
  L.swing('blade');
  const dur = L.sw.dur;
  let moved = false;
  for (let t = 0; t < dur + 0.1; t += 1 / 60) { L.update(1 / 60); const p = L.apply(clonePose(base)); if (Math.abs(p.arms[1].shoulder - base.arms[1].shoulder) > 0.5) moved = true; }
  assert.ok(moved && !L.sw);
  assert.deepEqual(L.apply(clonePose(base)).arms[1], base.arms[1]);
});

test('every second swing turns the chest the other way', () => {
  const L = new ActionLayer('terran'), peak = () => { L.update(0); let best = 0; for (let t = 0; t < L.sw.dur; t += 0.01) { L.sw.t = t; const y = L.apply(pose()).chestYaw; if (Math.abs(y) > Math.abs(best)) best = y; } return best; };
  L.swing('blade'); const a = peak();
  L.swing('blade'); const b = peak();
  assert.ok(Math.sign(a) !== Math.sign(b) && Math.abs(b) < Math.abs(a));
});

test('recoil: a kick scaled by weapon that settles back, stacking under a cap', () => {
  const s = { x: 0, v: 0 };
  const L = new ActionLayer('terran');
  L.recoil('pistol'); const pistol = L.spring.x;
  L.reset(); L.recoil('rail'); assert.ok(L.spring.x > pistol * 2, 'a rail kicks harder than a pistol');
  L.reset(); L.recoil('mender'); assert.equal(L.spring.x, 0, 'no recoil for the mender');
  L.reset(); for (let i = 0; i < 20; i++) L.recoil('carbine');
  assert.ok(L.spring.x <= RECOIL.weapons.carbine.kick * RECOIL.cap + 1e-9);
  s.x = 0.1;
  let peakBack = 0;
  for (let t = 0; t < 1; t += 1 / 60) { stepSpring(s, 1 / 60); peakBack = Math.max(peakBack, Math.abs(s.x)); }
  assert.ok(Math.abs(s.x) < 0.001 && peakBack <= 0.1 + 1e-9, 'settles within a second without growing');
  // stable at a long frame too
  const q = { x: 0.1, v: 0 }; stepSpring(q, 0.25); assert.ok(Math.abs(q.x) < 0.1);
});

test('flinch: amplitude grows with the damage fraction, the envelope rises fast and is gone by dur', () => {
  assert.ok(flinchAmp(0.02) >= FLINCH.min - 1e-9 && flinchAmp(0.02) < flinchAmp(0.1) && flinchAmp(0.1) < flinchAmp(0.3));
  assert.ok(Math.abs(flinchAmp(2) - FLINCH.max) < 1e-9);
  assert.equal(flinchEnv(0), 0);
  assert.ok(Math.abs(flinchEnv(FLINCH.attack) - 1) < 1e-9);
  assert.ok(flinchEnv(0.2) < flinchEnv(0.1));
  assert.equal(flinchEnv(FLINCH.dur), 0);
});

test('a flinch pushes away from the attacker, never touches the legs, and ends', () => {
  const L = new ActionLayer('terran'), base = pose();
  L.flinch(0.3, 0, 1);                              // attacker in front
  L.update(FLINCH.attack);
  const p = L.apply(clonePose(base));
  assert.ok(p.lean < base.lean, 'front hit: torso rocks back');
  assert.deepEqual(p.legs, base.legs);
  L.reset(); L.flinch(0.3, 0, -1); L.update(FLINCH.attack);
  assert.ok(L.apply(clonePose(base)).lean > base.lean, 'hit from behind: torso pitches forward');
  L.update(FLINCH.dur);
  assert.ok(!L.fl && !L.active);
  // a smaller hit does not cut a bigger one short
  L.flinch(0.3, 0, 1); L.update(0.05); const t0 = L.fl.t; L.flinch(0.01, 0, 1); assert.equal(L.fl.t, t0);
});

test('fall direction is away from the attacker in the body frame', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  let d = fallDirection(0, 0, 5);                   // facing +z, attacker in front: falls backwards
  assert.ok(near(d[0], 0) && near(d[1], -1));
  d = fallDirection(0, 0, -5); assert.ok(near(d[1], 1), 'shot in the back: falls forward');
  d = fallDirection(Math.PI, 0, 5);                 // turned around: the attacker is behind it
  assert.ok(near(d[1], 1));
  assert.deepEqual(fallDirection(0.3, 0, 0), DEATH.fallback, 'unknown attacker: onto the back');
  const l = toLocal(Math.PI / 2, 1, 0); assert.ok(near(l[0], 0) && near(l[1], 1));
});

test('death curves: nothing before the delay, accelerating fall to lying, small rebound, then it holds; races differ', () => {
  const P = deathParams('terran');
  assert.equal(fallCurve(0, P), 0);
  assert.equal(fallCurve(P.delay, P), 0);
  const mid = fallCurve(P.delay + P.fall / 2, P);
  assert.ok(mid < 0.3, 'gravity: slow at first');
  assert.ok(Math.abs(fallCurve(P.delay + P.fall, P) - 1) < 1e-9);
  for (let t = P.delay + P.fall; t < 3; t += 0.01) { const f = fallCurve(t, P); assert.ok(f <= 1 + 1e-9 && f >= 1 - P.bounce - 1e-9); }
  assert.ok(Math.abs(fallCurve(3, P) - 1) < 1e-3, 'holds');
  assert.equal(buckleCurve(0, P), 0); assert.equal(buckleCurve(P.buckle, P), 1);
  const g = deathParams('graven'), k = deathParams('kestrel'), lu = deathParams('lumen');
  assert.ok(g.fall > P.fall && lu.fall > P.fall && k.fall < P.fall);
  assert.ok(fallCurve(P.delay + P.fall * 0.9, P) > fallCurve(P.delay + P.fall * 0.9, g), 'the Graven is still going down when the Terran is nearly there');
});

test('the dead layer folds the frozen pose down and keeps it', () => {
  const L = new ActionLayer('terran'), base = pose();
  L.die([0, -1], base);
  const out = clonePose(base);
  L.update(2);
  L.applyDeath(out);
  assert.ok(out.legs[0].knee > 0.5 && out.legs[0].hip < base.legs[0].hip);
  assert.ok(Math.abs(L.view.tilt - DEATH.default.end) < DEATH.default.bounce * DEATH.default.end + 1e-6);
  L.update(1); assert.ok(L.dead);
  L.reset(); assert.ok(!L.dead && L.view.tilt === 0);
});
