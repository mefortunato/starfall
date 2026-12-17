// Pure data for the paper-doll gear window (Track G.3): body slot positions,
// implant socket positions, and race silhouette SVG geometry.

export const PAPER_DOLL_ARMOR = [
  { slot: 'head', label: 'Head', x: 16, y: 14, anchorX: 49, anchorY: 23 },
  { slot: 'shoulders', label: 'Shoulders', x: 84, y: 24, anchorX: 60, anchorY: 32 },
  { slot: 'chest', label: 'Chest', x: 16, y: 38, anchorX: 50, anchorY: 39 },
  { slot: 'hands', label: 'Hands', x: 84, y: 49, anchorX: 63, anchorY: 51 },
  { slot: 'legs', label: 'Legs', x: 16, y: 65, anchorX: 44, anchorY: 64 },
  { slot: 'feet', label: 'Feet', x: 84, y: 82, anchorX: 58, anchorY: 79 },
];

export const PAPER_DOLL_IMPLANTS = [
  { slot: 'cortex', label: 'Cortex', x: 50, y: 11 },
  { slot: 'optic', label: 'Optic', x: 50, y: 24 },
  { slot: 'spine', label: 'Spine', x: 50, y: 44 },
];

// Holographic silhouettes rendered from the 3D Quaternius race models (tools/icons/render-race-silhouettes.mjs).
export const RACE_SILHOUETTES = {
  terran: { name: 'Terran', image: '/icons/races/terran.webp' },
  graven: { name: 'Graven', image: '/icons/races/graven.webp' },
  lumen: { name: 'Lumen', image: '/icons/races/lumen.webp' },
  kestrel: { name: 'Kestrel', image: '/icons/races/kestrel.webp' },
};
