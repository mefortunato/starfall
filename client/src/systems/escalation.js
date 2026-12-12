// Client half of escalation (shared/game/systems/escalation.js): a threat badge under the clock,
// driven by welcome.sys.escalation and the `threat` message.

import './escalation.css';
import { placePanel } from '../hud-layout.js';

const NAMES = ['', 'Quiet', 'Stirring', 'Restless', 'Hostile', 'Swarming', 'Rampant', 'Hive Surge', 'Extinction'];
const MAX = 8, RAID_FROM = 5, SURGE_AT = 7;
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function escalation(game) {
  let level = 1, next = null;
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
    const key = `${level}|${left == null ? '' : Math.ceil(left)}`;
    if (key === shown) return;
    shown = key;
    label.textContent = `Threat ${level}: ${NAMES[level] ?? ''}`;
    [...pips.children].forEach((p, i) => p.classList.toggle('on', i < level));
    badge.classList.toggle('hot', level >= RAID_FROM);
    badge.classList.toggle('surge', level >= SURGE_AT);
    eta.textContent = left == null ? '' : `next ${fmt(left)}`;
    badge.title = level >= SURGE_AT ? 'Hive Surge: structures take escalating damage' : level >= RAID_FROM ? 'Alien raids hit the leading team' : 'Alien threat rises over time';
  }
  render();

  return {
    id: 'escalation',
    onWelcome(d) { if (d) { level = d.level; next = d.next; } render(); },
    messages: { threat(msg) { level = msg.level; next = msg.next; render(); } },
    frame() { render(); },
    dispose() { badge.remove(); },
  };
}
