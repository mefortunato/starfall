// Client half of the melee system (shared/game/systems/melee.js): draws the Lunge's dash streak. The swing arcs and the
// view model / third-person swing are drawn from `hit` and `shot` events by game.js (drawAttack) and fps.js; stun shows through the
// `stats` system (speed) and a toast. Nothing to send: melee actions go out as ordinary C.2 `action` messages.

import { teamFx } from '../vfx.js';

export default function melee(game) {
  // Combat VFX need to know teams and what a shot hit (effects.js teamAt / kindAt): hand the effects the game once.
  game.effects.bind(game);
  return {
    id: 'melee',
    messages: {
      dash(msg) {
        // The lunger's team colour (Aurex cyan, Unbound amber), so a dash reads as friend or foe.
        const team = game.roster.get(+String(msg.a).slice(1))?.team;
        game.effects.streak(msg.f, msg.to, teamFx(team).core);
      },
    },
  };
}
