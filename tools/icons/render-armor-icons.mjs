// G.2: Render the 48 armor piece icons (8 families x 6 pieces) from the soldiers' armour models into client/public/icons/armor.webp.
// Usage: node tools/icons/render-armor-icons.mjs [--port 3542] [--preview]

import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3542));
const wantPreview = args.includes('--preview');
const base = `http://localhost:${port}`;

const req = createRequire(import.meta.url);
let pw;
try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
  stdio: 'ignore',
});
process.on('exit', () => server.kill());

for (let i = 0; i < 120; i++) {
  try { if ((await fetch(base)).ok) break; } catch { /* waiting */ }
  await new Promise((r) => setTimeout(r, 500));
}

const launchOpts = {
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};
if (process.env.CHROME_PATH) launchOpts.executablePath = process.env.CHROME_PATH;
let browser;
try {
  browser = await pw.chromium.launch(launchOpts);
} catch (err) {
  if (!launchOpts.executablePath && fs.existsSync('/usr/bin/google-chrome')) {
    browser = await pw.chromium.launch({ ...launchOpts, executablePath: '/usr/bin/google-chrome' });
  } else {
    throw err;
  }
}
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });

await page.route(`${base}/__g2_icons.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    await import('/@fs${path.join(here, 'render-armor-icons-page.js')}'); window.G2ready = true;</script></body>`,
}));

await page.goto(`${base}/__g2_icons.html`);
await page.waitForFunction(() => window.G2ready, null, { timeout: 180000 });

const { webp, previewPng } = await page.evaluate(() => window.renderArmorAtlas());

const outAtlas = path.join(root, 'client/public/icons/armor.webp');
fs.mkdirSync(path.dirname(outAtlas), { recursive: true });
fs.writeFileSync(outAtlas, Buffer.from(webp.split(',')[1], 'base64'));
console.log(`wrote ${path.relative(root, outAtlas)} (${fs.statSync(outAtlas).size} bytes)`);

if (wantPreview) {
  const outPrev = path.join(root, 'smoke-out/armor-atlas-preview.png');
  fs.mkdirSync(path.dirname(outPrev), { recursive: true });
  fs.writeFileSync(outPrev, Buffer.from(previewPng.split(',')[1], 'base64'));
  console.log(`wrote ${path.relative(root, outPrev)}`);
}

await browser.close();
server.kill();
