// Client half of perks (shared/game/systems/perks.js; wire format in docs/contracts/perks-escalation.md):
// a team XP bar with the alien level under the threat badge, the commander's perk card picker
// with an auto-pick countdown (keys 1-4 or click send { t: 'perk', id }), a notice when either
// team picks a card, and a small owned-perks list (hover the bar, click it, or press P).

import './perks.css';
import { placePanel } from '../hud-layout.js';

const MAX_LEVEL = 10;
const BRANCH = {
  assault: ['Assault', '#ff6a4a'],
  bastion: ['Bastion', '#6ab0ff'],
  hunter: ['Hunter', '#9bd84a'],
  logistics: ['Logistics', '#ffc04a'],
};
const branchOf = (id) => String(id).split('.')[0];
const colour = (b) => BRANCH[b]?.[1] ?? '#aaa';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const blank = () => ({ level: 1, xp: 0, next: 1, owned: [] });

export default function perks(game) {
  const root = document.getElementById('hud') || document.body;
  const teams = [blank(), blank()];
  const names = new Map(); // card id -> { name, branch, capstone } for the owned list
  let offer = null, until = 0, offerLen = 20;
  let pinned = false, hover = false;
  let bar = '', pickerKey = '', ownedKey = '';

  const xpEl = h('div'); xpEl.id = 'perk-xp';
  const row = h('div', 'px-row');
  const lvl = h('span'), amt = h('span');
  row.append(lvl, amt);
  const track = h('div', 'px-track'), fill = h('div', 'px-fill');
  track.append(fill);
  xpEl.append(row, track);
  const ownedEl = h('div'); ownedEl.id = 'perk-owned'; ownedEl.hidden = true;
  const picker = h('div'); picker.id = 'perk-picker'; picker.hidden = true;
  root.append(ownedEl); placePanel(picker, 'perk-picker');
  placePanel(xpEl, 'perk-xp');

  const mine = () => teams[game.team] ?? teams[0];
  const isCmd = () => game.role === 'commander' && game.mode !== 'over';
  const teamName = (t) => game.teamInfo?.[t]?.name ?? game.teamInfo?.[t]?.faction ?? (t === game.team ? 'Your team' : 'The enemy');
  const known = (c) => { if (c?.id) names.set(c.id, { name: c.name, branch: c.branch, capstone: c.capstone }); };

  function renderBar() {
    const t = mine();
    const max = t.level >= MAX_LEVEL;
    const key = `${t.level}|${t.xp}|${t.next}|${!!offer}`;
    if (key === bar) return;
    bar = key;
    lvl.textContent = `Alien Lv ${t.level}`;
    amt.textContent = max ? 'MAX' : `${Math.floor(t.xp)}/${Math.round(t.next)}`;
    fill.style.width = `${max ? 100 : Math.min(100, (t.xp / Math.max(1, t.next)) * 100)}%`;
    xpEl.classList.toggle('max', max);
    xpEl.classList.toggle('pending', !!offer);
    xpEl.title = 'Team alien XP: any teammate\'s alien kills count. Click or press P for your perks.';
  }

  function renderOwned() {
    const show = pinned || hover;
    ownedEl.hidden = !show;
    if (!show) { ownedKey = ''; return; }
    const owned = mine().owned || [];
    const key = owned.join(',');
    if (key === ownedKey) return;
    ownedKey = key;
    ownedEl.replaceChildren();
    if (!owned.length) { ownedEl.append(h('div', 'po-empty', 'No perks yet')); return; }
    for (const id of owned) {
      const n = names.get(id);
      const d = h('div');
      const sw = h('i'); sw.style.background = colour(n?.branch ?? branchOf(id));
      d.append(sw, h('span', null, n?.name ?? id));
      if (n?.capstone) d.append(h('small', null, 'capstone'));
      ownedEl.append(d);
    }
  }

  function renderPicker() {
    const show = !!offer && isCmd();
    picker.hidden = !show;
    if (!show) { pickerKey = ''; return; }
    const key = offer.map((c) => c.id).join(',');
    if (key !== pickerKey) {
      pickerKey = key;
      picker.replaceChildren();
      const head = h('div', 'pp-head');
      const cards = h('div', 'pp-cards');
      offer.forEach((c, i) => {
        const b = h('button', 'pp-card');
        b.style.setProperty('--c', colour(c.branch));
        b.append(h('span', 'pp-key', String(i + 1)), h('span', 'pp-branch', BRANCH[c.branch]?.[0] ?? c.branch),
          h('b', null, c.name), h('span', null, c.desc));
        if (c.capstone) { b.append(document.createElement('br'), h('span', 'pp-cap', 'CAPSTONE')); }
        b.onclick = () => choose(i);
        cards.append(b);
      });
      const pb = h('div', 'pp-bar'); pb.append(document.createElement('i'));
      picker.append(head, cards, pb);
    }
    const left = Math.max(0, until - game.time);
    picker.firstChild.textContent = `Alien level ${mine().level}: choose a perk (auto-pick in ${Math.ceil(left)}s)`;
    picker.lastChild.firstChild.style.width = `${Math.min(100, (left / offerLen) * 100)}%`;
  }

  function choose(i) {
    const c = offer?.[i];
    if (c) game.net.send({ t: 'perk', id: c.id });
  }

  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  function onKey(e) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.code === 'KeyP') { pinned = !pinned; return; }
    const m = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
    if (m && offer && isCmd() && Number(m[1]) <= offer.length) {
      choose(Number(m[1]) - 1);
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }
  window.addEventListener('keydown', onKey, true);
  xpEl.addEventListener('click', () => { pinned = !pinned; });
  xpEl.addEventListener('mouseenter', () => { hover = true; });
  xpEl.addEventListener('mouseleave', () => { hover = false; });

  function setOffer(cards, u) {
    const had = !!offer;
    offer = cards?.length ? cards : null;
    until = u ?? 0;
    if (offer) {
      offer.forEach(known);
      offerLen = Math.max(1, until - game.time);
      if (!had && !isCmd()) game.hud.toast('Your commander is choosing a perk card', 'info', 3000);
    }
  }

  game.perksUi = { owns: (id) => !!mine().owned?.includes(id) };

  return {
    id: 'perks',
    onWelcome(d) {
      if (!d) return;
      d.teams?.forEach((t, i) => { if (t) teams[i] = { level: t.level, xp: t.xp, next: t.next, owned: t.owned || [] }; });
      setOffer(d.offer, d.until);
    },
    messages: {
      xp(m) {
        const t = teams[m.team] ?? (teams[m.team] = blank());
        const up = m.level > t.level && m.team === game.team;
        Object.assign(t, { level: m.level, xp: m.xp, next: m.next });
        if (up) game.hud.toast(`Alien level ${m.level}`, 'info', 2500);
      },
      perks(m) {
        const t = teams[m.team] ?? (teams[m.team] = blank());
        if (m.picked) {
          known(m.picked);
          t.owned = m.owned ?? [...(t.owned || []), m.picked.id];
          if (m.level != null) t.level = m.level;
          const own = m.team === game.team;
          if (own) offer = null;
          const cap = m.picked.capstone ? ` (${BRANCH[m.picked.branch]?.[0] ?? m.picked.branch} capstone)` : '';
          game.hud.toast(`${own ? 'Your team' : teamName(m.team)} took ${m.picked.name}${cap}`, own ? 'info' : 'alert', 4000);
          game.hud.chat?.(null, `${own ? 'Your team' : teamName(m.team)} took ${m.picked.name}: ${m.picked.desc}`, 'sys');
        } else if (m.team === game.team) setOffer(m.offer, m.until);
      },
    },
    frame() { renderBar(); renderOwned(); renderPicker(); },
    dispose() { window.removeEventListener('keydown', onKey, true); xpEl.remove(); ownedEl.remove(); picker.remove(); },
  };
}
