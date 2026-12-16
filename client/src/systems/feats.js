// Client half of feats and catalysts (shared/game/systems/feats.js, server/outcome.js, P6.1): a small card that tells an account
// what it earned, shown once the server saved the match. Receives `feats { saved, awards: [{ family, feat, win }], done, stored }`
// (only signed-in players online get it); nothing is sent to guests or in solo play. Click or wait to dismiss.

import './feats.css';
import { FEATS, FEATS_TEXT as T } from '../../../shared/game/feats-data.js';

const NAMES = new Map(FEATS.map((f) => [f.id, f.name]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The lines of the card for a `feats` message (pure, exported for tests). */
export function featsLines(msg) {
  const awards = msg?.awards ?? [];
  if (!awards.length) return [T.none];
  const lines = [T.earned(awards.length)];
  for (const a of awards) lines.push(`${cap(a.family)}: ${a.win ? T.win : NAMES.get(a.feat) ?? a.feat}`);
  const lost = awards.length - Object.values(msg.stored ?? {}).reduce((x, y) => x + y, 0);
  if (msg.saved && lost > 0) lines.push(T.full);
  return lines;
}

export default function feats(game) {
  const box = document.createElement('div');
  box.className = 'feats-card';
  box.id = 'feats-card';
  box.hidden = true;
  document.getElementById('hud').append(box);
  let timer = null;
  const hide = () => { box.hidden = true; clearTimeout(timer); };
  box.addEventListener('click', hide);

  return {
    id: 'feats',
    messages: {
      feats(msg) {
        if (!msg.saved && !msg.awards?.length) return;
        box.replaceChildren();
        featsLines(msg).forEach((text, i) => {
          const row = document.createElement(i === 0 ? 'b' : 'div');
          row.textContent = text;
          box.append(row);
        });
        box.hidden = false;
        clearTimeout(timer);
        timer = setTimeout(hide, 30000);
      },
    },
    dispose() { clearTimeout(timer); box.remove(); },
  };
}
