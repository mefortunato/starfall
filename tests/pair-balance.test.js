// Race x profession balance (N.8c, DESIGN §17.8, tools/pair-balance.mjs): the mismatch-flag rule. A pair flagged
// `mismatch` in synergies-data.js must measure clearly below Terran and no unflagged pair may. The full table (21 pairs,
// 24 seeds x 2 sides, a few minutes on 4 cores) is a tools-only check: `node tools/pair-balance.mjs` prints every pair
// against the §17.8 targets. Here: the rule itself on plain rows, and a small fixed-seed sample of the real squad
// fight for the flagged pair and two unflagged ones (deterministic: same seeds, same fights).

import test from 'node:test';
import assert from 'node:assert/strict';
import { squadFight, squadRow, checkTargets, MISMATCH_BELOW, TARGETS } from '../tools/pair-balance.mjs';
import { SYNERGIES } from '../shared/game/synergies-data.js';

test('the flag rule: a mismatch must be clearly below Terran, an unflagged pair must not be', () => {
  const flagged = Object.keys(SYNERGIES).find((k) => SYNERGIES[k].mismatch);
  const core = Object.keys(SYNERGIES).find((k) => SYNERGIES[k].tier === 'core');
  const niche = Object.keys(SYNERGIES).find((k) => SYNERGIES[k].tier === 'niche' && !SYNERGIES[k].mismatch);
  const prof = (k) => k.split('.')[1];
  const rows = (w) => [
    { key: flagged, win: w.flagged }, { key: `terran.${prof(flagged)}`, win: 50 },
    { key: core, win: w.core }, { key: `terran.${prof(core)}`, win: 50 },
    { key: niche, win: w.niche }, { key: `terran.${prof(niche)}`, win: 50 },
  ];
  const ok = (w) => Object.fromEntries(checkTargets(rows(w)).map((c) => [c.key, c.ok]));
  const good = ok({ flagged: 50 - MISMATCH_BELOW - 1, core: 50 + (TARGETS.core[0] + TARGETS.core[1]) / 2, niche: 50 });
  assert.deepEqual(Object.values(good), [true, true, true]);
  assert.equal(ok({ flagged: 50, core: 60, niche: 50 })[flagged], false, 'a flagged pair level with Terran fails');
  assert.equal(ok({ flagged: 40, core: 60, niche: 50 - MISMATCH_BELOW - 1 })[niche], false, 'an unflagged pair clearly below fails');
  assert.equal(ok({ flagged: 40, core: 50, niche: 50 })[core], false, 'a core pair level with Terran misses its target');
});

test('small fixed sample of the squad fight: the flagged Kestrel Aegis is below its Terran mirror, Graven Aegis and Kestrel Lifewright are not clearly', () => {
  const sample = (key) => {
    const [race, prof] = key.split('.');
    const fights = [1, 2, 3].flatMap((seed) => [0, 1].map((side) => squadFight(race, prof, seed, side)));
    return squadRow(key, fights);
  };
  assert.ok(SYNERGIES['kestrel.aegis'].mismatch);
  const k = sample('kestrel.aegis');
  assert.ok(k.edge < 0 && k.win < 50, `kestrel.aegis win ${k.win.toFixed(0)}% edge ${k.edge.toFixed(2)}`);
  for (const key of ['graven.aegis', 'kestrel.lifewright']) {
    assert.ok(!SYNERGIES[key].mismatch);
    const r = sample(key);
    assert.ok(r.win > 50 - 2 * MISMATCH_BELOW && r.win > k.win, `${key} win ${r.win.toFixed(0)}% edge ${r.edge.toFixed(2)}`);
  }
});
