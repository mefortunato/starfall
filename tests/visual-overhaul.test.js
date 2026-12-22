// The visual overhaul (Track V, V.8): grass field data, preset fields, surfaces, fonts and the menu picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { PRESETS } from '../client/src/quality.js';
import { GRASS } from '../client/src/grass-data.js';
import { GrassField } from '../client/src/grass-field.js';
import { facade, membrane, moulded, organic, scanRock } from '../client/src/surface-detail.js';
import { armourDetail, armourMaterial } from '../client/src/q-armour.js';

const pub = (rel) => new URL(`../client/public${rel}`, import.meta.url);
const flat = { heightAt: () => 2 };
const field = (heightAt = flat.heightAt) => new GrassField(new THREE.Scene(), { heightAt }, { colorAt: (x, z, h, s, out) => { out[0] = 0.2; out[1] = 0.5; out[2] = 0.1; } }, () => true);

test('Low draws none of the heavy extras; every grass ring fits the scrolling ground window', () => {
  const { low } = PRESETS;
  assert.deepEqual([low.ao, low.shafts, low.grain, low.grassRings.length], [0, 0, 0, 0]);
  for (const p of Object.values(PRESETS)) for (const [radius] of p.grassRings) assert.ok(radius * 2 + GRASS.moveStep * 2 < GRASS.mapSize, `ring ${radius} m`);
});

test('the grass field makes one mesh per ring, hides for the commander and scrolls only what is new', () => {
  const f = field();
  f.setDetail(PRESETS.high);
  assert.equal(f.group.children.length, PRESETS.high.grassRings.length);
  f.update(new THREE.Vector3(0, 0, 0), 0, true);
  assert.equal(f.group.visible, false);
  let samples = 0; const real = f.sample.bind(f); f.sample = (x, z) => { samples++; real(x, z); };
  f.update(new THREE.Vector3(0, 0, 0), 0, false);
  assert.equal(samples, GRASS.mapSize ** 2);
  samples = 0; f.update(new THREE.Vector3(1, 0, 0), 0, false);
  assert.equal(samples, 0, 'a small step does not scroll');
  f.update(new THREE.Vector3(4, 0, 0), 0, false);
  assert.equal(samples, GRASS.mapSize * 4, 'a longer one samples just the new columns');
  f.setDetail(PRESETS.low);
  assert.equal(f.group.children.length, 0);
  f.dispose();
});

test('no grass on steep ground', () => {
  const f = field((x) => x * 2);
  f.setDetail(PRESETS.medium); f.update(new THREE.Vector3(), 0, false);
  assert.ok(f.ground.image.data.every((v, i) => i % 4 !== 3 || v === 0));
  f.dispose();
});

test('every surface sets colour and roughness nodes', () => {
  const N = () => new MeshStandardNodeMaterial();
  const all = {
    scanRock: scanRock(N(), { scale: 0.3, tint: '#888888', moss: 0.5 }), organic: organic(N(), { color: '#446644', deep: '#112211', vein: '#88ff44' }),
    membrane: membrane(N(), { color: '#77aa22', core: '#ffffaa' }), facade: facade(N(), { glass: '#466074', frame: '#444444', lit: '#ffdd99', cool: '#bbeeff' }),
    plate: moulded(N(), { base: '#eeeeee', metal: '#888888', rough: 0.4, metalness: 0.2 }), cloth: moulded(N(), { base: '#333333', rough: 0.7, metalness: 0.1, cloth: true }),
  };
  for (const [name, m] of Object.entries(all)) assert.ok(m.colorNode && m.roughnessNode, name);
});

test('the race preview (classic WebGL) keeps plain armour; a match gets the worn node surface', () => {
  assert.equal(armourDetail.on, false);
  assert.ok(!armourMaterial('aurex', 'plate').isNodeMaterial);
  armourDetail.on = true;
  try {
    for (const f of ['aurex', 'unbound']) assert.ok(armourMaterial(f, 'plate').isNodeMaterial, f);
    assert.ok(!armourMaterial('aurex', 'glow').isNodeMaterial, 'lamps stay clean');
  } finally { armourDetail.on = false; }
});

test('the fonts and the menu picture the stylesheet names are shipped, with the font licence', () => {
  const css = readFileSync(new URL('../client/style.css', import.meta.url), 'utf8');
  const urls = [...css.matchAll(/url\('(\/(?:fonts|menu)\/[^']+)'\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 7);
  for (const u of urls) assert.ok(statSync(pub(u)).size > 5000, u);
  assert.ok(statSync(pub('/menu/keyart.webp')).size < 400_000, 'the menu picture stays small');
  assert.ok(existsSync(pub('/fonts/OFL.txt')));
});
