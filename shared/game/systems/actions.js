// The actions system (C.2): wires the action engine (shared/game/actions.js) into the match.
//
// Messages: action { id, target?, at? [x, z] }, cancel {} (client → match); actions { list: [{ id, readyAt, n? }], gcd }
// (your usable actions, when availability or a cooldown changes: readyAt and gcd are match times, n = utility charges),
// cast { id, until } / { id, until: null, why } (a cast started / ended or was broken), act { a, id, v?, at? } (to
// everyone near the caster, for visuals) (match → client). Errors come back as { t: 'err', m, id, code }.
// The old `program` / `utility` messages (abilities system) remain for one release as aliases that skip the global
// cooldown; clients should send `action` with `program.<name>` / `utility.<name>`.
//
// Systems after this one in SYSTEMS can use match.actions at construction (C.3 registers perk actions).

import { createActions } from '../actions.js';
import { ACTION_ERRORS } from '../actions-data.js';
import { combineStats } from '../stats.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default function actions(match) {
  const api = createActions(match);
  match.actions = api;
  const sent = new WeakMap(); // person → last `actions` message (as JSON), to send only changes

  function sync(p) {
    if (!p.client) return;
    const inv = match.inventory;
    const list = api.available(p).map((id) => {
      const e = { id, readyAt: r2(api.readyAt(p, id)) };
      if (id.startsWith('utility.')) e.n = inv?.chargesOf(p) ?? 0;
      return e;
    });
    const msg = { t: 'actions', list, gcd: r2(api.gcdUntil(p)) };
    const key = JSON.stringify(msg);
    if (sent.get(p) === key) return;
    sent.set(p, key);
    p.client.send(msg);
  }

  const fail = (p, id, code) => p.client?.send({ t: 'err', m: ACTION_ERRORS[code] ?? code, id, code });

  return {
    id: 'actions',

    tick() {
      api.expireStatuses();
      api.tickCasts();
      for (const p of match.players.values()) if (p.client) sync(p);
    },

    onKill(v) {
      api.endCast(v, 'dead', false);
      api.reset(v);
    },
    onSpawn(p) { api.reset(p); },

    modifyPlayerDamage(dmg, victim, attacker) {
      api.onDamage(dmg, victim, attacker);
      return dmg;
    },

    onExplode(pr, at) { api.onExplode(pr, at); },

    playerStats(stats, p) {
      const s = api.statusStats(p);
      return s ? combineStats(stats, s) : stats;
    },

    messages: {
      action(p, msg) {
        if (typeof msg.id !== 'string') return;
        const err = api.use(p, msg.id, typeof msg.target === 'string' ? msg.target : null, Array.isArray(msg.at) ? msg.at : null);
        if (err) fail(p, msg.id, err);
        else sync(p);
      },
      cancel(p) { api.cancel(p); },
    },
  };
}
