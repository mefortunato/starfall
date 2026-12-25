// Client half of professions (shared/game/systems/professions.js): no messages of its own. Shows the player's
// profession badge next to the hit points and a one-time "You are a ..." toast when the match starts.
// The profession comes from the roster (`prof`); the actions arrive through the action bar (actions-data records).

import './professions.css';
import { placePanel } from '../hud-layout.js';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../../../shared/game/professions-data.js';
import { ROLE_LABEL, ROLE_COLOR, cardBlurb, statSummary } from '../profession-picker.js';
import { pairingModel, renderPairing } from '../pairing-view.js';

export default function professions(game) {
  const vitals = document.getElementById('vitals');
  const badge = document.createElement('div');
  badge.className = 'prof-badge';
  badge.hidden = true;
  const name = document.createElement('b');
  const role = document.createElement('i');
  badge.append(name, role);
  placePanel(badge, 'profession-badge');
  // Click (or tap) the badge: the profession's passives and, from welcome.sys.professions.syn, the race x profession
  // pairing in numbers (DESIGN §17.8).
  const panel = document.createElement('div');
  panel.className = 'prof-pair-panel';
  panel.hidden = true;
  const passives = document.createElement('p');
  passives.className = 'pair-passives';
  const pair = document.createElement('div');
  pair.className = 'prof-pair';
  panel.append(passives, pair);
  placePanel(panel, 'profession-panel');
  badge.addEventListener('click', () => { panel.hidden = !panel.hidden; });
  let shown = null, toasted = false, syn = null;
  const showPair = (p) => {
    passives.textContent = p ? `${p.name}: ${statSummary(p)}` : '';
    renderPairing(pair, pairingModel(syn));
    const m = pairingModel(syn);
    badge.title = p ? `${p.blurb}${m ? `\n${m.name} (${m.tierLabel}): ${m.lines[0]}` : ''}\n(click for details)` : '';
  };

  return {
    id: 'professions',
    onWelcome(data) { syn = data?.syn ?? null; showPair(shown ? PROFESSIONS[shown] : null); },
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
          showPair(p);
        } else panel.hidden = true;
      }
      if (p && !toasted && game.mode === 'soldier') {
        toasted = true;
        if (!game.scripted) game.hud.toast(`You are ${/^[AEIOU]/i.test(p.name) ? 'an' : 'a'} ${p.name}. ${cardBlurb(p)}`, 'info', 6000);
      }
    },
    dispose() { badge.remove(); panel.remove(); },
  };
}
