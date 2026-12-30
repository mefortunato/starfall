// Tunables for match history and career stats (server/career.js).
export const CAREER = {
  minSeconds: 60,  // a seat held for less than this is not a match played
  pageSize: 20,    // matches per page of history
  boardSize: 50,   // places shown on a leaderboard (your own place is shown even below them)
  boardMinDecided: 10, // wins plus losses before a win rate is ranked
  boardCacheMs: 30000, // the leaderboard sums are recomputed at most this often
};
