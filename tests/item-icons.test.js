import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BASE_LIST, ARMOR_FAMILIES, ARMOR_PIECES } from '../shared/game/items-data.js';
import { ARMOR_ATLAS, KIND_FALLBACK_GLYPH, SVG_ICONS, TIER_COLORS } from '../client/src/item-icons-data.js';
import { armorAtlasCell, iconSpec, tierColor, clampTier } from '../client/src/item-icons-logic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every base in BASE_LIST has dedicated art (armor atlas cell or SVG icon)', () => {
  for (const base of BASE_LIST) {
    const spec = iconSpec(base.id);
    if (base.kind === 'armor') {
      assert.ok(spec.atlas, `expected armor atlas cell for ${base.id}`);
      assert.equal(spec.svg, null);
    } else {
      assert.ok(typeof spec.svg === 'string' && spec.svg.trim().length > 0, `expected SVG icon for ${base.id}`);
      assert.equal(spec.atlas, null);
    }
    assert.ok(spec.glyph, `expected fallback glyph for ${base.id}`);
  }
});

test('armorAtlasCell maps all 8x6 armor bases to unique grid cells', () => {
  const seen = new Set();
  for (const fam of Object.keys(ARMOR_FAMILIES)) {
    for (const piece of ARMOR_PIECES) {
      const id = `armor.${fam}.${piece}`;
      const cell = armorAtlasCell(id);
      assert.ok(cell, `missing cell for ${id}`);
      assert.ok(cell.col >= 0 && cell.col < ARMOR_ATLAS.cols);
      assert.ok(cell.row >= 0 && cell.row < ARMOR_ATLAS.rows);
      assert.ok(cell.xPct >= 0 && cell.xPct <= 100);
      assert.ok(cell.yPct >= 0 && cell.yPct <= 100);
      const key = `${cell.col},${cell.row}`;
      assert.equal(seen.has(key), false, `duplicate cell ${key} for ${id}`);
      seen.add(key);
    }
  }
  assert.equal(seen.size, 48);
  assert.equal(armorAtlasCell('implant.optic'), null);
  assert.equal(armorAtlasCell('armor.unknown.chest'), null);
});

test('iconSpec resolves tier colours, pips, faction badges, and fallback glyphs', () => {
  assert.equal(clampTier(0), 1);
  assert.equal(clampTier(9), 5);
  assert.equal(tierColor(1), TIER_COLORS[0]);
  assert.equal(tierColor(5), TIER_COLORS[4]);

  const aegis = iconSpec({ base: 'armor.aegis.chest', tier: 4 });
  assert.equal(aegis.kind, 'armor');
  assert.equal(aegis.slot, 'chest');
  assert.equal(aegis.tier, 4);
  assert.equal(aegis.pips, 4);
  assert.equal(aegis.tierColor, TIER_COLORS[3]);
  assert.equal(aegis.factionBadge?.id, 'aurex');

  const cloak = iconSpec('program.cloak', { tier: 2 });
  assert.equal(cloak.kind, 'program');
  assert.equal(cloak.pips, 2);
  assert.equal(cloak.factionBadge?.id, 'aurex');
  assert.ok(cloak.svg);

  const blink = iconSpec({ base: 'program.blink', tier: 3 });
  assert.equal(blink.factionBadge, null);

  const unknown = iconSpec({ base: 'utility.custom_future', tier: 2 }, { kind: 'utility' });
  assert.equal(unknown.atlas, null);
  assert.equal(unknown.svg, null);
  assert.equal(unknown.glyph, KIND_FALLBACK_GLYPH.utility);
});

test('SVG_ICONS contain safe vector markup and committed armor atlas exists', () => {
  for (const [id, markup] of Object.entries(SVG_ICONS)) {
    assert.ok(!/<script/i.test(markup) && !/\bon\w+=/i.test(markup), `unsafe markup in ${id}`);
    assert.ok(/<(path|circle|rect|polygon|line)\b/i.test(markup), `expected SVG geometry in ${id}`);
  }
  const atlasPath = path.join(ROOT, 'client/public/icons/armor.webp');
  assert.ok(fs.existsSync(atlasPath), 'client/public/icons/armor.webp must exist');
  assert.ok(fs.statSync(atlasPath).size > 1024, 'armor.webp must be non-empty');
});
