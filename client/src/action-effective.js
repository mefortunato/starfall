// The action bar's numbers for MY pairing: base record values (cast, cooldown, range) replaced by what the match
// really applies for this race x profession (DESIGN §17.8, shared/game/synergies.js). The server enforces the same
// numbers through the actionParam / actionCooldown hooks; this only keeps the bar's text, sweep and range greying honest.

import { actionValue, cooldownFor } from '../../shared/game/synergies.js';

/** `rec` with effective cast / cooldown / range for soldier `me` ({ race, prof }); `hpFrac` feeds hp-gated cooldowns (Overclock). Returns rec itself when nothing changes. */
export function effectiveRecord(rec, me, hpFrac = 1) {
  if (!rec || !me?.prof || !me.race || !rec.id) return rec;
  const out = { ...rec };
  if (rec.cast != null) out.cast = actionValue(me, rec.id, 'cast', rec.cast);
  if (rec.range != null) out.range = actionValue(me, rec.id, 'range', rec.range);
  if (rec.cooldown) out.cooldown = Math.round(cooldownFor(rec.cooldown, me, rec.id, hpFrac) * 100) / 100;
  return out.cast === rec.cast && out.range === rec.range && out.cooldown === rec.cooldown ? rec : out;
}
