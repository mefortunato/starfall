// The Spitter (V.13): an upright two-legged Vey with a great acid sac on its back. The source stands mid-stride, so each leg has its own joints.
import { both, chain, feet, wave, cosine } from './lib.mjs';
const LEG = { L: [[0.12, 0.43, 0], [0.14, 0.25, 0.07], [0.14, 0.13, -0.06]], R: [[-0.12, 0.43, 0], [-0.14, 0.25, 0.03], [-0.14, 0.13, -0.17]] };
const ARM = [[0.16, 0.73, 0.02], [0.23, 0.58, -0.02], [0.29, 0.44, 0.05], [0.3, 0.3, 0.1]];
const EVEN = { footL: -0.055, footR: 0.055 };   // brings the two feet level under the body

export default {
  node: 'Spitter', kind: 'spitter', raw: 'art/spitter/spitter-raw.glb', turn: true,
  build: { triangles: 5000, texture: 512, quality: 86, fill: 0.16, smooth: 3, fps: 30,
    lime: { min: 80, blueMax: 0.42, redMin: 0.6, redMax: 1.14, redGain: 0.95 }, eyes: { min: 120, greenMax: 0.42, blueMax: 0.42, to: [255, 154, 46] } },
  bones: {
    body: [null, [0, 0.47, -0.02]], chest: ['body', [0, 0.57, 0]], sac: ['chest', [0, 0.76, -0.08]], neck: ['chest', [0.02, 0.78, 0.09]], head: ['neck', [0.03, 0.88, 0.19]], throat: ['neck', [0.035, 0.77, 0.18]],
    arm: ['chest', ARM[0]], fore: ['arm', ARM[1]], hand: ['fore', ARM[2]],
    hipL: ['body', LEG.L[0]], kneeL: ['hipL', LEG.L[1]], footL: ['kneeL', LEG.L[2]], hipR: ['body', LEG.R[0]], kneeR: ['hipR', LEG.R[1]], footR: ['kneeR', LEG.R[2]],
  },
  sided: ['arm', 'fore', 'hand'],
  legs: [{ hip: 'hip', knee: 'knee', foot: 'foot', fwd: 0.3 }],
  region(x, y, z, ss, S) {
    const w = {}, edge = 0.2 - 0.06 * ss(0.5, 0.62, y);
    const sac = ss(0.52, 0.58, y) * (1 - ss(-0.1, -0.05, z - 0.3 * Math.max(0, y - 0.7)));
    const arm = (1 - sac) * ss(edge - 0.02, edge + 0.02, x) * (1 - ss(0.82, 0.86, y)) * ss(0.26, 0.29, y);
    const a = chain([x, y, z], ARM, ss); ['arm', 'fore', 'hand'].forEach((n, i) => { w[n] = arm * a[i]; });
    const left = 1 - sac - arm, leg = left * (1 - ss(0.4, 0.46, y)) * Math.max(ss(0.02, 0.07, x), 1 - ss(0.3, 0.34, y));
    const l = [ss(0.22, 0.28, y), 0, 1 - ss(0.12, 0.16, y)]; l[1] = 1 - l[0] - l[2];
    ['hip', 'knee', 'foot'].forEach((n, i) => { w[n + S] = leg * l[i]; });
    const rest = left - leg, throat = ss(0.12, 0.15, z) * (1 - ss(0.76, 0.79, y)), up = ss(0.09, 0.14, z) * ss(0.74, 0.79, y), head = ss(0.17, 0.23, z + 0.6 * Math.max(0, y - 0.88));
    const neck = Math.max(up, ss(0.86, 0.9, y) * ss(0.08, 0.12, z));
    w.sac = sac; w.throat = rest * throat; w.head = rest * (1 - throat) * neck * head; w.neck = rest * (1 - throat) * neck * (1 - head);
    const trunk = rest * (1 - throat) * (1 - neck), c = ss(0.5, 0.58, y); w.chest = trunk * c; w.body = trunk * (1 - c);
    return w;
  },
  // The sac is full when it stands still and slack when it walks, so it swells while the Spitter settles to spit.
  clips: (stride) => ({
    Idle: { dur: 2.2, pose: (t) => ({ at: [0, -0.02 - 0.008 * wave(t), 0], chest: [0.05 + 0.03 * wave(t, 0.1), 0, 0], size_sac: [0.1 + 0.04 * wave(t), 0.1 + 0.05 * wave(t), 0.12 + 0.04 * wave(t)], neck: [0.04 * wave(t, 0.2), 0.1 * wave(t), 0], head: [0.05 * wave(t, 0.3), 0.12 * wave(t, 0.1), 0.04 * wave(t, 0.5)], size_throat: [0.12 * wave(t, 0.5, 2), 0.12 * wave(t, 0.5, 2), 0.12 * wave(t, 0.5, 2)],
      ...both({ arm: [-0.05 + 0.05 * wave(t, 0.2), 0, 0.04 * wave(t, 0.1)], fore: [-0.12 + 0.06 * wave(t, 0.35), 0, 0], hand: [0.08 * wave(t, 0.5), 0, 0] }) }) },
    Walk: { dur: 0.7, pose: (p) => {
      const f = feet(p, { footL: 0, footR: 0.5 }, stride, { down: 0.56, lift: 0.09, max: 0.2 });
      for (const k in EVEN) f[`step_${k}`][2] += EVEN[k];
      return { at: [0.012 * wave(p), -0.045 - 0.015 * cosine(p, 0, 2), 0], body: [0.06, 0.08 * cosine(p), 0.03 * wave(p)], chest: [0.08, -0.16 * cosine(p), -0.03 * wave(p)], size_sac: [-0.03, -0.03, -0.03], sac: [0.06 * wave(p, 0.15, 2), 0, 0.05 * wave(p, 0.1)], neck: [0.05 * wave(p, 0.1, 2), 0.05 * cosine(p), 0], head: [-0.08, 0.04 * cosine(p), 0],
        armL: [0.35 * cosine(p), 0, 0.05], armR: [-0.35 * cosine(p), 0, -0.05], foreL: [-0.25 + 0.12 * cosine(p, -0.1), 0, 0], foreR: [-0.25 - 0.12 * cosine(p, -0.1), 0, 0], ...f };
    } },
    // Rears back with a full sac, then the sac clenches and the neck whips forward.
    Spit: { dur: 0.7, keys: [
      [0, {}],
      [0.22, { at: [0, -0.03, -0.04], body: [-0.08, 0, 0], chest: [-0.2, 0, 0], size_sac: [0.2, 0.22, 0.2], neck: [-0.35, 0, 0], head: [0.1, 0, 0], size_throat: [0.5, 0.5, 0.5], ...both({ arm: [0.35, 0, 0.25], fore: [-0.4, 0, 0] }) }],
      [0.35, { at: [0, -0.05, 0.05], body: [0.1, 0, 0], chest: [0.22, 0, 0], size_sac: [-0.18, -0.2, -0.14], neck: [0.3, 0, 0], head: [-0.25, 0, 0], size_throat: [-0.25, -0.25, -0.25], ...both({ arm: [0.5, 0, 0.2], fore: [-0.2, 0, 0] }) }],
      [0.46, { at: [0, -0.04, 0.03], body: [0.08, 0, 0], chest: [0.16, 0, 0], size_sac: [-0.12, -0.14, -0.1], neck: [0.2, 0, 0], head: [-0.1, 0, 0], size_throat: [-0.15, -0.15, -0.15], ...both({ arm: [0.35, 0, 0.12], fore: [-0.2, 0, 0] }) }],
      [0.7, {}]] },
    Hit: { dur: 0.4, keys: [[0, {}], [0.1, { at: [0, -0.03, -0.04], chest: [-0.22, 0.15, 0], neck: [-0.15, 0.1, 0], head: [-0.2, 0.15, 0], size_sac: [0.08, -0.08, 0.08], ...both({ arm: [-0.3, 0, 0.3], fore: [-0.4, 0, 0] }) }], [0.4, {}]] },
    // The knees go, the sac bursts flat, and it falls on its face.
    Death: { dur: 1.2, ground: true, keys: [
      [0, {}],
      [0.25, { at: [0, -0.04, -0.05], chest: [-0.35, 0.1, 0], neck: [-0.3, 0, 0], head: [-0.3, 0.1, 0], size_sac: [0.22, 0.22, 0.22], ...both({ arm: [-0.4, 0, 0.7], fore: [-0.5, 0, 0] }) }],
      [0.6, { at: [0, -0.24, 0.02], body: [0.35, 0, 0.05], chest: [0.3, 0.1, 0], neck: [0.2, 0, 0], head: [0.2, 0.1, 0], size_sac: [-0.15, -0.35, -0.2], ...both({ arm: [-0.3, 0, 0.35], fore: [-0.4, 0, 0] }), step_footL: [0, 0.04, -0.05], step_footR: [0, 0.04, -0.03], sole_footL: [0.5, 0, 0], sole_footR: [0.6, 0, 0] }],
      [0.95, { at: [0, -0.34, 0.12], body: [1.15, 0, 0.12], chest: [0.3, 0.1, 0.05], neck: [-0.35, 0.2, 0], head: [-0.4, 0.3, 0.2], size_sac: [0, -0.3, -0.45], ...both({ arm: [-0.1, 0, 0.8], fore: [-0.3, 0, 0], hand: [0, 0, 0] }), step_footL: [0.05, 0.11, -0.3], step_footR: [-0.05, 0.11, -0.2], sole_footL: [1.2, 0, 0], sole_footR: [1.2, 0, 0] }],
      [1.2, { at: [0, -0.35, 0.12], body: [1.2, 0, 0.14], chest: [0.3, 0.1, 0.05], neck: [-0.3, 0.2, 0], head: [-0.35, 0.35, 0.25], size_sac: [0.04, -0.3, -0.55], ...both({ arm: [0, 0, 1.0], fore: [-0.2, 0, 0], hand: [0, 0, 0] }), step_footL: [0.06, 0.11, -0.36], step_footR: [-0.06, 0.11, -0.24], sole_footL: [1.2, 0, 0], sole_footR: [1.2, 0, 0] }]] },
  }),
};
