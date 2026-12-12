// Control Fields client look (P3.5): type -> look / icon mapping, the banner queue and the banner texts, the cues, and the tower
// models (one distinct, non-empty silhouette per type, built from shared geometry).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, LOOKS, ICONS, BANNER, BANNER_KINDS, lookOf, typeName, iconSvg, bannerForMessage, contestedBanner, BannerQueue, cueOf } from '../client/src/fields-view-data.js';
import { buildTowerGeometry, createFieldsKit } from '../client/src/fields-view.js';
import { CUES, RECIPES, recipeLength } from '../client/src/sfx-data.js';
import { FIELDS } from '../shared/game/fields-data.js';

test('every field type has a look, an icon and a name', () => {
  assert.deepEqual([...TYPES].sort(), [...FIELDS.types].sort());
  const icons = new Set();
  for (const ty of FIELDS.types) {
    const look = lookOf(ty);
    assert.equal(look, LOOKS[ty]);
    assert.ok(ICONS[look.icon], `${ty} icon`);
    icons.add(ICONS[look.icon]);
    assert.ok(typeName(ty) && typeName(ty) !== 'Field');
    assert.match(iconSvg(ty), /^<svg[^>]*><path[^>]*d="M/);
  }
  assert.equal(icons.size, FIELDS.types.length, 'icons are distinct');
  assert.equal(lookOf('nope'), LOOKS.flux, 'an unknown type falls back, never throws');
});

test('the banner queue stacks newest first, drops repeats, expires and keeps the important ones', () => {
  const q = new BannerQueue();
  const mk = (kind, key) => ({ kind, key, title: key, sub: '', type: 'flux', team: -1 });
  assert.ok(q.push(mk('warn', 'a'), 0));
  assert.equal(q.push(mk('warn', 'a'), 0.5), null, 'a repeat within the gap is dropped');
  assert.ok(q.push(mk('open', 'b'), 1));
  assert.deepEqual(q.items.map((i) => i.key), ['b', 'a']);
  assert.equal(q.push({ kind: 'bogus', key: 'z' }, 1), null, 'unknown kinds are ignored');
  q.push(mk('captured', 'c'), 2);
  q.push(mk('lost', 'd'), 3);
  assert.equal(q.items.length, BANNER.max);
  assert.ok(!q.items.some((i) => i.key === 'a'), 'the lowest priority (warn) made room');
  assert.equal(q.push(mk('warn', 'e'), 4), null, 'a low priority banner cannot evict a better one from a full stack');
  assert.equal(q.prune(2.5 + BANNER_KINDS.open.ttl), true);
  assert.ok(!q.items.some((i) => i.key === 'b'));
  q.prune(1e6);
  assert.equal(q.items.length, 0);
  // The same thing a bit later replaces the old banner instead of stacking.
  const r = new BannerQueue();
  r.push(mk('warn', 'k'), 0);
  r.push(mk('warn', 'k'), 3);
  assert.equal(r.items.length, 1);
});

test('banner texts: warning, open, captured, lost, taken and contested', () => {
  const fields = { 0: { name: 'Zenith Reach', type: 'uplink', owner: 1 }, 1: { name: 'Cairn Reach', type: 'salvage', owner: 0 }, 2: { name: 'Spire Reach', type: 'hive', owner: -1 } };
  const ctx = { mine: 0, field: (n) => fields[n] ?? null, teamName: (t) => (t === 0 ? 'Aurex' : 'Unbound') };
  assert.deepEqual(bannerForMessage({ k: 'ann', f: [0], in: 30, w: 'field' }, ctx), { kind: 'warn', key: 'warn:0', title: 'Zenith Reach opens soon', sub: 'Window opens in 30 s', type: 'uplink', team: -1 });
  const all = bannerForMessage({ k: 'ann', f: [0, 1, 2], in: 90, w: 'opening' }, ctx);
  assert.equal(all.type, null);
  assert.match(all.sub, /1:30/);
  assert.equal(bannerForMessage({ k: 'open', f: [1], left: 90 }, ctx).kind, 'open');
  assert.match(bannerForMessage({ k: 'open', f: [0, 1], left: 90 }, ctx).title, /Control Fields open/);
  assert.equal(bannerForMessage({ k: 'flip', f: 0, o: 0, from: 1 }, ctx).kind, 'captured');
  const lost = bannerForMessage({ k: 'flip', f: 1, o: 1, from: 0 }, ctx);
  assert.equal(lost.kind, 'lost');
  assert.match(lost.sub, /Unbound/);
  assert.equal(bannerForMessage({ k: 'flip', f: 2, o: 1, from: -1 }, ctx).kind, 'enemy', 'the enemy took a neutral field');
  assert.equal(bannerForMessage({ k: 'ext', f: 1, left: 30 }, ctx).kind, 'contested');
  assert.equal(bannerForMessage({ k: 'close', f: [1], o: 0 }, ctx), null);
  assert.equal(bannerForMessage({ k: 'flip', f: 9, o: 0 }, ctx), null, 'an unknown field makes no banner');
  assert.equal(contestedBanner({ n: 4, name: 'X', type: 'flux' }).key, 'con:4');
});

test('every banner kind has a cue that exists with a short recipe', () => {
  for (const kind of Object.keys(BANNER_KINDS)) {
    const cue = cueOf(kind);
    assert.ok(CUES[cue], `${kind} -> ${cue}`);
    assert.ok(recipeLength(RECIPES[CUES[cue]]) <= 1.2, `${cue} is short`);
  }
  assert.ok(CUES['field.tick']);
});

test('each tower type builds its own non-empty model within the footprint, with shared geometry per type', () => {
  const sizes = new Set();
  for (const ty of FIELDS.types) {
    const g = buildTowerGeometry(ty);
    assert.ok(g.body.attributes.position.count > 100, `${ty} body`);
    assert.ok(g.accent.attributes.position.count > 20, `${ty} accent`);
    const b = g.body.boundingBox;
    assert.ok(b.max.y > 8 && b.max.y < 15.5, `${ty} height ${b.max.y}`);
    assert.ok(Math.max(b.max.x, b.max.z, -b.min.x, -b.min.z) < 4.6, `${ty} footprint`);
    sizes.add(`${g.body.attributes.position.count}:${g.accent.attributes.position.count}`);
  }
  assert.equal(sizes.size, FIELDS.types.length, 'five different models');
  assert.ok(buildTowerGeometry('flux').spinAccent && buildTowerGeometry('uplink').spinBody, 'flux crown and uplink dish turn');
  const kit = createFieldsKit();
  assert.equal(kit.geometry('hive'), kit.geometry('hive'), 'cached per type');
  assert.equal(kit.geometry('???'), kit.geometry('flux'), 'unknown type draws as flux');
  kit.dispose();
});
