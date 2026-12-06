// Client half of professions (shared/game/systems/professions.js): no messages of its own. Shows the player's
// profession badge next to the hit points and a one-time "You are a ..." toast when the match starts.
// The profession comes from the roster (`prof`); the actions arrive through the action bar (actions-data records).

import './professions.css';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../../../shared/game/professions-data.js';
import { ROLE_LABEL, ROLE_COLOR, cardBlurb } from '../profession-picker.js';

export default function professions(game) {
  const vitals = document.getElementById('vitals');
  const badge = document.createElement('div');
  badge.className = 'prof-badge';
  badge.hidden = true;
  const name = document.createElement('b');
  const role = document.createElement('i');
  badge.append(name, role);
  vitals?.before(badge);
  let shown = null, toasted = false;

  return {
    id: 'professions',
    frame() {
      const me = game.roster.get(game.myId);
      const p = !me || game.role === 'commander' ? null : PROFESSIONS[me.prof] || PROFESSIONS[DEFAULT_PROFESSION];
      const id = p?.id ?? null;
      if (id !== shown) {
        shown = id;
        badge.hidden = !p;
        if (p) {
          name.textContent = p.name;
          role.textContent = ROLE_LABEL[p.role];
          badge.style.setProperty('--rc', ROLE_COLOR[p.role]);
          badge.title = p.blurb;
        }
      }
      if (p && !toasted && game.mode === 'soldier') {
        toasted = true;
        game.hud.toast(`You are ${/^[AEIOU]/i.test(p.name) ? 'an' : 'a'} ${p.name}. ${cardBlurb(p)}`, 'info', 6000);
      }
    },
    dispose() { badge.remove(); },
  };
}
