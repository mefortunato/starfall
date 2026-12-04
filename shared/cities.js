// The fixed hubs of the world. Terrain around them is procedural, but the cities are
// authored: same name, faction and place on every planet seed. Shared by client and
// server: the terrain flattens the ground under each city on both sides, so movement
// checks and visuals agree.

export const FACTIONS = {
  aurex: {
    id: 'aurex',
    name: 'Aurex Consortium',
    color: '#ffcf5a',
    motto: 'Order. Profit. Tomorrow.',
  },
  unbound: {
    id: 'unbound',
    name: 'The Unbound',
    color: '#ff6a3d',
    motto: 'No masters on K-7.',
  },
};

export const CITIES = [
  {
    id: 'aurex-prime',
    name: 'Aurex Prime',
    faction: 'aurex',
    x: -600, z: -450,
    radius: 150,   // fully flat inside this distance
    blend: 90,     // distance over which the ground eases back into the wild terrain
    arrival: [0, 80], // spawn point, relative to the centre: on the south avenue
  },
  {
    id: 'cinderhold',
    name: 'Cinderhold',
    faction: 'unbound',
    x: 650, z: 520,
    radius: 130,
    blend: 80,
    arrival: [0, 56],  // on the street south of the bonfire plaza
  },
];

export const cityById = (id) => CITIES.find((c) => c.id === id);

/** The city whose walls contain (x, z), or null. */
export function cityAt(x, z) {
  for (const c of CITIES) {
    if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.radius * c.radius) return c;
  }
  return null;
}
