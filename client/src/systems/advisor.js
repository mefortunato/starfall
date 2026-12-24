// The commander's advisor (DESIGN §17.21): which phase the match is in for this team and up to three things worth doing now, each a button that
// does the first step (picks the building, selects the structure, looks at the place). It has no match half: the rules of thumb are war-room.js advise.

import './war-room.css';
import { placePanel } from '../hud-layout.js';
import { advise } from '../war-room.js';
import { ADVISOR } from '../war-room-data.js';
import { canPlace } from '../../../shared/game/rules.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function advisor(game) {
  const panel = el('div', 'wr-panel wr-advisor');
  panel.hidden = true;
  placePanel(panel, 'advisor');
  let at = 0, key = '', last = null;

  function read() {
    const home = game.map.bases[game.team], taken = new Set(), own = [];
    let foeKnown = false;
    for (const { data: d } of game.structures.values()) {
      if (d.well != null) taken.add(d.well);
      if (d.team === game.team) own.push({ id: d.id, type: d.type, progress: d.progress, far: Math.hypot(d.x - home.x, d.z - home.z) });
      else if (d.type === 'stronghold') foeKnown = true;
    }
    const wk = game.workersUi?.info() ?? { n: 0, cap: 0 }, band = game.warbandUi?.info() ?? { n: 0, idle: 0 }, sf = game.starfallUi, next = sf?.next(), rocks = sf?.rocks().filter((r) => r.stock >= 40) ?? [];
    const ctx = { ...game.placementContext(), flux: Infinity };
    const reach = game.map.wells.filter((w) => !taken.has(w.id) && (!game.vision || game.vision.knows('well', w.id)) && canPlace(ctx, game.team, 'extractor', w.x, w.z, 0).ok).length;
    return {
      time: game.time, team: game.team, flux: game.flux, tech: game.tech, own, prod: game.productionUi.state, haulers: wk.n, haulerCap: wk.cap, wells: reach,
      units: band.n, idle: band.idle, star: next ? { in: next.in } : rocks.length ? { rocks: rocks.length } : null, assault: game.assaultUi?.state ?? { ph: 0, ready: 0 }, foeKnown,
    };
  }

  function act(a) {
    const c = game.commanderCtl;
    if (!a || !c) return;
    sfx.ui();
    if (a.hire) game.workersUi?.hire();
    else if (a.place) c.startPlacing(a.place);
    else if (a.assault) game.assaultUi?.press();
    else if (a.units) game.warbandUi?.all();
    else if (a.select) { const d = game.structures.get(a.select)?.data; c.cancel(); c.selected = a.select; if (d) c.focus(d.x, d.z); }
    else if (a.star) {
      const home = game.map.bases[game.team], spots = game.starfallUi.next()?.spots.map(([x, z]) => ({ x, z })) ?? game.starfallUi.rocks();
      const p = spots.slice().sort((p1, p2) => Math.hypot(p1.x - home.x, p1.z - home.z) - Math.hypot(p2.x - home.x, p2.z - home.z))[0];
      if (p) c.focus(p.x, p.z);
    }
  }

  return {
    id: 'advisor',
    frame() {
      const show = game.mode === 'commander' && !!game.productionUi;
      if (panel.hidden === show) panel.hidden = !show;
      const now = performance.now();
      if (!show || now - at < 500) return;
      at = now;
      last = advise(read());
      const k = JSON.stringify(last);
      if (k === key) return;
      key = k;
      const ph = ADVISOR.phases[last.phase], title = el('div', 'wr-title', ph.name);
      panel.replaceChildren(title, el('div', 'wr-goal', ph.goal));
      for (const t of last.tips) { const b = el('button', 'wr-tip', t.text); b.dataset.tip = t.id; b.onclick = () => act(t.act); panel.append(b); }
    },
    dispose() { panel.remove(); },
    get state() { return { shown: !panel.hidden, ...last }; },
  };
}
