// Personal perk draft summary for a team's soldiers (tools/sim.mjs, tools/pperk-draft-scan.mjs): each soldier's top
// two tags (its build signature), keystones taken, and build diversity = distinct signatures.

import { CARDS_BY_ID } from '../shared/game/personal-perks-data.js';

export function buildOf(m, p) {
  const tags = {};
  for (const id of m.pperks.owned(p)) for (const t of CARDS_BY_ID[id].tags) tags[t] = (tags[t] ?? 0) + 1;
  const top = Object.entries(tags).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2).map(([t]) => t);
  return { tags, signature: top.sort().join('+') || '-' };
}

export function pperkSummary(m, soldiers) {
  const keystones = {}, sigs = new Set(), builds = [];
  let rerolls = 0;
  for (const p of soldiers) {
    const b = buildOf(m, p);
    sigs.add(b.signature);
    builds.push(b.signature);
    for (const id of new Set(m.pperks.owned(p))) if (CARDS_BY_ID[id].kind === 'keystone') keystones[id] = (keystones[id] ?? 0) + 1;
    rerolls += Math.floor(m.pperks.level(p) / 5) - m.pperks.rerolls(p);
  }
  return { keystones, diversity: sigs.size, builds, rerolls };
}
