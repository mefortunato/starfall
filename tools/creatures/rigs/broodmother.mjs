// The Broodmother (V.15): rooted in the mouth of her hive, so she has no legs and no walk. See build-rigged.mjs for the layout.
const { sin, PI } = Math;
const both = (o) => { const out = {}; for (const [k, [x, y, z]] of Object.entries(o)) { out[`${k}L`] = [x, y, z]; out[`${k}R`] = [x, -y, -z]; } return out; };
/** Where the gap between the body and the arm runs. */
const EDGE = [[0.1, 0.345], [0.3, 0.335], [0.35, 0.33], [0.4, 0.285], [0.45, 0.24], [0.5, 0.208], [0.58, 0.2], [1, 0.2]];
const edge = (y) => { const i = Math.max(1, EDGE.findIndex(([h]) => h >= y)), [a, p] = EDGE[i - 1], [b, q] = EDGE[i]; return p + (q - p) * Math.min(1, Math.max(0, (y - a) / (b - a))); };

export default {
  node: 'Broodmother', kind: 'broodmother', raw: 'art/broodmother/broodmother-raw.glb', floats: true,
  build: { triangles: 12000, texture: 1024, quality: 86, fill: 0.16, smooth: 5, fps: 30,
    lime: { min: 80, blueMax: 0.42, redMin: 0.72, redMax: 1.14, redGain: 0.85 }, eyes: { min: 120, greenMax: 0.42, blueMax: 0.42, to: [255, 154, 46] } },
  bones: {
    base: [null, [0, 0.05, 0]], sac: ['base', [0, 0.25, 0]], chest: ['base', [0, 0.47, -0.02]], head: ['chest', [0, 0.77, -0.04]],
    arm: ['chest', [0.23, 0.68, 0]], fore: ['arm', [0.325, 0.5, 0]], hand: ['fore', [0.42, 0.34, 0]],
  },
  sided: ['arm', 'fore', 'hand'],
  region(x, y, z, ss) {
    const w = {}, e = edge(y), arm = (y > 0.56 ? ss(e - 0.03, e + 0.03, x) : x > e ? 1 : 0) * (y > 0.09 ? 1 : 0) * (1 - ss(0.79, 0.82, y));
    const fore = ss(-0.02, 0.02, (x - 0.325) * 0.85 - (y - 0.5) * 0.3), hand = ss(-0.02, 0.03, 0.34 - y), pad = ss(0.58, 0.66, y) * (1 - fore) * 0.5;
    w.arm = arm * (1 - fore) * (1 - pad); w.fore = arm * fore * (1 - hand); w.hand = arm * fore * hand;
    const body = 1 - arm, crest = Math.max(ss(0.79, 0.83, y) * ss(-0.15, -0.11, z), ss(0.86, 0.9, y));
    const face = Math.max(ss(0.1, 0.14, z) * ss(0.64, 0.69, y), ss(0.17, 0.2, z) * ss(0.59, 0.62, y)) * (1 - ss(0.16, 0.19, x));
    w.head = body * Math.max(crest, face);
    const rest = body - w.head, chest = ss(0.46, 0.52, y), base = 1 - ss(0.03, 0.12, y);
    w.chest = rest * chest + arm * (1 - fore) * pad;
    w.base = rest * (1 - chest) * base; w.sac = rest * (1 - chest) * (1 - base);
    return w;
  },
  clips: () => ({
    // Heavy breathing: the sac swells as the chest sinks, the claws knead the rim.
    Idle: { dur: 4, pose: (t) => {
      const b = sin(2 * PI * t), s = sin(2 * PI * t - 0.8), slow = sin(2 * PI * t + 1.2);
      return { size_sac: [0.025 * b, 0.035 * b, 0.025 * b], chest: [0.04 - 0.03 * b, 0.05 * slow, 0.015 * s], head: [0.05 * s, 0.1 * slow, 0.02 * b],
        ...both({ arm: [-0.12 - 0.04 * s, 0, 0.1 + 0.05 * b], fore: [-0.15 - 0.06 * s, 0, 0.04 * b], hand: [0.12 * s, 0, 0] }) };
    } },
    // A birth: she rears back while the sac fills, then heaves forward as it empties. The young one appears at the blow.
    Heave: { dur: 1.5, keys: [
      [0, {}],
      [0.55, { size_sac: [0.09, 0.13, 0.09], chest: [-0.28, 0, 0], head: [-0.35, 0, 0], ...both({ arm: [0.25, 0, 0.55], fore: [-0.5, 0, 0], hand: [-0.3, 0, 0] }) }],
      [0.75, { size_sac: [-0.05, -0.1, -0.05], chest: [0.32, 0, 0], head: [0.25, 0, 0], ...both({ arm: [-0.7, 0, 0.25], fore: [-0.35, 0, 0], hand: [0.25, 0, 0] }) }],
      [1.05, { size_sac: [-0.03, -0.06, -0.03], chest: [0.24, 0, 0], head: [0.05, 0, 0], ...both({ arm: [-0.55, 0, 0.2], fore: [-0.3, 0, 0], hand: [0.15, 0, 0] }) }],
      [1.5, {}]] },
    Hit: { dur: 0.4, keys: [
      [0, {}],
      [0.1, { size_sac: [0.03, -0.03, 0.03], chest: [-0.14, 0.1, 0.03], head: [-0.2, 0.18, 0], ...both({ arm: [-0.35, 0, 0.25], fore: [-0.35, 0, 0] }) }],
      [0.4, {}]] },
    // She throws her head back, then folds forward and sinks into the hive with her arms over the rim.
    Death: { dur: 1.6, keys: [
      [0, {}],
      [0.35, { chest: [-0.3, 0.1, 0], head: [-0.45, 0, 0], size_sac: [0.06, 0.05, 0.06], ...both({ arm: [-0.3, 0, 0.8], fore: [-0.6, 0, 0], hand: [-0.4, 0, 0] }) }],
      [1.0, { at: [0, -0.12, 0.02], chest: [0.65, 0.15, 0.08], head: [0.3, 0.2, 0], size_sac: [0.08, -0.3, 0.08], ...both({ arm: [-0.75, 0, 0.35], fore: [0.05, 0, 0.1], hand: [0.2, 0, 0] }) }],
      [1.6, { at: [0, -0.2, 0.04], chest: [0.8, 0.2, 0.12], head: [0.35, 0.35, 0.1], size_sac: [0.1, -0.4, 0.1], ...both({ arm: [-0.85, 0, 0.45], fore: [0.1, 0, 0.12], hand: [0.25, 0, 0] }) }]] },
  }),
};
