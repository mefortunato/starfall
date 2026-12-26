// Replays in the browser (DESIGN §17.24): keeping the battle fought in this page, reading a file, and what the server has kept.
import { recordMatch, readReplay } from '../../shared/game/replay.js';

/** Records an in-page match into a gzipped Blob. `blob()` resolves with it once the battle is over, or null if it never ended. */
export function keepMatch(match, meta = {}) {
  if (typeof CompressionStream === 'undefined') return null;
  const gz = new CompressionStream('gzip'), out = gz.writable.getWriter(), text = new TextEncoder();
  const whole = new Response(gz.readable).blob().catch(() => null);
  let part = [], size = 0, state = 'on', digest = null;
  const flush = () => { if (part.length) out.write(text.encode(part.join(''))).catch(() => {}); part = []; size = 0; };
  const rec = recordMatch(match, {
    meta: { ...meta, date: new Date().toISOString() },
    line(l) { part.push(l, '\n'); size += l.length; if (size > 65536) flush(); },
    done(d) { digest = d; state = 'done'; flush(); out.close().catch(() => {}); },
    failed() { state = 'gone'; out.abort().catch(() => {}); },
  });
  return { title: meta.name || '', get ready() { return state === 'done'; }, get digest() { return digest; }, blob: () => (state === 'done' ? whole : Promise.resolve(null)), stop: () => rec.stop() };
}

/** Unpacks and reads a replay file (Blob). Throws an Error with a sentence for the player. */
export async function openReplay(blob) {
  let text;
  try { text = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text(); } catch { throw new Error('That file is not a Starfall replay, or it is damaged.'); }
  return readReplay(text);
}

/** GET /api/replays: { ok, replays, on }. */
export async function fetchReplays(fetchFn = (...a) => globalThis.fetch(...a)) {
  try {
    const r = await fetchFn('/api/replays');
    if (!r.ok) return { ok: false, replays: [] };
    const j = await r.json();
    return Array.isArray(j?.replays) ? { ok: true, replays: j.replays, on: j.on !== false } : { ok: false, replays: [] };
  } catch { return { ok: false, replays: [] }; }
}
export async function downloadReplay(id, fetchFn = (...a) => globalThis.fetch(...a)) {
  let r;
  try { r = await fetchFn(`/api/replays/${encodeURIComponent(id)}`); } catch { throw new Error('Could not reach the server.'); }
  if (!r.ok) { const j = await r.json().catch(() => null); throw new Error(j?.error || 'That replay could not be loaded.'); }
  return r.blob();
}

/** Offers a Blob as a file. */
export function saveFile(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
