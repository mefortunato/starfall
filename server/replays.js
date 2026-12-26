// The battles the server keeps (DESIGN §17.24): records every match (shared/game/replay.js) to a gzipped file while it is fought and keeps it
// when it ended, a person played in it and it was long enough; the oldest go when there are too many. Next to each `<id>.replay.gz` stands
// `<id>.json`, its digest, for the list and for tools/balance.mjs.
//
//   GET /api/replays        { replays: [{ id, name, size, time, winner, people, ended, bytes }] }, newest first
//   GET /api/replays/<id>   the file
//
// Nothing is offered before the battle is over, so a recording tells nobody anything about a match that is still on. A file holds what a
// spectator sees, callsigns included; what people type is not in it (REPLAY.drop), nor accounts or addresses. A disk that fails costs the
// recording, never the match.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { recordMatch } from '../shared/game/replay.js';
import { REPLAY } from '../shared/game/replay-data.js';
import { REPLAYS } from './lobby-data.js';
import { RateTable } from './limiter.js';

const ID = /^[0-9]{13}-[0-9a-f]{8}$/;

export function createReplays({ dir, keep = REPLAYS.keep, maxMb = REPLAYS.maxMb, minSeconds = REPLAY.minSeconds, version = '', log = {}, now = () => Date.now() }) {
  const rate = new RateTable(REPLAYS.burst, REPLAYS.perMin / 60);
  const running = new Set();
  let kept = [];    // list rows, newest first
  const file = (id, ext) => path.join(dir, `${id}.${ext}`);
  const fail = (e) => log.error?.('replays', e);

  const rowOf = (id, d, bytes) => ({ id, name: d.name ?? '', size: d.size, time: d.time, winner: d.winner, people: d.people, ended: d.ended, bytes });

  function load() {
    let names;
    try { names = fs.readdirSync(dir); } catch { return; } // nothing saved yet
    for (const n of names) {
      if (/^[0-9]{13}-[0-9a-f]{8}\.part$/.test(n)) { fs.rmSync(path.join(dir, n), { force: true }); continue; } // cut off by a crash
      const id = n.endsWith('.json') ? n.slice(0, -5) : '';
      if (!ID.test(id)) continue;
      try { kept.push(rowOf(id, JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')), fs.statSync(file(id, 'replay.gz')).size)); } catch { /* half of a pair: leave it alone */ }
    }
    kept.sort((a, b) => (a.id < b.id ? 1 : -1));
  }

  function prune() {
    let sum = 0;
    const stay = [];
    for (const r of kept) {
      sum += r.bytes;
      if (stay.length < keep && (sum <= maxMb * 1e6 || !stay.length)) stay.push(r);
      else for (const ext of ['replay.gz', 'json']) fs.rmSync(file(r.id, ext), { force: true });
    }
    kept = stay;
  }

  /** Starts recording a match. Returns { stop() } or null when nothing is saved here. */
  function record(match, { name = '' } = {}) {
    if (keep <= 0) return null;
    const id = `${String(now()).padStart(13, '0')}-${randomBytes(4).toString('hex')}`, part = file(id, 'part');
    let broken = false, gz = null, rec = null;
    const drop = () => { running.delete(handle); gz?.destroy(); out?.destroy(); fs.rm(part, { force: true }, () => {}); };
    const broke = (e) => { if (broken) return; broken = true; fail(e); rec?.stop(); drop(); };
    let out = null;
    const handle = { stop: () => rec?.stop(), finished: null };
    try {
      fs.mkdirSync(dir, { recursive: true });
      out = fs.createWriteStream(part);
      gz = zlib.createGzip();
      out.on('error', broke); gz.on('error', broke);
      gz.pipe(out);
      running.add(handle);
      rec = recordMatch(match, {
        meta: { name, version, date: new Date(now()).toISOString() },
        line: (text) => { if (!broken) gz.write(`${text}\n`); },
        failed: () => { broken = true; drop(); },
        done(digest) {
          if (broken) return;
          if (!digest.people || digest.time < minSeconds) { broken = true; drop(); return; }
          handle.finished = new Promise((resolve) => {
            out.on('close', () => {
              running.delete(handle);
              if (!broken) try {
                const d = { ...digest, name, version, ended: new Date(now()).toISOString() };
                fs.writeFileSync(file(id, 'json'), JSON.stringify(d));
                fs.renameSync(part, file(id, 'replay.gz'));
                kept.unshift(rowOf(id, d, fs.statSync(file(id, 'replay.gz')).size));
                prune();
              } catch (e) { fail(e); fs.rm(part, { force: true }, () => {}); }
              resolve();
            });
            gz.end();
          });
        },
      });
    } catch (e) { broke(e); return null; }
    return handle;
  }

  /** Answers the two addresses above. Returns whether it was one of them. */
  function http(req, res, addr) {
    const url = (req.url || '').split('?')[0];
    if (url !== '/api/replays' && !url.startsWith('/api/replays/')) return false;
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body)); return true; };
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'Method not allowed', code: 'method' });
    if (url === '/api/replays') return json(200, { replays: kept.slice(0, REPLAYS.listMax), on: keep > 0 });
    const r = kept.find((x) => x.id === url.slice('/api/replays/'.length));
    if (!r) return json(404, { error: 'That replay is not here any more.', code: 'unknown' });
    if (!rate.take(addr || '?')) return json(429, { error: 'Too many downloads. Try again in a minute.', code: 'rate' });
    const src = fs.createReadStream(file(r.id, 'replay.gz'));
    src.on('error', (e) => { fail(e); if (!res.headersSent) json(404, { error: 'That replay is not here any more.', code: 'unknown' }); else res.destroy(); });
    src.on('open', () => {
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': r.bytes, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="starfall-${r.id}.replay.gz"` });
      if (req.method === 'HEAD') { src.destroy(); res.end(); } else src.pipe(res);
    });
    res.on('close', () => src.destroy());
    return true;
  }

  if (keep > 0) { try { load(); prune(); } catch (e) { fail(e); } }
  return {
    record, http,
    list: () => kept.slice(),
    /** The server stops: battles that are not over are not kept. */
    close() { for (const h of [...running]) if (!h.finished) h.stop(); },
  };
}
