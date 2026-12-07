// The damage-direction indicator (F.1): a short arc around the soldier, not a screen-wide curve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAMAGE_DIR, damageAngle, damageCenter } from '../client/src/damage-dir.js';

test('the arc points toward the attacker relative to the facing', () => {
  const pos = { x: 0, z: 0 };
  assert.ok(Math.abs(damageAngle(pos, 0, [0, -10])) < 1e-9, 'in front (yaw 0 faces -z): top of the ring');
  assert.ok(Math.abs(Math.abs(damageAngle(pos, 0, [0, 10])) - Math.PI) < 1e-9, 'behind: bottom');
  const right = damageAngle(pos, 0, [10, 0]), left = damageAngle(pos, 0, [-10, 0]);
  assert.ok(Math.abs(Math.abs(right) - Math.PI / 2) < 1e-9 && Math.abs(right + left) < 1e-9, 'sides mirror each other');
});

test('the ring sits on the soldier in third person, mid-screen only in first person', () => {
  assert.deepEqual(damageCenter(false, { x: 640, y: 430 }, 1280, 720), { x: 640, y: 430 });
  assert.deepEqual(damageCenter(true, { x: 640, y: 430 }, 1280, 720), { x: 640, y: 360 });
  assert.deepEqual(damageCenter(false, null, 1280, 720), { x: 640, y: 360 });
});

test('the ring is small and a partial arc, and the stylesheet agrees (no 260 px half circle across the view)', () => {
  assert.ok(DAMAGE_DIR.size <= 180 && DAMAGE_DIR.spanDeg < 120);
  const css = readFileSync(new URL('../client/style.css', import.meta.url), 'utf8');
  const rule = css.match(/#dmg-dir \{[^}]*\}/)[0];
  assert.ok(rule.includes(`width: ${DAMAGE_DIR.size}px`) && rule.includes(`${DAMAGE_DIR.spanDeg}deg`), rule);
  assert.ok(!/260px/.test(rule));
});
