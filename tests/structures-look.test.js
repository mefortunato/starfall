// Structure kits (V.2e-a): every structure type of both factions builds, stands on y = 0, faces +Z and stays inside the
// footprint its type declares in shared/game/data.js; the trim shader patch is well formed; presets scale the kit.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildModel } from '../client/src/structures.js';
import { applyTrim, trimUniforms, trimStyleOf } from '../client/src/structure-trim.js';
import { TRIM_STYLES } from '../client/src/structure-trim-data.js';
import { setQuality, PRESETS } from '../client/src/quality.js';
import { STRUCTURES, STRUCTURE_IDS, TEAMS } from '../shared/game/data.js';
import { M as AM } from '../client/src/cities/aurex.js';
import { M as UM } from '../client/src/cities/unbound.js';

// The kit paints canvases (glow sprite, decals); Node has none, so a no-op stub stands in.
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ctx), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

setQuality('medium', { persist: false });

/** Solid-union half extents in x/z (cylinders count their radius). */
function footprint(type) {
  const def = STRUCTURES[type];
  let hx = 0, hz = 0;
  for (const s of def.solids) {
    if (s.kind === 'box') { hx = Math.max(hx, s.hx); hz = Math.max(hz, s.hz); } else { hx = Math.max(hx, s.r); hz = Math.max(hz, s.r); }
  }
  return { hx, hz, h: Math.max(...def.solids.map((s) => s.h)) };
}

function stats(model) {
  const body = new THREE.Box3();
  const head = new THREE.Box3();
  let tris = 0, meshes = 0;
  const mats = new Set();
  model.group.updateMatrixWorld(true);
  model.group.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    mats.add(o.material);
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const bb = new THREE.Box3().setFromObject(o);
    let inHead = false;
    for (let p = o.parent; p; p = p.parent) if (p === model.head) inHead = true;
    (inHead ? head : body).union(bb);
  });
  return { body, head, tris, meshes, mats: mats.size };
}

for (const team of [0, 1]) {
  for (const type of STRUCTURE_IDS) {
    const faction = TEAMS[team].faction;
    test(`${faction} ${type}: stands on y=0 inside its declared footprint`, () => {
      const model = buildModel(type, team);
      const { body, head, tris, meshes } = stats(model);
      const fp = footprint(type), def = STRUCTURES[type];
      assert.ok(Math.abs(body.min.y) < 0.15, `base at ${body.min.y.toFixed(2)}`);
      // Footprint: the declared solids plus a small allowance for eaves, spires and scaffolding.
      const slack = def.wall ? 0.7 : 1.1;
      assert.ok(body.max.x <= fp.hx + slack && body.min.x >= -fp.hx - slack, `x ${body.min.x.toFixed(2)}..${body.max.x.toFixed(2)} vs ±${fp.hx}`);
      assert.ok(body.max.z <= fp.hz + slack && body.min.z >= -fp.hz - slack, `z ${body.min.z.toFixed(2)}..${body.max.z.toFixed(2)} vs ±${fp.hz}`);
      // Height: taller than the solid only by antennas, spires and flames.
      assert.ok(body.max.y <= Math.max(fp.h + 6, fp.h * 1.5), `height ${body.max.y.toFixed(1)} vs solid ${fp.h}`);
      assert.ok(body.max.y >= fp.h * 0.5, 'tall enough to read');
      if (model.head) {
        // A turret head at rest points +Z; its muzzle reaches the declared muzzle distance.
        assert.ok(head.max.z <= def.turret.muzzle + 0.6, `muzzle at ${head.max.z.toFixed(2)} vs ${def.turret.muzzle}`);
        assert.ok(Math.abs(head.max.x) <= def.radius + 0.5);
      }
      // Render cost: merged by material, so draw calls and triangles stay small.
      assert.ok(meshes <= (type === "stronghold" ? 40 : 22), `${meshes} meshes`);
      assert.ok(tris < 9000, `${tris} triangles`);
      model.dispose();
    });
  }
}

test('Aurex models are mirror-symmetric in x; Unbound stronghold is not', () => {
  for (const type of ['stronghold', 'extractor', 'armory', 'nanolab', 'siege', 'beacon', 'wall']) {
    const m = buildModel(type, 0);
    const { body } = stats(m);
    assert.ok(Math.abs(body.min.x + body.max.x) < 0.9, `${type} aurex x extents ${body.min.x.toFixed(2)}..${body.max.x.toFixed(2)}`);
    m.dispose();
  }
  const u = stats(buildModel('stronghold', 1)).body;
  assert.ok(u.max.x - u.min.x > 19, 'unbound stronghold spans its footprint');
});

test('kitDetail 0 (Low) builds fewer parts than Medium and no decal meshes', () => {
  const count = (type, team) => { const m = buildModel(type, team); const s = stats(m); m.dispose(); return s; };
  setQuality('medium', { persist: false });
  const med = ['stronghold', 'armory', 'siege', 'wall'].map((t) => count(t, 0).tris + count(t, 1).tris);
  setQuality('low', { persist: false });
  const low = ['stronghold', 'armory', 'siege', 'wall'].map((t) => count(t, 0).tris + count(t, 1).tris);
  setQuality('medium', { persist: false });
  low.forEach((n, i) => assert.ok(n < med[i], `low ${n} vs medium ${med[i]}`));
  assert.equal(PRESETS.low.kitDetail, 0);
});

test('every preset has trimDetail in 0..1 and it grows with quality', () => {
  const d = ['low', 'medium', 'high'].map((n) => PRESETS[n].trimDetail);
  for (const v of d) assert.ok(v >= 0 && v <= 1);
  assert.ok(d[0] < d[1] && d[1] <= d[2]);
});

test('trim patch injects balanced GLSL into the material shaders and tracks the preset', () => {
  const m = new THREE.MeshStandardMaterial();
  applyTrim(m, 'unboundPlate');
  assert.equal(trimStyleOf(m), 'unboundPlate');
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\nvec4 diffuseColor = vec4(1.0);\n#include <color_fragment>\n}',
  };
  m.onBeforeCompile(shader, null);
  assert.ok(shader.uniforms.uTrim === trimUniforms.uTrim);
  assert.match(shader.vertexShader, /vTrimPos = position/);
  assert.match(shader.fragmentShader, /uniform float uTrim/);
  for (const src of [shader.vertexShader, shader.fragmentShader]) {
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, 'braces balance');
    assert.equal((src.match(/\(/g) || []).length, (src.match(/\)/g) || []).length, 'parens balance');
    assert.ok(!/NaN|undefined/.test(src), 'no formatting accidents');
  }
  setQuality('high', { persist: false });
  assert.equal(trimUniforms.uTrim.value, PRESETS.high.trimDetail);
  setQuality('low', { persist: false });
  assert.equal(trimUniforms.uTrim.value, PRESETS.low.trimDetail);
  setQuality('medium', { persist: false });
  assert.throws(() => applyTrim(m, 'nope'));
});

test('hull materials carry a style from the table; emissive trim materials stay untouched', () => {
  for (const m of [AM.white, AM.panel, AM.steel, AM.gold, UM.rust, UM.scrap, UM.concrete, UM.wood, ...UM.boxes]) {
    assert.ok(TRIM_STYLES[trimStyleOf(m)], `${m.color.getHexString()} has a trim style`);
  }
  for (const m of [AM.cyan, AM.goldGlow, AM.window, UM.paint, UM.ember, UM.lamp]) assert.equal(trimStyleOf(m), null);
});
