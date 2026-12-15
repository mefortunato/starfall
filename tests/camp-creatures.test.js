// Q.7b: the Brood camps use their own creature types (Sporecap, Gloomtoad, Gravelmaw, boss Hoarfur), the nests keep the
// Vey, the camp numbers are exactly the ones of the Vey they replaced, and every new type maps to a model and clips in the glb.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import inventory from '../shared/game/systems/inventory.js';
import aliens from '../shared/game/systems/aliens.js';
import camps from '../shared/game/systems/camps.js';
import { ALIENS, ALIEN_TYPES, CAMP_TYPES } from '../shared/game/aliens-data.js';
import { CAMPS } from '../shared/game/camps-data.js';
import { NESTS, nestPack } from '../shared/game/nests.js';
import { CREATURE_MODELS, CLIP_STATES } from '../client/src/creature-models-data.js';

const VEY = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant'];
const NEW = { sporecap: 'skitter', gloomtoad: 'spitter', gravelmaw: 'carapace', hoarfur: 'warden' };

test('camp types are their own: mix and boss name only camp creatures, with our own names', () => {
  assert.deepEqual([...CAMP_TYPES].sort(), Object.keys(NEW).sort());
  for (const e of CAMPS.mix) assert.ok(CAMP_TYPES.includes(e.type), e.type);
  assert.ok(CAMP_TYPES.includes(CAMPS.boss));
  assert.deepEqual(Object.keys(CAMPS.aggro).filter((k) => ALIENS[k]).sort(), ['gloomtoad', 'gravelmaw', 'sporecap']);
  const names = new Set(Object.values(ALIENS).map((d) => d.name));
  assert.equal(names.size, Object.keys(ALIENS).length, 'names are unique');
  for (const t of CAMP_TYPES) assert.ok(ALIEN_TYPES.includes(t));
});

test('the numbers of each camp creature are exactly those of the Vey it replaced; the camp aggro table too', () => {
  const OLD = { // a literal snapshot of the pre-Q.7b camp numbers
    skitter: { hp: 45, speed: 11, radius: 0.55, height: 1.0, step: 0.8, aggro: 34, leash: 80, melee: { range: 0.9, dmg: 9, cooldown: 0.65, structMul: 0.8 }, defense: 5, xp: 4 },
    spitter: { hp: 95, speed: 7.5, radius: 0.8, height: 1.7, step: 0.8, aggro: 46, leash: 85, spit: { range: 38, keepMin: 14, keepMax: 28, speed: 22, gravity: 16, dmg: 20, splash: 3, structMul: 1.2, cooldown: 2.4, hitRadius: 1.3, settle: 0.5 }, defense: 2, xp: 8 },
    carapace: { hp: 480, speed: 5.6, radius: 1.3, height: 2.8, step: 1.1, aggro: 30, leash: 75, melee: { range: 1.6, dmg: 34, cooldown: 1.5, structMul: 2.2 }, front: 0.4, frontDot: 0.5, defense: 0, xp: 20 },
    warden: { hp: 1100, speed: 4.8, radius: 1.9, height: 3.6, step: 1.3, aggro: 16, leash: 70, melee: { range: 2.2, dmg: 44, cooldown: 1.7, structMul: 2.4 }, defense: 0, xp: 60 },
  };
  for (const [t, old] of Object.entries(NEW)) {
    const d = ALIENS[t];
    for (const [k, v] of Object.entries(OLD[old])) assert.deepEqual(d[k], v, `${t}.${k}`);
    for (const k of Object.keys(d)) if (!['name', 'camp', 'stands'].includes(k)) assert.ok(k in OLD[old], `${t} has an extra number ${k}`);
    assert.equal(d.stands, old);
  }
  for (const [t, old] of [['sporecap', 'skitter'], ['gloomtoad', 'spitter'], ['gravelmaw', 'carapace']]) assert.equal(CAMPS.aggro[t], { skitter: 22, spitter: 30, carapace: 18 }[old]);
  assert.deepEqual(CAMPS.mix.map((e) => [e.type, e.weight, e.minThreat, e.cap]), [['sporecap', 5, undefined, undefined], ['gloomtoad', 3, undefined, undefined], ['gravelmaw', 1.6, 4, 2]]);
});

test('the Vey stay the Vey: no nest pack holds a camp creature, no camp holds a Vey', () => {
  for (const kind of Object.keys(NESTS.packs ?? {})) for (const th of [1, 4, 8]) for (const e of nestPack(kind, th)) assert.ok(!CAMP_TYPES.includes(e.type), `${kind}: ${e.type}`);
  for (const kind of ['home', 'flank', 'lair']) for (const e of nestPack(kind, 6)) assert.ok(VEY.includes(e.type), `${kind}: ${e.type}`);
  const m = new Match({ seed: 7, soldiers: 0, systems: [inventory, aliens, camps] });
  m.addClient(() => {});
  for (let i = 0; i < 20; i++) m.tick(0.05);
  const all = m.aliens.list();
  const inCamp = all.filter((a) => a.camp), inNest = all.filter((a) => a.nest);
  assert.ok(inCamp.length > 0);
  for (const a of inCamp) assert.ok(CAMP_TYPES.includes(a.type), a.type);
  for (const a of inNest) assert.ok(VEY.includes(a.type), a.type);
  assert.equal(MATCH.firstSpawnTime > 0, true);
});

test('every camp creature maps to a model and clips that exist in the built creatures.glb', () => {
  const b = fs.readFileSync(new URL('../client/public/models/creatures.glb', import.meta.url));
  const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
  const clips = new Set(j.animations.map((a) => a.name));
  const nodes = new Set(j.scenes[j.scene ?? 0].nodes.map((n) => j.nodes[n].name));
  const used = new Set(Object.entries(CREATURE_MODELS).filter(([k, v]) => v && !CAMP_TYPES.includes(k)).map(([, v]) => v.model));
  for (const t of CAMP_TYPES) {
    const s = CREATURE_MODELS[t];
    assert.ok(s, `${t} has no model`);
    assert.ok(nodes.has(s.model), `${s.model} is not in the glb`);
    assert.ok(!used.has(s.model), `${t} reuses the model ${s.model} of another creature`);
    for (const c of [...Object.values(s.clips), ...Object.values(s.attackBy ?? {})]) assert.ok(clips.has(`${s.model}|${c}`), `${s.model}|${c} missing`);
    for (const st of ['idle', 'attack', 'hit', 'death']) assert.ok(s.clips[st], `${t} has no ${st} clip`);
    assert.ok(CLIP_STATES.includes('idle'));
    assert.ok(Math.abs(s.height - ALIENS[t].height) <= 1.2, `${t}'s model height is near its hit box`);
  }
});
