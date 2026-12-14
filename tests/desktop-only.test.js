import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowDesktopOnly, DESKTOP_ONLY } from '../client/src/desktop-only-data.js';

const p = (q = '') => new URLSearchParams(q);
const base = { coarse: true, anyFine: false, webdriver: false, params: p(), stored: false };

test('a touch-only device sees the notice; a desktop or a tablet with a mouse does not', () => {
  assert.equal(shouldShowDesktopOnly(base), true);
  assert.equal(shouldShowDesktopOnly({ ...base, coarse: false, anyFine: true }), false);
  assert.equal(shouldShowDesktopOnly({ ...base, anyFine: true }), false);
});

test('"Try anyway" (stored), ?touch and automated browsers skip it; ?desktoponly forces it', () => {
  assert.equal(shouldShowDesktopOnly({ ...base, stored: true }), false);
  assert.equal(shouldShowDesktopOnly({ ...base, params: p('?touch') }), false);
  assert.equal(shouldShowDesktopOnly({ ...base, webdriver: true }), false);
  assert.equal(shouldShowDesktopOnly({ ...base, coarse: false, anyFine: true, webdriver: true, params: p(`?${DESKTOP_ONLY.forceParam}`) }), true);
});
