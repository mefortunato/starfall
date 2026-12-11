import test from 'node:test';
import assert from 'node:assert/strict';
import { warpY, fitRatio } from '../client/src/race-fit.js';
import { RACE_FIT } from '../client/src/race-fit-data.js';
import { COAT } from '../client/src/coat-data.js';
import { coatOffsets, swayTarget, springStep, legZ, skirtIndex } from '../client/src/coat.js';

test('warpY is continuous, monotonic, and shifts the body above the hip by the leg change', () => {
  const k = 0.5, h = 1.2, tk = 0.9, sk = 1.12;
  assert.equal(warpY(0, k, h, tk, sk), 0);
  assert.ok(Math.abs(warpY(k - 1e-9, k, h, tk, sk) - warpY(k + 1e-9, k, h, tk, sk)) < 1e-6);
  assert.ok(Math.abs(warpY(h - 1e-9, k, h, tk, sk) - warpY(h + 1e-9, k, h, tk, sk)) < 1e-6);
  let prev = -1;
  for (let y = 0; y <= 2.2; y += 0.05) { const w = warpY(y, k, h, tk, sk); assert.ok(w > prev); prev = w; }
  assert.ok(Math.abs(warpY(2, k, h, tk, sk) - (2 + k * (sk - 1) + (h - k) * (tk - 1))) < 1e-9);
});

test('the race fits bring thigh/shin to about 1 and keep the hip height within 3 cm', () => {
  // rest lengths of the shipped models (artifacts/stepM2/v3/m3f-before/proportions.json, metres at model scale 1.08)
  const rest = { lumen: [0.71, 0.582, 1.389], graven: [0.741, 0.626, 1.469] };
  for (const [race, [thigh, shin, hip]] of Object.entries(rest)) {
    const f = RACE_FIT[race];
    const r = fitRatio(thigh, shin, f.thighK, f.shinK);
    assert.ok(r > 0.95 && r < 1.1, `${race} ratio ${r}`);
    assert.ok(Math.abs(thigh * f.thighK + shin * f.shinK - (thigh + shin)) < 0.03, `${race} leg length`);
    assert.ok(hip > 0);
  }
  // Lumen's model (2.58 m) is brought next to its 2.1 m hitbox
  assert.ok(2.584 * RACE_FIT.lumen.scale < 2.1 * 1.1);
});

const P = COAT.lumen;
const geo = { R: P.rings, N: P.segments, waistY: P.waistUp, hemY: -0.75 };
const still = [{ a: 0, kf: 0 }, { a: 0, kf: 0 }];

test('coat: legs push the front and back panels clear, sides stay put', () => {
  const out = new Float32Array(geo.R * geo.N * 3), base = new Float32Array(out.length);
  coatOffsets(P, geo, still, 0.55, { x: 0, z: 0 }, 0, 0, base);
  coatOffsets(P, geo, [{ a: 0.8, kf: 0.3 }, { a: -0.5, kf: 1.2 }], 0.55, { x: 0, z: 0 }, 0, 0, out);
  const last = (geo.R - 1) * geo.N * 3;                  // hem ring, segment 0 = front
  assert.ok(out[last + 2] > base[last + 2] + 0.1);        // front pushed forward
  const back = last + (geo.N / 2) * 3;
  assert.ok(out[back + 2] < base[back + 2] - 0.05);       // back pushed back
  const side = last + Math.floor(geo.N / 4) * 3;
  assert.ok(Math.abs(out[side] - base[side]) < 1e-6);     // side x unchanged
  for (const v of out) assert.ok(Number.isFinite(v));
});

test('coat: the hem lags the velocity and the spring settles', () => {
  const [tx, tz] = swayTarget(0, 8, P);
  assert.ok(tz < 0 && tz >= -P.maxSway);
  const s = { x: 0, z: 0, vx: 0, vz: 0 };
  for (let i = 0; i < 600; i++) springStep(s, tx, tz, 1 / 60, P);
  assert.ok(Math.abs(s.z - tz) < 0.01);
  for (let i = 0; i < 600; i++) springStep(s, 0, 0, 1 / 60, P);
  assert.ok(Math.hypot(s.x, s.z) < 0.01);
});

test('coat: helpers', () => {
  assert.ok(Math.abs(legZ(0.3, 0.5, 0, 0.55) - Math.sin(0.5) * 0.3) < 1e-9);
  assert.ok(legZ(0.9, 0.5, 1, 0.55) < Math.sin(0.5) * 0.55 + 1e-9 + 0.4);
  assert.equal(skirtIndex(3, 5).length, 2 * 5 * 6);
});
