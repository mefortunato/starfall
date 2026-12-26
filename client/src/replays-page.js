// The Replays page of the menu (DESIGN §17.24): the battle fought last in this window, what the server has kept, and a file of your own.
import './replays-page.css';
import { TEAMS } from '../../shared/game/data.js';
import { fetchReplays, downloadReplay, saveFile } from './replay-files.js';
import { clock } from './replay-bar.js';

export const REPLAY_TEXT = {
  last: 'Your last solo battle',
  lastNone: 'Finish a solo battle, or watch one to its end, and it is here until you close the page. Save it to keep it.',
  server: 'Battles on this server',
  serverNone: 'None yet. A battle is saved when it is over, if somebody played in it.',
  serverOff: 'This server does not save battles.',
  offline: 'Could not load the list from the server.',
  file: 'From a file',
  fileHint: 'A replay you saved, or one somebody sent you.',
  open: 'Open a replay file',
  watch: 'Watch', save: 'Save to a file', busy: 'Loading the replay…',
};

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (text, cls, fn) => { const b = h('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
/** The facts of a row: "5 v 5 · 23:14 · Aurex won · 2 people". */
export const factsOf = (d) => [
  `${d.size} v ${d.size}`, clock(d.time), TEAMS[d.winner] ? `${TEAMS[d.winner].short} won` : '', d.people ? `${d.people} ${d.people === 1 ? 'person' : 'people'}` : 'bots only',
].filter(Boolean).join(' · ');
export function whenOf(iso, now = Date.now()) {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (!Number.isFinite(m)) return '';
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

/** `play(getBlob, title)` starts one (it reports its own errors). Returns { open(), close(), setLast(row | null) }. */
export function mountReplays(root, { play }) {
  let last = null, seen = 0;
  const mine = h('div', 'rp-list'), server = h('div', 'rp-list');
  const pick = h('input'); pick.type = 'file'; pick.accept = '.gz,application/gzip'; pick.hidden = true; pick.id = 'replay-file';
  pick.onchange = () => { const f = pick.files[0]; pick.value = ''; if (f) play(async () => f, f.name.replace(/\.replay\.gz$|\.gz$/, '')); };
  const block = (title, ...body) => { const s = h('section'); s.append(h('h3', null, title), ...body); return s; };
  root.replaceChildren(h('h2', null, 'Replays'), block(REPLAY_TEXT.last, mine), block(REPLAY_TEXT.server, server), block(REPLAY_TEXT.file, h('p', 'rp-note', REPLAY_TEXT.fileHint), button(REPLAY_TEXT.open, 'ghost', () => pick.click()), pick));

  function row(title, facts, getBlob, fileName, id) {
    const r = h('div', 'rp-row'), text = h('div', 'rp-text');
    if (id) r.dataset.id = id;
    text.append(h('b', null, title), h('small', null, facts));
    const save = button(REPLAY_TEXT.save, 'ghost', async () => { save.disabled = true; try { const b = await getBlob(); if (b) saveFile(b, fileName); } catch (e) { note(e.message); } save.disabled = false; });
    r.append(text, save, button(REPLAY_TEXT.watch, 'rp-watch', () => play(getBlob, title)));
    return r;
  }
  let status = null;
  function note(text) { status?.remove(); status = h('p', 'rp-note', text); server.append(status); }
  const drawLast = () => mine.replaceChildren(last ? row(last.title, factsOf(last), last.blob, `starfall-${last.seed}.replay.gz`) : h('p', 'rp-note', REPLAY_TEXT.lastNone));
  async function refresh() {
    const n = ++seen, r = await fetchReplays();
    if (n !== seen) return;
    if (!r.ok || !r.on || !r.replays.length) { server.replaceChildren(h('p', 'rp-note', !r.ok ? REPLAY_TEXT.offline : r.on ? REPLAY_TEXT.serverNone : REPLAY_TEXT.serverOff)); return; }
    server.replaceChildren(...r.replays.map((d) => row(d.name || 'Battle', `${whenOf(d.ended)} · ${factsOf(d)}`, () => downloadReplay(d.id), `starfall-${d.id}.replay.gz`, d.id)));
  }
  drawLast();
  return { open: () => { drawLast(); refresh(); }, close() { seen++; }, setLast(r) { last = r; drawLast(); } };
}
