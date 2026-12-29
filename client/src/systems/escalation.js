// Client half of escalation (shared/game/systems/escalation.js): a threat badge under the clock,
// driven by welcome.sys.escalation and the `threat` message.

import './escalation.css';
import { placePanel } from '../hud-layout.js';

const NAMES = ['', 'Quiet', 'Stirring', 'Restless', 'Hostile', 'Swarming', 'Rampant', 'Hive Surge', 'Extinction'];
const MAX = 8, RAID_FROM = 5, SURGE_AT = 7;
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function escalation(game) {
  let level = 1, next = null, breachAt = null;
  const root = document.getElementById('hud') || document.body;
  const badge = document.createElement('div');
  badge.id = 'threat-badge';
  const label = document.createElement('span');
  const pips = document.createElement('span');
  pips.className = 'pips';
  for (let i = 0; i < MAX; i++) pips.append(document.createElement('i'));
  const eta = document.createElement('small');
  badge.append(label, pips, eta);
  placePanel(badge, 'threat-badge');
  let shown = '';

  function render() {
    const left = next == null ? null : Math.max(0, next - game.time);
    const open = left == null && breachAt != null ? breachAt - game.time : null; // the Breach (§7.4): when the Vey may take a stronghold
    const key = `${level}|${left == null ? '' : Math.ceil(left)}|${open == null ? '' : Math.max(0, Math.ceil(open))}`;
    if (key === shown) return;
    shown = key;
    label.textContent = `Threat ${level}: ${NAMES[level] ?? ''}`;
    [...pips.children].forEach((p, i) => p.classList.toggle('on', i < level));
    badge.classList.toggle('hot', level >= RAID_FROM);
    badge.classList.toggle('surge', level >= SURGE_AT);
    eta.textContent = left != null ? `next ${fmt(left)}` : open == null ? '' : open > 0 ? `Breach in ${fmt(open)}` : 'The Breach';
    badge.title = level >= SURGE_AT ? 'Hive Surge: structures take escalating damage and the fallen are gone for longer. From the Breach on the Vey attack the strongholds' : level >= RAID_FROM ? 'Vey raids hit the leading team, or the building somebody smeared a brood gland on' : 'Alien threat rises over time';
  }
  render();

  return {
    id: 'escalation',
    level: () => level,
    onWelcome(d) { if (d) { level = d.level; next = d.next; breachAt = d.breachAt ?? null; } render(); },
    messages: { threat(msg) { level = msg.level; next = msg.next; render(); } },
    frame() { render(); },
    dispose() { badge.remove(); },
  };
}
