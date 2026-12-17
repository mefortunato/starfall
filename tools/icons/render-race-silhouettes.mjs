// G.3: Render holographic race silhouettes from the 3D Quaternius models into client/public/icons/races/<race>.webp.
// Usage: node tools/icons/render-race-silhouettes.mjs [--port 3543]

import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3543));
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

const page = await browser.newPage({ viewport: { width: 512, height: 640 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });

await page.route(`${base}/__g3_silhouettes.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    await import('/@fs${path.join(here, 'render-race-silhouettes-page.js')}'); window.G3ready = true;</script></body>`,
}));

await page.goto(`${base}/__g3_silhouettes.html`);
await page.waitForFunction(() => window.G3ready, null, { timeout: 180000 });

const dataUrls = await page.evaluate(() => window.renderRaceSilhouettes());
const outDir = path.join(root, 'client/public/icons/races');
fs.mkdirSync(outDir, { recursive: true });

for (const [race, url] of Object.entries(dataUrls)) {
  const outPath = path.join(outDir, `${race}.webp`);
  fs.writeFileSync(outPath, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`wrote ${path.relative(root, outPath)} (${fs.statSync(outPath).size} bytes)`);
}

await browser.close();
server.kill();
