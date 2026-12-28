#!/usr/bin/env node
// Builds the forest kit from Poly Haven's scanned trees and shrubs (CC0): client/public/models/forest.bin and the
// forest_*.webp textures. Needs assets-src/polyhaven (fetch-scans.mjs), Playwright's Chromium, ffmpeg, numpy and Pillow.
//   node tools/vegetation/build-forest.mjs [--stage geometry,bake,atlas,pack,impostor]
// geometry  splits foliage from wood, groups the foliage into clumps, decimates the wood, bakes occlusion through the crown
// bake      renders four real clumps per species, from above and from the side
// atlas     packs them
// pack      places the clumps back as cards and writes one binary: every plant, three LODs
// impostor  renders each finished tree from 8 x 4 directions for the far LOD
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { PLANTS, ATLAS_SETS, EXEMPLARS, TINT } from './forest-recipe.mjs';

const here = import.meta.dirname, root = path.resolve(here, '../..'), work = path.join(root, 'assets-src/forest'), out = path.join(root, 'client/public');
const arg = process.argv.indexOf('--stage'), stages = arg > 0 ? process.argv[arg + 1].split(',') : ['geometry', 'bake', 'atlas', 'pack', 'impostor', 'mips'];
fs.mkdirSync(work, { recursive: true });
const run = promisify(execFile), node = (f, ...a) => run(process.execPath, ['--max-old-space-size=7000', path.join(here, f), ...a], { maxBuffer: 1 << 26 }).then((r) => console.log(r.stdout.trim()));
if (stages.includes('geometry')) { const q = Object.keys(PLANTS); await Promise.all([0, 1].map(async () => { while (q.length) await node('forest-geometry.mjs', q.shift(), work); })); }
if (stages.includes('bake')) await node('forest-bake.mjs', work);
if (stages.includes('atlas')) {
  fs.writeFileSync(path.join(work, 'recipe.json'), JSON.stringify({ sets: ATLAS_SETS, exemplars: EXEMPLARS, tint: TINT }));
  console.log(execFileSync('python3', [path.join(here, 'forest-atlas.py'), work, path.join(work, 'recipe.json'), path.join(out, 'textures')]).toString().trim());
}
if (stages.includes('pack')) await node('forest-pack.mjs', work, path.join(out, 'models'));
if (stages.includes('impostor')) await node('forest-impostor.mjs', work, out);
if (stages.includes('mips')) for (const f of ['forest_leaf', 'forest_far']) console.log(execFileSync('python3', ['-I', path.join(here, 'leafy-mips.py'), path.join(out, `textures/${f}.webp`), path.join(out, `textures/${f}_mip.webp`)]).toString().trim());
