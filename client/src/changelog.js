// What's new (the landing page): CHANGELOG.md, read as data. Pure functions, tested in tests/landing.test.js.
//
// The file: `## Title · v0.2 · date`, a line or two about it, then `### Section` lists. Sections about running a server are
// left out for players.

const HIDDEN = /^for hosts$/i;
/** Markdown marks a player should not see: `code`, **bold**, [text](link). */
const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`]|\*\*/g, '').replace(/\s+/g, ' ').trim();

/** [{ title, version, date, intro, sections: [{ title, items }] }], in the file's order (newest first). */
export function parseChangelog(md) {
  const out = [];
  let rel = null, sec = null, last = null;
  for (const line of String(md ?? '').split(/\r?\n/)) {
    const h2 = /^##\s+(.+)/.exec(line), h3 = /^###\s+(.+)/.exec(line), li = /^\s*[-*]\s+(.+)/.exec(line);
    if (h3) { if (rel) { sec = { title: plain(h3[1]), items: [] }; rel.sections.push(sec); last = null; } } else if (h2) {
      const [title, version = '', ...date] = h2[1].split('·').map(plain);
      rel = { title, version, date: date.join(' · '), intro: '', sections: [] };
      out.push(rel); sec = null; last = null;
    } else if (!rel) continue;
    else if (li && sec) { sec.items.push(li[1]); last = sec; } else if (!line.trim()) last = null;
    else if (last) last.items[last.items.length - 1] += ` ${line.trim()}`;     // a wrapped list item
    else if (!sec) rel.intro += ` ${line.trim()}`;
  }
  for (const r of out) {
    r.intro = plain(r.intro);
    r.sections = r.sections.filter((s) => s.items.length && !HIDDEN.test(s.title)).map((s) => ({ ...s, items: s.items.map(plain) }));
  }
  return out;
}

/** What tells one release from another. */
export const releaseKey = (r) => (r ? `${r.version}|${r.title}` : '');

export const NEWS_KEY = 'starfall.news';
/** Is there something this browser has not been shown? A first visit has nothing to compare with, so nothing is "new". */
export function hasNews(store, releases) {
  try { const seen = store?.getItem(NEWS_KEY); return !!seen && !!releases[0] && seen !== releaseKey(releases[0]); } catch { return false; }
}
export function markNewsSeen(store, releases) {
  try { if (releases[0]) store?.setItem(NEWS_KEY, releaseKey(releases[0])); } catch { /* private mode or full */ }
}

/** The first `n` things a release brings: for the short card on the Play page. */
export const highlights = (release, n = 3) => (release?.sections ?? []).filter((s) => !/known problems/i.test(s.title)).flatMap((s) => s.items).slice(0, n)
  .map((t) => /^.*?[.!?](?=\s|$)/.exec(t)?.[0] ?? t);
