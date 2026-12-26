// Saves a headless match the way the server saves a played one (shared/game/replay.js): `<name>.replay.gz` to watch, `<name>.json` with its figures.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { recordMatch } from '../shared/game/replay.js';

/** Records `match` until it ends. close() writes the pair and returns true, or false when the match did not end. */
export function saveRecording(match, dir, name, extra = {}) {
  const lines = [], file = path.join(dir, `${name}.replay.gz`);
  let digest = null;
  const rec = recordMatch(match, { line: (t) => lines.push(t), done: (d) => { digest = d; }, meta: { name, date: new Date().toISOString() } });
  return {
    file,
    close() {
      rec.stop();
      if (!digest) return false;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, zlib.gzipSync(`${lines.join('\n')}\n`));
      fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ ...digest, ...extra, name }));
      return true;
    },
  };
}
