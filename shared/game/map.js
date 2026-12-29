// Match map: a bounded arena cut out of the procedural world. The seed picks the axis the
// two bases face each other along, and the flux wells are scattered with point symmetry,
// so both teams always get an equally fair map.

import { mulberry32, Terrain } from '../terrain.js';
import { MATCH, TEAMS } from './data.js';
import { generateNests, nestFlats } from './nests.js';
import { generateOutposts, outpostFlats } from './outposts.js';
import { generateFields, fieldFlats } from './fields-map.js';
import { generateLanes, terrainOpts } from './lanes.js';

// Wells for team 0 in the map's own frame: u runs from team 0's base (u < 0) to team 1's
// (u > 0), v across. Team 1 gets the same wells mirrored through the centre.
const WELL_LAYOUT = [
  [-292, 52],    // natural: next to the base
  [-238, -118],  // outer
  [-150, 158],   // flank
  [-60, -40],    // forward, near the middle
  [0, 185],      // contested, on the edge of the middle
];

/**
 * opts.outposts = false: a map without abandoned outposts (tests that need open flat ground; see match settings).
 * opts.fields: 3 | 5 forces the number of Control Fields, true (default) lets the seed pick (5 on a lane map: one per lane and
 *   the centre), false = a map without fields.
 * opts.layout = 'passes' (default) | 'braid': which lane network (lanes-data.js MAPS).
 * opts.lanes = false: the open map (no lanes, no cliffs; tests that need open ground). Default: the lane network (lanes.js).
 */
export function generateMap(seed, { outposts = true, fields = true, lanes = true, layout = 'passes' } = {}) {
  const rnd = mulberry32(seed ^ 0x5eed);
  const angle = rnd() * Math.PI * 2;
  const cu = Math.cos(angle), su = Math.sin(angle);
  const toWorld = (u, v) => [u * cu - v * su, u * su + v * cu];

  const bases = TEAMS.map((t) => {
    const u = (t.id === 0 ? -1 : 1) * MATCH.baseDistance;
    const [x, z] = toWorld(u, 0);
    // Facing: the yaw that points the base's +Z towards the enemy.
    const [ex, ez] = toWorld(-u, 0);
    return { team: t.id, x, z, facing: Math.atan2(ex - x, ez - z) };
  });

  // Lanes (lanes.js): drawn from a stream of their own, before anything is placed, so everything else can keep to them.
  const net = lanes ? generateLanes({ seed, angle, bases, layout }) : null;
  const wells = [];
  WELL_LAYOUT.forEach(([u0, v0], i) => {
    const u = u0 + (rnd() - 0.5) * 24, v = v0 + (rnd() - 0.5) * 30; // drawn on every map, so the stream after the wells is the same
    let [x, z] = toWorld(u, v);
    if (net) ({ x, z } = net.wells[i]); // a lane map puts its wells by the lane shape
    wells.push({ id: wells.length, x, z });
    wells.push({ id: wells.length, x: -x, z: -z }); // the other team's copy
  });

  const flats = [
    ...bases.map((b) => ({
      id: `base${b.team}`, x: b.x, z: b.z, radius: 95, blend: 70, faction: TEAMS[b.team].faction, maxGround: 24,
    })),
    ...wells.map((w) => ({ id: `well${w.id}`, x: w.x, z: w.z, radius: 9, blend: 16, minAboveSea: 1.5, maxGround: 30 })),
  ];
  // Alien nests: drawn after the wells so well positions stay the same; each adds a clearing.
  const map = { seed, angle, radius: MATCH.arenaRadius, bases, wells, flats, lanes: net };
  map.nests = generateNests(map, rnd);
  map.flats = [...flats, ...nestFlats(map.nests)];
  // Abandoned outposts: drawn after the nests so wells and nests keep their positions; each adds a clearing.
  map.outposts = outposts ? generateOutposts(map, rnd) : [];
  map.flats = [...map.flats, ...outpostFlats(map.outposts)];
  // Control Fields (P3.1): drawn from a stream of their own, last, clear of everything above (and of the camps).
  map.fields = fields ? generateFields(map, { count: fields === true ? (net ? 5 : null) : fields }) : [];
  map.flats = [...map.flats, ...fieldFlats(map.fields)];
  return map;
}

export function mapTerrain(map) {
  return new Terrain(map.seed, terrainOpts(map));
}

