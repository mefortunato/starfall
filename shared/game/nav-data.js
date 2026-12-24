// Tunables for the nav grid's flow-field cache (shared/game/nav.js).
export const NAV = {
  refresh: 1.5,        // s: a stale field is rebuilt at most this often
  baseCacheMax: 6,     // maps whose terrain costs are kept for reuse by later matches in the same process (each is one Float32 per cell)
  cacheMax: 96,        // flow fields kept (each is one Float32 per cell); least recently used goes first
  buildsPerTick: 1,    // flow fields the budgeted callers (bots, aliens, pets) may build per tick, across the whole match; the rest wait a tick (perf: one build is several ms)
  botSnap: 20,         // m: a bot's far chase goal snaps to this grid so bots share fields (only beyond botSnapFrom)
  botSnapFrom: 50,     // m: closer than this a bot's chase goal is exact
  // A team's own walls (setStructures): a step across one costs `wallCross`, a cell beside one `wallNear`; steps are tested `wallMargin` m
  // clear of the wall, a bot's own straight walk `wallTouch` m. Within `wallLook` m of one a bot picks its next cell by sight of the gap
  // (pastWalls), leaving out centres nearer than `wallArrive` m (it is there already).
  wallCross: 80, wallNear: 1, wallMargin: 0.7, wallTouch: 0.55, wallLook: 14, wallArrive: 1,
  openSearch: 12,      // cells: a point goal on a closed cell (a lane map's highland) seeds its field at the nearest open cell this close
};
