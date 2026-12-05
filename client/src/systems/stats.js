// Client half of the stat hook (shared/game/stats.js): keeps the local player's stats in
// game.stats so movement prediction and the arsenal match what the match computes.

import { setArsenalStats } from '../../../shared/game/arsenal.js';

export default function stats(game) {
  return {
    id: 'stats',
    messages: {
      stats(msg) {
        if (!msg.s || typeof msg.s !== 'object') return;
        game.stats = msg.s;
        if (game.soldier?.arsenal) setArsenalStats(game.soldier.arsenal, msg.s);
      },
    },
  };
}
