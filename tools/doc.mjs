// Print one section of a large doc instead of reading the whole file (DESIGN.md is ~46k tokens, ROADMAP.md was ~44k).
//
//   node tools/doc.mjs <section> [--file docs/DESIGN.md]    e.g. `npm run doc -- 17.17`, `npm run doc -- "Track A" --file docs/ROADMAP.md`
//   node tools/doc.mjs --toc [--file docs/ROADMAP.md]       headings with line numbers
//   node tools/doc.mjs --row G.1 [--file docs/ROADMAP.md]   one table row by its first cell (a work package)
//
// A section is the heading whose text starts with the given number (`17.17`, `3.2`) or contains the given words, up to the next
// heading of the same or a higher level.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function findSection(text, query) {
  const lines = text.split('\n');
  const q = query.trim().replace(/^§/, '').toLowerCase();
  const isNum = /^\d+(\.\d+)*$/.test(q);
  const at = lines.findIndex((l) => {
    const m = /^(#{1,6})\s+(.*)$/.exec(l);
    if (!m) return false;
    const h = m[2].toLowerCase();
    return isNum ? new RegExp(`^${q.replace(/\./g, '\\.')}(\\.|\\s|$)`).test(h) && !new RegExp(`^${q.replace(/\./g, '\\.')}\\.\\d`).test(h) : h.includes(q);
  });
  if (at < 0) return null;
  const level = /^(#+)/.exec(lines[at])[1].length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s/.exec(lines[i]);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return { start: at + 1, end, text: lines.slice(at, end).join('\n').trimEnd() };
}

export function toc(text) {
  return text.split('\n').map((l, i) => (/^#{1,6}\s/.test(l) ? `${String(i + 1).padStart(5)}  ${l}` : null)).filter(Boolean).join('\n');
}

export function findRow(text, id) {
  const want = id.trim().toLowerCase();
  return text.split('\n').filter((l) => /^\|/.test(l) && l.split('|')[1]?.trim().toLowerCase() === want);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--file');
  const file = fi >= 0 ? args.splice(fi, 2)[1] : 'docs/DESIGN.md';
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const text = readFileSync(path.resolve(root, file), 'utf8');
  if (args[0] === '--toc') console.log(toc(text));
  else if (args[0] === '--row') {
    const rows = findRow(text, args[1] ?? '');
    if (!rows.length) { console.error(`no row "${args[1]}" in ${file}`); process.exit(1); }
    console.log(rows.join('\n'));
  } else {
    const s = args.length ? findSection(text, args.join(' ')) : null;
    if (!s) { console.error(`no section "${args.join(' ')}" in ${file}; try --toc`); process.exit(1); }
    console.log(`${file} lines ${s.start}-${s.end}\n${s.text}`);
  }
}
