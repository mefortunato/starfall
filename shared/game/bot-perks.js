// How bots draft personal perk cards (DESIGN §16.5 "Bots"): a pure score per card from the bot's profession role,
// its style, the tags it already owns, the card's AI weight and a small seeded noise term, so bot builds vary from
// bot to bot and match to match but replay the same for a seed. Weights: BOT_PERKS in bots-data.js.

import { BOT_PERKS } from './bots-data.js';

/** A 32-bit hash of a few integers and a string (seeded noise; no Math.random in shared code). */
function mix(seed, id, level, key) {
  let h = (seed ^ 0x5bd1e995) >>> 0;
  const add = (n) => { h = Math.imul(h ^ (n >>> 0), 0x9e3779b1) >>> 0; h ^= h >>> 15; };
  add(id); add(level);
  for (let i = 0; i < key.length; i++) add(key.charCodeAt(i));
  return (Math.imul(h ^ (h >>> 13), 0x85ebca6b) >>> 0) / 4294967296;
}

/**
 * Score of `card` for a bot. ctx = { seed, id (soldier id), level, role, style, pet (has a pet profession),
 * tags ({ tag: owned count }) }.
 */
export function scoreCard(card, ctx) {
  const B = BOT_PERKS;
  let s = 0;
  if (card.tags.includes(ctx.role)) s += B.role;
  const fav = B.styleTags[ctx.style] ?? [];
  for (const t of card.tags) {
    if (fav.includes(t)) s += B.style;
    s += B.synergy * Math.min(B.synergyCap, ctx.tags?.[t] ?? 0);
  }
  s += B.aiWeight * (card.ai ?? 0);
  if (card.action) s += B.action;
  if (card.kind === 'combo') s += B.combo;
  if (card.kind === 'keystone') s += B.keystone;
  if (!ctx.pet && (card.pet || card.tags.includes('pet'))) s += B.petWithoutPet;
  s += B.noise * mix(ctx.seed ?? 0, ctx.id ?? 0, ctx.level ?? 0, card.id);
  return s;
}

export const botPerkRerollBelow = () => BOT_PERKS.rerollBelow;
