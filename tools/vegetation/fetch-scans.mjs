#!/usr/bin/env node
// Downloads the Poly Haven source models of the forest kit (CC0, https://polyhaven.com/license) into the git-ignored
// assets-src/polyhaven/<asset>/ for build-forest.mjs. About 2 GB; files already there are kept.
//   node tools/vegetation/fetch-scans.mjs [asset ...]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SOURCES } from './forest-recipe.mjs';

const root = path.resolve(import.meta.dirname, '../../assets-src/polyhaven');
const curl = (url, ...a) => execFileSync('curl', ['-sfL', '--retry', '3', '-A', 'asset-fetch/1.0', ...a, url], { maxBuffer: 1 << 28 });
for (const asset of process.argv.length > 2 ? process.argv.slice(2) : SOURCES) {
  const dir = path.join(root, asset), files = JSON.parse(curl(`https://api.polyhaven.com/files/${asset}`));
  const g = files.gltf['1k'].gltf;
  const list = [[`${asset}.gltf`, g], ...Object.entries(g.include)];
  // Cut-out masks are not part of the glTF: saved next to the colour map they belong to (x_diff -> x_alpha).
  for (const [k, v] of Object.entries(files)) if (/alpha|opacity/i.test(k) && v['1k']?.png) list.push([`textures/${asset}${/_/.test(k) ? `_${k.replace('_alpha', '')}` : ''}_alpha_1k.png`, v['1k'].png]);
  for (const [name, f] of list) {
    const to = path.join(dir, name);
    if (fs.existsSync(to) && fs.statSync(to).size === f.size) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    curl(f.url, '-o', to);
  }
  console.log(asset, (list.reduce((s, [, f]) => s + f.size, 0) / 1e6).toFixed(0), 'MB');
}
