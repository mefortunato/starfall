// Track Q.2: the Quaternius soldier is the default body of every race, and its numbers are consistent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Q_LOOK_BY_RACE, Q_LOOKS, Q_RACE_SHAPE, Q_CLIPS, Q_MOTION, Q_GAIT, Q_ACTION, Q_DEATH, Q_RETARGET } from '../client/src/q-character-data.js';
import { RACE_IDS } from '../shared/races.js';
import { GAIT_LOOKS } from '../client/src/anim-data.js';
import { SWING, DEATH } from '../client/src/action-anim-data.js';
import { qcharEnabled, makeCharacter } from '../client/src/q-character.js';

test('every race has a Quaternius look and a body shape', () => {
  for (const id of RACE_IDS) {
    assert.ok(Q_LOOKS[Q_LOOK_BY_RACE[id]], `look of ${id}`);
    const s = Q_RACE_SHAPE[id];
    for (const k of ['w', 'arms', 'legs']) assert.ok(s[k] > 0.8 && s[k] < 1.3, `${id}.${k} ${s[k]}`);
  }
});

test('every gait look has a cadence, and the clip speeds are ordered', () => {
  for (const l of GAIT_LOOKS) assert.ok(Q_GAIT[l]?.cadence > 0.8 && Q_GAIT[l].cadence < 1.4);
  assert.ok(Q_GAIT.sprinter.cadence === 1, 'the default Sprinter look plays the clips at the measured speed');
  const n = Q_MOTION.nominal;
  assert.ok(n.walk < n.jog && n.jog < n.sprint);
  assert.ok(Q_MOTION.turnStop < Q_MOTION.turnStart && Q_MOTION.turnStart < Q_MOTION.maxTwist);
});

test('the clips the character plays are named, and the retarget map covers the limbs the layers drive', () => {
  for (const id of ['idle', 'walk', 'jog', 'sprint', 'jumpStart', 'jumpLoop', 'jumpLand', 'melee', 'meleeIdle', 'hit', 'death', 'aim', 'aimUp', 'aimDown']) assert.ok(Q_CLIPS[id], id);
  assert.ok(Q_CLIPS[Q_ACTION.swingClip]);
  const targets = new Set(Object.values(Q_RETARGET));
  for (const b of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'upperarm_l', 'upperarm_r', 'hand_r', 'thigh_l', 'foot_r']) assert.ok(targets.has(b), b);
});

test('action layer shares add up and the swing, death and flinch data it reads exist', () => {
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.ok(Math.abs(sum(Q_ACTION.lean) - 1) < 1e-9 && Math.abs(sum(Q_ACTION.yaw) - 1) < 1e-9);
  assert.ok(Q_ACTION.span[0] >= 0 && Q_ACTION.span[1] <= 1 && Q_ACTION.span[0] < Q_ACTION.span[1]);
  assert.ok(SWING.keys.slash && DEATH.default.fall > 0 && Q_DEATH.fit > 0);
  assert.ok(Math.hypot(...Q_DEATH.clipFall) > 0.99);
});

test('the Quaternius body is the default; ?oldchar and starfall.qchar=0 switch to the old one (no browser: the default holds)', () => {
  assert.equal(qcharEnabled(), true);
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    assert.equal(qcharEnabled(), true);
    store.set('starfall.qchar', '0'); assert.equal(qcharEnabled(), false);
    store.set('starfall.qchar', '1'); assert.equal(qcharEnabled(), true);
    globalThis.location = { search: '?oldchar' }; assert.equal(qcharEnabled(), false);
    globalThis.location = { search: '?qchar&x' }; store.set('starfall.qchar', '0'); assert.equal(qcharEnabled(), true);
  } finally { delete globalThis.localStorage; delete globalThis.location; }
  assert.equal(typeof makeCharacter, 'function');
});
