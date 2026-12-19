// The in-match game menu (Esc): when Esc opens it, and the solo pause it relies on (client/src/game-menu-data.js, net.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MENU, escOpensMenu, menuPauses } from '../client/src/game-menu-data.js';
import { startSolo } from '../client/src/net.js';

const esc = (s = {}) => escOpensMenu({ mode: 'soldier', chatting: false, typing: false, consumed: false, open: false, ...s });

test('Esc opens the menu in play, dead and commander views when nothing else used it', () => {
  assert.equal(esc(), true);
  assert.equal(esc({ mode: 'dead' }), true);
  assert.equal(esc({ mode: 'commander' }), true);
});

test('Esc leaves the menu shut when another handler used it, while chatting or typing, at the end screen, or when already open', () => {
  assert.equal(esc({ consumed: true }), false);   // a panel closed, an aim cleared, a build cancelled
  assert.equal(esc({ chatting: true }), false);   // Esc closes the chat line
  assert.equal(esc({ typing: true }), false);
  assert.equal(esc({ mode: 'over' }), false);     // the end screen has its own Main menu
  assert.equal(esc({ open: true }), false);       // the menu's own listener closes it
});

test('only the in-page solo match pauses', () => {
  assert.equal(menuPauses({ online: true, send() {} }), false);
  assert.equal(menuPauses({ online: false, setPaused() {} }), true);
  assert.equal(menuPauses(null), false);
  assert.ok(GAME_MENU.leaveConfirmMs > 0);
  for (const k of ['title', 'resume', 'settings', 'howTo', 'report', 'leave', 'leaveSure']) assert.ok(GAME_MENU.text[k], k);
});

test('a paused solo match does not advance, and resumes without a burst of catch-up ticks', async () => {
  const net = await startSolo({ seed: 7, soldiers: 2, skill: 0.5, settings: {} }, () => {});
  try {
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(net.match.time > 0, 'the match runs');
    net.setPaused(true);
    assert.equal(net.paused, true);
    await new Promise((r) => setTimeout(r, 60)); // let a timer callback that was already due finish
    const held = net.match.time;
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(net.match.time, held, 'no time passes while paused');
    net.setPaused(false);
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(net.match.time > held, 'time passes again');
    assert.ok(net.match.time - held < 0.4, `no catch-up for the paused time (${(net.match.time - held).toFixed(2)} s)`);
  } finally { net.close(); }
});
