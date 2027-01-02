// Client half of the after-battle report (shared/game/systems/report.js): the tabs on the end screen (battle graphs, awards, players, what killed
// you) and the death recap on the deploy screen. Receives `recap { rows }` and, just before `end`, `report` (see the match side).

import './report.css';
import { TEAMS } from '../../../shared/game/data.js';
import { AWARDS, REPORT_TEXT as T } from '../../../shared/game/report-data.js';
import { niceTop, linePoints, nearestSample, playerTables } from '../report-view.js';

const W = 600, H = 120;
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};
const svg = (tag, attrs) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** One line chart, a line per team: columns `col` and `col + 1` of the samples. */
function chart(title, samples, col, top, unit) {
  const box = h('figure', 'rep-chart');
  const read = h('span', 'rep-read');
  const head = h('figcaption');
  head.append(h('b', null, title), read);
  const plot = h('div', 'rep-plot');
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  for (const f of [0, 0.5, 1]) s.append(svg('line', { x1: 0, x2: W, y1: f * H, y2: f * H, class: 'rep-grid' }));
  for (const t of [0, 1]) s.append(svg('polyline', { points: linePoints(samples, col + t, top, W, H), class: 'rep-line', stroke: TEAMS[t].color }));
  const cross = svg('line', { y1: 0, y2: H, class: 'rep-cross' });
  cross.style.display = 'none';
  s.append(cross);
  const show = (r) => {
    read.replaceChildren(h('span', null, clock(r[0])));
    for (const t of [0, 1]) {
      const v = h('span', 'rep-key', `${TEAMS[t].short} ${r[col + t]}${unit}`);
      v.style.setProperty('--team', TEAMS[t].color);
      read.append(v);
    }
  };
  s.addEventListener('pointermove', (e) => {
    const box2 = s.getBoundingClientRect(), r = nearestSample(samples, (e.clientX - box2.left) / box2.width);
    const x = r[0] / (samples.at(-1)[0] || 1) * W;
    cross.setAttribute('x1', x); cross.setAttribute('x2', x);
    cross.style.display = '';
    show(r);
  });
  s.addEventListener('pointerleave', () => { cross.style.display = 'none'; show(samples.at(-1)); });
  show(samples.at(-1));
  plot.append(h('span', 'rep-top', `${top}${unit}`), h('span', 'rep-zero', '0'), s);
  box.append(head, plot);
  return box;
}

export default function report(game) {
  let data = null, mine = null;
  const recap = h('div', 'rep-recap');
  recap.id = 'rep-recap';
  recap.hidden = true;
  const sheet = document.getElementById('respawn');
  sheet.insertBefore(recap, document.getElementById('respawn-body'));

  function battle() {
    const pane = h('div');
    const flux = niceTop(Math.max(...data.samples.flatMap((r) => [r[1], r[2]])));
    pane.append(chart(T.hold, data.samples, 3, 100, '%'), chart(T.flux, data.samples, 1, flux, ''));
    const axis = h('div', 'rep-axis');
    axis.append(h('span', null, '0:00'), h('span', null, clock(data.samples.at(-1)[0])));
    const table = h('details', 'rep-figures');
    const t = h('table');
    const head = h('tr');
    head.append(h('th', null, T.minutes), ...[T.hold, T.flux].flatMap((title) => TEAMS.map((tm) => h('th', null, `${title}, ${tm.short}`))));
    t.append(head);
    for (const r of data.samples) {
      const tr = h('tr');
      tr.append(...[clock(r[0]), `${r[3]}%`, `${r[4]}%`, r[1], r[2]].map((v) => h('td', null, v)));
      t.append(tr);
    }
    table.append(h('summary', null, T.table), t);
    pane.append(axis, table);
    return pane;
  }

  function awards() {
    const pane = h('div', 'rep-awards');
    for (const a of data.awards) {
      const def = AWARDS.find((d) => d.id === a.id);
      if (!def) continue;
      const card = h('div', `rep-award${a.pid === game.myId ? ' me' : ''}`);
      card.style.setProperty('--team', TEAMS[a.team].color);
      card.append(h('small', null, def.title), h('b', null, `${a.name}${a.bot ? ' · bot' : ''}`), h('span', null, `${a.v} ${typeof def.unit === 'function' ? def.unit(a.v) : def.unit}`));
      pane.append(card);
    }
    if (!pane.children.length) pane.append(h('p', 'muted', T.none));
    return pane;
  }

  function players(stats) {
    const pane = h('div', 'rep-players');
    for (const { team, rows, totals } of playerTables(stats, data.players)) {
      const title = h('h3', null, TEAMS[team].name);
      title.style.color = TEAMS[team].color;
      const table = h('table');
      const line = (cls, cells, tag = 'td') => {
        const tr = h('tr', cls);
        tr.append(...cells.map((c) => h(tag, null, c)));
        table.append(tr);
      };
      line('', T.columns, 'th');
      for (const r of rows) line(r.id === game.myId ? 'me' : '', [`${r.name}${r.role === 'commander' ? ' ★ cmdr' : ''}${r.bot ? ' · bot' : ''}`, ...r.v]);
      line('rep-total', [T.team, ...totals]);
      pane.append(title, table, h('p', 'muted', T.razed(data.razed?.[team] ?? 0)));
    }
    return pane;
  }

  function deaths() {
    const pane = h('div', 'rep-deaths');
    const most = Math.max(1, ...mine.map(([, n]) => n));
    for (const [source, n] of mine) {
      const row = h('div', 'rep-death');
      const bar = h('i');
      bar.style.width = `${n / most * 100}%`;
      row.append(h('span', null, source), bar, h('b', null, T.times(n)));
      pane.append(row);
    }
    if (!mine.length) pane.append(h('p', 'muted', T.deathsNone));
    return pane;
  }

  return {
    id: 'report',
    messages: {
      recap(msg) {
        recap.replaceChildren(h('b', null, T.recap));
        for (const [source, n] of msg.rows) {
          const row = h('span', 'rep-hit', `${source} `);
          row.append(h('em', null, T.damage(n)));
          recap.append(row);
        }
        recap.hidden = false;
      },
      report(msg) {
        if (msg.mine) mine = msg.mine;
        else data = msg;
      },
    },
    onEnd(msg) {
      const box = document.getElementById('endscreen');
      const scores = box.querySelector('.sb');
      if (!data?.samples?.length || !scores) return;
      const panes = [['battle', battle], ['awards', awards], ['players', () => players(msg.stats)]];
      if (mine && !game.spectating) panes.push(['deaths', deaths]);
      const wrap = h('div', 'rep');
      const tabs = h('div', 'ui-tabs rep-tabs');
      const body = h('div', 'rep-body');
      const open = (id) => {
        body.replaceChildren(panes.find(([p]) => p === id)[1]());
        for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === id);
      };
      for (const [id] of panes) {
        const b = h('button', 'ui-tab', T.tabs[id]);
        b.type = 'button';
        b.dataset.tab = id;
        b.onclick = () => open(id);
        tabs.append(b);
      }
      wrap.append(tabs, body);
      scores.replaceWith(wrap); // the Players tab holds the scores now
      open('battle');
    },
    frame() { if (!recap.hidden && game.mode !== 'dead') recap.hidden = true; },
    dispose() { recap.remove(); },
  };
}
