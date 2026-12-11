// The AI commander and the Vault (P4.3, DESIGN section 6): one Vault per team, built once the core economy stands (the build order
// past AI_VAULT.afterStep, a minimum match time, the flux for it plus a reserve), on safe ground beside the stronghold (a fixed sweep
// of spots beside it inside its territory, nearest first, none with an enemy its team sees nearby), or on a free pad of a held Control Field
// when there is no spot at home. A lost Vault (or a site of one) is rebuilt after AI_VAULT.rebuildDelay. Numbers in vault-data.js.
//
// Fog: it judges danger only from what its team sees (ai-vision.js intelOf). The stats (ai.stats.vault) feed tools/sim.mjs:
// { placed, pads, lost, built: [match seconds each Vault was finished] }.

import { STRUCTURES } from './data.js';
import { canPlace } from './rules.js';
import { intelOf } from './ai-vision.js';
import { AI_VAULT as A } from './vault-data.js';
import { BOT_SITES as BS } from './construction-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The AI's vault counters (created on first use). */
export function vaultStats(ai) {
  return (ai.stats.vault ??= { placed: 0, pads: 0, lost: 0, built: [] });
}

/** Is an enemy the team sees (a soldier, or an awake Vey) within r of (x, z)? */
function threatNear(m, team, x, z, r) {
  const intel = intelOf(m, team);
  for (const p of m.players.values()) {
    if (p.alive && p.team !== team && p.role === 'soldier' && p.pos && Math.hypot(p.pos.x - x, p.pos.z - z) < r && intel.sees(p)) return true;
  }
  for (const a of m.aliens?.list?.() ?? []) {
    if (a.alive && !a.dormant && a.pos && Math.hypot(a.pos.x - x, a.pos.z - z) < r && intel.sees(a)) return true;
  }
  return false;
}

/** A placement context that can be read many times (match.placementContext hands out a one-shot iterator of the structures). */
const placeCtx = (m, team) => {
  const ctx = m.placementContext(team);
  return { ...ctx, structures: [...ctx.structures], flux: 1e9 };
};

/** A valid spot for the Vault behind the stronghold ({ x, z, rot }), or null. Deterministic: no dice. */
export function vaultSpot(ai) {
  const m = ai.m, b = ai.base, team = ai.team;
  if (!b) return null;
  const ctx = placeCtx(m, team);
  for (const d of A.ring.dists) {
    for (const da of A.ring.angles) {
      const a = ai.facing + da, x = b.x + Math.sin(a) * d, z = b.z + Math.cos(a) * d;
      const r = canPlace(ctx, team, 'vault', x, z, a);
      if (!r.ok || ai.avoided(r.x, r.z) || threatNear(m, team, r.x, r.z, A.enemySafe)) continue;
      return { x: r.x, z: r.z, rot: r.rot ?? a };
    }
  }
  return null;
}

/** A free pad of a held field for the Vault ({ x, z, rot }), or null. */
export function vaultPad(ai) {
  const m = ai.m, fo = m.fieldOutposts, team = ai.team;
  if (!A.pad || !fo?.rules || !m.fields?.list || !ai.base) return null;
  const held = m.fields.list().filter((f) => f.owner === team).sort((x, y) => flat(x, ai.base) - flat(y, ai.base) || x.n - y.n);
  const ctx = placeCtx(m, team);
  for (const f of held) {
    if (threatNear(m, team, f.x, f.z, A.padEnemySafe)) continue;
    for (const pad of fo.free(f.n)) {
      const r = canPlace(ctx, team, 'vault', pad.x, pad.z, ai.facing);
      if (r.ok) return { x: r.x, z: r.z, rot: r.rot ?? ai.facing, pad: true };
    }
  }
  return null;
}

/** Is a Vault due: none standing or building, the build order and the clock far enough, not just after a loss, the base not under fire? */
export function vaultDue(ai) {
  const m = ai.m;
  if (!m.vault?.on || !STRUCTURES.vault || !ai.base || m.over || ai.own('vault').length) return false;
  if (ai.step < A.afterStep || m.time < A.minTime || m.time - (ai.vaultLostAt ?? -1e9) < A.rebuildDelay) return false;
  return m.time - (ai.base.lastHit ?? -1e9) >= A.baseQuiet;
}

/** The build order holds back while it saves up for a due Vault (at most AI_VAULT.saveFor s, then they share the flux again). */
export function vaultSaving(ai) {
  return ai.vaultDueAt != null && ai.m.time - ai.vaultDueAt < A.saveFor && vaultDue(ai);
}

/** On its own cadence (AI_VAULT.think): note a finished or lost Vault, and place one when due. */
export function commanderVault(ai) {
  const m = ai.m, team = ai.team, st = vaultStats(ai);
  if (!m.vault?.on || !STRUCTURES.vault || !ai.base || m.over) return;
  const mine = ai.own('vault');
  // Bookkeeping: the Vault it placed was finished, or is gone (shot, demolished, a site lost, collapsed with its pad).
  if (ai.vaultId != null) {
    const s = m.structures.get(ai.vaultId);
    if (!s) { st.lost++; ai.vaultLostAt = m.time; ai.vaultId = null; ai.vaultDone = false; }
    else if (s.progress >= 1 && !ai.vaultDone) { ai.vaultDone = true; st.built.push(Math.round(m.time)); }
  }
  if (mine.length) {
    if (ai.vaultId == null) ai.vaultId = mine[0].id; // one it did not place (a person in the chair earlier): keep track of it
    return;
  }
  if (!vaultDue(ai)) { ai.vaultDueAt = null; return; }
  if (m.teams[team].flux < m.structureCost(team, 'vault') + A.reserve) { ai.vaultDueAt ??= m.time; return; } // saving up (vaultSaving)
  const cs = m.construction;
  if (cs?.on && cs.openSites(team).length >= ai.openAllowed()) return; // waits on its builders like the build order
  if (cs?.on && cs.openSites(team).some((s) => cs.idleFor(s.id) > BS.stallBoost)) return;
  const spot = vaultSpot(ai) ?? vaultPad(ai);
  if (!spot) return;
  const r = m.build(team, 'vault', spot.x, spot.z, spot.rot);
  if (typeof r === 'string') return;
  ai.vaultId = r.id;
  ai.vaultDueAt = null;
  ai.vaultDone = r.progress >= 1;
  if (ai.vaultDone) st.built.push(Math.round(m.time));
  st.placed++;
  if (spot.pad) st.pads++;
}
