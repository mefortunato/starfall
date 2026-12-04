// Overtime: past MATCH.overtime seconds, structures take more and more damage, so every
// match ends. Also the smallest worked example of a match system (see ./index.js).
// The alien escalation in docs/DESIGN.md §7.4 replaces this system.

import { MATCH } from '../data.js';

export default function overtime(match) {
  const mul = () => {
    const over = match.time - MATCH.overtime;
    return over > 0 ? 1 + 0.5 * Math.ceil(over / MATCH.overtimeStep) : 1;
  };
  let last = 1;
  return {
    id: 'overtime',
    tick() {
      const m = mul();
      if (m > last) match.broadcast({ t: 'alert', m: `Overtime! Structures now take ${Math.round(m * 100)}% damage.` });
      if (m > 1) match.lateGame = true; // the AI commanders now go straight for the strongholds
      last = m;
    },
    modifyStructureDamage: (dmg) => dmg * mul(),
  };
}
