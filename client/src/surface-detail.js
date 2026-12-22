// Procedural and scanned surface detail for materials that would otherwise be one flat colour: rocks (the cliff scan),
// living hive tissue, glass facades and moulded armour. Each function gives a MeshStandardNodeMaterial its colour, roughness, normal and
// glow nodes and returns it. Looks are passed in as data; nothing here depends on the game state.

import * as THREE from 'three';
import {
  Fn, abs, cameraPosition, cameraViewMatrix, clamp, cross, dFdx, dFdy, dot, float, floor, fract, min, mix, normalLocal, normalGeometry, normalView, normalWorld,
  normalize, positionGeometry, positionLocal, positionView, positionWorld, pow, select, sign, sin, smoothstep, step, texture, time, vec2, vec3, vec4,
} from 'three/tsl';
import { loadTerrainTextures, TERRAIN_LOOK } from './terrain-material.js';
import { loadStructureTextures } from './structure-trim.js';
import { GRASSLAND_PALETTE } from '../../shared/terrain.js';

const c3 = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

const h3 = Fn(([p]) => {
  const q = fract(p.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
});
/** Smooth 3D value noise 0..1. */
export const noise3 = Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const x = (y, z) => mix(h3(i.add(vec3(0, y, z))), h3(i.add(vec3(1, y, z))), u.x);
  return mix(mix(x(0, 0), x(1, 0), u.y), mix(x(0, 1), x(1, 1), u.y), u.z);
});

/** View-space normal bent by the gradient of a height function of the local position. */
function bumped(height, p, eps, strength) {
  const h = height(p);
  const g = vec3(height(p.add(vec3(eps, 0, 0))).sub(h), height(p.add(vec3(0, eps, 0))).sub(h), height(p.add(vec3(0, 0, eps))).sub(h)).div(eps);
  const n = normalLocal;
  const t = g.sub(n.mul(dot(g, n)));   // keep only the part along the surface
  return normalize(normalView.sub(cameraViewMatrix.mul(vec4(t.mul(strength), 0.0)).xyz));
}

/** Boulders: the cliff scan projected from three sides in world space, grass creeping over the top. */
export function scanRock(mat, { scale, tint, moss }) {
  const tex = loadTerrainTextures();
  const n = normalize(normalWorld), p = positionWorld.mul(scale);
  const w0 = pow(abs(n), vec3(4.0)), w = w0.div(w0.x.add(w0.y).add(w0.z));
  const tri = (t) => texture(t, p.zy).mul(w.x).add(texture(t, p.xz).mul(w.y)).add(texture(t, p.xy).mul(w.z));
  const nm = { x: texture(tex.rockNormal, p.zy), y: texture(tex.rockNormal, p.xz), z: texture(tex.rockNormal, p.xy) };
  const s = (t) => t.xy.mul(2.0).sub(1.0);
  const bump = vec3(0, s(nm.x).y, s(nm.x).x).mul(w.x).add(vec3(s(nm.y).x, 0, s(nm.y).y).mul(w.y)).add(vec3(s(nm.z), 0).mul(w.z));
  const height = nm.x.b.mul(w.x).add(nm.y.b.mul(w.y)).add(nm.z.b.mul(w.z));
  const m = smoothstep(0.45, 0.9, n.y.add(bump.y.mul(0.3)).add(noise3(positionWorld.mul(1.3)).sub(0.5).mul(0.6))).mul(moss);
  const rock = tri(tex.rockAlbedo).rgb.mul(TERRAIN_LOOK.albedoGain).mul(c3(tint)).mul(height.mul(0.6).add(0.55));
  const [r, g, b] = GRASSLAND_PALETTE.grassDeep.map((v) => v ** 2.2);
  mat.colorNode = mix(rock, vec3(r, g, b).mul(vec3(1.1, 0.95, 0.7)).mul(height.mul(0.5).add(0.6)), m);
  mat.roughnessNode = mix(float(0.86), float(0.97), m);
  mat.normalNode = normalize(normalView.add(cameraViewMatrix.mul(vec4(bump.mul(1.1), 0.0)).xyz));
  mat.flatShading = false;
  return mat;
}

/**
 * Living tissue: folded, wet skin with dark creases, veins that pulse with `vein` light and a rim of light through thin flesh.
 * `scale` is the size of the folds (1/m of local space); parts of a hive share local space, so folds run across them.
 */
export function organic(mat, { color, deep, vein, scale = 1, bump = 0.5, glow = 0.8, rim = 0.35, wet = 0.32 }) {
  const p = positionLocal.mul(scale);
  const fold = (q) => {
    const warp = noise3(q.mul(1.3)).sub(0.5).mul(1.6);
    const ridge = float(1.0).sub(abs(noise3(q.mul(vec3(2.1, 1.2, 2.1)).add(warp)).mul(2.0).sub(1.0)));
    return ridge.mul(0.65).add(noise3(q.mul(6.3)).mul(0.25)).add(noise3(q.mul(15.0)).mul(0.1));
  };
  const f = fold(p).toVar();
  const line = abs(noise3(p.mul(1.7).add(noise3(p.mul(3.1)).mul(0.7)).add(8.0)).sub(0.5));
  const veins = smoothstep(0.022, 0.0, line).mul(smoothstep(0.35, 0.7, noise3(p.mul(0.8).add(21.0))));
  const beat = sin(time.mul(1.7).sub(positionLocal.y.mul(scale * 2.0))).mul(0.35).add(0.65);
  const facing = clamp(dot(normalize(cameraPosition.sub(positionWorld)), normalize(normalWorld)), 0.0, 1.0);
  mat.colorNode = mix(c3(deep), c3(color), smoothstep(0.3, 0.85, f)).mul(float(0.6).add(noise3(p.mul(0.7).add(3.0)).mul(0.8)));
  mat.roughnessNode = mix(float(wet), float(0.85), smoothstep(0.35, 0.9, noise3(p.mul(4.0).add(5.0))));
  mat.emissiveNode = c3(vein).mul(veins.mul(beat).mul(glow)).add(c3(color).mul(pow(float(1.0).sub(facing), 3.0)).mul(rim));
  mat.normalNode = bumped(fold, p, 0.06, bump);
  mat.flatShading = false;
  return mat;
}

/** Egg sacs and hive mouths: a translucent membrane, bright inside, with darker veins and something moving in it. */
export function membrane(mat, { color, core, scale = 2, power = 1.6 }) {
  const p = positionLocal.mul(scale);
  const facing = clamp(dot(normalize(cameraPosition.sub(positionWorld)), normalize(normalWorld)), 0.0, 1.0);
  const web = smoothstep(0.0, 0.05, abs(noise3(p.mul(2.3)).sub(0.5))).mul(0.75).add(0.25);
  const inside = noise3(p.mul(0.9).add(vec3(0.0, time.mul(0.35), 0.0)));
  const lit = mix(0.25, 1.0, web).mul(mix(0.35, 1.25, smoothstep(0.25, 0.75, inside))).mul(pow(facing, 0.8).mul(0.85).add(0.15));
  mat.colorNode = c3(color).mul(0.35);
  mat.emissiveNode = mix(c3(color), c3(core), smoothstep(0.75, 1.2, lit)).mul(lit).mul(power);
  mat.roughnessNode = float(0.22);
  mat.normalNode = bumped((q) => noise3(q.mul(3.0)), p, 0.08, 0.25);
  mat.flatShading = false;
  return mat;
}

/** Curtain-wall glass: mullions, storeys and rooms behind the panes, some with the light on. Vertical faces only. */
export function facade(mat, { glass, frame, lit, cool, storey = 1.55, bay = 1.15, on = 0.3, power = 1.5 }) {
  const n = abs(normalLocal), p = positionLocal;
  const along = select(n.x.greaterThan(n.z), p.z, p.x);
  const q = vec2(along.div(bay), p.y.div(storey));
  const cell = floor(q), f = fract(q);
  const wall = smoothstep(0.75, 0.5, n.y);
  const edge = min(min(f.x, float(1.0).sub(f.x)).mul(bay), min(f.y, float(1.0).sub(f.y)).mul(storey));
  const mull = smoothstep(0.05, 0.03, edge).mul(wall);
  const id = h3(vec3(cell, floor(n.x.add(0.5)).mul(7.0).add(3.0)));
  const room = step(1.0 - on, id).mul(wall).mul(float(1.0).sub(mull));
  const blind = smoothstep(0.0, 0.06, f.y.sub(fract(id.mul(17.0)).mul(0.6)));     // half-drawn blinds
  const shelf = float(0.08).add(noise3(vec3(q.mul(vec2(5.0, 4.0)), id.mul(9.0))).mul(0.3)).add(smoothstep(0.55, 0.95, f.y).mul(0.9));   // furniture, and the ceiling light falling off down the room
  mat.colorNode = mix(c3(glass).mul(float(0.75).add(id.mul(0.5))), c3(frame), mull);
  mat.roughnessNode = mix(float(0.07).add(id.mul(0.05)), float(0.45), mull);
  mat.metalnessNode = mix(float(0.65), float(0.8), mull);
  mat.emissiveNode = mix(c3(lit), c3(cool), step(0.7, fract(id.mul(31.0)))).mul(room.mul(blind.mul(0.75).add(0.25)).mul(shelf).mul(power));
  return mat;
}

/** Normal bent by a height value alone (screen derivatives), so it also holds on skinned surfaces. `h` is in metres. */
function reliefNormal(h) {
  const px = dFdx(positionView), py = dFdy(positionView), n = normalView;
  const r1 = cross(py, n), r2 = cross(n, px), det = dot(px, r1);
  return normalize(n.mul(abs(det)).sub(r1.mul(dFdx(h)).add(r2.mul(dFdy(h))).mul(sign(det))));
}

/**
 * Worn armour and suits, in the bind pose (nothing swims while the soldier moves): the faction's panel scan from three sides, tone per
 * panel, dirt that gathers low and in the seams, chipped paint showing `metal`, and broken-up roughness. `cloth` gives ribbed fabric.
 */
export function moulded(mat, { base, metal, rough, metalness, scale = 1.6, chips = 0.5, dirt = 0.4, relief = 0.004, set = 'aurex', cloth = false }) {
  const p = positionGeometry, tex = loadStructureTextures();
  const w0 = pow(abs(normalGeometry), vec3(5.0)), w = w0.div(w0.x.add(w0.y).add(w0.z).add(1e-4));
  const q = p.mul(scale);
  const tri = (t) => texture(t, q.zy).mul(w.x).add(texture(t, q.xz).mul(w.y)).add(texture(t, q.xy).mul(w.z));
  const panel = tri(tex[`${set}Normal`]).b, tone = tri(tex[`${set}Rough`]);
  const fine = noise3(p.mul(70.0)), broad = noise3(p.mul(9.0));
  if (cloth) {
    const rib = sin(p.y.mul(420.0)).mul(0.5).add(0.5).mul(smoothstep(0.35, 0.6, broad));
    mat.colorNode = c3(base).mul(float(0.7).add(broad.mul(0.45)).add(rib.mul(0.18)).add(fine.mul(0.12)));
    mat.roughnessNode = clamp(float(rough).add(fine.sub(0.5).mul(0.2)), 0.3, 1.0);
    mat.metalnessNode = float(metalness);
    mat.normalNode = reliefNormal(rib.mul(0.0008).add(fine.mul(0.0006)));
    return mat;
  }
  const chip = smoothstep(1.0 - 0.32 * chips, 1.0 - 0.32 * chips + 0.05, broad.mul(0.55).add(noise3(p.mul(38.0)).mul(0.45)).add(tone.b.mul(0.12)));
  const soot = clamp(smoothstep(0.35, 0.85, broad).mul(0.55).add(smoothstep(0.9, 0.1, p.y).mul(0.5)).add(smoothstep(0.55, 0.3, panel).mul(0.6)), 0.0, 1.0).mul(dirt);
  const paint = c3(base).mul(float(0.72).add(tone.g.mul(0.36))).mul(mix(vec3(1.0), vec3(0.42, 0.36, 0.29), soot));
  mat.colorNode = mix(paint, c3(metal), chip);
  mat.roughnessNode = clamp(float(rough).add(tone.r.sub(0.5).mul(0.35)).add(soot.mul(0.4)).sub(chip.mul(0.1)).add(fine.sub(0.5).mul(0.12)), 0.12, 1.0);
  mat.metalnessNode = mix(float(metalness), float(0.9), chip);
  mat.normalNode = reliefNormal(panel.mul(relief).sub(chip.mul(0.0006)).add(fine.mul(0.0003)));
  return mat;
}
