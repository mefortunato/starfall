// Client-only team window: an always-on HUD list of every teammate (people and bots, not pets) with name, profession and race,
// an hp bar with numbers and a low-hp tint, a "down" state for the dead and "?" when no hp row has come lately. Clicking a row
// sets the aim on that teammate through the normal targeting path (targeting.select: the match validates it and a refusal shows
// the usual toast), so a healer can then use the heal action on it. The rows of the aim and the fighting target are lit in the
// colours of the target plates. Sort and collapse are remembered (starfall.teamwindow); the window itself is switched in the
// options screen. Alt+H (bindable, `healNext`) aims the next teammate by lowest hp.
//
// Reads only what the protocol sends: the roster (name, team, race, profession), the snapshot rows' hp of every living
// teammate (game.bodies), my own hp. Nothing is sent. Pure rules: team-window-logic.js; numbers: team-window-data.js.

import './team-window.css';
import { placePanel } from '../hud-layout.js';
import { getRace } from '../../../shared/races.js';
import { PROFESSIONS } from '../../../shared/game/professions-data.js';
import { TEAMWIN } from '../team-window-data.js';
import { SQUADS } from '../../../shared/game/squads-data.js';
import { SQUADS_UI } from '../squads-ui-data.js';
import { HPBARS } from '../hpbars-data.js';
import { rowOf, sortRows, nextLowest, rowTarget, rowColor, loadPrefs, savePrefs } from '../team-window-logic.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export default function teamWindow(game) {
  let prefs = loadPrefs(storage());
  const phone = () => innerWidth <= TEAMWIN.phoneMaxWidth || (matchMedia?.('(pointer: coarse)').matches && innerHeight <= 520);
  const collapsed = () => (prefs.collapsed === null ? phone() : prefs.collapsed);
  const hud = document.getElementById('hud');

  const root = el('div', 'tw-panel');
  const head = el('div', 'tw-head');
  const title = el('b', null, TEAMWIN.text.title);
  const sortBtn = el('button', 'tw-btn'), foldBtn = el('button', 'tw-btn');
  sortBtn.type = foldBtn.type = 'button';
  head.append(title, sortBtn, foldBtn);
  const list = el('div', 'tw-list');
  const squadBtn = el('button', 'tw-btn tw-squad'); // my squad; click to move to the other one
  squadBtn.type = 'button';
  squadBtn.title = SQUADS_UI.title;
  squadBtn.hidden = true;
  root.append(head, list, squadBtn);
  root.hidden = true;
  placePanel(root, 'team-window');

  const rows = []; // pooled row elements
  let clock = 0, shown = [];
  const pool = (i) => {
    if (rows[i]) return rows[i];
    const node = el('div', 'tw-row'), name = el('b'), tag = el('small'), top = el('div', 'tw-top');
    const bar = el('div', 'tw-bar'), fill = el('i'), nums = el('span');
    top.append(name, tag);
    bar.append(fill, nums);
    node.append(top, bar);
    list.append(node);
    return (rows[i] = { node, name, tag, fill, nums, id: '', cache: '' });
  };

  /** Everyone on my team who fights (me included), as rows. */
  function collect() {
    const g = game, now = performance.now(), out = [];
    let order = 0;
    for (const [pid, r] of g.roster) {
      if (r.team !== g.team || r.role === 'commander') continue;
      const race = getRace(r.race), prof = PROFESSIONS[r.prof]?.name;
      const tag = `${prof ? `${prof} · ` : ''}${race.name || race.id}`;
      const me = pid === g.myId, b = g.bodies.get(pid);
      const alive = me ? !!g.soldier.alive : b ? !!b.alive : !!r.alive;
      const hp = me ? g.hp : b?.hp;
      const max = me ? g.targeting.myMax() : g.targeting.playerMax(pid, race, hp);
      const sq = g.squads?.of(pid) ?? null;
      out.push(rowOf({ id: `p${pid}`, name: r.name, tag: sq === null ? tag : `${SQUADS_UI.letter[sq]} · ${tag}`, order: order++, me, alive, hp, max, seenAgoMs: me || !b ? 0 : now - (b.seenAt ?? now) }));
    }
    return out;
  }

  function paint() {
    const t = game.targeting;
    shown = collect();
    const sorted = sortRows(shown, prefs.sort).slice(0, TEAMWIN.maxRows);
    const aim = t.aim, fight = game.engaged;
    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i], p = pool(i);
      const tgt = rowTarget(r.id, aim, fight);
      const cache = `${r.id}|${r.tag}|${r.state}|${r.text}|${r.stage}|${tgt}|${r.frac.toFixed(3)}|${r.name}`;
      if (p.node.hidden) p.node.hidden = false;
      if (cache === p.cache) continue;
      p.cache = cache; p.id = r.id;
      p.node.dataset.id = r.id;
      p.node.className = `tw-row ${r.state}${r.me ? ' me' : ''}${tgt ? ` ${tgt}` : ''}`;
      p.node.style.setProperty('--st', tgt ? HPBARS.plate.states[tgt].color : 'transparent');
      p.name.textContent = r.me ? `${r.name} (${TEAMWIN.text.you})` : r.name;
      p.tag.textContent = r.tag;
      p.fill.style.width = `${Math.round(r.frac * 100)}%`;
      p.fill.style.background = rowColor(r);
      p.nums.textContent = r.text;
    }
    for (let i = sorted.length; i < rows.length; i++) rows[i].node.hidden = true;
    title.textContent = `${TEAMWIN.text.title} (${sorted.length})`;
    const sq = game.squads?.mine() ?? null;
    squadBtn.hidden = sq === null;
    if (sq !== null) {
      const n = SQUADS.names.length, text = `${SQUADS.names[sq]} squad · ${SQUADS_UI.join(SQUADS.names[(sq + 1) % n])}`;
      if (squadBtn.textContent !== text) squadBtn.textContent = text;
    }
  }

  let layoutKey = '';
  function layout() {
    const isSoldier = game.role === 'soldier' && prefs.on, c = collapsed();
    const key = `${isSoldier}${c}${prefs.sort}`;
    if (key === layoutKey) return;
    layoutKey = key;
    root.hidden = !isSoldier;
    root.classList.toggle('collapsed', c);
    foldBtn.textContent = c ? '▸' : '▾';
    foldBtn.title = c ? TEAMWIN.text.expand : TEAMWIN.text.collapse;
    sortBtn.textContent = prefs.sort === 'hp' ? '↑hp' : '#';
    sortBtn.title = prefs.sort === 'hp' ? TEAMWIN.text.sortHp : TEAMWIN.text.sortOrder;
  }

  const save = () => savePrefs(storage(), prefs);
  squadBtn.onclick = () => { squadBtn.blur(); game.squads?.switchSquad(); clock = 0; };
  foldBtn.onclick = () => { prefs.collapsed = !collapsed(); save(); layout(); };
  sortBtn.onclick = () => { prefs.sort = prefs.sort === 'hp' ? 'order' : 'hp'; save(); layout(); clock = 0; };
  list.addEventListener('click', (e) => {
    const row = e.target.closest?.('.tw-row');
    if (!row || game.mode !== 'soldier') return;
    const t = game.targeting, id = row.dataset.id;
    if (id === `p${game.myId}`) t.self(); else t.select(id);
    clock = 0;
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const api = {
    id: 'teamwindow',
    get prefs() { return prefs; },
    setOptions(o) { prefs = { ...prefs, ...o }; save(); layout(); clock = 0; },
    /** Alt+H: aim the next teammate by lowest hp (after the current aim). */
    aimNextLowest() {
      const id = nextLowest(collect(), game.targeting.aim);
      if (!id) { game.hud.toast('No teammate in sight', 'info', 1200); return; }
      game.targeting.select(id);
    },
    frame(dt) {
      layout();
      if (root.hidden) return;
      clock -= dt;
      if (clock > 0) return;
      clock = TEAMWIN.refresh;
      if (!collapsed()) paint();
      else title.textContent = `${TEAMWIN.text.title} (${[...game.roster.values()].filter((r) => r.team === game.team && r.role !== 'commander').length})`;
    },
    dispose() { root.remove(); },
  };
  game.teamWindow = api;
  return api;
}
