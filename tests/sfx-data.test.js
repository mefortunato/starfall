// R0.9 audio: recipes are valid, every sound the code asks for exists, and the voice cap, rate limiter and footstep logic work.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  RECIPES, CUES, WEAPON_SOUND, QUALITY_AUDIO, AMBIENT, MIX_DEFAULTS, FOOTSTEP, sanitizeMix, distanceGain, panFor,
  makeLimiter, admitVoice, pruneVoices, makeGait, stepGait, recipeLength,
} from '../client/src/sfx-data.js';
import { WEAPONS } from '../shared/game/data.js';
import { sfx, playCue, audioState, setMix, getMix } from '../client/src/sfx.js';

const FILTERS = ['lowpass', 'highpass', 'bandpass'], OSC = ['sine', 'square', 'sawtooth', 'triangle'];
const inRange = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;

test('every recipe has valid parameters', () => {
  for (const [name, r] of Object.entries(RECIPES)) {
    assert.ok(inRange(r.vol, 0.01, 2), `${name} vol`);
    assert.ok(inRange(r.cool, 0, 5000), `${name} cool`);
    assert.ok([1, 2, 3].includes(r.prio), `${name} prio`);
    assert.ok(inRange(r.vary, 0, 0.3), `${name} vary`);
    assert.ok(r.layers.length >= 1 && r.layers.length <= 6, `${name} layers`);
    assert.ok(recipeLength(r) <= 3, `${name} length`);
    for (const l of r.layers) {
      assert.ok(inRange(l.dur, 0.02, 2), `${name} dur`);
      assert.ok(inRange(l.vol, 0.01, 1.5), `${name} layer vol`);
      assert.ok(inRange(l.f, 20, 20000), `${name} f`);
      assert.ok(l.f2 === undefined || inRange(l.f2, 20, 20000), `${name} f2`);
      assert.ok(l.att === undefined || inRange(l.att, 0.001, l.dur), `${name} att`);
      assert.ok(l.delay === undefined || inRange(l.delay, 0, 1.5), `${name} delay`);
      if (l.k === 'n') { assert.ok(FILTERS.includes(l.filter), `${name} filter`); assert.ok(inRange(l.q, 0.1, 30), `${name} q`); }
      else { assert.equal(l.k, 'o', `${name} kind`); assert.ok(OSC.includes(l.type), `${name} type`); }
    }
  }
});

test('ambient, quality limits and mixer defaults are sane', () => {
  assert.deepEqual(Object.keys(QUALITY_AUDIO).sort(), ['high', 'low', 'medium']);
  let prev = 0;
  for (const q of ['low', 'medium', 'high']) {
    const c = QUALITY_AUDIO[q];
    assert.ok(c.maxVoices > prev && c.maxPositional <= c.maxVoices && c.maxDistance > 10, q);
    assert.ok(c.ambient.every((a) => a in AMBIENT));
    prev = c.maxVoices;
  }
  assert.ok(QUALITY_AUDIO.low.maxVoices <= 12, 'Low keeps few voices');
  for (const k of ['master', 'effects', 'ambient']) assert.ok(inRange(MIX_DEFAULTS[k], 0, 1));
  for (const v of [...Object.values(AMBIENT.wind), ...Object.values(AMBIENT.drone)].filter((x) => typeof x === 'number')) assert.ok(Number.isFinite(v));
});

test('every weapon has a fire sound and every cue maps to a recipe', () => {
  for (const w of Object.keys(WEAPONS)) assert.ok(w in WEAPON_SOUND, `weapon ${w} has no WEAPON_SOUND entry`);
  for (const r of Object.values(WEAPON_SOUND)) assert.ok(r === null || RECIPES[r], `recipe ${r}`);
  assert.ok(CUES.command && CUES.ping);
  for (const r of Object.values(CUES)) assert.ok(RECIPES[r]);
  for (const f of ['shot.pistol', 'shot.carbine', 'shot.scatter', 'shot.rail', 'shot.siege']) assert.ok(RECIPES[f], f);
});

// Walk the client sources: every sfx.<method>() and playCue('<name>') / sfx.play('<name>') must exist.
function sources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
test('every sound the client asks for exists', () => {
  const files = sources('client/src').filter((f) => !f.endsWith('sfx.js'));
  let calls = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bsfx\.(\w+)\(/g)) { calls++; assert.equal(typeof sfx[m[1]], 'function', `${f}: sfx.${m[1]} does not exist`); }
    for (const m of src.matchAll(/\bsfx\.play\('([\w.]+)'/g)) assert.ok(RECIPES[m[1]], `${f}: no recipe ${m[1]}`);
    for (const m of src.matchAll(/\bplayCue\('(\w+)'/g)) assert.ok(CUES[m[1]], `${f}: no cue ${m[1]}`);
  }
  assert.ok(calls > 20);
  const own = fs.readFileSync('client/src/sfx.js', 'utf8');
  for (const m of own.matchAll(/play\('([\w.]+)'/g)) assert.ok(RECIPES[m[1]], `sfx.js plays missing recipe ${m[1]}`);
  for (const k of ['boom', 'impact.flesh', 'build.done', 'alien.aggro', 'alien.growl', 'alien.die', 'stinger.victory', 'stinger.defeat', 'recall.start', 'recall.end', 'recall.cancel']) assert.ok(RECIPES[k], k);
});

test('audio never throws without an AudioContext', () => {
  assert.equal(audioState(), 'unavailable');
  assert.doesNotThrow(() => { for (const k of Object.keys(sfx)) if (typeof sfx[k] === 'function') sfx[k](); sfx.shot('pistol', [1, 2, 3]); playCue('command'); playCue('nope'); });
  assert.equal(playCue('command'), false);
  const m = setMix({ master: 5, effects: -1, muted: true });
  assert.equal(m.master, 1); assert.equal(m.effects, 0); assert.equal(getMix().muted, true);
  setMix({ ...MIX_DEFAULTS });
});

test('sanitizeMix, distance falloff and pan', () => {
  assert.deepEqual(sanitizeMix(null), MIX_DEFAULTS);
  assert.deepEqual(sanitizeMix({ master: 0.2, ambient: 'x', muted: 'yes' }), { ...MIX_DEFAULTS, master: 0.2 });
  assert.equal(sanitizeMix({ master: 9 }).master, 1);
  assert.equal(distanceGain(1, 0), 1);
  assert.ok(distanceGain(1, 100 * 100) < 0.05);
  assert.equal(panFor(0, 0, 0), 0);
  assert.ok(panFor(10, 0, 0) > 0.5, 'a source on the +x side is on the right when facing -z');
  assert.ok(panFor(-10, 0, 0) < -0.5);
  assert.ok(Math.abs(panFor(0, -10, 0)) < 1e-9, 'straight ahead is centred');
});

test('rate limiter lets a sound through once per cooldown', () => {
  const l = makeLimiter();
  assert.ok(l.ok('a', 0, 50)); l.mark('a', 0);
  assert.ok(!l.ok('a', 30, 50));
  assert.ok(l.ok('b', 30, 50), 'other sounds are independent');
  assert.ok(l.ok('a', 50, 50));
  l.reset();
  assert.ok(l.ok('a', 51, 50));
  let started = 0;
  for (let t = 0; t < 1000; t++) if (l.ok('spam', t, 30)) { l.mark('spam', t); started++; }
  assert.ok(started <= 34, 'spam over one second at a 30 ms cooldown starts at most 34 voices');
});

test('voice cap: a full cap drops the quietest lower-priority voice and never exceeds the limit', () => {
  const voices = [{ end: 5, prio: 1, gain: 0.1 }, { end: 5, prio: 2, gain: 0.5 }, { end: 5, prio: 2, gain: 0.2 }];
  assert.deepEqual(admitVoice(voices, 4, 1, 0.01), { ok: true, drop: null }, 'room left');
  let r = admitVoice(voices, 3, 2, 0.3);
  assert.ok(r.ok && r.drop === voices[0], 'a lower priority voice goes first');
  r = admitVoice(voices, 3, 1, 0.9);
  assert.ok(r.ok && r.drop === voices[0], 'a louder equal-priority newcomer replaces the priority 1 voice');
  r = admitVoice(voices, 3, 1, 0.05);
  assert.ok(!r.ok, 'a quieter low priority newcomer is refused');
  r = admitVoice(voices.slice(1), 2, 2, 0.1);
  assert.ok(!r.ok, 'a quieter equal-priority newcomer is refused');
  r = admitVoice(voices.slice(1), 2, 2, 0.3);
  assert.ok(r.ok && r.drop.gain === 0.2, 'a louder newcomer replaces the quietest equal-priority voice');
  r = admitVoice(voices, 3, 3, 0.01);
  assert.ok(r.ok && r.drop === voices[0], 'priority 3 always gets in');
  const live = [];
  for (let i = 0; i < 500; i++) {
    pruneVoices(live, i * 0.01);
    const prio = 1 + (i % 3), gain = (i % 7) / 10;
    const a = admitVoice(live, 10, prio, gain);
    if (a.ok) { if (a.drop) live.splice(live.indexOf(a.drop), 1); live.push({ end: i * 0.01 + 0.5, prio, gain }); }
    assert.ok(live.length <= 10);
  }
  assert.deepEqual(pruneVoices([{ end: 1 }, { end: 3 }], 2), [{ end: 3 }]);
});

test('footsteps follow speed; jump and landing are detected', () => {
  const s = makeGait(), ev = [];
  const run = (speed, secs) => { for (let i = 0; i < secs * 60; i++) ev.push(...stepGait(s, { speed, onGround: true, vy: 0, sprinting: false, dt: 1 / 60 })); };
  run(5, 4);
  const walk = ev.filter((e) => e.ev === 'step').length;
  assert.ok(walk >= 8 && walk <= 11, `5 m/s for 4 s is about 9 steps, got ${walk}`);
  ev.length = 0; run(0.3, 4);
  assert.equal(ev.length, 0, 'standing still is silent');
  ev.length = 0; run(2, 4);
  const slow = ev.filter((e) => e.ev === 'step').length;
  assert.ok(slow < walk && slow >= 3, 'slower means fewer steps');
  assert.ok(ev.every((e) => e.scale === FOOTSTEP.quietScale), 'slow steps are quieter');
  ev.length = 0;
  ev.push(...stepGait(s, { speed: 0, onGround: false, vy: 8, sprinting: false, dt: 1 / 60 }));
  assert.deepEqual(ev, [{ ev: 'jump' }]);
  ev.length = 0;
  for (let i = 0; i < 20; i++) ev.push(...stepGait(s, { speed: 0, onGround: false, vy: -16, sprinting: false, dt: 1 / 60 }));
  ev.push(...stepGait(s, { speed: 0, onGround: true, vy: 0, sprinting: false, dt: 1 / 60 }));
  assert.deepEqual(ev, [{ ev: 'land', hard: true }]);
  ev.length = 0;
  ev.push(...stepGait(s, { speed: 0, onGround: false, vy: -2, sprinting: false, dt: 1 / 60 }), ...stepGait(s, { speed: 0, onGround: true, vy: 0, sprinting: false, dt: 1 / 60 }));
  assert.deepEqual(ev, [], 'a small drop makes no landing sound');
});
