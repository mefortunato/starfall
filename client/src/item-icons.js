// Item art DOM API (Track G.2): renders an icon for any item or item base id with tier frame,
// tier pips, faction corner badge, and fallback glyph per kind.

import './item-icons.css';
import { iconSpec, armorAtlasCell, tierColor, tierName, clampTier } from './item-icons-logic.js';

export { iconSpec, armorAtlasCell, tierColor, tierName, clampTier };

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build a DOM icon element for an item `{ base, tier, ... }` or base id string.
 * `opts`:
 *   - `size`: `'sm' | 'md' | 'lg'` (default `'md'`) or a pixel number (sets `--icon-size`)
 *   - `tier`: override tier (1..5)
 *   - `faction`: override faction (`'aurex' | 'unbound' | null`)
 *   - `pips`: boolean (default true) — show tier pip dots
 *   - `badge`: boolean (default true) — show faction corner badge when applicable
 *   - `frame`: boolean (default true) — show tier-coloured border frame
 *   - `className`: extra CSS class(es)
 */
export function itemIcon(itemOrBaseId, opts = {}) {
  const spec = iconSpec(itemOrBaseId, opts);
  const el = document.createElement('span');
  const size = opts.size ?? 'md';
  const sizeCls = typeof size === 'string' ? ` is-${size}` : '';
  el.className = `item-icon${sizeCls}${opts.frame === false ? ' no-frame' : ''}${opts.className ? ` ${opts.className}` : ''}`;
  if (typeof size === 'number') el.style.setProperty('--icon-size', `${size}px`);
  el.style.setProperty('--tier', spec.tierColor);
  el.dataset.kind = spec.kind;
  el.dataset.tier = String(spec.tier);
  if (spec.baseId) el.dataset.base = spec.baseId;
  if (spec.faction) el.dataset.faction = spec.faction;

  if (spec.atlas) {
    const art = document.createElement('span');
    art.className = 'item-icon-art item-icon-atlas';
    art.setAttribute('aria-hidden', 'true');
    art.style.backgroundImage = `url("${spec.atlas.url}")`;
    art.style.backgroundPosition = `${spec.atlas.xPct.toFixed(4)}% ${spec.atlas.yPct.toFixed(4)}%`;
    art.style.backgroundSize = `${spec.atlas.bgSizeX}% ${spec.atlas.bgSizeY}%`;
    el.append(art);
  } else if (spec.svg) {
    const wrap = document.createElement('span');
    wrap.className = 'item-icon-art item-icon-svg';
    wrap.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = spec.svg;
    wrap.append(svg);
    el.append(wrap);
  } else {
    const art = document.createElement('span');
    art.className = 'item-icon-art item-icon-glyph';
    art.setAttribute('aria-hidden', 'true');
    art.textContent = spec.glyph;
    el.append(art);
  }

  if (opts.badge !== false && spec.factionBadge) {
    const badge = document.createElement('span');
    badge.className = 'item-icon-faction';
    badge.dataset.faction = spec.factionBadge.id;
    badge.style.setProperty('--faction-color', spec.factionBadge.color);
    badge.title = spec.factionBadge.name;
    badge.textContent = spec.factionBadge.label;
    el.append(badge);
  }

  if (opts.pips !== false) {
    const pips = document.createElement('span');
    pips.className = 'item-icon-pips';
    pips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < spec.pips; i++) pips.append(document.createElement('i'));
    el.append(pips);
  }

  return el;
}
