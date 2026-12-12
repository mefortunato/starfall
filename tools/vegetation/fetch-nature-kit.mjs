#!/usr/bin/env node
// Fetches the Quaternius Stylized Nature MegaKit (free, CC0 per https://quaternius.com/packs/stylizednaturemegakit.html)
// from its itch.io page into assets-src/nature-kit/ (gitignored), then unzips it. Usage: node tools/vegetation/fetch-nature-kit.mjs
// Follows the same three requests the browser's free "No thanks, just take me to the downloads" flow makes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PAGE = 'https://quaternius.itch.io/stylized-nature-megakit';
const OUT = path.resolve('assets-src/nature-kit');
fs.mkdirSync(OUT, { recursive: true });
const jar = new Map();
const cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
async function req(url, opts = {}, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { ...opts, headers: { cookie: cookies(), 'user-agent': 'starfall-asset-fetch', ...(opts.headers || {}) }, redirect: 'follow' });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const j = kv.indexOf('='); jar.set(kv.slice(0, j), kv.slice(j + 1)); }
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 4000 * (i + 1))); continue; }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res;
  }
  throw new Error(`${url}: rate limited`);
}
const csrf = (html) => /csrf_token" value="([^"]+)/.exec(html)?.[1];
const form = (t) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf_token=${encodeURIComponent(t)}` });

const page = await (await req(PAGE)).text();
const { url: dlPage } = await (await req(`${PAGE}/download_url`, form(csrf(page)))).json();
const dl = await (await req(dlPage)).text();
const uploads = [...dl.matchAll(/data-upload_id="(\d+)"/g)].map((m) => m[1]);
if (!uploads.length) throw new Error('no upload found on the download page');
const upload = uploads[0];   // the Standard (CC0, glTF/FBX/OBJ) zip
const { url } = await (await req(`${PAGE}/file/${upload}?source=game_download&as_props=1`, form(csrf(dl)))).json();
const zip = path.join(OUT, 'nature-kit.zip');
const buf = Buffer.from(await (await req(url)).arrayBuffer());
fs.writeFileSync(zip, buf);
console.log(`downloaded ${(buf.length / 1048576).toFixed(1)} MB -> ${zip}`);
execFileSync('unzip', ['-oq', zip, '-d', OUT], { stdio: 'inherit' });
console.log('unzipped into', OUT);
