// Track Q.1: fetch the Quaternius packs the Q character spike uses into `assets-src/` (git-ignored), then build the small
// processed model the game loads (`client/public/models/q/`).
//
//   node tools/characters/fetch-quaternius.mjs            download + unzip the Universal Animation Library (Standard), build the model
//   node tools/characters/fetch-quaternius.mjs --build    only rebuild client/public/models/q/ from assets-src/
//
// Sources and licences (checked 2026-12-11, recorded in docs/ASSETS.md):
//   Universal Animation Library (Standard): https://opengameart.org/content/universal-animation-library, licence CC0; the zip's own
//     License.txt says CC0 1.0. It carries the rig, 45 clips and the "Mannequin" body mesh, so it is enough for the spike.
//   Universal Base Characters: https://quaternius.com/packs/universalbasecharacters.html (CC0 on the pack page). The only
//     download is the itch.io page (https://quaternius.itch.io/universal-base-characters), which needs a browser; save
//     "Universal Base Characters[Standard].zip" by hand into assets-src/base-characters/ and unzip it there.
// Raw packs stay out of git. The processed output is committed only because the packs are CC0 (a Product, not the assets as assets).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'assets-src', 'ual');
const ZIP_URL = 'https://opengameart.org/sites/default/files/universal_animation_librarystandard.zip';
const GLB = path.join(dir, 'Animation Library[Standard]', 'Godot', 'AnimationLibrary_Godot_Standard.glb');
const OUT = path.join(root, 'client', 'public', 'models', 'q', 'ual-mannequin.glb');

async function fetchZip() {
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(dir, 'ual.zip');
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(ZIP_URL);
    if (res.ok) { fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer())); break; }
    if (res.status !== 429 && res.status < 500) throw new Error(`download failed: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));   // back off on rate limits
  }
  if (!fs.existsSync(zip)) throw new Error('download failed after retries');
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir]);
  console.log('licence file:\n' + fs.readFileSync(path.join(dir, 'Animation Library[Standard]', 'License.txt'), 'utf8'));
}

function build() {
  if (!fs.existsSync(GLB)) throw new Error(`missing ${GLB}; run without --build first`);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  // meshopt-compressed, quantised, unused data pruned (the game's loader sets the meshopt decoder).
  execFileSync('npx', ['-y', '@gltf-transform/cli', 'optimize', GLB, OUT, '--compress', 'meshopt', '--texture-compress', 'false'], { stdio: 'inherit' });
  console.log(`${OUT}: ${(fs.statSync(OUT).size / 1048576).toFixed(2)} MB`);
}

if (!process.argv.includes('--build')) await fetchZip();
build();
if (!fs.existsSync(path.join(root, 'assets-src', 'base-characters'))) {
  console.log('\nNote: Universal Base Characters is not downloaded (itch.io needs a browser). See the header of this file.');
}
