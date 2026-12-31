// "Report a bug or idea" (R0.8): validation, a size-capped rotating JSON-lines store, and the POST /feedback handler.
// A stored report holds only: id, time, category, text, the optional contact the player typed, and (if they ticked the
// box) the diagnostics whitelist below. No IP address, header, name or chat is ever stored.

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { FEEDBACK } from './limits-data.js';
import { RateTable, TokenBucket } from './limiter.js';

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const str = (v, max) => (typeof v === 'string' ? v.replace(CONTROL, '').trim().slice(0, max) : '');

/** Checks a request body. Returns { ok: true, record } (without id and ts) or { ok: false, error }. Unknown fields are dropped. */
export function validateFeedback(body, cfg = FEEDBACK) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Send a JSON object.' };
  if (!cfg.categories.includes(body.category)) return { ok: false, error: 'Pick bug, idea or other.' };
  const text = str(body.text, cfg.maxText);
  if (text.length < 3) return { ok: false, error: 'Write a few words first.' };
  const record = { category: body.category, text };
  const contact = str(body.contact, cfg.maxContact);
  if (contact) record.contact = contact;
  const d = body.diag;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    const diag = {};
    const version = str(d.version, 40), quality = str(d.quality, 20), ua = str(d.ua, cfg.maxUa);
    if (version) diag.version = version;
    if (quality) diag.quality = quality;
    if (ua) diag.ua = ua;
    if (Number.isFinite(d.seed)) diag.seed = Math.trunc(d.seed);
    const list = (v, n, len) => (Array.isArray(v) ? v.slice(-n).map((x) => str(x, len)).filter(Boolean) : []);
    const errors = list(d.errors, cfg.maxErrors, cfg.maxErrorLen), notes = list(d.notes, cfg.maxNotes, cfg.maxNoteLen);
    if (errors.length) diag.errors = errors;
    if (notes.length) diag.notes = notes;
    if (Object.keys(diag).length) record.diag = diag;
  }
  return { ok: true, record };
}

/** Appends JSON lines to dir/file, rotating (file -> file.1 -> ... ) before it would pass maxFileBytes; keeps `keepFiles`. */
export function createStore({ dir = FEEDBACK.dir, file = FEEDBACK.file, maxFileBytes = FEEDBACK.maxFileBytes, keepFiles = FEEDBACK.keepFiles } = {}) {
  const main = path.join(dir, file);
  const rotate = () => {
    for (let i = keepFiles - 1; i >= 1; i--) {
      const from = i === 1 ? main : `${main}.${i - 1}`, to = `${main}.${i}`;
      if (!fs.existsSync(from)) continue;
      if (i === keepFiles - 1 && fs.existsSync(to)) fs.rmSync(to);
      fs.renameSync(from, to);
    }
  };
  return {
    main,
    /** Every record kept, newest first. A line that does not parse is skipped. */
    read() {
      const out = [];
      for (let i = 0; i < keepFiles; i++) {
        let text;
        try { text = fs.readFileSync(i ? `${main}.${i}` : main, 'utf8'); } catch { continue; }
        for (const line of text.split('\n').reverse()) {
          if (line) try { out.push(JSON.parse(line)); } catch { /* a torn line */ }
        }
      }
      return out;
    },
    append(record) {
      fs.mkdirSync(dir, { recursive: true });
      const line = `${JSON.stringify(record)}\n`;
      let size = 0;
      try { size = fs.statSync(main).size; } catch { /* first report */ }
      if (size > 0 && size + Buffer.byteLength(line) > maxFileBytes) rotate();
      fs.appendFileSync(main, line);
    },
  };
}

/** Reads a request body with a hard cap; resolves { body } or { error: 'too_big' | 'bad_json' }. */
export function readJson(req, maxBytes = FEEDBACK.maxBodyBytes) {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length']);
    if (declared > maxBytes) { req.resume(); resolve({ error: 'too_big' }); return; }
    const chunks = [];
    let size = 0, done = false;
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) { finish({ error: 'too_big' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { finish({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch { finish({ error: 'bad_json' }); }
    });
    req.on('error', () => finish({ error: 'bad_json' }));
  });
}

/**
 * The POST /feedback handler. `addressOf(req)` keys the in-memory rate limit (never stored). Returns
 * async (req, res) => void; responds with JSON { ok, id? , error? }.
 */
export function createFeedbackHandler({ store, log, addressOf = (req) => req.socket.remoteAddress || '?', cfg = FEEDBACK, now = Date.now, enabled = true }) {
  const perAddress = new RateTable(cfg.perAddress, cfg.perAddress / (cfg.perAddressWindowMs / 1000));
  const overall = new TokenBucket(cfg.perHour, cfg.perHour / 3600, now());
  const reply = (res, code, obj) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  };
  return async (req, res) => {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(res, 405, { ok: false, error: 'POST only.' }); }
    if (!enabled) return reply(res, 503, { ok: false, error: 'Reports are switched off on this server.' });
    if (!perAddress.take(addressOf(req), now()) || !overall.take(now())) {
      log?.event('feedback', { result: 'rate_limited' });
      return reply(res, 429, { ok: false, error: 'Too many reports. Try again in a few minutes.' });
    }
    const { body, error } = await readJson(req, cfg.maxBodyBytes);
    if (error) return reply(res, error === 'too_big' ? 413 : 400, { ok: false, error: error === 'too_big' ? 'That report is too long.' : 'Could not read that report.' });
    const v = validateFeedback(body, cfg);
    if (!v.ok) return reply(res, 400, { ok: false, error: v.error });
    const record = { id: randomBytes(5).toString('hex'), ts: new Date(now()).toISOString(), ...v.record };
    try { store.append(record); } catch (e) {
      log?.error('feedback', e);
      return reply(res, 500, { ok: false, error: 'Could not save the report.' });
    }
    log?.event('feedback', { result: 'saved', category: record.category, diag: !!record.diag });
    return reply(res, 200, { ok: true, id: record.id });
  };
}
