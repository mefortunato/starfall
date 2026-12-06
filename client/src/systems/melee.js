// Client half of the melee system (shared/game/systems/melee.js): draws the Lunge's dash streak. The swing arcs and the
// view model / third-person swing are drawn from `hit` and `shot` events by game.js (drawAttack) and fps.js; stun shows through the
// `stats` system (speed) and a toast. Nothing to send: melee actions go out as ordinary C.2 `action` messages.

export default function melee(game) {
  return {
    id: 'melee',
    messages: {
      dash(msg) {
        if (msg.a === `p${game.myId}`) game.effects.streak(msg.f, msg.to);
        else game.effects.streak(msg.f, msg.to, '#ffb060');
      },
    },
  };
}
