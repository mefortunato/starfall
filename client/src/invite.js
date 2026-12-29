// The card an invite link opens on the Play page (main.js): which match, which side, Join or Not now.

import { fetchMatches, rowModel } from './lobby.js';
import { TEAMS } from '../../shared/game/data.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** `invite`: parseInvite's result or null. Returns { open() → whether there is one, hide() }. */
export function mountInvite(host, invite, { onJoin }) {
  const hide = () => { host.hidden = true; };
  const forget = () => { history.replaceState(null, '', location.pathname + location.hash); invite = null; hide(); };

  function open() {
    if (!invite) return false;
    const { id, team } = invite;
    host.hidden = false;
    const title = h('b', null, 'You are invited to a battle');
    const line = h('p', null, 'Looking for the match…');
    const join = h('button', 'invite-join', team === null ? 'Join the battle' : `Join ${TEAMS[team].name}`);
    join.type = 'button';
    join.onclick = () => onJoin({ id, team });
    const no = h('button', 'ghost', 'Not now');
    no.type = 'button';
    no.onclick = forget;
    host.replaceChildren(title, line, join, no);
    fetchMatches().then((r) => {
      if (!r.ok) { line.textContent = 'Choose your callsign, then join.'; return; }
      const row = r.matches.find((m) => m.id === id);
      if (!row && id !== 'main') { line.textContent = 'That match has ended. Ask your friend for a new link, or use the match browser.'; join.hidden = true; return; }
      const m = row ? rowModel(row) : null;
      line.textContent = m ? `${m.title} · ${m.meta.join(' · ')}. Choose your callsign, then join.` : 'Choose your callsign, then join.';
    });
    return true;
  }

  return { open, hide };
}
