// Action bar icons: every action record, weapon and client-only action resolves to a drawn glyph, so no slot falls back
// to letters; the markup is a plain, closed SVG.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_ICONS, actionIconKey, actionIconSvg } from '../client/src/action-icons-data.js';
import { WEAPONS } from '../shared/game/data.js';

// The same data modules and record shapes the action bar reads (client/src/actionbar.js extractRecords).
const MODULES = ['actions-data', 'personal-perks-data', 'professions-data', 'melee-data', 'recall-data', 'vision-data', 'camps-data', 'economy-data', 'construction-data'];
const records = {};
for (const f of MODULES) {
  const m = await import(`../shared/game/${f}.js`);
  for (const v of [m.ACTIONS, m.PERK_ACTIONS, m.ACTION_DATA, m.ACTION_LIST]) {
    if (Array.isArray(v)) { for (const r of v) if (r && typeof r.id === 'string') records[r.id] = r; continue; }
    const vals = v && typeof v === 'object' ? Object.entries(v) : [];
    if (vals.length && vals.every(([, r]) => r && typeof r === 'object' && ('kind' in r || 'cooldown' in r || 'name' in r))) for (const [k, r] of vals) records[r.id || k] = { id: k, ...r };
  }
}

test('every action record names an icon that exists', () => {
  const ids = Object.keys(records);
  assert.ok(ids.length > 40, `found ${ids.length} records`);
  for (const id of ids) {
    const key = actionIconKey(id, { records });
    assert.ok(key, `${id} (icon ${records[id].icon}) has no glyph`);
    assert.ok(actionIconSvg(key), `${id} -> ${key}`);
  }
});

test('every weapon, the Combat action and equipped items get a glyph', () => {
  for (const w of Object.keys(WEAPONS)) assert.equal(actionIconKey(`weapon.${w}`), `w.${w}`, w);
  assert.equal(actionIconKey('weapon.nope'), 'generic');
  assert.equal(actionIconKey('basic.attack'), 'attack');
  assert.equal(actionIconKey('item:abc', { records, itemBase: 'program.cloak' }), 'program.cloak');   // the gear window's art
  assert.equal(actionIconKey('program.cloak', { records }), 'program.cloak');
  assert.match(actionIconSvg('program.cloak'), /viewBox="0 0 32 32"/);
  assert.equal(actionIconKey('item:abc', { records, itemBase: 'nothing' }), null);
  assert.equal(actionIconKey('made.up', { records }), null);
});

test('icon markup is a closed inline svg with no script or handlers', () => {
  for (const key of [...Object.keys(ACTION_ICONS), 'program.cloak', 'utility.stim']) {
    const svg = actionIconSvg(key);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 (24 24|32 32)"[^>]*>.*<\/svg>$/s, key);
    assert.doesNotMatch(svg, /<script|\bon\w+=|href=/i, key);
    const opens = (svg.match(/<(path|circle|ellipse|rect)\b[^>]*[^/]>/g) || []);
    assert.equal(opens.length, 0, `${key}: shapes must be self-closing`);
  }
  assert.equal(actionIconSvg('missing'), '');
});

test('the shipped actions use distinct glyphs within a group', () => {
  const byKind = {};
  for (const r of Object.values(records)) if (!String(r.id).startsWith('prof.')) (byKind[r.kind] ||= []).push(r.icon);
  for (const [kind, icons] of Object.entries(byKind)) assert.equal(new Set(icons).size, icons.length, `${kind}: ${icons.join(',')}`);
});
