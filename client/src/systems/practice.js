// Client half of the practice yard's dummy mode (shared/game/systems/practice.js): the ring, the dummy's health and damage
// meter, and the setup sheet (profession, unit, guns, the dummy, and gear from the stash or the free catalog).

import './practice.css';
import * as THREE from 'three';
import { yardRing } from '../yard-ring.js';
import { openYard, yardAccount } from '../yard-context.js';
import { loadPracticeSetup, savePracticeSetup } from '../practice-setup.js';
import { basesForSlot } from '../armory.js';
import { itemLabel } from '../item-label.js';
import { placePanel } from '../hud-layout.js';
import { SLOTS, TIERS } from '../../../shared/game/items.js';
import { PROFESSIONS, PROFESSION_IDS } from '../../../shared/game/professions-data.js';
import { UNIT_TIERS, unitInfo } from '../../../shared/game/units-data.js';
import { mayCarry } from '../../../shared/game/arms-data.js';
import { WEAPONS, PRIMARIES } from '../../../shared/game/data.js';
import { YARD } from '../../../shared/game/duel-data.js';
import { DUEL_UI, GUARD_UI } from '../guard-ui-data.js';
import { PRACTICE_UI as T } from '../practice-ui-data.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const itemText = (it) => { const l = itemLabel(it, 2); return `${l.name} (${l.tierName})${l.lines.length ? `: ${l.lines.join(', ')}` : ''}`; };

export default function practice(game) {
  let S = null;                 // the welcome's data plus what I changed since
  let stash = null, stashNote = '', tier = 3, onKey = null;
  const yard = yardRing(game);
  const panel = h('div'), sheet = h('div', 'pr-sheet sheet');
  const name = h('b', 'pr-name'), bar = h('div', 'pr-hp'), meter = h('span', 'pr-meter');
  panel.id = 'practice-panel';
  sheet.hidden = true;
  bar.append(h('i'));

  const button = (text, fn, cls = 'ghost small') => { const b = h('button', cls, text); b.type = 'button'; b.onclick = () => { fn(); b.blur(); }; return b; };
  {
    const top = h('div', 'pr-top');
    top.append(name, meter);
    const row = h('div', 'pr-row');
    row.append(button(`${T.setup} (${T.keyLabel})`, () => toggle()), button(T.actions, () => game.actionBar?.book.toggle()), button(T.duel, () => openYard({ mode: 'duel' })));
    panel.append(top, bar, row);
  }

  const me = () => game.roster.get(game.myId);
  const prof = () => me()?.prof;

  /** Tell the match what changed, and remember it. */
  function change(changes) {
    Object.assign(S, changes);
    const { ring, ...setup } = S;
    savePracticeSetup({ ...loadPracticeSetup(), ...setup });
    game.net.send({ t: 'practice', ...changes });
    render();
  }

  function wear(slot, i, item) {
    const eq = Object.fromEntries(Object.entries(SLOTS).map(([s, n]) => [s, Array.from({ length: n }, (_, k) => S.gear?.eq?.[s]?.[k] ?? null)]));
    eq[slot][i] = item;
    change({ gear: { eq } });
  }

  function select(label, options, value, onChange) {
    const row = h('label', 'pr-field'), sel = h('select');
    row.append(h('span', null, label), sel);
    let group = null, parent = sel;
    for (const o of options) {
      if ((o.group ?? null) !== group) {
        group = o.group ?? null;
        parent = group ? sel.appendChild(h('optgroup')) : sel;
        if (group) parent.label = group;
      }
      const e = h('option', null, o.text);
      e.value = String(o.value);
      parent.append(e);
    }
    sel.value = String(value);
    sel.onchange = () => { onChange(sel.value); sel.blur(); };
    return row;
  }

  function gearRows() {
    const out = [];
    for (const [slot, n] of Object.entries(SLOTS)) {
      for (let i = 0; i < n; i++) {
        const worn = S.gear?.eq?.[slot]?.[i] ?? null;
        const items = [null];
        const options = [{ value: 0, text: T.nothing }];
        const add = (item, group, text = itemText(item)) => { options.push({ value: items.length, text, group }); items.push(item); };
        for (const it of stash ?? []) if (basesForSlot(slot).some((b) => b.id === it.base)) add({ base: it.base, tier: it.tier, traits: it.traits }, T.stash);
        for (const b of basesForSlot(slot)) add({ base: b.id, tier, traits: [] }, T.catalog(TIERS[tier - 1].name));
        let at = worn ? items.findIndex((it) => it && same(it, worn)) : 0;
        if (at < 0) { at = items.length; options.splice(1, 0, { value: at, text: itemText(worn) }); items.push(worn); }
        out.push(select(n > 1 ? `${T.slots[slot]} ${i + 1}` : T.slots[slot], options, at, (v) => wear(slot, i, items[Number(v)])));
      }
    }
    return out;
  }

  function render() {
    if (sheet.hidden || !S) return;
    const id = prof(), who = { prof: id, rank: S.rank };
    const head = h('header');
    head.append(h('h2', null, T.setup), button(T.close, () => toggle()));
    const guns = PRIMARIES.filter((w) => mayCarry(w, who));
    const soldier = h('section');
    soldier.append(h('h3', null, T.soldier),
      select(T.profession, PROFESSION_IDS.map((p) => ({ value: p, text: PROFESSIONS[p].name })), id, (v) => openYard({ profession: v, mode: 'dummy' })),
      select(T.rank, T.ranks.map((text, n) => ({ value: n, text })), S.rank, (v) => change({ rank: Number(v) })),
      select(T.unit, UNIT_TIERS.map((u) => { const info = unitInfo(game.race.id, u.tier); return { value: u.tier, text: `${info.name}: ${info.weapon}` }; }), S.unit, (v) => change({ unit: Number(v) })),
      ...(guns.length ? [select(T.gun, [{ value: '', text: T.nothing }, ...guns.map((w) => ({ value: w, text: WEAPONS[w].name }))], S.primary ?? '', (v) => change({ primary: v || null }))] : []),
      ...(mayCarry('mender', who) ? [select(T.mender, T.yesNo, S.mender ? 1 : 0, (v) => change({ mender: v === '1' }))] : []),
      select(T.grenades, T.yesNo, S.grenades ? 1 : 0, (v) => change({ grenades: v === '1' })));
    const dummy = h('section');
    dummy.append(h('h3', null, T.dummy),
      select(T.guard, T.guards, S.guard ? 1 : 0, (v) => change({ guard: v === '1' })),
      select(T.gap, [...new Set([S.gap, ...YARD.gaps])].sort((a, b) => a - b).map((g) => ({ value: g, text: T.metres(g) })), S.gap, (v) => change({ gap: Number(v) })));
    const gear = h('section');
    gear.append(h('h3', null, T.gear),
      select(T.tier, TIERS.map((t) => ({ value: t.tier, text: t.name })), tier, (v) => { tier = Number(v); render(); }),
      ...(stashNote ? [h('p', 'pr-note', stashNote)] : []), ...gearRows());
    const scroll = sheet.scrollTop;
    sheet.replaceChildren(head, h('p', 'pr-note', T.help), soldier, dummy, gear);
    sheet.scrollTop = scroll;
  }

  async function loadStash() {
    const account = yardAccount();
    if (!account?.state().username) { stashNote = T.signIn; return; }
    const r = await account.stash();
    if (r.ok) { stash = r.stash.items; stashNote = stash.length ? '' : T.emptyStash; } else stashNote = r.error || T.noStash;
    render();
  }

  function toggle() {
    sheet.hidden = !sheet.hidden;
    if (sheet.hidden) { game.controls.lock(); return; }
    game.actionBar?.book.hide();
    game.controls.releaseAll();
    render();
    if (!stash) loadStash();
  }

  function onDown(e) {
    if (game.disposed || game.chatting || e.repeat) return;
    if (e.code === T.key) toggle();
    else if (e.code === 'Escape' && !sheet.hidden) toggle();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }

  return {
    id: 'practice',

    onWelcome(data) {
      if (!data) return;
      S = { ...data };
      name.textContent = T.name;
      game.helpText = T.help;
      game.freeView = true;                     // the yard's soft light on my own hands (systems/guard.js)
      game.quickRespawn = true;                 // no deploy sheet, and the saved action bar is only changed by me
      const rig = game.soldier.rig, cam = GUARD_UI.camera;
      rig.zoomTarget = rig.dist = cam.zoom; rig.shoulder = cam.shoulder; rig.pitch = cam.pitch;
      game.deathAt = new THREE.Vector3(data.ring.x, game.terrain.heightAt(data.ring.x, data.ring.z), data.ring.z);
      game.world.clearing = { x: data.ring.x, z: data.ring.z, r: data.ring.r + DUEL_UI.wall.clear };
      document.body.classList.add('practice-yard');
      yard.build(data.ring);
      placePanel(panel, 'practice-panel');
      document.getElementById('hud').append(sheet);
      onKey = onDown;
      window.addEventListener('keydown', onKey, true);
    },

    onSnap(data) {
      if (!data) return;
      const [, hp, max, last, total] = data;
      bar.firstChild.style.width = `${max ? Math.max(0, Math.min(100, hp / max * 100)) : 0}%`;
      const text = T.meter(hp, max, last, total);
      if (meter.textContent !== text) meter.textContent = text;
    },

    dispose() {
      if (onKey) window.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('practice-yard');
      yard.dispose();
      panel.remove(); sheet.remove();
    },
  };
}
