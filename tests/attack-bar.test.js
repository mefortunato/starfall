// A.6 attack timing bar: pure state, timings, reload and option persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeArsenal, consume, startReload } from '../shared/game/arsenal.js';
import { WEAPONS } from '../shared/game/data.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { nextShotAt } from '../client/src/aim-ui-logic.js';
import { ATTACK_BAR_OPTION } from '../client/src/attack-bar-data.js';
import {
  loadAttackBarOption,
  saveAttackBarOption,
  shotInterval,
  reloadDuration,
  computeAttackBarState,
} from '../client/src/attack-bar-logic.js';

function memoryStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
  };
}

test('settings toggle defaults to on and persists', () => {
  const st = memoryStore();
  assert.equal(loadAttackBarOption(st), true);
  saveAttackBarOption(false, st);
  assert.equal(st.getItem(ATTACK_BAR_OPTION.key), '0');
  assert.equal(loadAttackBarOption(st), false);
  saveAttackBarOption(true, st);
  assert.equal(loadAttackBarOption(st), true);
  assert.equal(loadAttackBarOption(null), true);
});

test('shotInterval and reloadDuration include fireRate and reload stats', () => {
  const a = makeArsenal({ primary: 'rail' }, { fireRate: 1.25, reload: 0.8, magazine: 1 });
  assert.ok(Math.abs(shotInterval('rail', a) - WEAPON_COMBAT.rail.interval / 1.25) < 1e-9);
  assert.ok(Math.abs(reloadDuration('rail', a) - WEAPONS.rail.reload * 0.8) < 1e-9);
});

test('visibility: hidden when disabled, dead, or non-soldier; idle shows ready', () => {
  const a = makeArsenal({ primary: 'launcher' });
  const base = { enabled: true, mode: 'soldier', alive: true, arsenal: a, now: 10 };
  assert.equal(computeAttackBarState({ ...base, enabled: false, aimOn: true }).visible, false);
  assert.equal(computeAttackBarState({ ...base, alive: false, aimOn: true }).visible, false);
  assert.equal(computeAttackBarState({ ...base, mode: 'commander', aimOn: true }).visible, false);
  assert.equal(computeAttackBarState({ ...base, arsenal: null, aimOn: true }).visible, false);

  const aimIdle = computeAttackBarState({ ...base, aimOn: true });
  assert.equal(aimIdle.visible, true);
  assert.equal(aimIdle.state, 'ready');
  assert.equal(aimIdle.progress, 1);
  assert.equal(computeAttackBarState({ ...base, aimOn: true, arsenal: { ...a, cur: 'blade', ammo: { ...a.ammo, blade: Infinity } } }).visible, false, 'a ready blade: nothing to show');
});

test('cooling progress matches arsenal.nextFire, and nextShotAt once the client gates its own shots', () => {
  const a = makeArsenal({ primary: 'breaker' }, { fireRate: 1.2, reload: 1, magazine: 1 });
  const t0 = 5;
  consume(a, t0);
  const mid = t0 + (a.nextFire - t0) * 0.5;
  const stEarly = computeAttackBarState({
    mode: 'soldier', alive: true, arsenal: a, now: t0 + 0.05,
    shotStart: t0, shotEnd: a.nextFire, pulseUntil: t0 + 0.16,
  });
  assert.equal(stEarly.pulse, true);

  const stMid = computeAttackBarState({
    mode: 'soldier', alive: true, arsenal: a, now: mid,
    shotStart: t0, shotEnd: a.nextFire, pulseUntil: t0 + 0.16,
  });
  assert.equal(stMid.state, 'cooling');
  assert.ok(Math.abs(stMid.progress - 0.5) < 1e-6);

  const stDone = computeAttackBarState({
    mode: 'soldier', alive: true, arsenal: a, now: a.nextFire,
    shotStart: t0, shotEnd: a.nextFire, pulseUntil: t0 + 0.16,
  });
  assert.equal(stDone.state, 'ready');
  assert.equal(stDone.progress, 1);
  assert.equal(stDone.pulse, false);

  // The client's own gate includes AIM_UI.fireMargin via nextShotAt
  const aimEnd = nextShotAt(t0, WEAPON_COMBAT.breaker.interval, 1.2);
  assert.ok(aimEnd > a.nextFire);
  const stAimBetween = computeAttackBarState({
    mode: 'soldier', alive: true, arsenal: a, now: (a.nextFire + aimEnd) / 2,
    aimOn: true, aimNextAt: aimEnd, shotStart: t0, shotEnd: aimEnd,
  });
  assert.equal(stAimBetween.state, 'cooling', 'still cooling until aimNextAt so bar and firing gate agree');
});

test('reload state tracks reload progress and finite magazine', () => {
  const a = makeArsenal({ primary: 'rail' }, { fireRate: 1, reload: 0.5, magazine: 1 });
  a.ammo.rail = 1;
  consume(a, 10); // empties mag and starts reload
  assert.equal(a.reloading, 'rail');
  const dur = reloadDuration('rail', a);
  const st = computeAttackBarState({
    mode: 'soldier', alive: true, arsenal: a, now: 10 + dur * 0.25,
  });
  assert.equal(st.visible, true);
  assert.equal(st.state, 'reloading');
  assert.equal(st.reloading, true);
  assert.equal(st.ammo, 0);
  assert.equal(st.mag, WEAPONS.rail.mag);
  assert.ok(Math.abs(st.progress - 0.25) < 1e-6);

  // Manual reload mid-mag preserves rounds left = 0? No, arsenal keeps current ammo until reload finishes
  const a2 = makeArsenal({ primary: 'carbine' });
  a2.ammo.carbine = 5;
  startReload(a2, 20);
  const st2 = computeAttackBarState({ mode: 'soldier', alive: true, arsenal: a2, now: 20.1 });
  assert.equal(st2.state, 'reloading');
  assert.equal(st2.ammo, 5);
  assert.equal(st2.mag, WEAPONS.carbine.mag);
});

test('the inactive flag follows the pointer lock', () => {
  const a = makeArsenal({ primary: 'pistol' }), at = (aimLookOk) => computeAttackBarState({ mode: 'soldier', alive: true, arsenal: a, now: 10, aimOn: true, aimLookOk });
  assert.equal(at(false).inactive, true);
  assert.equal(at(true).inactive, false);
});
