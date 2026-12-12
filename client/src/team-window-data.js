// Tunables of the team window (client/src/systems/team-window.js): numbers, texts and the saved options.
// The rules (row state, sorting, the next-lowest key) are in team-window-logic.js.

export const TEAMWIN = {
  storageKey: 'starfall.teamwindow',
  defaults: { on: true, collapsed: null, sort: 'order' }, // collapsed null: open on a wide screen, closed on a phone
  phoneMaxWidth: 760,        // px: at or below this the window starts collapsed (and its rows are one line)
  refresh: 0.2,              // s between redraws of the rows
  staleMs: 2500,             // ms without a snapshot row for a living teammate before its hp shows as unseen
  maxRows: 16,               // rows drawn (a team is far smaller; the list scrolls past what fits)
  sorts: ['order', 'hp'],    // join order, or lowest hp first
  text: {
    title: 'Team', down: 'down', unseen: '?', collapse: 'Collapse', expand: 'Expand',
    sortOrder: 'Sort: join order (click for lowest hp first)', sortHp: 'Sort: lowest hp first (click for join order)',
    you: 'you', bot: 'bot',
  },
};
