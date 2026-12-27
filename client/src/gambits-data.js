// Looks and words of the four gambits on screen (DESIGN §17.26 to §17.29): systems/lodestone.js, feint.js, wiretap.js, laststand.js; and the brood's scent (§17.30), scent.js.
// The rules live in shared/game (lodestone-data.js, feint-data.js, wiretap-data.js, laststand-data.js).

export const LODE_VIEW = {
  stone: '#3a2a55', glow: '#c08bff', beam: '#c08bff',
  over: 2.7,             // m above a carrier's feet the stone floats
  size: 0.55, bob: 0.12, spin: 1.1,
  glide: 10,             // 1/s: how quickly a carried stone follows its messages
  minimap: 5,
};
export const LODE_UI = {
  take: 'Take the lodestone', drop: 'Throw the lodestone',
  hold: 'Lodestone: no star yet. Get close to their base',
  chip: (s, m) => `Your stone is dragging a star · ${s} s · ${m} m away`,
  foe: (s) => `The enemy is dragging a star · ${s} s`,
};

export const ECHO_VIEW = {
  holo: '#7fd8ff',       // the shell around your own Echoes, and around the enemy's once they are seen through
  staleAfter: 450,       // ms without a row before one is gone
  minimap: 3.4,
};
export const FEINT_UI = {
  label: 'Feint', key: 'J',
  tip: (cost, n) => `A fake assault (${cost} flux): the enemy hears your war horns and sees up to ${n} of your soldiers come. They are Echoes that replay a real attack your team made. They cannot shoot, and an enemy who gets close sees through them.`,
  on: 'Echoes out',
  runs: (n, need) => `${n}/${need} runs`,
};

export const TAP_VIEW = { mine: '#7dffb0', found: '#ff6a4a', height: 1.7, out: 0.75, mark: 25, lines: 4 };   // mark: s an overheard place stays on the minimap
export const TAP_UI = {
  title: 'Wiretap', live: (n) => (n === 1 ? '1 relay tapped' : `${n} relays tapped`),
  plant: 'Tap this relay', pull: 'Cut the wiretap',
  lie: 'False order', lieKey: 'K', lieTip: 'The enemy listens in on a relay you know about. Pick a place: their wiretap hears you order an attack there, and none of your real orders for a while.',
  order: { attack: 'attack', defend: 'defend', move: 'move' },
  heard: (what, where) => `They order: ${what} ${where}`,
  build: (what, where) => `They build ${what} ${where}`,
  train: (what) => `They work on ${what}`,
  muster: (where) => `They gather an assault ${where}`,
  places: { own: 'near your stronghold', foe: 'near their stronghold', mid: 'near the middle', left: 'on the left flank', right: 'on the right flank' },
  ago: (s) => `${s} s ago`,
};

export const STAND_VIEW = { dome: '#8fe0ff', radius: 20, height: 1.7 };
export const STAND_UI = {
  asking: (s) => `Last Stand: your commander decides · ${s} s`,
  shield: (own, s) => `${own ? 'Your' : 'Enemy'} stronghold is shielded · ${s} s`,
  head: (pct, s) => `Stronghold at ${pct}%. Choose what pays for the shield · ${s} s`,
};

export const SCENT_VIEW = {
  gland: '#5f8a2a', glow: '#b6e84a', danger: '#ff6a4a',
  size: 0.42, over: 2.5,          // m: the gland, and how high above a carrier's feet it hangs
  glide: 6, minimap: 3.6,
  puffs: 7, height: 7, rise: 0.16, // the haze over a smeared building: how many clouds, m they rise, rises a second
};
export const SCENT_UI = {
  take: 'Take the brood gland', smear: 'Smear the scent on it', scrub: 'Scrub off the scent',
  carry: 'Brood gland: smear it on an enemy building and the next Vey raid goes there',
  raid: (s, us, foe) => `Vey raid in ${s} s${us && foe ? ' · for both sides' : us ? ' · coming for you' : foe ? ' · going for the enemy' : ''}`,
};
