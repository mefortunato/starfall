// Graphics presets and quality auto-detection (the pure parts of client/src/quality.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESETS, QUALITY_NAMES, detectQuality, getQuality, setQuality, onQualityChange, viewRadiusFor, cameraFarFor, frameStats, rendererOptions,
} from '../client/src/quality.js';

const FIELDS = {
  name: 'string', pixelRatio: 'number', antialias: 'boolean', shadows: 'boolean', shadowMapSize: 'number',
  shadowType: 'string', drawDistance: 'number', post: 'string', bloom: 'boolean', aa: 'string', ibl: 'boolean',
  cascades: 'number', particles: 'number', terrainSegments: 'number',
};

test('every preset has every field with a sane value', () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), [...QUALITY_NAMES].sort());
  for (const name of QUALITY_NAMES) {
    const p = PRESETS[name];
    assert.equal(p.name, name);
    for (const [f, type] of Object.entries(FIELDS)) assert.equal(typeof p[f], type, `${name}.${f}`);
    assert.ok(['basic', 'pcf', 'pcfsoft'].includes(p.shadowType));
    assert.ok(['off', 'low', 'high'].includes(p.post));
    assert.ok(['none', 'fxaa', 'smaa'].includes(p.aa));
    assert.ok(p.particles >= 0 && p.particles <= 1);
    assert.ok(Number.isInteger(p.cascades) && p.cascades >= 1);
    assert.ok(Math.log2(p.shadowMapSize) % 1 === 0, 'shadow map size is a power of two');
    assert.ok(p.pixelRatio > 0 && p.drawDistance > 0 && p.terrainSegments > 0);
    assert.equal(64 % p.terrainSegments, 0, 'chunk edge divides evenly');
  }
});

test('presets get more expensive from low to high', () => {
  const [l, m, h] = QUALITY_NAMES.map((n) => PRESETS[n]);
  for (const f of ['pixelRatio', 'shadowMapSize', 'drawDistance', 'cascades', 'particles']) {
    assert.ok(l[f] <= m[f] && m[f] <= h[f], f);
  }
  assert.equal(l.shadows, false);
  assert.equal(h.shadows, true);
  assert.ok(viewRadiusFor(l) < viewRadiusFor(h));
  assert.equal(viewRadiusFor(h), 5, 'High keeps the original draw distance');
  for (const p of [l, m, h]) assert.ok(cameraFarFor(p) > 900, 'camera far stays beyond the sky dome');
});

test('detectQuality picks low for weak or software GPUs and mobiles', () => {
  const pc = { deviceMemory: 8, hardwareConcurrency: 8, mobile: false, chromeOS: false };
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' }), 'low');
  assert.equal(detectQuality({ ...pc, renderer: 'llvmpipe (LLVM 15.0.7, 256 bits)' }), 'low');
  assert.equal(detectQuality({ ...pc, renderer: 'Adreno (TM) 640', mobile: true }), 'low');
  assert.equal(detectQuality({ ...pc, renderer: 'Mali-G52' }), 'low');
  assert.equal(detectQuality({ renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 600 (GLK 2), OpenGL)', deviceMemory: 4, hardwareConcurrency: 2, chromeOS: true }), 'low');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2))', chromeOS: true }), 'low');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (NVIDIA GeForce GTX 1060)', deviceMemory: 2 }), 'low');
});

test('detectQuality picks medium for integrated and high for discrete GPUs', () => {
  const pc = { deviceMemory: 8, hardwareConcurrency: 8, mobile: false, chromeOS: false };
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' }), 'medium');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' }), 'medium');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)' }), 'high');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)' }), 'high');
  assert.equal(detectQuality({ ...pc, renderer: 'Apple M2' }), 'high');
  assert.equal(detectQuality({ ...pc, renderer: 'ANGLE (NVIDIA GeForce RTX 3070)', hardwareConcurrency: 4 }), 'medium', 'few cores cap at medium');
  assert.equal(detectQuality({ ...pc, renderer: '' }), 'medium', 'unknown GPU (masked renderer) → medium');
});

test('every preset asks for a GPU in words WebGPU knows', () => {
  // anything else makes requestAdapter throw, and the whole match then quietly falls back to WebGL 2
  for (const p of Object.values(PRESETS)) assert.ok([undefined, 'low-power', 'high-performance'].includes(rendererOptions(p).powerPreference), p.name);
});

test('setQuality switches, notifies and ignores unknown names', () => {
  const seen = [];
  const off = onQualityChange((p, prev) => seen.push([p.name, prev?.name ?? null]));
  setQuality('low');
  assert.equal(getQuality(), PRESETS.low);
  setQuality('high');
  setQuality('high'); // no change, no notification
  setQuality('ultra'); // unknown
  assert.equal(getQuality(), PRESETS.high);
  off();
  setQuality('medium');
  assert.deepEqual(seen.map((s) => s[0]), ['low', 'high']);
  assert.deepEqual(frameStats(), { fps: 0, ms: 0, worst: 0 });
});
