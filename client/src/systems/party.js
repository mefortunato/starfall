// Client-only system: the party in a battle. Party chat lines show in the chat log, `/p words` says something to the party, and
// an invite, or a party member turning up in another battle, is announced. The party itself is client/src/party.js.

import './party.css';
import { getParty } from '../party-context.js';
import { PARTY_TEXT as T } from '../party-data.js';

export default function party(game) {
  const ctl = getParty();
  // What had already happened when this battle began is not announced again.
  const first = ctl?.state();
  let seen = first?.party?.chat.at(-1)?.n ?? 0;
  let invite = null, battle = first?.battle?.id ?? null, off = null;

  const api = {
    /** True when the typed line was party chat (it is not sent to the match). */
    phrase(text) {
      const m = /^\/p(?:\s+(.*))?$/i.exec(text);
      if (!m) return false;
      const words = (m[1] ?? '').trim();
      if (!ctl?.state().party) game.hud.toast(T.noParty, 'err', 3500);
      else if (words) ctl.act('say', { m: words }).then((r) => { if (!r.ok && !game.disposed) game.hud.toast(r.message, 'err', 3000); });
      return true;
    },
  };
  game.partyUi = api;

  return {
    id: 'party',
    onWelcome() {
      off?.();
      off = ctl?.subscribe((s) => {
        for (const l of s.party?.chat ?? []) {
          if (l.n <= seen) continue;
          seen = l.n;
          game.hud.chat(null, `${T.tag}${l.from}: ${l.m}`, 'party');
        }
        const from = s.invites[0] ?? null;
        if (from && from !== invite) game.hud.toast(T.inviteToast(from), 'info', 7000);
        invite = from;
        const at = s.battle?.id ?? null;
        if (at && at !== battle) game.hud.toast(T.battleToast(s.battle.who, s.battle.name), 'info', 8000);
        battle = at;
      }) ?? null;
    },
    dispose() { off?.(); if (game.partyUi === api) delete game.partyUi; },
  };
}
