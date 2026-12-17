// Shared item card DOM component (Track G.3): used by gear window tooltips,
// loot pickup prompts, draft, team locker, vault, and workshop.

import './item-card.css';
import { itemIcon } from './item-icons.js';
import { itemCardSpec, compareItems, kindSlotLabel } from './item-card-logic.js';

export { itemCardSpec, compareItems, kindSlotLabel };

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

/**
 * Build an item card DOM element for `item`.
 * `opts`:
 *   - `worn`: `null | item | item[]` (shows upgrade/sidegrade/downgrade/empty badge; omit to hide)
 *   - `compact`: boolean (default false) — denser layout for list/grid cards
 *   - `maxLines`: number — max effect/trait lines to show (defaults to 2 in compact, all in full)
 *   - `extra`: string[] — extra status lines (charges, attunement, source)
 *   - `hint`: string — dim footer hint
 *   - `className`: extra CSS classes
 */
export function itemCard(item, opts = {}) {
  const spec = itemCardSpec(item, opts);
  const card = h('div', `icard${spec.compact ? ' is-compact' : ''}${opts.className ? ` ${opts.className}` : ''}`);
  card.style.setProperty('--tier', spec.tierColor);
  card.dataset.kind = spec.kind || '';
  card.dataset.tier = String(spec.tier);
  if (spec.faction) card.dataset.faction = spec.faction;

  // Header: icon + title/meta + rating
  const head = h('div', 'icard-head');
  head.append(itemIcon(item, { size: spec.compact ? 'sm' : 'md' }));

  const title = h('div', 'icard-title');
  title.append(h('b', 'icard-name', spec.name));
  const sub = h('div', 'icard-sub');
  const metaParts = [`T${spec.tier} ${spec.tierName}`];
  if (spec.kindSlot) metaParts.push(spec.kindSlot);
  sub.append(h('span', 'icard-meta', metaParts.join(' · ')));
  if (spec.factionName) {
    const fac = h('span', 'icard-faction', spec.factionName);
    if (spec.factionColor) fac.style.setProperty('--faction-color', spec.factionColor);
    sub.append(fac);
  }
  title.append(sub);
  head.append(title);

  const rating = h('span', 'icard-rating', `${spec.rating}`);
  rating.title = `Gear rating ${spec.rating}`;
  head.append(rating);
  card.append(head);

  // Weapon fit + comparison row
  if (spec.fitsName || spec.compare) {
    const tags = h('div', 'icard-tags');
    if (spec.fitsName) tags.append(h('span', 'icard-fits', `Fits: ${spec.fitsName}`));
    if (spec.compare) {
      const cmp = h('span', `icard-cmp is-${spec.compare.status}`, spec.compare.label);
      if (spec.compare.wornName) cmp.title = `Compared to ${spec.compare.wornName} (${spec.compare.wornRating})`;
      tags.append(cmp);
    }
    card.append(tags);
  }

  // Description (non-program/utility in full mode)
  if (!spec.compact && spec.desc) {
    card.append(h('p', 'icard-desc', spec.desc));
  }

  // Effect and trait lines
  let baseLines = spec.baseLines;
  let traitLines = spec.traitLines;
  if (spec.maxLines !== null && spec.maxLines !== undefined) {
    const cap = spec.maxLines;
    if (traitLines.length >= cap) {
      baseLines = [];
      traitLines = traitLines.slice(0, cap);
    } else {
      baseLines = baseLines.slice(0, cap - traitLines.length);
    }
  }

  if (baseLines.length) {
    const ul = h('ul', 'icard-lines');
    for (const l of baseLines) ul.append(h('li', l.bad ? 'bad' : null, l.text));
    card.append(ul);
  }
  if (traitLines.length) {
    const tl = h('ul', 'icard-traits');
    for (const l of traitLines) tl.append(h('li', l.bad ? 'bad' : null, l.text));
    card.append(tl);
  }

  for (const l of spec.extra) card.append(h('p', 'icard-extra', l));
  if (spec.hint) card.append(h('p', 'icard-hint', spec.hint));

  return card;
}
