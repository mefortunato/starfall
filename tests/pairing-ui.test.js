// N.8b: the pairing text the picker and the profession panel show, the action bar's effective numbers, and the
// README pairing table.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RACE_IDS } from '../shared/races.js';
import { PROFESSION_IDS, ACTION_BY_ID } from '../shared/game/professions-data.js';
import { SYNERGIES } from '../shared/game/synergies-data.js';
import { describeSynergy } from '../shared/game/synergies.js';
import { pairingModel, TIER_LABEL } from '../client/src/pairing-view.js';
import { effectiveRecord } from '../client/src/action-effective.js';
import { readmeTable, PAIRING_BEGIN, PAIRING_END } from '../tools/pairing-table.mjs';

test('every race x profession pairing has a model with its tier label and numbers', () => {
  for (const r of RACE_IDS) for (const p of PROFESSION_IDS) {
    const m = pairingModel(r, p), e = SYNERGIES[`${r}.${p}`];
    assert.ok(m, `${r}.${p}`);
    assert.equal(m.tierLabel, TIER_LABEL[e.tier]);
    assert.equal(m.name, e.name);
    assert.equal(m.lines[0], e.text);
    assert.match(m.lines.join(' '), /\d/, `${r}.${p} states numbers`);
    assert.equal(!!m.warn, !!e.mismatch);
    if (e.mismatch) assert.equal(m.warn, e.warn);
  }
  assert.ok(pairingModel('kestrel', 'aegis').warn);
  assert.equal(pairingModel('terran', 'aegis').tierLabel, 'Balanced');
  assert.equal(pairingModel('lumen', 'lifewright').tierLabel, 'Natural fit');
  assert.equal(pairingModel('kestrel', 'lifewright').tierLabel, 'Specialist');
  assert.equal(pairingModel(describeSynergy('graven', 'aegis')).name, 'Immovable', 'also takes a welcome description');
  assert.equal(pairingModel('nobody', 'aegis'), null);
});

test('the action bar shows effective cast, cooldown and range for the pairing', () => {
  const mend = ACTION_BY_ID['prof.lifewright.mend'], rend = ACTION_BY_ID['prof.ravager.execute'];
  const kLife = effectiveRecord(mend, { race: 'kestrel', prof: 'lifewright' });
  assert.equal(kLife.cast, 0.7);
  assert.equal(kLife.cooldown, 14);
  assert.equal(effectiveRecord(mend, { race: 'lumen', prof: 'lifewright' }).cast, mend.cast, 'Lumen keeps the base cast');
  assert.equal(effectiveRecord(rend, { race: 'kestrel', prof: 'ravager' }).range, 40);
  assert.equal(effectiveRecord(rend, { race: 'graven', prof: 'ravager' }).range, rend.range);
  assert.equal(effectiveRecord(rend, { race: 'terran', prof: 'ravager' }).cooldown, Math.round(rend.cooldown * 0.95 * 100) / 100, 'Terran 5% shorter cooldown');
  assert.equal(effectiveRecord(rend, { race: 'lumen', prof: 'ravager' }, 1).cooldown, Math.round(rend.cooldown * 0.8 * 100) / 100, 'Overclock at full hp');
  assert.equal(effectiveRecord(rend, { race: 'lumen', prof: 'ravager' }, 0.5).cooldown, rend.cooldown, 'not when hurt');
  assert.equal(effectiveRecord(mend, null), mend);
});

test('the README pairing table is current and names every core pair', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const a = readme.indexOf(PAIRING_BEGIN), b = readme.indexOf(PAIRING_END);
  assert.ok(a >= 0 && b > a, 'README has the generated pairing block');
  assert.equal(readme.slice(a + PAIRING_BEGIN.length, b).trim(), readmeTable().trim(), 'run: node tools/pairing-table.mjs --write');
  for (const [key, e] of Object.entries(SYNERGIES)) if (e.tier === 'core') assert.ok(readme.includes(e.name) && readme.includes(e.text), key);
});
