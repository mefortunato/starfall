// Client half of the Recall Beacon (shared/game/systems/recall.js, N.9): the loadout entry ("Recall Beacon" among the extras of
// the respawn screen and the stronghold services), the channel's look (a ring pulsing on the ground and a column rising from it
// while a soldier channels, a bright sweep at the arrival, a fizzle when interrupted), and its sounds, which carry to nearby
// enemies. The cast bar and the hotbar slot come from the action bar (the cast message and the action `item.recall`).
//
// Receives recall { k: 'state', want, n } (own state) and recall { k: 'start' | 'end' | 'cancel', id, at, to?, dur?, why? }.
// Sends recall { op: 'want', on } (the match decides: tech, credits, stronghold).

import { RECALL } from '../../../shared/game/recall-data.js';
import { combatException } from '../../../shared/game/recall.js';
import { structureName } from '../../../shared/game/data.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

export default function recall(game) {
  let want = false, n = 0;
  const channels = new Map(); // soldier id -> { at, until, next }
  const FX = RECALL.fx;
  const now = () => performance.now() / 1000;
  const vfx = () => game.effects?.vfx;
  const ground = (x, z) => game.terrain.heightAt(x, z) + 0.15;

  function ring(at, big = false) {
    const v = vfx();
    if (!v) return;
    const y = ground(at[0], at[2]);
    v.pulse(at[0], y, at[2], 0.4, FX.ring * (big ? 1.8 : 1), big ? 0.9 : 0.8, FX.color, big ? 0.95 : 0.75, 0.14);
  }
  function column(at, life, wide = 0.25) {
    const v = vfx();
    if (!v) return;
    const y = ground(at[0], at[2]);
    v.beam([at[0], y, at[2]], [at[0], y + FX.column, at[2]], FX.color, life, wide, -0.4, 1.5, 0.7);
  }

  function mine(msg) { return msg.id === game.myId; }

  const api = {
    id: 'recall',

    /** The loadout window's entry: one more extra next to the Mender and grenades (hud.loadoutShop calls this). */
    loadoutExtras(extras, l, set) {
      const tech = game.tech, unlocked = RECALL.req.every((r) => tech.has(r));
      const b = el('button', `item ${want && unlocked ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.dataset.recall = n > 0 ? 'carried' : want ? 'wanted' : 'off';
      const r = game.roster?.get(game.myId);
      const exception = r && combatException({ race: r.race, prof: r.prof });
      b.append(el('b', null, 'Recall Beacon'), el('span', null, `¤ ${RECALL.cost}`));
      b.append(el('small', null, unlocked
        ? `${n > 0 ? 'In your pack. ' : ''}${exception ? `Back to base in ${RECALL.pairTricks[`${r.race}.${r.prof}`]?.channel ?? RECALL.channel} s, even in a fight.` : `Hold ${RECALL.channel} s to return to your stronghold; not in combat.`} One per life.`
        : `Needs ${RECALL.req.filter((x) => !tech.has(x)).map((x) => structureName(x, game.team)).join(' + ')}`));
      b.onclick = () => {
        if (!unlocked) { game.hud.toast(`The Recall Beacon needs ${RECALL.req.map((x) => structureName(x, game.team)).join(' + ')}`, 'info', 2500); return; }
        game.net.send({ t: 'recall', op: 'want', on: !want });
        want = !want; // shown at once; the match's state message confirms or takes it back
        set({});
      };
      extras.append(b);
    },

    messages: {
      recall(msg) {
        if (msg.k === 'state') {
          const changed = want !== msg.want || n !== msg.n;
          want = !!msg.want; n = msg.n | 0;
          if (changed && game.hud) game.hud.respawnKey = '';
          return;
        }
        const at = msg.at;
        if (!Array.isArray(at)) return;
        if (msg.k === 'start') {
          channels.set(msg.id, { at, until: now() + (msg.dur ?? RECALL.channel), next: now() + 0.8 });
          ring(at);
          column(at, Math.min(msg.dur ?? RECALL.channel, 3), 0.18);
          sfx.recall('start', at);
        } else if (msg.k === 'end') {
          channels.delete(msg.id);
          for (const p of [at, msg.to]) {
            if (!p) continue;
            ring(p, true);
            column(p, 0.9, 0.5);
            vfx()?.flare([p[0], p[1] + 1.2, p[2]], '#ffffff', 3, 0.5, 1.2, 1.6);
          }
          sfx.recall('end', at);
          if (msg.to) sfx.recall('end', msg.to);
          if (mine(msg)) game.hud.toast('Recalled to your stronghold', 'info', 2500);
        } else if (msg.k === 'cancel') {
          channels.delete(msg.id);
          vfx()?.flare([at[0], at[1] + 1, at[2]], FX.color, 1.6, 0.3, -0.5);
          sfx.recall('cancel', at);
        }
      },
    },

    frame() {
      const t = now();
      for (const [id, c] of channels) {
        if (t >= c.until + 0.5) { channels.delete(id); continue; }
        if (t >= c.next && t < c.until) { c.next = t + 0.8; ring(c.at); column(c.at, 0.9, 0.12); }
      }
    },

    dispose() { channels.clear(); },

    get state() { return { want, n, channels: channels.size }; },
  };
  return api;
}
