// The pure parts of the after-battle report's client (systems/report.js): chart geometry and the player table.

/** A round number at or above v for the top of an axis. */
export function niceTop(v) {
  if (!(v > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 4, 5, 6, 8, 10].map((m) => m * pow).find((t) => t >= v);
}

/** The SVG points of one column of the samples, for a plot of w × h with the top at `top`. */
export function linePoints(samples, col, top, w, h) {
  const end = samples.at(-1)?.[0] || 1;
  return samples.map((r) => `${(r[0] / end * w).toFixed(1)},${(h - Math.min(1, r[col] / top) * h).toFixed(1)}`).join(' ');
}

/** The sample nearest to fraction x (0..1) along the time axis. */
export function nearestSample(samples, x) {
  const at = x * (samples.at(-1)?.[0] ?? 0);
  return samples.reduce((best, r) => (Math.abs(r[0] - at) < Math.abs(best[0] - at) ? r : best), samples[0]);
}

/** Per team: rows [name cells...] sorted by kills then damage, and the totals. stats = the `end` message's, players = the report's. */
export function playerTables(stats, players) {
  const extra = new Map((players ?? []).map(([id, ...v]) => [id, v]));
  return [0, 1].map((team) => {
    const rows = stats.filter((r) => r.team === team).map((r) => {
      const [damage = 0, siege = 0, healed = 0] = extra.get(r.id) ?? [];
      return { id: r.id, name: r.name, bot: r.bot, role: r.role, v: [r.kills ?? 0, r.deaths ?? 0, r.assists ?? 0, damage, siege, healed] };
    }).sort((a, b) => b.v[0] - a.v[0] || b.v[3] - a.v[3]);
    return { team, rows, totals: rows.reduce((sum, r) => sum.map((s, i) => s + r.v[i]), [0, 0, 0, 0, 0, 0]) };
  });
}
