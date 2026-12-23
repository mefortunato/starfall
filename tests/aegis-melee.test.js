// Melee against an Aegis (N.8c follow-up, found in the solo-melee smoke scenario: an Arc Blade registered hits but the
// Aegis foe's hp seemed not to move). The shared sim answer: every Aegis (each race, Graven's "Immovable" included)
// takes real Arc Blade damage, less in Iron Stance (x EFFECTS.stance dmgTaken) but never none, and a Lumen Aegis's
// regeneration (doubled in Iron Stance by Nano Plate) does not out-heal a blade that keeps swinging.

import test from 'node:test';
import assert from 'node:assert/strict';
import { shootAt } from './helpers/shoot.mjs';
import aim from '../shared/game/systems/aim.js';
import { Match } from '../shared/game/match.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { getRace, RACE_IDS } from '../shared/races.js';
import { EFFECTS } from '../shared/game/professions-data.js';
import actions from '../shared/game/systems/actions.js';
import professions from '../shared/game/systems/professions.js';
import melee from '../shared/game/systems/melee.js';

/** A Terran Ravager with `weapon` swinging at an Aegis of `race` 2 m away for `seconds`; hits are the damage per landed hit. */
function swingAt(race, { stance = false, weapon = 'arcblade', seconds = 12 } = {}) {
  const hits = [];
  const probe = () => ({ id: 'probe', modifyPlayerDamage(dmg, v, a, w) { if (a && w === weapon) hits.push(dmg); return dmg; } }); // last: the final number
  const m = new Match({ seed: 3, soldiers: 1, systems: [actions, professions, melee, aim, probe], settings: { outposts: false } });
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  for (let i = 0; i < 40; i++) m.tick(0.05);
  const [a] = [...m.players.values()].filter((q) => q.team === 0 && q.role === 'soldier');
  const [v] = [...m.players.values()].filter((q) => q.team === 1 && q.role === 'soldier');
  const place = (q, x, r, prof, w) => {
    Object.assign(q, { bot: null, race: r, prof, alive: true, spawnedAt: -99, respawnAt: 1e9, vel: { x: 0, y: 0, z: 0 }, lastUpdate: m.time });
    q.pos = { x, y: m.terrain.heightAt(x, 200) + 0.2, z: 200 };
    const s = m.refreshStats(q);
    q.hp = q.maxHp = getRace(r).hp + s.maxHp;
    q.arsenal = makeArsenal({ primary: w }, s);
  };
  place(a, 200, 'terran', 'ravager', weapon);
  place(v, 202, race, 'aegis', 'arcblade');
  a.yaw = -Math.PI / 2;   // facing the Aegis
  const hp0 = v.hp;
  for (let i = 0; i < seconds * 20; i++) {
    if (stance && m.actions.readyAt(v, 'prof.aegis.stance') <= m.time) assert.equal(m.actions.use(v, 'prof.aegis.stance'), null);
    for (const q of [a, v]) q.lastUpdate = m.time;
    shootAt(m, a, `p${v.id}`);
    m.tick(0.05);
    v.pos.x = a.pos.x + 2; v.pos.z = a.pos.z; v.pos.y = a.pos.y; // the Aegis stands its ground
  }
  return { hits, lost: hp0 - v.hp, v };
}

const mean = (l) => l.reduce((s, x) => s + x, 0) / l.length;

test('an Arc Blade hurts every Aegis, in Iron Stance and out of it', () => {
  for (const race of RACE_IDS) {
    const plain = swingAt(race), stance = swingAt(race, { stance: true });
    assert.ok(plain.hits.length >= 4 && stance.hits.length >= 4, `${race}: blade hits land (${plain.hits.length}, ${stance.hits.length})`);
    assert.ok(plain.hits.every((d) => d > 3), `${race}: every plain hit does damage (${plain.hits.map((d) => d.toFixed(1))})`);
    assert.ok(stance.hits.every((d) => d > 2), `${race}: every hit in Iron Stance does damage (${stance.hits.map((d) => d.toFixed(1))})`);
    const ratio = mean(stance.hits) / mean(plain.hits);
    assert.ok(ratio > 0.5 && ratio < 0.85, `${race}: Iron Stance reduces melee damage, not removes it (x${ratio.toFixed(2)}, stance ${EFFECTS.stance.stats.dmgTaken})`);
    assert.ok(plain.lost > 20 && stance.lost > 15, `${race}: hp goes down (${plain.lost.toFixed(0)} plain, ${stance.lost.toFixed(0)} in stance)`);
  }
});

test('a Lumen Aegis in Iron Stance (Nano Plate regen x2) still loses hp to a Service Blade', () => {
  const r = swingAt('lumen', { stance: true, weapon: 'blade', seconds: 20 });
  assert.ok(r.hits.length >= 6);
  assert.ok(r.lost > 15, `lost ${r.lost.toFixed(0)} hp`);
});
