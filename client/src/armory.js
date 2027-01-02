// Sandbox Armory (DESIGN §10): a title-screen panel for solo play. Pick a gear budget, then fill
// the soldier equipment slots and the commander module slots with any catalog item at any tier
// with chosen traits. The loadout goes in the solo `join` message as `gear`; the solo Match is
// created with settings { sandbox: true, gearBudget }. Nothing here carries over anywhere.
//
// The top half is pure (no DOM): budgets, presets, loadout shape, rating, the gear message and
// storage parsing, so node tests can import it. The bottom half mounts the panel in a browser.

import {
  BASES, FAMILIES, TIERS, SLOTS, MODULE_SLOTS, getBase, getTrait, getTier, allowedTraits,
  isDrawbackTrait, validateItem, gearRating, loadoutRating, describeItem, makeItem,
} from '../../shared/game/items.js';

if (globalThis.document) import('./armory.css');

// ---- data

/** Gear budgets (DESIGN §5), in gear rating per player. Unlimited is Infinity (stored by id). */
export const BUDGETS = Object.freeze([
  Object.freeze({ id: 'fresh', label: 'Fresh', value: 0, hint: 'No gear: find it all' }),
  Object.freeze({ id: 'skirmish', label: 'Skirmish', value: 8, hint: 'A few pieces' }),
  Object.freeze({ id: 'veteran', label: 'Veteran', value: 24, hint: 'A full kit' }),
  Object.freeze({ id: 'unlimited', label: 'Unlimited', value: Infinity, hint: 'Anything goes' }),
]);
export const DEFAULT_BUDGET = 'skirmish';
export const STORAGE_KEY = 'starfall.armory';

const SLOT_LABELS = {
  head: 'Head', shoulders: 'Shoulders', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet',
  cortex: 'Cortex', optic: 'Optic', spine: 'Spine',
  mod: 'Weapon mod', program: 'Program', utility: 'Utility',
  doctrine: 'Doctrine', logistics: 'Logistics', ordnance: 'Ordnance', uplink: 'Uplink',
};

// Ready-made loadouts. Items are [base, tier, [traitId | { id, roll }]]; null leaves a slot empty.
// Each must fit its budget for soldier gear and for modules separately (tests check this).
const PRESET_DEFS = [
  {
    id: 'scout', name: 'Scout', budget: 'skirmish', desc: 'Fast, sharp-eyed, slippery',
    eq: {
      chest: [['armor.kestrel.chest', 1, ['fleet']]],
      legs: [['armor.kestrel.legs', 1, ['fleet']]],
      optic: [['implant.hunter', 1, [{ id: 'headshot', roll: 0.8 }]]],
      program: [['program.blink', 1, ['program_cd']]],
      utility: [['utility.decoy', 1, []]],
    },
    mods: { uplink: ['module.windowintel', 1, ['cmd_field_intel']], logistics: ['module.deepbore', 1, []] },
  },
  {
    id: 'breacher', name: 'Breacher', budget: 'skirmish', desc: 'Built to crack a base',
    eq: {
      chest: [['armor.sapper.chest', 1, [{ id: 'struct_dmg', roll: 0.9 }]]],
      cortex: [['implant.breacher', 1, ['blast_guard']]],
      mod: [['mod.cluster', 1, []], null],
      utility: [['utility.mine', 1, []]],
    },
    mods: { doctrine: ['module.prefab', 2, ['cmd_build_time']], ordnance: ['module.splitlance', 1, []] },
  },
  {
    id: 'assault', name: 'Assault Veteran', budget: 'veteran', desc: 'Frontline carbine kit',
    eq: {
      chest: [['armor.scrapmail.chest', 3, [{ id: 'dmg_players', roll: 0.85 }, { id: 'max_hp', roll: 0.7 }]]],
      legs: [['armor.scrapmail.legs', 2, ['dmg_players']]],
      spine: [['implant.reflex', 3, [{ id: 'fire_rate', roll: 0.8 }, 'fleet']]],
      cortex: [['implant.breacher', 2, ['dmg_players']]],
      mod: [['mod.burst', 2, [{ id: 'dmg_players', roll: 0.75 }]], ['mod.drum', 1, []]],
      program: [['program.overdrive', 1, []]],
      utility: [['utility.stim', 1, []]],
    },
    mods: { doctrine: ['module.forward', 3, ['cmd_turret_dmg', 'cmd_build_time']], logistics: ['module.salvage', 2, ['cmd_income']], ordnance: ['module.splitlance', 2, ['cmd_power_cd']], uplink: ['module.xenoscope', 2, []] },
  },
  {
    id: 'bastion', name: 'Bastion', budget: 'veteran', desc: 'Hold the line, keep everyone up',
    eq: {
      chest: [['armor.aegis.chest', 3, ['hardened', { id: 'max_hp', roll: 0.9 }]]],
      legs: [['armor.aegis.legs', 2, ['hardened']]],
      optic: [['implant.anchor', 2, ['regen']]],
      cortex: [['implant.mender', 2, ['healing']]],
      mod: [['mod.chain', 2, ['repair']], null],
      program: [['program.wall', 2, ['regen']]],
      utility: [['utility.repair', 2, ['max_hp']]],
    },
    mods: { doctrine: ['module.longwatch', 3, ['cmd_turret_range', 'cmd_struct_hp']], logistics: ['module.freight', 2, ['cmd_struct_hp']], ordnance: ['module.surge', 2, ['cmd_income']], uplink: ['module.windowintel', 2, []] },
  },
  {
    id: 'relic', name: 'Relic Arsenal', budget: 'unlimited', desc: 'Every slot at Relic tier',
    eq: {
      head: [['armor.graven.head', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      shoulders: [['armor.graven.shoulders', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      chest: [['armor.graven.chest', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      hands: [['armor.graven.hands', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      legs: [['armor.graven.legs', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      feet: [['armor.graven.feet', 5, ['dmg_players', 'fire_rate', 'max_hp']]],
      cortex: [['implant.overclock', 5, ['fire_rate', 'dmg_players', 'program_cd']]],
      optic: [['implant.hunter', 5, ['headshot', 'tight_spread', 'fleet']]],
      spine: [['implant.reflex', 5, ['fire_rate', 'quick_reload', 'fleet']]],
      mod: [['mod.burst', 5, ['dmg_players', 'fire_rate', 'headshot']], ['mod.drum', 5, ['dmg_players', 'quick_reload', 'max_hp']]],
      program: [['program.overdrive', 5, ['dmg_players', 'program_cd', 'fleet']]],
      utility: [['utility.stim', 5, ['regen', 'healing', 'fleet']]],
    },
    mods: { doctrine: ['module.forward', 5, ['cmd_turret_dmg', 'cmd_build_time', 'cmd_field_intel']], logistics: ['module.salvage', 5, ['cmd_power_cd', 'cmd_income', 'cmd_build_time']], ordnance: ['module.splitlance', 5, ['cmd_turret_dmg', 'cmd_power_cd', 'cmd_turret_range']], uplink: ['module.xenoscope', 5, ['cmd_income', 'cmd_alien_xp', 'cmd_build_time']] },
  },
];

// ---- pure helpers

/** Budget record by id (falls back to the default). */
export function budgetById(id) {
  return BUDGETS.find((b) => b.id === id) || BUDGETS.find((b) => b.id === DEFAULT_BUDGET);
}

/** Gear budget number for a budget id: 0, 8, 24 or Infinity. */
export function budgetValue(id) {
  return budgetById(id).value;
}

/** Match settings for a solo game with this budget. Infinity is fine: settings stay in the page. */
export function soloSettings(budgetId) {
  return { sandbox: true, gearBudget: budgetValue(budgetId) };
}

/** A loadout with every slot empty: { eq: { head: [null], … }, mods: { doctrine: null, … } }. */
export function emptyLoadout() {
  const eq = {};
  for (const [slot, n] of Object.entries(SLOTS)) eq[slot] = Array(n).fill(null);
  const mods = {};
  for (const slot of MODULE_SLOTS) mods[slot] = null;
  return { eq, mods };
}

/** True if a base can go in the slot ('head', 'chest', 'cortex', … or a module slot id). */
export function baseFitsSlot(baseId, slot) {
  const base = getBase(baseId);
  if (!base) return false;
  if (Object.prototype.hasOwnProperty.call(SLOTS, slot)) return base.kind !== 'module' && base.slot === slot;
  return base.kind === 'module' && base.slot === slot;
}

/** Bases that fit a slot, in catalog order. */
export function basesForSlot(slot) {
  return Object.values(BASES).filter((b) => baseFitsSlot(b.id, slot));
}

// A plain { base, tier, traits:[{id, roll}] } copy of a valid item that fits the slot, or null.
function cleanItem(it, slot) {
  if (!it || typeof it !== 'object' || !Array.isArray(it.traits)) return null;
  const item = { base: it.base, tier: it.tier, traits: it.traits.map((t) => ({ id: t?.id, roll: t?.roll })) };
  return validateItem(item) && baseFitsSlot(item.base, slot) ? item : null;
}

/**
 * A well-formed loadout from anything (saved JSON, a preset): every slot present, every item a
 * valid item that fits its slot; anything else becomes an empty slot.
 */
export function sanitizeLoadout(raw) {
  const out = emptyLoadout();
  for (const [slot, arr] of Object.entries(out.eq)) {
    for (let i = 0; i < arr.length; i++) arr[i] = cleanItem(raw?.eq?.[slot]?.[i], slot);
  }
  for (const slot of MODULE_SLOTS) out.mods[slot] = cleanItem(raw?.mods?.[slot], slot);
  return out;
}

/** Equipped soldier items (no empty slots). */
export function soldierItems(loadout) {
  return Object.values(loadout?.eq || {}).flat().filter(Boolean);
}

/** Equipped commander modules (no empty slots). */
export function moduleItems(loadout) {
  return Object.values(loadout?.mods || {}).filter(Boolean);
}

/** Gear rating of the soldier gear and of the modules: { soldier, modules }. */
export function loadoutRatings(loadout) {
  return { soldier: loadoutRating(soldierItems(loadout)), modules: loadoutRating(moduleItems(loadout)) };
}

/** True if soldier gear and modules each fit the budget (a number, Infinity for Unlimited). */
export function withinBudget(loadout, budget) {
  const r = loadoutRatings(loadout);
  return r.soldier <= budget && r.modules <= budget;
}

/**
 * The join message's `gear` field for a loadout, or null when nothing is equipped (send none):
 * { eq: { armor: [item|null], … }, mods: { doctrine: item|null, … } } with plain items.
 */
export function gearMessage(loadout) {
  const clean = sanitizeLoadout(loadout);
  if (!soldierItems(clean).length && !moduleItems(clean).length) return null;
  return clean;
}

/** Build a preset's loadout from its compact definition. Throws if an item is invalid. */
function buildPreset(def) {
  const lo = emptyLoadout();
  const mk = (spec) => (spec ? makeItem(spec[0], spec[1], spec[2]) : null);
  for (const [slot, arr] of Object.entries(def.eq || {})) arr.forEach((spec, i) => { lo.eq[slot][i] = mk(spec); });
  for (const [slot, spec] of Object.entries(def.mods || {})) lo.mods[slot] = mk(spec);
  return lo;
}

/** Ready-made loadouts: [{ id, name, desc, budget, loadout }]. loadout is a fresh copy each call. */
export function presets() {
  return PRESET_DEFS.map((d) => ({ id: d.id, name: d.name, desc: d.desc, budget: d.budget, loadout: buildPreset(d) }));
}

/** Armory state from storage JSON (a string or null): { budget: id, loadout }. Never throws. */
export function parseSaved(json) {
  let raw = null;
  try { raw = json ? JSON.parse(json) : null; } catch { raw = null; }
  const budget = BUDGETS.some((b) => b.id === raw?.budget) ? raw.budget : DEFAULT_BUDGET;
  return { budget, loadout: sanitizeLoadout(raw?.loadout) };
}

/** Storage JSON for armory state. The budget is stored by id ('unlimited', never Infinity). */
export function serializeState(state) {
  return JSON.stringify({ budget: budgetById(state.budget).id, loadout: sanitizeLoadout(state.loadout) });
}

/** A new item for a base: tier 1, no traits. */
export function newItemFor(baseId) {
  return { base: baseId, tier: 1, traits: [] };
}

/** The item at a new tier: traits beyond the tier's trait slots are dropped. */
export function withTier(item, tier) {
  const slots = getTier(tier)?.traitSlots ?? 0;
  return { ...item, tier, traits: item.traits.slice(0, slots) };
}

/** Text for a budget counter: '14 / 24' or '14 / ∞'. */
export function budgetText(rating, budget) {
  return `${rating} / ${budget === Infinity ? '∞' : budget}`;
}

// ---- panel (browser only)

/**
 * Mount the armory into `root` (an empty container), opened by `button`. Returns
 * { open(), close(), budgetId(), settings(), gear(), problem() }: settings() is the solo Match
 * settings, gear() the join message field (or null), problem() a reason the loadout can't be
 * used (over budget), or null. State is saved to localStorage on every change.
 */
/** `itemIcon` (item-icons.js) draws the slot tiles; it is handed in so this module stays importable in Node. */
export function mountArmory(root, button, { embedded = false, itemIcon } = {}) {
  const doc = globalThis.document;
  let state;
  try { state = parseSaved(localStorage.getItem(STORAGE_KEY)); } catch { state = parseSaved(null); }
  const save = () => { try { localStorage.setItem(STORAGE_KEY, serializeState(state)); } catch { /* storage off */ } };

  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  root.classList.add('armory');
  root.classList.toggle('embedded', embedded);
  root.hidden = true;
  if (!embedded) root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Sandbox Armory');
  const sheet = el('div', 'arm-sheet');
  root.append(sheet);

  const head = el('div', 'arm-head');
  const title = el('h2', null, 'Sandbox Armory');
  const close = el('button', 'arm-close', 'Done');
  close.type = 'button';
  head.append(title);
  if (!embedded) head.append(close);

  const note = el('p', 'arm-note', 'Solo practice only: gear chosen here never carries over to online play, and solo matches grant nothing. Weapons are picked on the deploy screen.');

  const budgetRow = el('div', 'arm-row');
  const budgetBox = el('div', 'opts arm-budgets');
  const counters = el('div', 'arm-counters');
  budgetRow.append(el('h4', null, 'Gear budget'), budgetBox, counters);

  const presetRow = el('div', 'arm-row');
  const presetBox = el('div', 'arm-presets');
  presetRow.append(el('h4', null, 'Presets'), presetBox);

  const soldierGrid = el('div', 'arm-grid');
  const moduleGrid = el('div', 'arm-grid');
  sheet.append(head, note, budgetRow, presetRow,
    el('h3', null, 'Soldier equipment'), soldierGrid,
    el('h3', null, 'Commander modules'), moduleGrid);

  const getItem = (key) => (key.group === 'eq' ? state.loadout.eq[key.slot][key.i] : state.loadout.mods[key.slot]);
  const setItem = (key, item) => {
    if (key.group === 'eq') state.loadout.eq[key.slot][key.i] = item;
    else state.loadout.mods[key.slot] = item;
  };

  function changed() {
    save();
    renderCounters();
    renderButton();
  }

  function renderButton() {
    if (!button) return;
    const r = loadoutRatings(state.loadout);
    const b = budgetById(state.budget);
    const items = soldierItems(state.loadout).length + moduleItems(state.loadout).length;
    button.textContent = items ? `Armory · ${b.label} ${budgetText(Math.max(r.soldier, r.modules), b.value)}` : `Armory · ${b.label}`;
    button.classList.toggle('over', !withinBudget(state.loadout, b.value));
  }

  function renderCounters() {
    const r = loadoutRatings(state.loadout);
    const budget = budgetValue(state.budget);
    counters.replaceChildren();
    for (const [label, v] of [['Soldier', r.soldier], ['Modules', r.modules]]) {
      const c = el('span', `arm-count ${v > budget ? 'over' : ''}`);
      c.append(el('small', null, label), el('b', null, budgetText(v, budget)));
      counters.append(c);
    }
  }

  function renderBudgets() {
    budgetBox.replaceChildren();
    for (const b of BUDGETS) {
      const btn = el('button', `opt ${state.budget === b.id ? 'on' : ''}`);
      btn.type = 'button';
      btn.append(el('b', null, b.value === Infinity ? b.label : `${b.label} ${b.value}`), el('span', null, b.hint));
      btn.onclick = () => { state.budget = b.id; renderBudgets(); changed(); };
      budgetBox.append(btn);
    }
  }

  function renderPresets() {
    presetBox.replaceChildren();
    for (const p of presets()) {
      const btn = el('button', 'arm-preset');
      btn.type = 'button';
      btn.title = p.desc;
      btn.append(el('b', null, p.name), el('span', null, `${budgetById(p.budget).label} · ${p.desc}`));
      btn.onclick = () => { state.budget = p.budget; state.loadout = p.loadout; renderAll(); };
      presetBox.append(btn);
    }
    const clear = el('button', 'arm-preset ghost');
    clear.type = 'button';
    clear.append(el('b', null, 'Clear'), el('span', null, 'Empty every slot'));
    clear.onclick = () => { state.loadout = emptyLoadout(); renderAll(); };
    presetBox.append(clear);
  }

  // One slot card: base, tier, traits with roll sliders, rating and the tooltip lines.
  function renderCard(key) {
    const card = el('div', 'arm-card');
    const item = getItem(key);
    const top = el('div', 'arm-card-top');
    const label = el('span', 'arm-slot', key.label);
    const rating = el('span', 'arm-rating', item ? `GR ${gearRating(item)}` : '');
    top.append(label, rating);
    card.append(top);

    // The slot as a tile: the item's picture and name, and a press opens the shelf of what fits there.
    const tile = el('button', `arm-tile ${item ? 'full' : ''}`);
    tile.type = 'button';
    tile.setAttribute('aria-label', `${key.label} item`);
    const art = item ? itemIcon(item, { size: 'lg' }) : el('i', 'arm-empty', '+');
    tile.append(art, el('b', null, item ? getBase(item.base).name : 'Empty'));
    tile.onclick = () => pickItem(key, item?.base || '', (id) => { setItem(key, id ? newItemFor(id) : null); refresh(); });
    card.append(tile);

    const desc = el('ul', 'arm-desc');
    const updateDesc = () => {
      const it = getItem(key);
      desc.replaceChildren();
      rating.textContent = it ? `GR ${gearRating(it)}` : '';
      if (!it) return;
      const d = describeItem(it);
      card.title = `${d.name} · ${d.tierName}\n${d.lines.join('\n')}`;
      for (const line of d.lines) desc.append(el('li', null, line));
    };

    if (item) {
      const tierSel = el('select', 'arm-tier');
      tierSel.setAttribute('aria-label', `${key.label} tier`);
      for (const t of TIERS) tierSel.append(new Option(`T${t.tier} ${t.name} · ${t.traitSlots} trait${t.traitSlots > 1 ? 's' : ''}`, String(t.tier)));
      tierSel.value = String(item.tier);
      tierSel.onchange = () => { setItem(key, withTier(getItem(key), Number(tierSel.value))); refresh(); };
      card.append(tierSel);

      const slots = getTier(item.tier).traitSlots;
      const allowed = allowedTraits(item.base);
      for (let i = 0; i < slots; i++) {
        const tr = item.traits[i];
        const row = el('div', 'arm-trait');
        const sel = el('select');
        sel.setAttribute('aria-label', `${key.label} trait ${i + 1}`);
        sel.append(new Option('— no trait —', ''));
        const taken = new Set(item.traits.filter((_, j) => j !== i).map((t) => t.id));
        for (const id of allowed) {
          if (taken.has(id)) continue;
          const t = getTrait(id);
          sel.append(new Option(`${t.name} (${FAMILIES[t.family].name}${isDrawbackTrait(id) ? ', drawback' : ''})`, id));
        }
        sel.value = tr?.id || '';
        // Traits are kept packed: an empty slot only exists after the last chosen trait.
        sel.disabled = i > item.traits.length;
        sel.onchange = () => {
          const cur = getItem(key);
          const traits = cur.traits.slice();
          if (!sel.value) traits.splice(i, 1);
          else if (i < traits.length) traits[i] = { id: sel.value, roll: traits[i].roll };
          else traits.push({ id: sel.value, roll: 0.5 });
          setItem(key, { ...cur, traits });
          refresh();
        };
        row.append(sel);
        if (tr) {
          const slider = el('input');
          slider.type = 'range';
          slider.min = '0'; slider.max = '1'; slider.step = '0.01';
          slider.value = String(tr.roll);
          slider.setAttribute('aria-label', `${key.label} trait ${i + 1} roll`);
          const val = el('output', null, `${Math.round(tr.roll * 100)}%`);
          slider.oninput = () => {
            const cur = getItem(key);
            const roll = Math.min(1, Math.max(0, Number(slider.value)));
            setItem(key, { ...cur, traits: cur.traits.map((t, j) => (j === i ? { id: t.id, roll } : t)) });
            val.textContent = `${Math.round(roll * 100)}%`;
            updateDesc();
            changed();
          };
          const r = el('div', 'arm-roll');
          r.append(el('small', null, 'roll'), slider, val);
          row.append(r);
        }
        card.append(row);
      }
    }
    card.append(desc);
    updateDesc();

    function refresh() {
      card.replaceWith(renderCard(key));
      changed();
    }
    return card;
  }

  /** The shelf for one slot: every item that fits, as pictures. onPick(baseId or '' to empty the slot). */
  function pickItem(key, current, onPick) {
    const back = el('div', 'arm-shelf'), box = el('div', 'arm-shelf-box');
    const shut = () => { back.remove(); doc.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); shut(); } };
    const choose = (id) => { shut(); onPick(id); };
    const row = (id, art, name, note) => {
      const b = el('button', `arm-choice ${id === current ? 'on' : ''}`);
      b.type = 'button'; b.dataset.base = id;
      b.append(art, el('b', null, name), el('small', null, note));
      b.onclick = () => choose(id);
      return b;
    };
    const grid = el('div', 'arm-shelf-grid');
    grid.append(row('', el('i', 'arm-empty', '×'), 'Empty', 'Nothing in this slot'));
    for (const b of basesForSlot(key.slot)) {
      const fac = b.faction === 'aurex' ? 'Aurex' : b.faction === 'unbound' ? 'Unbound' : 'Neutral';
      grid.append(row(b.id, itemIcon(b.id, { size: 'lg', pips: false }), b.name, b.fits ? `${fac} · ${b.fits}` : fac));
    }
    box.append(el('h3', null, key.label), grid);
    back.append(box);
    back.onclick = (e) => { if (e.target === back) shut(); };
    doc.addEventListener('keydown', esc, true);
    root.append(back);
    (grid.querySelector('.on') || grid.firstChild).focus();
  }

  function renderGrids() {
    soldierGrid.replaceChildren();
    for (const [slot, n] of Object.entries(SLOTS)) {
      for (let i = 0; i < n; i++) {
        const label = n > 1 ? `${SLOT_LABELS[slot]} ${i + 1}` : SLOT_LABELS[slot];
        soldierGrid.append(renderCard({ group: 'eq', slot, i, label }));
      }
    }
    moduleGrid.replaceChildren();
    for (const slot of MODULE_SLOTS) moduleGrid.append(renderCard({ group: 'mods', slot, label: SLOT_LABELS[slot] || slot }));
  }

  function renderAll() {
    renderBudgets();
    renderPresets();
    renderGrids();
    changed();
  }

  const onKey = (e) => { if (e.key === 'Escape') api.close(); };
  const api = {
    open() { root.hidden = false; if (embedded) return; doc.addEventListener('keydown', onKey); close.focus(); },
    close() { root.hidden = true; if (embedded) return; doc.removeEventListener('keydown', onKey); button?.focus(); },
    budgetId: () => state.budget,
    settings: () => soloSettings(state.budget),
    gear: () => gearMessage(state.loadout),
    problem() {
      const b = budgetById(state.budget);
      if (withinBudget(state.loadout, b.value)) return null;
      const r = loadoutRatings(state.loadout);
      return `Armory gear is over the ${b.label} budget (soldier ${budgetText(r.soldier, b.value)}, modules ${budgetText(r.modules, b.value)}).`;
    },
  };
  close.onclick = () => api.close();
  if (!embedded) root.addEventListener('click', (e) => { if (e.target === root) api.close(); });
  if (button && !embedded) button.onclick = () => api.open();
  renderAll();
  return api;
}
