// Pure data for the paper-doll gear window (Track G.3): body slot positions,
// implant socket positions, and race silhouette SVG geometry.

export const PAPER_DOLL_ARMOR = [
  { slot: 'head', label: 'Head', x: 16, y: 10, anchorX: 50, anchorY: 13 },
  { slot: 'shoulders', label: 'Shoulders', x: 84, y: 20, anchorX: 64, anchorY: 24 },
  { slot: 'chest', label: 'Chest', x: 16, y: 34, anchorX: 50, anchorY: 34 },
  { slot: 'hands', label: 'Hands', x: 84, y: 46, anchorX: 72, anchorY: 48 },
  { slot: 'legs', label: 'Legs', x: 16, y: 63, anchorX: 43, anchorY: 64 },
  { slot: 'feet', label: 'Feet', x: 84, y: 84, anchorX: 58, anchorY: 88 },
];

export const PAPER_DOLL_IMPLANTS = [
  { slot: 'cortex', label: 'Cortex', x: 50, y: 6 },
  { slot: 'optic', label: 'Optic', x: 50, y: 15 },
  { slot: 'spine', label: 'Spine', x: 50, y: 38 },
];

// Stylized sci-fi silhouettes in a 0..100 x 0..100 viewBox per race.
export const RACE_SILHOUETTES = {
  terran: {
    name: 'Terran',
    body: 'M50 7 C55 7 58 11 58 15 C58 19 55 21 53 22 L64 25 L71 38 L74 52 L68 53 L64 39 L61 32 L59 50 L62 72 L63 90 L55 90 L53 70 L50 56 L47 70 L45 90 L37 90 L38 72 L41 50 L39 32 L36 39 L32 53 L26 52 L29 38 L36 25 L47 22 C45 21 42 19 42 15 C42 11 45 7 50 7 Z',
    accent: 'M50 22 L50 53 M42 29 L58 29 M44 37 L56 37',
  },
  graven: {
    name: 'Graven',
    body: 'M50 6 C56 6 60 10 60 15 C60 19 57 22 55 23 L70 26 L77 40 L79 54 L71 55 L67 41 L64 33 L62 52 L65 73 L66 91 L56 91 L54 70 L50 57 L46 70 L44 91 L34 91 L35 73 L38 52 L36 33 L33 41 L29 55 L21 54 L23 40 L30 26 L45 23 C43 22 40 19 40 15 C40 10 44 6 50 6 Z',
    accent: 'M50 23 L50 54 M38 29 L62 29 M41 39 L59 39',
  },
  lumen: {
    name: 'Lumen',
    body: 'M50 5 C54 5 57 9 57 14 C57 18 54 20 52 21 L61 24 L67 37 L70 51 L65 52 L62 39 L59 31 L57 49 L59 73 L60 92 L54 92 L52 70 L50 55 L48 70 L46 92 L40 92 L41 73 L43 49 L41 31 L38 39 L35 52 L30 51 L33 37 L39 24 L48 21 C46 20 43 18 43 14 C43 9 46 5 50 5 Z',
    accent: 'M50 21 L50 52 M43 27 L57 27 M45 36 L55 36',
  },
  kestrel: {
    name: 'Kestrel',
    body: 'M50 6 C54 6 57 10 57 14 C57 18 55 20 53 21 L63 23 L70 36 L73 50 L68 51 L64 38 L60 30 L58 48 L62 72 L64 91 L56 91 L53 69 L50 54 L47 69 L44 91 L36 91 L38 72 L42 48 L40 30 L36 38 L32 51 L27 50 L30 36 L37 23 L47 21 C45 20 43 18 43 14 C43 10 46 6 50 6 Z',
    accent: 'M50 21 L50 51 M41 27 L59 27 M44 35 L56 35',
  },
};
