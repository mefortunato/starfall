// Client half of production and the tech tree (shared/game/systems/production.js, DESIGN §17.21): the production card of the selected own
// structure (jobs, queue with refunds, supply). Receives welcome.sys.production and the `prod` event { done, q, mk, rl, sup }; sends `prod`
// { op: 'queue' | 'cancel' | 'rally' }. Card states: war-room.js jobCards. Published as game.productionUi { state, supply(), queue(sid, job), rally(sid, x, z) };
// game.maxHpOf(structure data) is the max health with Mark II (an enemy's Mark II is not told: then the most hp seen).

import './war-room.css';
import { placePanel } from '../hud-layout.js';
import { jobCards } from '../war-room.js';
import { WAR_UI as U } from '../war-room-data.js';
import { STRUCTURES, structureName } from '../../../shared/game/data.js';
import { jobsAt, jobName, jobDef } from '../../../shared/game/production-data.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function production(game) {
  let st = { done: [], q: [], mk: [], rl: [], sup: [0, 0] }, at = 0, key = '';
  const panel = el('div', 'wr-panel wr-prod');
  panel.hidden = true;
  placePanel(panel, 'production');
  const bars = []; // { el, total, left } of the jobs under way

  function apply(d) {
    if (!d) return;
    st = { done: d.done ?? [], q: d.q ?? [], mk: d.mk ?? [], rl: d.rl ?? [], sup: d.sup ?? [0, 0] };
    at = performance.now();
    for (const [sid, max] of st.mk) { const s = game.structures.get(sid); if (s && s.data.maxHp !== max) { s.data.maxHp = max; s.view.refresh(); } }
    key = '';
  }
  const queue = (sid, job) => { game.net.send({ t: 'prod', op: 'queue', sid, job }); sfx.ui(); };
  const rally = (sid, x, z) => { game.net.send({ t: 'prod', op: 'rally', sid, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 }); sfx.ui(); };

  game.maxHpOf = (d) => Math.max(d.maxHp ?? STRUCTURES[d.type]?.hp ?? 1, d.hp ?? 0);
  game.productionUi = { get state() { return st; }, supply: () => st.sup, queue, rally };

  function selected() {
    const id = game.mode === 'commander' ? game.commanderCtl?.selected : null, d = id ? game.structures.get(id)?.data : null;
    return d && d.team === game.team && jobsAt(d.type).length ? d : null;
  }

  function draw() {
    const d = selected();
    if (panel.hidden === !!d) panel.hidden = !d;
    if (!d) { key = ''; return; }
    const cards = jobCards(d, st, { team: game.team, flux: game.flux, tech: game.tech }), q = st.q.find(([sid]) => sid === d.id)?.[1] ?? [];
    const k = `${d.id}|${cards.map((c) => c.job + c.state + (c.why ?? '')).join()}|${q.map((j) => j[0]).join()}|${st.sup}|${at}`;
    if (k !== key) {
      key = k;
      bars.length = 0;
      const title = el('div', 'wr-title', structureName(d.type, game.team));
      const sup = el('span', null, U.supply(...st.sup));
      sup.title = U.supplyTip;
      title.append(sup);
      panel.replaceChildren(title);
      for (const c of cards) {
        const b = el('button', `wr-card ${c.state}`);
        b.dataset.job = c.job;
        const short = c.state === 'locked' || c.state === 'done' || c.state === 'busy';
        const right = c.state === 'done' ? U.done : c.state === 'busy' ? U.busy : c.state === 'locked' ? c.why : `◆ ${c.cost}${c.supply ? ` · ${c.supply} supply` : ''} · ${c.time} s`;
        b.append(el('b', null, c.name), el('span', 'wr-cost', right));
        if (!short) b.append(el('small', null, c.blurb));
        b.title = c.why ? `${c.blurb}\n${c.why}` : c.blurb;
        b.onclick = () => { if (c.state !== 'done' && c.state !== 'busy') queue(d.id, c.job); }; // refused ones too: the match says why
        panel.append(b);
      }
      if (q.length) {
        const row = el('div', 'wr-queue');
        q.forEach(([job, left], i) => {
          const b = el('button', 'wr-job', jobName(job, d.type, game.team)), bar = el('i');
          b.title = U.cancel;
          b.append(bar);
          b.onclick = () => { game.net.send({ t: 'prod', op: 'cancel', sid: d.id, i }); sfx.ui(); };
          if (i === 0) bars.push({ el: bar, total: jobDef(job, d.type).time, left });
          row.append(b);
        });
        panel.append(row);
      }
      if (d.type === 'works') panel.append(el('div', 'wr-hint', U.rally));
    }
    for (const b of bars) b.el.style.width = `${Math.max(0, Math.min(1, 1 - (b.left - (performance.now() - at) / 1000) / b.total)) * 100}%`;
  }

  return {
    id: 'production',
    onWelcome: apply,
    messages: { prod: apply },
    frame: draw,
    dispose() { panel.remove(); delete game.productionUi; delete game.maxHpOf; },
    get state() { return { ...st, open: !panel.hidden, cards: [...panel.querySelectorAll('.wr-card')].map((c) => [c.dataset.job, c.className.replace('wr-card ', '')]) }; },
  };
}
