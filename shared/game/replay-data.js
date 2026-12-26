// Saved battles (DESIGN §17.24): numbers of the recording and of its playback. The recorder and player are replay.js; the figures kept for
// balance work, match-digest.js; what the server keeps, REPLAYS in server/lobby-data.js.

export const REPLAY = {
  format: 1,            // of the file; a player refuses another one
  hz: 5,                // snapshots kept per second: playback draws the way between them
  keyEvery: 10,         // s between full states, from which a jump starts
  maxSeconds: 2 * 3600, // a recording longer than this is given up
  minSeconds: 120,      // a shorter battle is not worth keeping on a server
  drop: ['chat'],       // what people type is never saved
};

export const PLAYBACK = {
  tickMs: 50,                       // a drawn state this often, whatever the speed
  speeds: [0.25, 0.5, 1, 2, 4, 8],
  jump: 10,                         // s of the skip keys
  catchUp: 30,                      // s: a jump forward up to this is played through at once instead of rebuilding the scene
  teleport: 30,                     // m between two kept snapshots: a cut, not a glide
  // Left out while catching up: they only draw or sound for a moment.
  momentary: ['shot', 'swing', 'clash', 'alienatk', 'alienhit', 'petatk', 'wbatk', 'act', 'dash', 'ability', 'guard', 'lure', 'proj', 'alert', 'note', 'power', 'mend', 'sys'],
};
