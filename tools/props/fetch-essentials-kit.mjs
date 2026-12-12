#!/usr/bin/env node
// Fetches the Quaternius Sci-Fi Essentials Kit (65 models, CC0: https://quaternius.com/packs/scifiessentialskit.html, "Free to use in
// personal, educational and commercial projects. (CC0 License)") from its OpenGameArt mirror into assets-src/essentials-kit/
// (gitignored) and unzips it. The zip is 80 MB: the download resumes (curl -C -) and waits up to 15 minutes. If the host refuses
// or blocks it the script stops; there is no other source to try.   node tools/props/fetch-essentials-kit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const URL = 'https://opengameart.org/sites/default/files/sci-fi_essentials_kit_models.zip';
const OUT = path.resolve('assets-src/essentials-kit');
fs.mkdirSync(OUT, { recursive: true });
const zip = path.join(OUT, 'kit.zip');
execFileSync('curl', ['-sS', '-L', '-C', '-', '--max-time', '900', '--retry', '3', '-o', zip, URL], { stdio: 'inherit' });
console.log(`downloaded ${(fs.statSync(zip).size / 1048576).toFixed(1)} MB -> ${zip}`);
execFileSync('unzip', ['-oq', zip, '-d', OUT], { stdio: 'inherit' });
const licence = fs.readFileSync(path.join(OUT, 'License_Standard.txt'), 'utf8');
if (!/CC0 1\.0/.test(licence)) throw new Error('License_Standard.txt does not say CC0 1.0: do not use this pack until the licence is checked');
console.log('unzipped into', OUT, '(licence file says CC0 1.0)');
