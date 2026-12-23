// The deploy screen helpers (client/src/special-info.js, deploy-map.js): the weapon special-attack explanations are
// generated from the data records, and the spawn highlight maths. No browser needed.

import { UNIT_TIERS } from '../shared/game/units-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRIMARIES, WEAPONS } from '../shared/game/data.js';
import { ACTIONS, ACTION_CONFIG, STATUSES } from '../shared/game/actions-data.js';
import { MELEE } from '../shared/game/melee-data.js';
import { PROFESSIONS, PROFESSION_IDS } from '../shared/game/professions-data.js';
import { SYNERGIES } from '../shared/game/synergies-data.js';
import {
  specialRecords, belongsTo, describeSpecial, weaponSpecials, specialsSummary, specialsText, statusText, percent, castBreakText,
  costText, recordModifiers, pairingModifiers, metaLine, SPECIAL_RECORDS,
} from '../client/src/special-info.js';
import { SPECIAL_TEXT } from '../client/src/special-info-data.js';
import { highlightedSpawn, spawnNames, deployView, easeView, nearestSpawn, labelBox, pulsePhase, meters } from '../client/src/deploy-map.js';
import { worldToMap, mapToWorld } from '../client/src/minimap.js';
import { DEPLOY_MAP } from '../client/src/deploy-map-data.js';

// ---------------------------------------------------------------- special attacks

test('every weapon special record belongs to a weapon of the loadout, and every offered weapon is covered', () => {
  const offered = [...PRIMARIES, 'mender', 'grenade', 'pistol'];
  for (const r of SPECIAL_RECORDS) assert.ok(offered.some((w) => belongsTo(r, w)), `${r.id} belongs to no weapon of the loadout`);
  for (const w of offered) {
    const d = weaponSpecials(w);
    assert.equal(d.none, d.specials.length === 0);
    assert.ok(d.summary.length > 0);
  }
});

test('the records of a weapon are found by what they require', () => {
  assert.deepEqual(specialRecords('carbine').map((r) => r.id), ['carbine.burst', 'carbine.suppress']);
  assert.deepEqual(specialRecords('grenade').map((r) => r.id), ['grenade.throw']);
  assert.deepEqual(specialRecords('mender').map((r) => r.id), ['mender.surge']);
  for (const w of ['blade', 'arcblade', 'breaker']) assert.deepEqual(specialRecords(w).map((r) => r.id), ['melee.dash', 'melee.stagger']);
  assert.deepEqual(specialRecords('ram').map((r) => r.id), ['melee.dash', 'melee.stagger', 'melee.breach']);
  assert.deepEqual(specialRecords('carbine').map((r) => r.id).filter((id) => id.startsWith('melee.')), []);
});

test('the numbers in the text are the numbers of the records', () => {
  const s = describeSpecial(ACTIONS['rail.aimed'], 'rail');
  assert.equal(s.name, ACTIONS['rail.aimed'].name);
  assert.equal(s.cooldown, `${ACTIONS['rail.aimed'].cooldown} s`);
  assert.equal(s.cast, `${ACTIONS['rail.aimed'].cast} s`);
  assert.match(s.castNote, new RegExp(String(ACTION_CONFIG.castBreakDamage)));
  assert.equal(s.cost, '1 round');
  assert.ok(s.numbers.includes(`Damage x${ACTIONS['rail.aimed'].params.dmgMul}`));
  assert.ok(s.numbers.includes(`Crit chance +${Math.round(ACTIONS['rail.aimed'].params.critAdd * 100)}%`));
  const pb = describeSpecial(ACTIONS['scatter.pointblank'], 'scatter');
  assert.equal(pb.range, `${ACTIONS['scatter.pointblank'].range} m`);
  assert.equal(pb.cast, SPECIAL_TEXT.instant);
  const gr = describeSpecial(ACTIONS['grenade.throw'], 'grenade');
  assert.equal(gr.cost, '1 grenade');
});

test('statuses come from the status table', () => {
  const t = statusText('concussed');
  assert.ok(t.includes(STATUSES.concussed.name) && t.includes(`${STATUSES.concussed.duration} s`));
  assert.match(t, /-45% speed/);
  assert.equal(statusText('nope'), null);
  assert.ok(describeSpecial(ACTIONS['scatter.concuss'], 'scatter').numbers.some((n) => n.startsWith(STATUSES.concussed.name)));
  // A changed table changes the text with no edit here.
  const fake = { slow: { name: 'Mired', duration: 9, stats: { speed: 0.5 } } };
  assert.equal(statusText('slow', fake), 'Mired: -50% speed for 9 s');
});

test('a unit weapon explains Lunge and Stagger with the numbers of its unit; the ram keeps the shared ones', () => {
  const of = (w, id) => describeSpecial(specialRecords(w).find((r) => r.id === id), w);
  for (const u of UNIT_TIERS) {
    const stag = of(u.weapon, 'melee.stagger'), dash = of(u.weapon, 'melee.dash');
    assert.ok(stag.numbers.includes(`${u.swings.heavy.dmg} damage to a soldier`), u.weapon);
    assert.ok(dash.numbers.includes(`${u.swings.lunge.dmg} damage to a soldier`), u.weapon);
    assert.equal(stag.cooldown, `${u.cooldowns['melee.stagger']} s`);
    assert.equal(dash.cooldown, `${u.cooldowns['melee.dash']} s`);
  }
  assert.ok(of('ram', 'melee.dash').numbers.includes(`Damage x${MELEE.dash.dmgMul}`));
});

test('summary line, none line and the plain text', () => {
  assert.equal(specialsSummary('carbine'), 'Specials: Burst Volley, Suppress');
  assert.equal(specialsSummary(null), `${SPECIAL_TEXT.summaryPrefix}${ACTIONS['pistol.quickdraw'].name}`);
  // A weapon without records says so.
  assert.equal(specialsSummary('carbine', null, []), SPECIAL_TEXT.noneShort);
  const none = weaponSpecials('carbine', null, []);
  assert.equal(none.none, true);
  assert.ok(specialsText('carbine', null, []).includes(SPECIAL_TEXT.none));
  const text = specialsText('scatter');
  for (const id of ['scatter.pointblank', 'scatter.concuss']) assert.ok(text.includes(ACTIONS[id].name) && text.includes(ACTIONS[id].desc));
  assert.ok(metaLine(describeSpecial(ACTIONS['scatter.concuss'], 'scatter')).includes('Cooldown: 12 s'));
});

test('cast break and cost texts', () => {
  assert.match(castBreakText('both'), /move/);
  assert.match(castBreakText('both'), /hit/);
  assert.equal(castBreakText(null), '');
  assert.equal(costText({ cost: {} }, 'mender'), SPECIAL_TEXT.free);
  assert.equal(costText({ cost: { ammo: 3 } }, 'carbine'), '3 rounds');
  assert.equal(costText({ cost: { charge: 1 } }, 'carbine'), '1 charge');
  assert.equal(percent(1.25), '+25%');
  assert.equal(percent(0.7), '-30%');
});

test('a pairing that changes a record shows in its numbers, with who did it', () => {
  // The shipped pairings change profession actions; the same rules apply to a weapon record by id.
  const key = Object.keys(SYNERGIES).find((k) => SYNERGIES[k].tweaks?.action && Object.keys(SYNERGIES[k].tweaks.action).some((id) => id.startsWith('prof.') && SYNERGIES[k].tweaks.action[id].cooldown));
  assert.ok(key, 'no pairing changes a cooldown');
  const [race, prof] = key.split('.');
  const id = Object.keys(SYNERGIES[key].tweaks.action).find((i) => SYNERGIES[key].tweaks.action[i].cooldown);
  const rec = { id, name: 'Test', cooldown: 99, cast: 1, kind: 'weapon' };
  const mods = recordModifiers(rec, { race, prof });
  assert.ok(mods.length >= 1 && mods[0].includes(String(SYNERGIES[key].tweaks.action[id].cooldown)));
  assert.ok(mods[0].includes(PROFESSIONS[prof].name));
  assert.deepEqual(recordModifiers(rec, null), []);
  assert.deepEqual(recordModifiers(ACTIONS['rail.aimed'], { race: 'terran', prof: 'ravager' }), []);
});

test('professions modify the weapons they favour, from their own data', () => {
  const me = { race: 'terran', prof: 'deadeye' };
  const ranged = pairingModifiers('rail', me).join('\n');
  const a = PROFESSIONS.deadeye.attack;
  assert.ok(ranged.includes(`+${Math.round((a.ranged.dmgMul - 1) * 100)}% damage`));
  assert.ok(ranged.includes(`beyond ${a.far.range} m`));
  assert.ok(/ready \d+% sooner/.test(ranged));
  assert.deepEqual(pairingModifiers('breaker', me).filter((l) => /melee/.test(l)), []);
  const aeg = pairingModifiers('breaker', { race: 'terran', prof: 'aegis' }).join('\n');
  assert.ok(aeg.includes(`+${Math.round((PROFESSIONS.aegis.attack.melee.dmgMul - 1) * 100)}% damage`));
  assert.deepEqual(pairingModifiers('rail', { race: 'terran', prof: 'nobody' }), []);
  assert.deepEqual(pairingModifiers('rail', null), []);
  for (const p of PROFESSION_IDS) for (const w of ['carbine', 'blade', 'mender']) assert.ok(Array.isArray(pairingModifiers(w, { race: 'graven', prof: p })));
  assert.equal(weaponSpecials('rail', me).pairing, 'Terran Deadeye');
});

test('every weapon explains itself for every pairing without a blank', () => {
  for (const k of Object.keys(SYNERGIES)) {
    const [race, prof] = k.split('.');
    for (const w of [...PRIMARIES, 'mender', 'grenade']) {
      const d = weaponSpecials(w, { race, prof });
      assert.equal(d.weapon, WEAPONS[w].name);
      for (const s of d.specials) assert.ok(s.name && s.desc && s.cost && s.cooldown && s.cast && s.range, `${w} ${s.id}`);
    }
  }
});

// ---------------------------------------------------------------- spawn highlight

const pts = [{ id: 's1', type: 'stronghold', x: -300, z: 0 }, { id: 'r1', type: 'beacon', x: -100, z: 120 }, { id: 'r2', type: 'beacon', x: 50, z: -200 }];

test('the highlight follows the pointer, then the pick, then the first point', () => {
  assert.equal(highlightedSpawn(pts, null, null), 's1');
  assert.equal(highlightedSpawn(pts, 'r2', null), 'r2');
  assert.equal(highlightedSpawn(pts, 'r2', 'r1'), 'r1');
  assert.equal(highlightedSpawn(pts, 'gone', null), 's1');
  assert.equal(highlightedSpawn(pts, 'r2', 'gone'), 'r2');
  assert.equal(highlightedSpawn([], 'r2', 'r1'), null);
});

test('spawn names are numbered only when a name repeats', () => {
  const names = spawnNames(pts, (t) => (t === 'stronghold' ? 'Stronghold' : 'Field Relay'));
  assert.equal(names.get('s1'), 'Stronghold');
  assert.equal(names.get('r1'), 'Field Relay 1');
  assert.equal(names.get('r2'), 'Field Relay 2');
  assert.equal(spawnNames(pts.slice(0, 2), (t) => t).get('r1'), 'beacon');
  assert.equal(meters({ x: 0, z: 0 }, { x: 3, z: 4 }), 5);
});

test('the deploy view centres on the point and keeps the battlefield in frame', () => {
  const base = { x: -300, z: 0 }, radius = 400;
  const v = deployView({ target: pts[1], radius, base });
  assert.equal(v.span, radius / DEPLOY_MAP.zoom);
  assert.equal(v.cx, pts[1].x);
  assert.equal(v.cz, pts[1].z);
  const [px, py] = worldToMap(pts[1].x, pts[1].z, v, 220);
  assert.ok(Math.abs(px - 110) < 1e-6 && Math.abs(py - 110) < 1e-6, 'the point is in the middle of the map');
  const [wx, wz] = mapToWorld(px, py, v, 220);
  assert.ok(Math.abs(wx - pts[1].x) < 1e-6 && Math.abs(wz - pts[1].z) < 1e-6);
  // A point at the very edge is pulled inward; the whole-map zoom is centred on the middle.
  const edge = deployView({ target: { x: 390, z: 0 }, radius, base });
  assert.ok(Math.hypot(edge.cx, edge.cz) <= radius - edge.span * 0.4 + 1e-9);
  const whole = deployView({ target: { x: 390, z: 0 }, radius, base, zoom: 1 });
  assert.equal(whole.cx, 0);
  // The base is at the bottom, like the fixed minimap.
  const [bx, by] = worldToMap(base.x, base.z, deployView({ target: { x: 0, z: 0 }, radius, base, zoom: 1 }), 220);
  assert.ok(Math.abs(bx - 110) < 1e-6 && by > 110);
});

test('the view eases to its goal and settles on it', () => {
  const a = deployView({ target: pts[0], radius: 400, base: pts[0] }), b = deployView({ target: pts[2], radius: 400, base: pts[0] });
  assert.deepEqual(easeView(null, b, 0.016), b);
  const mid = easeView(a, b, 0.05);
  assert.ok(mid.cx > a.cx && mid.cx < b.cx);
  let v = a;
  for (let i = 0; i < 120; i++) v = easeView(v, b, 1 / 30);
  assert.equal(v.cx, b.cx);
  assert.equal(v.cz, b.cz);
  assert.equal(easeView(a, b, 0).cx, a.cx);
});

test('clicking the map picks the nearest spawn point in reach', () => {
  assert.equal(nearestSpawn(pts, -95, 118)?.id, 'r1');
  assert.equal(nearestSpawn(pts, 0, 0), null);
  assert.equal(nearestSpawn(pts, 0, 0, 1000)?.id, 'r1');
  assert.equal(nearestSpawn([], 0, 0), null);
});

test('the label stays inside the round map, above the point or below when there is no room', () => {
  const N = 220, w = 110, h = 18;
  const mid = labelBox(110, 110, w, h, N, 9, 6);
  assert.equal(mid.above, true);
  assert.ok(mid.y + h < 110);
  const top = labelBox(110, 12, w, h, N, 9, 6);
  assert.equal(top.above, false);
  for (const [x, y] of [[10, 110], [210, 110], [110, 8], [110, 212], [30, 30], [190, 190]]) {
    const b = labelBox(x, y, w, h, N, 9, 6);
    for (const [cx, cy] of [[b.x, b.y], [b.x + w, b.y], [b.x, b.y + h], [b.x + w, b.y + h]]) assert.ok(Math.hypot(cx - 110, cy - 110) <= 110, `corner of ${x},${y} is outside the map`);
  }
  const p = pulsePhase(2.1, 1.4);
  assert.ok(p >= 0 && p < 1);
});
