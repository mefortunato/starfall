// Squads (DESIGN §17.10): a team's soldiers split into two fixed squads, used by squad-only focus marks. Pure data; the
// server half is systems/squads.js.

export const SQUADS = {
  names: ['Alpha', 'Bravo'],
  rate: { count: 3, window: 10 }, // switches a person may make per window (s)
  text: { rate: 'Too many squad changes. Wait a moment.', bad: 'No such squad.' },
};
