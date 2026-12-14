// A.2 client aim mode: the pure parts (key mapping per mode, hit merging, crosshair and fire gating, the lobby option).
import test from 'node:test';
import assert from 'node:assert/strict';
import { aimHelp, keyMap, wantedMode, toggleBlock, refusalText, shouldFire, nextShotAt, swingEnd, crosshairState, HitMerger, markerKind, wireDir } from '../client/src/aim-ui-logic.js';
import { AIM_UI, AIM_KEY } from '../client/src/aim-ui-data.js';
import { comboLabel, COMMAND, defaultBindings, matches, comboOf, commandFor } from '../client/src/keybinds.js';
import { MENU_KEY } from '../client/src/command-ui-data.js';
import { AIM } from '../shared/game/aim-data.js';
import { OPTIONS, DEFAULT_SETTINGS } from '../client/src/lobby-data.js';

test('key mapping: A and D turn in tab mode, strafe in aim mode (or with the right button)', () => {
  assert.deepEqual(keyMap(false, false), { turnKeys: 'turn', mouseLook: 'none' });
  assert.deepEqual(keyMap(false, true), { turnKeys: 'strafe', mouseLook: 'held' });
  assert.deepEqual(keyMap(true, false), { turnKeys: 'strafe', mouseLook: 'always' });
  assert.deepEqual(keyMap(true, true), { turnKeys: 'strafe', mouseLook: 'always' });
});

test('the aim key is a rebindable command that does not clash with the command menu', () => {
  assert.equal(AIM_KEY, 'Alt+Backquote');
  assert.deepEqual(COMMAND.aimMode.def, [AIM_KEY, null]);
  assert.equal(COMMAND.commandMenu.def[0], MENU_KEY);
  const b = defaultBindings();
  const alt = { code: 'Backquote', altKey: true, ctrlKey: false, shiftKey: false };
  const bare = { code: 'Backquote', altKey: false, ctrlKey: false, shiftKey: false };
  assert.equal(comboOf(alt), 'Alt+Backquote');
  assert.ok(matches(b, 'aimMode', alt));
  assert.ok(!matches(b, 'aimMode', bare));
  assert.equal(commandFor(b, alt), 'aimMode');
  assert.equal(commandFor(b, bare), 'commandMenu');
});

test('toggle: the wanted mode, and what the match option allows', () => {
  assert.equal(wantedMode(false, null), true);
  assert.equal(wantedMode(true, null), false);
  assert.equal(wantedMode(false, { to: true }), false, 'a second press cancels the switch in progress');
  assert.equal(wantedMode(true, { to: false }), true);
  assert.equal(toggleBlock('choice'), null);
  assert.equal(toggleBlock('tab'), AIM_UI.text.notAllowedTab);
  assert.equal(toggleBlock('aim'), AIM_UI.text.notAllowedAim);
  assert.equal(toggleBlock('choice', 'commander'), AIM_UI.text.refused.role);
  for (const r of ['forced', 'role', 'casting', 'same']) assert.equal(refusalText(r), AIM_UI.text.refused[r]);
  assert.equal(refusalText('?'), AIM_UI.text.refusedFallback);
});

test('firing: hold for automatic weapons, one shot per click otherwise, nothing while paused or switching', () => {
  const base = { on: true, soldier: true, lookOk: true, pending: false, held: false, auto: false, edge: false, ready: true };
  assert.equal(shouldFire(base), false);
  assert.equal(shouldFire({ ...base, edge: true }), true, 'a click fires a single-fire weapon');
  assert.equal(shouldFire({ ...base, held: true }), true, 'holding repeats every weapon, single-fire and melee too');
  assert.equal(shouldFire({ ...base, auto: true, held: true }), true);
  assert.equal(shouldFire({ ...base, auto: true, edge: true }), true);
  assert.equal(shouldFire({ ...base, auto: true, held: true, ready: false }), false, 'rate, ammo and reload gate it');
  assert.equal(shouldFire({ ...base, held: true, ready: false }), false, 'held while reloading: nothing goes out');
  assert.equal(shouldFire({ ...base, held: true, lookOk: false }), false, 'held with the pointer lock lost: stops');
  assert.equal(shouldFire({ ...base, held: true, pending: true }), false, 'held during a mode switch: stops');
  assert.equal(shouldFire({ ...base, held: true, on: false }), false, 'held after leaving aim mode: stops');
  assert.equal(shouldFire({ ...base, edge: true, lookOk: false }), false, 'a lost pointer lock pauses firing');
  assert.equal(shouldFire({ ...base, edge: true, pending: true }), false, 'no shots during a mode switch');
  assert.equal(shouldFire({ ...base, edge: true, on: false }), false);
  assert.equal(shouldFire({ ...base, edge: true, soldier: false }), false);
});

test('crosshair state', () => {
  const s = { on: true, lookOk: true, pending: false, reloading: false, ammo: 10 };
  assert.equal(crosshairState({ ...s, on: false }), 'off');
  assert.equal(crosshairState({ ...s, pending: true }), 'switching');
  assert.equal(crosshairState({ ...s, lookOk: false }), 'paused');
  assert.equal(crosshairState({ ...s, reloading: true }), 'reloading');
  assert.equal(crosshairState({ ...s, ammo: 0 }), 'empty');
  assert.equal(crosshairState({ ...s, ammo: Infinity }), 'ready');
  assert.equal(crosshairState({ ...s, ammo: undefined }), 'ready');
});

test('hit merging: the pellets of one scatter shot become one feedback', () => {
  const m = new HitMerger(70);
  for (let i = 0; i < 5; i++) m.push({ a: 'p1', v: 'p2', w: 'scatter', r: 1, n: 6 }, 1000 + i);
  m.push({ a: 'p1', v: 'p2', w: 'scatter', r: 2, n: 9, head: 1 }, 1005);
  m.push({ a: 'p1', v: 'p3', w: 'scatter', r: 1, n: 7 }, 1006);
  assert.deepEqual(m.take(1030), [], 'still inside the window');
  const out = m.take(1100);
  assert.equal(out.length, 2);
  const g2 = out.find((g) => g.v === 'p2');
  assert.equal(g2.pellets, 6);
  assert.equal(g2.n, 39);
  assert.equal(g2.head, true);
  assert.equal(g2.r, 2);
  assert.equal(out.find((g) => g.v === 'p3').head, false);
  assert.deepEqual(m.take(5000), [], 'taken groups are gone');
  assert.equal(markerKind(g2, false), 'head');
  assert.equal(markerKind(g2, true), 'kill');
  assert.equal(markerKind(out.find((g) => g.v === 'p3'), false), 'hit');
});

test('the wire direction is a unit vector the server accepts', () => {
  const d = wireDir([3, 4, 12]);
  assert.ok(Math.abs(Math.hypot(...d) - 1) < AIM.dirSlack);
  assert.deepEqual(wireDir([0, 0, -2]), [0, 0, -1]);
});

test('the lobby and solo form offer the combat option with the server default', () => {
  assert.deepEqual(OPTIONS.combat.map(([id]) => id), AIM.settings);
  assert.equal(DEFAULT_SETTINGS.combat, AIM.defaultSetting);
  assert.deepEqual(OPTIONS.combat.map(([, label]) => label), ['Player choice', 'Tab-target only', 'Aim only']);
});

test('aim-mode hint line: live bindings, unbound keys dropped', () => {
  const b = defaultBindings();
  assert.equal(aimHelp(b, comboLabel), 'Mouse look · LMB fire · A/D strafe · Alt+` tab mode · R reload · 1-9 actions · Esc release mouse');
  b.aimMode = ['KeyV', null]; b.turnLeft = ['KeyJ', null];
  assert.match(aimHelp(b, comboLabel), /J\/D strafe · V tab mode/);
  b.aimMode = [null, null];
  assert.doesNotMatch(aimHelp(b, comboLabel), /tab mode/);
});

test('kill attribution window is data', () => {
  assert.ok(AIM_UI.killAttributeMs > 0 && AIM_UI.killAttributeMs < 2000);
});

test('hold repeat: shots are spaced by the weapon interval (and the fire-rate stat) plus the margin, never closer', () => {
  const interval = 0.5;
  let t = 10, at = 0, shots = [];
  for (let k = 0; k < 600; k++, t += 1 / 60) {          // a 60 fps frame loop with the button held
    if (shouldFire({ on: true, soldier: true, lookOk: true, pending: false, held: true, edge: false, ready: t >= at })) {
      shots.push(t); at = nextShotAt(t, interval, 1);
    }
  }
  assert.ok(shots.length >= 18 && shots.length <= 20, `10 s at 0.5 s: ${shots.length}`);
  for (let i = 1; i < shots.length; i++) assert.ok(shots[i] - shots[i - 1] >= interval, 'never faster than the server rate');
  assert.ok(Math.abs(nextShotAt(0, 1, 2, 0) - 0.5) < 1e-9, 'the fire-rate stat shortens the wait');
});

test('a melee swing end is range metres along the view, so a whiff still has a swish', () => {
  assert.deepEqual(swingEnd([1, 2, 3], [0, 0, -1], 3), [1, 2, 0]);
});
