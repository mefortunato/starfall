// Original-IP check (R0.6). CLAUDE.md forbids names, characters and assets from other games. This scans the repo's own
// content for a blocklist of other games' names and fails on any hit outside the allowlist.
//
//   node tools/ip-check.mjs        (also run by tests/ip-check.test.js, so `npm test` and `npm run check` cover it)
//
// Add a name to BLOCKLIST when a new franchise comes up in review. Files that must name the forbidden games in order to
// forbid them are in ALLOW (file -> the terms it may contain); keep that list short.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Case-insensitive, whole-word patterns; a leading '=' makes one case-sensitive ('=Savage': the game, not the adjective). Kept specific so ordinary English words (halo, doom, fallout) do not trip it. */
export const BLOCKLIST = [
  '=Savage', 'anarchy online', 'funcom', 'warcraft', 'starcraft', 'blizzard', 'diablo', 'zerg', 'protoss', 'tiberium',
  'command & conquer', 'halo infinite', 'master chief', 'mass effect', 'borderlands', 'team fortress', 'half-life',
  'counter-strike', 'unreal tournament', 'overwatch', 'fortnite', 'minecraft', 'apex legends', 'league of legends',
  'pokemon', 'pokémon', 'zelda', 'super mario', 'metroid', 'star wars', 'jedi', 'lightsaber', 'star trek', 'warhammer',
  'space marine', 'gundam', 'skyrim', 'elder scrolls', 'planetside', 'tribes ascend',
  'battlefield 1', 'call of duty', 'destiny 2', 'halo 3', 'quake 3', 'doom eternal',
];

/** Files that name the forbidden games to forbid them: path -> terms allowed there ('*' = anything). */
export const ALLOW = {
  'CLAUDE.md': ['Savage', 'anarchy online'],
  'tools/ip-check.mjs': ['*'],
  'tests/ip-check.test.js': ['*'],
  'docs/ARCHITECTURE.md': ['Savage', 'anarchy online'],
  'docs/DESIGN.md': ['Savage', 'anarchy online'],
  'docs/ROADMAP.md': ['Savage', 'anarchy online'],
  'docs/AGENTS.md': ['Savage', 'anarchy online'],
  'docs/ASSETS.md': ['Savage', 'anarchy online'],
  'README.md': ['Savage', 'anarchy online'],
  'docs/reference/movement-camera-combat.md': ['anarchy online'], // a feel-only research note (no names, art or assets reused)
};

const SCAN_DIRS = ['client', 'shared', 'server', 'docs', 'tools', 'tests', '.github'];
const SCAN_FILES = ['README.md', 'CLAUDE.md', 'CHANGELOG.md', 'package.json', 'LICENSE'];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'smoke-out']);
const TEXT = /\.(js|mjs|json|md|html|css|py|txt|yml|yaml|svg|glb)$/i; // .glb names live in a JSON chunk stored as text
const MAX_BYTES = 2_000_000;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.size <= MAX_BYTES && TEXT.test(name)) yield p;
  }
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = BLOCKLIST.map((entry) => {
  const cs = entry.startsWith('='), term = cs ? entry.slice(1) : entry;
  return { term, re: new RegExp(`(^|[^\\p{L}\\p{N}])${esc(term)}($|[^\\p{L}\\p{N}])`, cs ? 'u' : 'iu') };
});

/** Scan `root`; returns [{ file, line, term, text }] for hits not covered by `allow`. */
export function scan(root = ROOT, allow = ALLOW) {
  const files = [...SCAN_FILES.map((f) => path.join(root, f)), ...SCAN_DIRS.flatMap((d) => {
    try { return [...walk(path.join(root, d))]; } catch { return []; }
  })];
  const hits = [];
  for (const file of files) {
    let src;
    try { src = readFileSync(file, 'utf8'); } catch { continue; }
    const rel = path.relative(root, file).split(path.sep).join('/');
    const ok = allow[rel] || [];
    if (ok.includes('*')) continue;
    src.split('\n').forEach((text, i) => {
      for (const { term, re } of patterns) {
        if (re.test(text) && !ok.includes(term)) hits.push({ file: rel, line: i + 1, term, text: text.trim().slice(0, 120) });
      }
    });
  }
  return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hits = scan();
  if (hits.length) {
    console.error(`ip-check: ${hits.length} hit(s) on names from other games (CLAUDE.md: original IP only):`);
    for (const h of hits) console.error(`  ${h.file}:${h.line}  [${h.term}]  ${h.text}`);
    process.exit(1);
  }
  console.log('ip-check: clean');
}
