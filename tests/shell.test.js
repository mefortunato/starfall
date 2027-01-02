// The front end shell: the menu opens on the home screen, the app can be installed, and the loading screen has its tips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { LOADING } from '../client/src/shell/loading-data.js';
import { RECIPES } from '../client/src/sfx-data.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the app manifest is whole and its icons exist', () => {
  const m = JSON.parse(read('client/public/manifest.webmanifest'));
  assert.equal(m.display, 'fullscreen');
  for (const icon of m.icons) assert.ok(existsSync(new URL(`../client/public${icon.src}`, import.meta.url)), icon.src);
  assert.match(read('client/index.html'), /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(read('server/app.js'), /application\/manifest\+json/);
});

test('the menu has every page the home list and the scripts reach', () => {
  const html = read('client/index.html');
  for (const view of ['home', 'play', 'soldier', 'gear', 'career', 'friends', 'replays', 'guide', 'news', 'settings']) assert.ok(html.includes(`data-view="${view}"`), view);
});

test('the loading screen has tips and the menu has its sounds', () => {
  assert.ok(LOADING.tips.length >= 3 && LOADING.tips.every(Boolean));
  assert.ok(RECIPES['ui.hover'] && RECIPES['ui.click']);
});
