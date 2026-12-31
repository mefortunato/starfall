// Lanes (map design, docs/DESIGN.md §8.7): every tunable number for the seeded lane network that shapes a match map.
// Logic: shared/game/lanes.js (generation and the shape queries), shared/terrain.js (cliffs), shared/game/physics.js (walls),
// shared/game/nav.js (routing). Names are original.
//
// Each stronghold sits in a keep (a walkable bowl ringed by cliffs) with two narrow access gates. A lane runs from each gate,
// through a wide clearing that holds the lane's Control Field, to the Confluence: the open hub in the middle of the map where
// all four lanes meet (it holds the centre field and the Tyrant's lair). Side pockets off the lanes hold nests, outposts and
// camps. Everything else is highland: high ground behind cliffs that nobody can walk onto. Points are given for team 0's half
// in the map's (u, v) frame (u < 0 is team 0's side, the base at u = -MATCH.baseDistance); team 1 gets the point reflection,
// so both teams always get the same map.

export const LANES = {
  seedSalt: 0x1a4e5d,               // XOR-ed into the map seed for the lane stream (a stream of its own: the map's other streams never move)
  bowl: { radius: 64 },             // m: the keep around each stronghold (its territory is 75, so the mouth of each gate is inside it)
  hub: { radius: 112 },             // m: the Confluence
  // The narrow access lane out of the keep: it leaves at `angle` rad off the line to the enemy (one gate on each side), starts
  // `from` m out (inside the keep), runs to `to` m out, `halfWidth` m wide either side of its axis.
  gate: { angle: [0.62, 0.95], from: 30, to: 128, halfWidth: 13 },
  // Control points of a lane after its gate (v is mirrored for the second lane, each with its own jitter): the field clearing
  // (the lane's Control Field stands here) and a bend before the hub. halfWidth: m either side of the axis at that point.
  field: { u: [-230, -175], v: [125, 175], halfWidth: 34 },
  bend: { u: [-120, -75], v: [80, 125], halfWidth: 22 },
  laneHalfWidth: [19, 25],          // m: half the width of a lane between its control points (drawn per point)
  entryHalfWidth: 24,               // m: where a lane meets the hub
  // Side pockets: clearings that open off a lane (3 or 4 per lane), at a fraction `t` of the way along it.
  pockets: { perLane: [3, 4], radius: [32, 42], t: [0.12, 0.9], overlap: 12 }, // overlap: m the pocket's rim reaches into the lane
  cliff: { height: 24, vary: 7, ramp: 7, freq: 0.012 }, // m: highland height (± vary, by a noise of `freq`) reached `ramp` m past the lane edge
  edge: { amp: 2.5, freq: 0.04 },   // m: the lane edges wander by this much (a noise that is the same at a point and its reflection)
  block: 1.2,                       // m past the lane edge where soldiers are stopped (the cliff foot)
  goalMargin: 4,                    // m: AI points (a wave rally, a scout's stand, a search point) pulled down onto a lane keep this far from the cliff foot
  serverSlack: 1.5,                 // m more the server lets a person's movement report reach before it refuses it (systems/lanes.js)
  nav: { wall: 1.5, nearWall: 6, nearCost: 4 }, // nav cells this far past the edge are closed; this close inside cost a little more
  index: { cell: 32 },              // m: bucket size of the shape's lookup grid
  // Flux wells for team 0's half (team 1 gets the reflection), placed by the lane shape instead of the open-map layout:
  // { bowl, angle (rad off the line to the enemy), r } | { lane (0 | 1), t (0 = gate exit, 1 = the hub's centre), side (-1..1 of the half-width) } | { hub, u, v }.
  wells: [
    { bowl: true, angle: 2.5, r: 42 },        // natural: inside the keep, behind the stronghold
    { lane: 1, t: 0.05, side: 0.45 },          // outer: just outside a gate
    { lane: 0, t: 0.52, side: -0.4 },          // flank: halfway down a lane
    { lane: 1, t: 0.6, side: 0.4 },            // forward
    { hub: true, u: -58, v: -52 },             // contested: in the Confluence
  ],
  wellJitter: 6,
  centreField: { v: 80 },          // m off the centre line: the centre Control Field stands in the Confluence (the lair holds the middle)
  wellFieldMin: 55,                 // m: a lane well anchor slides along its lane until it is this far from every lane field's clearing
  // Spacing rules that a lane map relaxes (m): the cliffs already part the lanes and pockets, and there is less open ground.
  // Merged over outposts-data.js OUTPOSTS.place and camps-data.js CAMPS.place; `reserved` = from a lane field's clearing.
  place: {
    outposts: { wellMin: 45, nestMin: 55, outpostMin: 60, reserved: 64 },
    camps: { wellMin: 35, nestMin: 50, campMin: 70, fieldMin: 50 },
    nests: { reserved: 72, baseMax: 250, wellHard: 36, laneClear: 34, laneHard: 22, spread: 30 }, // from a field's clearing (FIELDS.place.nestMin is 65, and a field may slide); a home nest's reach from its base;
                                    // wellHard: from a well even in the last, relaxed pass
                                    // laneClear / laneHard: a home or flank nest from the nearest lane's centre line (strict / relaxed
                                    // pass), so the walk along a lane passes beside its guards, not through them;
                                    // spread: m around each lane point the last passes search when no lane point fits
    supply: { fieldMin: 40 },       // a supply site (loot.js) from a Control Field (FIELDS.place.supplyMin)
    seams: { nestMin: 64, campMin: 50, campHard: 30 }, // a safe or flank ore seam (economy.js) from a nest / a brood camp, when
                                    // room allows; then ECONOMY.place.nestMin and campHard; last, no camp rule. The lanes funnel nest
                                    // patrols and camp pulls past a seam
    candidateStep: 8,               // m between the lane points a placer tries when its own search around a layout point fails
  },
  names: { lanes: [['Cinder Pass', 'Thorn Pass'], ['Gale Pass', 'Frost Pass']], hub: 'The Confluence' }, // lanes: [team 0's two, team 1's two]
  // The AI commander's defence of its gates (commander.js): walls across each access lane at `wallAt` m from the stronghold
  // (inside its territory), leaving a gap in the middle for its own soldiers, and turrets just behind them.
  defence: { posternNear: 20, wallAt: [70, 67, 73], gap: 7, turretAt: 54, turretSpread: 8 },
};

// The second map, "The Braid" (docs/DESIGN.md §8.8; generator: lanes-braid.js). Two strands run from keep to keep and cross
// three times (the near knot of each side and the Crown in the middle), and two long narrow back roads run round the outside
// into a postern gate behind each stronghold. Team 0's half in (u, v), for the v > 0 side: the other side is its mirror image
// and team 1's half the point reflection. Cliffs, edges, nav and placement rules are shared with LANES above.
export const BRAID = {
  crown: { radius: 100, fieldV: 76 },  // the middle crossing: the Tyrant's lair, and the centre field off to one side of it
  gate: { angle: [0.68, 0.82], from: 30, to: 110, halfWidth: 12 },   // front gates: a strand leaves through each
  strand: {                                                          // gate → bulge → near knot → far bulge (other side) → Crown
    bulge: { u: [-250, -238], v: [116, 130], halfWidth: 21 },
    knot: { u: [-180, -170], halfWidth: 36 },                        // both strands cross here; its Control Field is the choke
    cross: { u: [-96, -84], v: [136, 150], halfWidth: 18 },
  },
  postern: { angle: [2.02, 2.18], from: 30, to: 112, halfWidth: 9 }, // back gates: rad off the line to the enemy
  road: {                                                            // the back road past its postern, to the middle of its side
    points: [{ u: -390, v: 196 }, { u: -300, v: 252 }, { u: -165, v: 258 }],
    mid: { v: 250, halfWidth: 34 },                                  // the clearing that holds the road's Control Field
    jitter: 8, halfWidth: 11,
  },
  rung: { halfWidth: 10 },                                           // from a road's middle down to the strand bulges either side
  field: { roadU: -20 },                                             // the road fields stand this far to their owner's side of the middle
  pockets: { radius: [36, 40], overlap: 8, strandT: 0.66, roadT: [0.3, 0.6, 0.86] },
  // Flux wells of team 0 (team 1 gets the reflection).
  wells: [
    { u: -372, v: -6 },    // natural: behind the stronghold
    { u: -232, v: 108 },   // one strand's bulge
    { u: -230, v: -112 },  // the other's
    { u: -76, v: -112 },   // forward, past the near knot
    { u: -240, v: 256 },   // out on a back road: far from everyone's eyes
  ],
  wellJitter: 5,
  // Supply drop sites (u, v), each with its point reflection (loot-data.js SUPPLY_SITES is the open map's): the road
  // middles, the Crown and between the Crown and a near knot.
  supply: [{ u: 72, v: 248 }, { u: 60, v: 4 }, { u: -122, v: 0 }],
  names: { lanes: [['Warp Run', 'Weft Run', 'Kite Road', 'Adder Road'], ['Shuttle Run', 'Selvage Run', 'Heron Road', 'Otter Road']], hub: 'The Crown' },
  // The AI commander's back road assaults (commander.js): every `every`-th assault on the stronghold forms up on a back road, `start` share of the way from its middle to its own postern (at most
  // `wait` s), marches to `t` share of the way to the enemy's postern (at most `march` s) and goes in from behind. A leg ends
  // once `share` of the group is there.
  backAttack: { every: 1, after: 420, start: 0.45, wait: 90, t: 0.45, march: 150, share: 0.6 },
};

/** The maps a match can be played on (match setting `map`). */
export const MAPS = [
  { id: 'passes', name: 'The Passes' },
  { id: 'braid', name: 'The Braid' },
];
