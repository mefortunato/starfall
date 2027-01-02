// The after-battle report and the death recap (systems/report.js). Every number and every player-visible word of both.

export const REPORT = {
  every: 15,          // s between two points of the graphs
  maxSamples: 240,    // a longer battle keeps every other point and doubles the gap
  recapWindow: 12,    // s of harm before a death that the recap counts
  recapRows: 4,       // sources listed after a death
  tallyRows: 5,       // "what killed you" lines on the end screen
};

// `stat` is a figure systems/report.js keeps per soldier; nobody under `min` is named.
export const AWARDS = [
  { id: 'fighter', title: 'Fiercest fighter', stat: 'damage', min: 100, unit: 'damage to soldiers' },
  { id: 'kills', title: 'Most kills', stat: 'kills', min: 2, unit: 'kills' },
  { id: 'siege', title: 'Siegebreaker', stat: 'siege', min: 200, unit: 'damage to buildings' },
  { id: 'medic', title: 'Lifeline', stat: 'healed', min: 100, unit: 'health restored to others' },
  { id: 'wingman', title: 'Wingman', stat: 'assists', min: 2, unit: 'assists' },
  { id: 'stubborn', title: 'Back for more', stat: 'deaths', min: 4, unit: 'deaths' },
  { id: 'fields', title: 'Field taker', stat: 'fields', min: 1, unit: (n) => `Control ${n === 1 ? 'Field' : 'Fields'} taken` },
];

// Harm that no soldier or building did, by the `weapon` given to Match.damagePlayer.
export const HARM_NAMES = {
  alien: 'The wildlife', strike: 'Orbital bombardment', star: 'A falling star', reflect: "Your own blows, reflected", warband: 'An enemy war machine',
};
export const HARM_BLAST = 'An explosion';

export const REPORT_TEXT = {
  tabs: { battle: 'Battle', awards: 'Awards', players: 'Players', deaths: 'What killed you' },
  columns: ['Soldier', 'Kills', 'Deaths', 'Assists', 'To soldiers', 'To buildings', 'Healed'],
  team: 'Team total',
  razed: (n) => `${n} enemy ${n === 1 ? 'building' : 'buildings'} destroyed`,
  flux: 'Flux in the bank',
  hold: 'Stronghold health',
  none: 'Nobody stood out this time.',
  deathsNone: 'Nothing did. You never went down.',
  recap: 'What killed you',
  damage: (n) => `${n} damage`,
  times: (n) => `×${n}`,
  minutes: 'minutes',
  table: 'Show the figures',
};
