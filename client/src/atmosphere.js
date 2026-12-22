// The air of K-7 in one place: the sky gradient without clouds, used by the sky dome, the baked environment map and the
// fog, so distant land dissolves into exactly the sky behind it. installAtmosphere() gives a scene its fog node: range fog
// (Scene.fog near and far, which quality.js and game.js keep setting), sun-tinted in-scatter and a ground mist that pools in
// hollows. Values come from look-data.js.

import { Color, Vector3 } from 'three';
import {
  Fn, uniform, abs, cameraPosition, clamp, dot, exp, fog, max, mix, normalize, positionWorld, pow, smoothstep, select, vec3, float,
} from 'three/tsl';
import { LOOK } from './look-data.js';

export const HORIZON = new Color(LOOK.fog.color);
export const SUN_DIR = new Vector3(...LOOK.sun.dir).normalize();

const S = LOOK.sky;
const c3 = (hex) => { const c = new Color(hex); return vec3(c.r, c.g, c.b); };
const sunDir = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);

/** Haze colour at the horizon in direction `d`: cool away from the sun, amber towards it. `s` is max(dot(d, sun), 0). */
export const hazeColor = (s, height = float(0)) => mix(
  c3(S.horizon), c3(S.sunHazeColor).mul(1.12),
  clamp(pow(s, 4.0).mul(0.75).add(pow(s, 1.5).mul(0.25)).mul(S.sunHazeStrength).mul(exp(abs(height).negate().mul(4.5))), 0.0, 1.0),
);

/** Clear-sky radiance along the unit direction `d` (no sun disc, no clouds). */
export const skyRadiance = Fn(([d]) => {
  const h = d.y;
  const s = max(dot(d, sunDir), 0.0);
  const horizon = hazeColor(s, h);
  const up = mix(mix(horizon, c3(S.mid), smoothstep(-0.02, 0.3, h)), c3(S.top), smoothstep(0.18, 0.8, h));
  const down = mix(horizon, c3(S.groundColor), smoothstep(0.0, -0.35, h));
  const glow = c3(S.sunColor).mul(pow(s, 24.0).mul(0.2).add(pow(s, 6.0).mul(S.sunGlow)));
  return select(h.lessThan(0.0), down, up).add(glow);
});

/** Installs the fog node on a scene that has a THREE.Fog (kept as the carrier of the per-view distances). */
export function installAtmosphere(scene) {
  const near = uniform(scene.fog.near).onRenderUpdate(() => scene.fog.near);
  const far = uniform(scene.fog.far).onRenderUpdate(() => scene.fog.far);
  const M = LOOK.fog.mist;

  const toPoint = positionWorld.sub(cameraPosition);
  const dist = toPoint.length();
  const dir = normalize(toPoint);
  const s = max(dot(dir, sunDir), 0.0);

  // Average density of an exponential height fog along the ray from the eye to the point.
  const y0 = max(cameraPosition.y.sub(M.base), 0.0).mul(M.falloff), y1 = max(positionWorld.y.sub(M.base), 0.0).mul(M.falloff);
  const dy = y1.sub(y0);
  const avg = select(abs(dy).lessThan(0.01), exp(y0.negate()), exp(y0.negate()).sub(exp(y1.negate())).div(dy));
  const mist = float(1.0).sub(exp(dist.mul(avg).mul(M.density).negate())).mul(M.max);

  const range = pow(clamp(dist.sub(near).div(max(far.sub(near), 1.0)), 0.0, 1.0), 1.35).mul(LOOK.fog.maxFar);
  const factor = float(1.0).sub(float(1.0).sub(range).mul(float(1.0).sub(mist)));
  scene.fogNode = fog(hazeColor(s).add(c3(S.sunColor).mul(pow(s, 6.0).mul(S.sunGlow * 0.6))), factor);
  return scene.fogNode;
}
