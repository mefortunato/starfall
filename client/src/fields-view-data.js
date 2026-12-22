// Control Fields look and announcements (P3.5): data and small pure helpers only (no three.js, no DOM), so tests import
// it in Node. fields-view.js builds the towers from LOOKS; systems/fields.js draws the banners from BannerQueue.
// Presentation only: no rule reads any of this. Original art: shapes and glyphs are our own.

/** Field types in the order of fields-data.js. */
export const TYPES = ['forward', 'flux', 'salvage', 'hive', 'uplink'];

export const TYPE_NAME = { flux: 'Flux', forward: 'Forward', salvage: 'Salvage', hive: 'Hive', uplink: 'Uplink' };
/** Living surface of the hive tower (surface-detail.js `organic`). */
export const HIVE_HIDE = Object.freeze({ color: '#7a6450', deep: '#211814', vein: '#b8e05a', scale: 0.85, bump: 0.6, glow: 0.5, rim: 0.05 });
export const NEUTRAL = '#cfe8ff';          // the tint of an unowned field (beam, ring, banners)
export const CONTEST = '#ff6a4a';          // the contested pulse
/** The grassland palette the towers use (stone, timber, rust, iron, moss; DESIGN V.2c / props-data.js). */
export const PALETTE = Object.freeze({
  stone: '#8d8a84', stoneLight: '#a39e92', stoneDark: '#5f5c57', timber: '#7a6144', rust: '#8a4a2e', iron: '#3d3a37', moss: '#5d7a3f', pale: '#bdb7aa', chitin: '#6b5440',
});

/**
 * One distinct silhouette per type (what the builder in fields-view.js draws, and what the tests check):
 *   forward  broad stepped watchtower with a tall mast and a big flag (a staging post)
 *   flux     slender obelisk crowned by three floating crystal shards and a ring (the power node)
 *   salvage  squat scrap hut with a crane boom, a hanging hook and plates (the yard)
 *   hive     a swollen pod on a root plinth with curved horns (the nest)
 *   uplink   a lattice mast with a tilted dish and four whip antennas (the relay)
 * `spin`: which part turns (shard crown, dish); `icon`: key into ICONS; `glow`: strength of the accent at rest.
 */
export const LOOKS = Object.freeze({
  forward: Object.freeze({ silhouette: 'stepped tower, mast and flag', spin: null, icon: 'forward', glow: 0.8, body: '#7a6144', trim: '#a39e92' }),
  flux: Object.freeze({ silhouette: 'obelisk and floating shards', spin: 'crown', icon: 'flux', glow: 1.0, body: '#8d8a84', trim: '#bdb7aa' }),
  salvage: Object.freeze({ silhouette: 'scrap hut and crane', spin: null, icon: 'salvage', glow: 0.8, body: '#8a4a2e', trim: '#3d3a37' }),
  hive: Object.freeze({ silhouette: 'pod and horns', spin: null, icon: 'hive', glow: 1.0, body: '#4a3a2e', trim: '#5d7a3f' }),
  uplink: Object.freeze({ silhouette: 'mast and dish', spin: 'dish', icon: 'uplink', glow: 0.9, body: '#bdb7aa', trim: '#3d3a37' }),
});

/** The look of a type; an unknown type gets the Flux look (never throws). */
export const lookOf = (type) => LOOKS[type] ?? LOOKS.flux;
export const typeName = (type) => TYPE_NAME[type] ?? 'Field';

/** Icons: filled paths on a 24 x 24 grid, used as inline SVG (list, banners) and as Path2D on the minimap. */
export const ICONS = Object.freeze({
  forward: 'M5 2h2v20H5z M7 3l13 4.500L7 12z',                                              // a flag on a pole
  flux: 'M12 1.500l6.500 7.500L12 22.500 5.500 9z M12 5.500L9.500 9 12 17 14.500 9z',            // a faceted shard (hollow centre)
  salvage: 'M4 21V7l11-4v3L8 9v12z M15 8h2.500v6.500a3.500 3.500 0 1 1-2.500 0z M15.800 17.500a1.200 1.200 0 1 0 0 .01z', // a crane and hook
  hive: 'M12 2c4.500 0 7.500 3.500 7.500 8 0 3.500-2 5.500-3 7.500l-1 4h-7l-1-4c-1-2-3-4-3-7.500C4.500 5.500 7.500 2 12 2z M9 9.500a1.500 1.500 0 1 0 0 .01z M15 9.500a1.500 1.500 0 1 0 0 .01z', // a swollen pod
  uplink: 'M3 9.500a9 9 0 0 0 18 0z M11 10h2v12h-2z M12 1l1.800 5.500h-3.600z',                 // a dish on a mast
});

/** The inline SVG markup of a type's icon (fixed trusted strings; colour through `fill`). */
export function iconSvg(type, size = 14, fill = 'currentColor') {
  const d = ICONS[lookOf(type).icon];
  return `<svg class="fld-ic" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="${fill}" fill-rule="evenodd" d="${d}"/></svg>`;
}

// ---------------------------------------------------------------- announcements

/** Banner kinds: css class suffix, accent colour, how long it stays (s), and the priority that keeps it when the stack is full. */
export const BANNER_KINDS = Object.freeze({
  warn: { color: '#9fe8ff', ttl: 7, prio: 1, cue: 'warn' },
  open: { color: '#ffd45a', ttl: 7, prio: 2, cue: 'open' },
  captured: { color: '#9dffb0', ttl: 7, prio: 3, cue: 'captured' },
  lost: { color: '#ff6a4a', ttl: 8, prio: 3, cue: 'lost' },
  enemy: { color: '#ffb36a', ttl: 6, prio: 2, cue: 'lost' },     // the enemy took a neutral field
  contested: { color: '#ff8a4a', ttl: 5, prio: 2, cue: 'contested' },
});
export const BANNER = Object.freeze({ max: 3, sameKeyGap: 1.5 });
export const secs = (s) => { s = Math.max(0, Math.round(s)); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`; };

/**
 * The banner a `fld` message makes for a viewer of team `mine`, or null. `ctx.field(n)` gives { name, type, owner } of a field
 * *before* the message is applied (so a flip knows who lost it); `ctx.teamName(t)`. Opening-window messages (several fields)
 * make one banner for all of them.
 */
export function bannerForMessage(msg, ctx) {
  const fs = Array.isArray(msg.f) ? msg.f : msg.f === undefined ? [] : [msg.f];
  const first = ctx.field(fs[0]);
  const many = fs.length > 1;
  const type = many ? null : first?.type ?? null;
  const name = many ? 'Control Fields' : first?.name ?? 'A field';
  switch (msg.k) {
    case 'ann': return { kind: 'warn', key: `warn:${fs.join()}`, title: many ? 'Fields open soon' : `${name} opens soon`, sub: `Window opens in ${secs(msg.in)}`, type, team: -1 };
    case 'open': return { kind: 'open', key: `open:${fs.join()}`, title: many ? 'Control Fields open' : `${name} is open`, sub: many ? 'Hold a zone to claim it' : 'Hold the zone to capture it', type, team: -1 };
    case 'ext': return { kind: 'contested', key: `con:${fs[0]}`, title: `${name} contested`, sub: 'The window stays open', type, team: -1 };
    case 'flip': {
      if (!first) return null;
      const to = msg.o, from = first.owner;
      if (to === ctx.mine) return { kind: 'captured', key: `flip:${fs[0]}`, title: `${name} captured`, sub: `${typeName(type)} bonus is yours`, type, team: to };
      if (from === ctx.mine) return { kind: 'lost', key: `flip:${fs[0]}`, title: `${name} lost`, sub: `Taken by ${ctx.teamName(to)}`, type, team: to };
      return { kind: 'enemy', key: `flip:${fs[0]}`, title: `${name} taken`, sub: `${ctx.teamName(to)} hold it`, type, team: to };
    }
    default: return null;
  }
}

/** The banner for a field that has just become contested (a snapshot edge, not a message). */
export const contestedBanner = (f) => ({ kind: 'contested', key: `con:${f.n}`, title: `${f.name} contested`, sub: 'Both teams are in the zone', type: f.type, team: -1 });

/**
 * A short stack of banners: newest first, at most `max`. A banner with the same key as a live one within `sameKeyGap` s is
 * dropped (a repeat); a full stack drops its lowest priority, oldest banner (never a higher priority one for a lower).
 */
export class BannerQueue {
  constructor(max = BANNER.max) { this.max = max; this.items = []; this.seq = 0; }

  /** Adds a banner at time `now` (s); returns it, or null when it was a repeat or lost the stack. */
  push(b, now) {
    const kind = BANNER_KINDS[b.kind];
    if (!kind) return null;
    if (this.items.some((i) => i.key === b.key && now - i.at < BANNER.sameKeyGap)) return null;
    const item = { ...b, id: ++this.seq, at: now, until: now + kind.ttl, prio: kind.prio };
    this.items = this.items.filter((i) => !(i.key === b.key)); // the newer banner about the same thing replaces the older
    if (this.items.length >= this.max) {
      let drop = -1;
      for (let i = this.items.length - 1; i >= 0; i--) if (drop < 0 || this.items[i].prio < this.items[drop].prio) drop = i;
      if (this.items[drop].prio > item.prio) return null;
      this.items.splice(drop, 1);
    }
    this.items.unshift(item);
    return item;
  }

  /** Drops the expired banners; true when the list changed. */
  prune(now) {
    const n = this.items.length;
    this.items = this.items.filter((i) => i.until > now);
    return this.items.length !== n;
  }

  clear() { this.items = []; }
}

// ---------------------------------------------------------------- cues

/** Which sound a banner kind makes (names in sfx-data.js CUES). */
export const cueOf = (kind) => (BANNER_KINDS[kind] ? `field.${BANNER_KINDS[kind].cue}` : null);
