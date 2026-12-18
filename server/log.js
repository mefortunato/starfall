// The server's log (R0.6). One JSON object per line on stdout, recording only: server start/stop, match start/end,
// connection counts, refusals by reason and errors. It never records IP addresses, player names or chat text: fields
// with those names are dropped, and any string that looks like an IP address is masked. See Privacy in README.md.

const DENY = new Set(['ip', 'addr', 'address', 'remote', 'remoteAddress', 'host', 'name', 'names', 'chat', 'm', 'msg', 'message', 'text', 'contact', 'ua', 'headers']);
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const IPV6 = /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])|::ffff:[\d.]+/gi;

/** Makes one value safe to log. Strings lose anything address-shaped and are cut to 300 characters. */
export function clean(v, depth = 0) {
  if (typeof v === 'string') return v.replace(IPV4, '[ip]').replace(IPV6, '[ip]').slice(0, 300);
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  if (v instanceof Error) return clean(`${v.name}: ${v.message}`);
  if (Array.isArray(v)) return depth > 2 ? [] : v.slice(0, 20).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object') {
    if (depth > 2) return {};
    const o = {};
    for (const [k, x] of Object.entries(v)) if (!DENY.has(k)) o[k] = clean(x, depth + 1);
    return o;
  }
  return undefined;
}

/** createLogger({ write }) -> { event(name, fields), matchStart, matchEnd, error, connections, lines }. */
export function createLogger({ write = (line) => console.log(line), now = () => new Date() } = {}) {
  const lines = []; // the last lines, for tests
  const event = (ev, fields = {}) => {
    const line = JSON.stringify({ t: now().toISOString(), ev, ...clean(fields) });
    lines.push(line);
    if (lines.length > 100) lines.shift();
    write(line);
  };
  return {
    lines,
    event,
    start: (info) => event('start', info),
    stop: () => event('stop'),
    matchStart: ({ seed, soldiers, skill }) => event('match_start', { seed, soldiers, skill }),
    matchEnd: ({ seed, winner, seconds, humans }) => event('match_end', { seed, winner, seconds: Math.round(seconds), humans }),
    connections: ({ open, peak, joined }) => event('connections', { open, peak, joined }),
    refused: (reason) => event('refused', { reason }),
    aimFlag: ({ seed, id, shots, hits, heads, rejected, accuracy, headRate }) => event('aim_flag', { seed, id, shots, hits, heads, rejected, accuracy, headRate }),
    error: (where, err) => event('error', { where, error: err }),
  };
}
