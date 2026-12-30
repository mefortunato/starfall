// Client half of squads (shared/game/systems/squads.js, DESIGN §17.10): keeps which squad each teammate is in, for the team
// window (a letter on every row and the button that switches squads). Hook: game.squads.{ of(id), mine(), switchSquad() }.

import { SQUADS } from '../../../shared/game/squads-data.js';
import { SQUADS_UI as T } from '../squads-ui-data.js';

export default function squads(game) {
  const of = new Map(); // player id → squad index
  const mine = () => of.get(game.myId) ?? null;
  const api = {
    id: 'squads',
    of: (id) => of.get(id) ?? null,
    mine,
    switchSquad() {
      const n = mine();
      if (n !== null) game.net.send({ t: 'squad', n: (n + 1) % SQUADS.names.length });
    },
    onWelcome(d) {
      of.clear();
      for (const [id, n] of d?.of ?? []) of.set(id, n);
    },
    messages: {
      squad(msg) {
        const had = of.get(msg.id);
        of.set(msg.id, msg.n);
        if (msg.id === game.myId && had !== undefined && had !== msg.n) game.hud?.toast(T.moved(SQUADS.names[msg.n]), 'info', 1800);
      },
    },
    dispose() { if (game.squads === api) delete game.squads; },
  };
  game.squads = api;
  return api;
}
