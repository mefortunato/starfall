// Paper-doll gear window renderer (Track G.3): renders the race silhouette with
// 6 armor slots on the body, 3 implant nodes, and beside it the pack grid + dropzone
// (always in view, so a drag from the pack reaches any slot) over two tabs: weapons +
// mod slots + program/utility, and commander modules. The window fits the screen
// without a scroll bar; holding a dragged item over a tab opens it.

import './gear-window.css';
import { PACK_SIZE, MODULE_SLOTS } from '../../shared/game/items.js';
import { INVENTORY } from '../../shared/game/inventory-data.js';
import { PAPER_DOLL_ARMOR, PAPER_DOLL_IMPLANTS } from './gear-window-data.js';
import { raceSilhouette, weaponModModel, gearSummary } from './gear-window-logic.js';
import { SLOT_NAMES } from './items-view.js';
import { makeTabs } from './ui-tabs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

/**
 * Render the paper-doll gear panel into `panel`.
 * `ctx`: `{ inv, race, faction, weapons, activeWeapon, aliveSoldier, canMove, renderSlot, onDrop, onClose }`
 */
export function renderGearWindow(panel, ctx) {
  const { inv, race, faction, weapons, activeWeapon, aliveSoldier, canMove, renderSlot, onDrop, onClose } = ctx;
  panel.replaceChildren();
  panel.classList.add('gw-panel');

  const summary = gearSummary(inv);
  const head = h('header', 'gw-head');
  head.append(h('h2', null, 'Gear'));
  const ratingText = `Gear rating ${summary.rating} equipped · ${summary.totalCount} items`;
  const rating = h('span', 'inv-rating', ratingText);
  if (summary.sets.length) {
    const topSet = summary.sets[0];
    if (topSet.count >= 2) {
      rating.textContent += ` · ${topSet.name} ${topSet.count}/6`;
    }
  }
  head.append(rating);
  const close = h('button', 'ghost small', 'Close (I)');
  close.onclick = onClose;
  head.append(close);
  panel.append(head);

  const locked = !inv.canEquip;
  if (locked) {
    panel.append(h('p', 'inv-lock', `Away from base: tier ${INVENTORY.freeSwapMaxTier + 1}+ gear is locked until you reach your stronghold or an outpost. Tier 1-${INVENTORY.freeSwapMaxTier} gear can be changed anywhere.`));
  }

  const main = h('div', 'gw-main');

  // ---- Center/Left: Paper-doll silhouette
  const doll = h('section', 'gw-doll');
  const sil = raceSilhouette(race);
  const dollHead = h('div', 'gw-doll-head');
  dollHead.append(h('h3', null, `${sil.name} Loadout`));
  doll.append(dollHead);

  const stage = h('div', 'gw-stage');
  if (faction) stage.dataset.faction = faction;

  const img = h('img', 'gw-silhouette-img');
  img.src = sil.image;
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  stage.append(img);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'gw-silhouette');
  svg.setAttribute('aria-hidden', 'true');

  // Connector lines from armor slots to body anchors
  for (const pos of PAPER_DOLL_ARMOR) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(pos.x));
    line.setAttribute('y1', String(pos.y));
    line.setAttribute('x2', String(pos.anchorX));
    line.setAttribute('y2', String(pos.anchorY));
    line.setAttribute('class', 'gw-wire');
    svg.append(line);
  }

  stage.append(svg);

  // 6 armor slots positioned on the body
  for (const pos of PAPER_DOLL_ARMOR) {
    const it = inv.eq[pos.slot]?.[0] || null;
    const wrap = h('div', 'gw-node gw-armor-node');
    wrap.dataset.slot = pos.slot;
    wrap.style.left = `${pos.x}%`;
    wrap.style.top = `${pos.y}%`;
    wrap.append(h('label', 'gw-node-label', pos.label));
    wrap.append(renderSlot(it, pos.label, { where: 'eq', slot: pos.slot, i: 0 }, {
      locked: locked && !!it && !canMove(inv, it),
      compact: true,
    }));
    stage.append(wrap);
  }

  // 3 implant socket nodes on head, eyes, spine
  for (const pos of PAPER_DOLL_IMPLANTS) {
    const it = inv.eq[pos.slot]?.[0] || null;
    const wrap = h('div', 'gw-node gw-implant-node');
    wrap.dataset.slot = pos.slot;
    wrap.style.left = `${pos.x}%`;
    wrap.style.top = `${pos.y}%`;
    wrap.append(renderSlot(it, pos.label, { where: 'eq', slot: pos.slot, i: 0 }, {
      locked: locked && !!it && !canMove(inv, it),
      node: true,
    }));
    wrap.append(h('label', 'gw-node-label', pos.label));
    stage.append(wrap);
  }

  doll.append(stage);
  main.append(doll);

  // ---- Right column: two tabs (weapons & abilities, commander modules), then the pack, always shown
  const right = h('section', 'gw-right');
  const tabs = makeTabs({
    cls: 'gw-tabs',
    tabs: [{ id: 'gear', label: 'Weapons & abilities' }, { id: 'modules', label: 'Commander modules' }],
    active: panel.dataset.gwTab,
    onChange: (id) => { panel.dataset.gwTab = id; },
    dragSwitch: true,
  });
  const fitted = MODULE_SLOTS.filter((slot) => inv.mods[slot]).length;
  tabs.setNote('modules', `${fitted}/${MODULE_SLOTS.length} fitted`);
  const gearTab = tabs.pane('gear');

  const wm = weaponModModel(weapons, activeWeapon, inv.eq.mod);
  const wSec = h('div', 'gw-weapons');
  wSec.append(h('h3', null, 'Weapons & Mods'));
  if (wm.weapons.length) {
    const wList = h('div', 'gw-weapon-list');
    for (const w of wm.weapons) {
      const row = h('div', `gw-weapon${w.active ? ' active' : ''}`);
      const wHead = h('div', 'gw-weapon-head');
      wHead.append(h('b', null, w.name));
      if (w.active) wHead.append(h('span', 'gw-weapon-tag', 'Active'));
      row.append(wHead);
      if (w.mods.length) {
        const fitted = h('div', 'gw-weapon-mods');
        for (const m of w.mods) {
          fitted.append(h('span', 'gw-fitted-mod', `${SLOT_NAMES.mod} ${m.slotIndex + 1}`));
        }
        row.append(fitted);
      }
      wList.append(row);
    }
    wSec.append(wList);
  }

  const modGrid = h('div', 'gw-mod-slots');
  wm.modSlots.forEach((m, i) => {
    const wrap = h('div', 'inv-cell');
    const fitNote = m.fitsName ? ` · ${m.fitsName}` : '';
    wrap.append(h('label', null, `Weapon mod ${i + 1}${fitNote}`));
    wrap.append(renderSlot(m.item, 'empty mod', { where: 'eq', slot: 'mod', i }, {
      locked: locked && !!m.item && !canMove(inv, m.item),
    }));
    modGrid.append(wrap);
  });
  wSec.append(modGrid);
  gearTab.append(wSec);

  const abSec = h('div', 'gw-abilities');
  abSec.append(h('h3', null, 'Abilities'));
  const abGrid = h('div', 'gw-ab-grid');
  for (const slot of ['program', 'utility']) {
    const it = inv.eq[slot]?.[0] || null;
    const wrap = h('div', 'inv-cell');
    wrap.append(h('label', null, `${SLOT_NAMES[slot]} · action bar`));
    wrap.append(renderSlot(it, 'empty', { where: 'eq', slot, i: 0 }, {
      locked: locked && !!it && !canMove(inv, it),
    }));
    abGrid.append(wrap);
  }
  abSec.append(abGrid);
  gearTab.append(abSec);

  // ---- Pack grid
  const pack = h('section', 'gw-pack');
  pack.append(h('h3', null, `Pack ${inv.pack.filter(Boolean).length}/${PACK_SIZE}`));
  const packGrid = h('div', 'inv-grid pack gw-pack-grid');
  inv.pack.forEach((it, i) => {
    packGrid.append(renderSlot(it, 'empty', { where: 'pack', i }, {
      locked: locked && !!it && !canMove(inv, it),
    }));
  });
  pack.append(packGrid);

  if (aliveSoldier) {
    const dz = h('div', 'inv-dropzone', 'Drag here (or right-click an item) to drop it on the ground');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('over');
      onDrop(e);
    });
    pack.append(dz);
  }

  // ---- Commander modules
  const mods = h('section', 'inv-mods');
  mods.append(h('small', 'inv-sub', 'Apply while you hold the commander seat'));
  const modCmdGrid = h('div', 'inv-grid mods');
  for (const slot of MODULE_SLOTS) {
    const wrap = h('div', 'inv-cell');
    wrap.append(h('label', null, SLOT_NAMES[slot]));
    wrap.append(renderSlot(inv.mods[slot], 'empty', { where: 'mods', slot, i: 0 }));
    modCmdGrid.append(wrap);
  }
  mods.append(modCmdGrid);
  tabs.pane('modules').append(mods);
  right.append(tabs.bar, tabs.body, pack);
  main.append(right);
  panel.append(main);

  panel.append(h('p', 'inv-help', `Click an item to equip or unequip it · drag between slots${aliveSoldier ? ' · right-click to drop' : ''} · Esc or I to close`));
}
