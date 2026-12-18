// Shader materials for the combat VFX pools (V.5, client/src/vfx.js). Every pool is one InstancedMesh and one draw
// call; motion is evaluated on the GPU from per-instance spawn data and a shared time uniform, so nothing is touched
// per frame on the CPU. All fractional powers and divisions are guarded: one NaN fragment would black out the bloom
// target. Additive materials never write depth and output alpha-weighted colour (the ground is never brightened by more
// than the effect's own small footprint); smoke and decals use normal blending and only darken.

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, reference, attribute, positionLocal, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
  varying, floor, fract, dot, cross, mix, smoothstep, step, clamp, abs, pow, exp, sin, cos, atan,
  length, normalize, min, max, vec2, vec3, vec4, float, select,
} from 'three/tsl';

const COMMON = /* glsl */`
  float sat(float x) { return clamp(x, 0.0, 1.0); }
  float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash11(i.x + i.y * 57.0), b = hash11(i.x + 1.0 + i.y * 57.0);
    float c = hash11(i.x + (i.y + 1.0) * 57.0), d = hash11(i.x + 1.0 + (i.y + 1.0) * 57.0);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
`;

const VS_COMMON = 'float sat(float x) { return clamp(x, 0.0, 1.0); }';

const DEAD = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

/** Billboard particles: aA = pos + birth, aB = velocity + life, aC = colour + alpha, aD = size0, size1, gravity, drag, aE = stretch, shape, seed. */
const POINT_VS = /* glsl */`
  attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD; attribute vec4 aE;
  uniform float uTime;
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vShape; varying float vSeed;
  ${VS_COMMON}
  void main() {
    float age = uTime - aA.w;
    float life = max(aB.w, 0.001);
    float k = age / life;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    float t = max(age, 0.0);
    float drag = max(aD.w, 0.001);
    float travel = (1.0 - exp(-drag * t)) / drag;
    vec3 disp = aB.xyz * travel + vec3(0.0, -0.5 * aD.z * t * t, 0.0);
    vec3 centre = aA.xyz + disp;
    float size = mix(aD.x, aD.y, sat(k));
    vec4 mv = viewMatrix * vec4(centre, 1.0);
    vec2 off = position.xy * size;
    if (aE.x > 0.001) {
      vec3 vel = aB.xyz * exp(-drag * t) + vec3(0.0, -aD.z * t, 0.0);
      vec2 vv = (viewMatrix * vec4(vel, 0.0)).xy;
      float sp = length(vv);
      vec2 dir = vv / max(sp, 0.0001);
      vec2 perp = vec2(-dir.y, dir.x);
      float len = size * (1.0 + aE.x * min(sp, 30.0) * 0.12) * step(0.05, sp) + size * (1.0 - step(0.05, sp));
      off = perp * position.x * size + dir * position.y * len;
    }
    mv.xy += off;
    gl_Position = projectionMatrix * mv;
    vC = aC; vUv = position.xy * 2.0; vK = k; vShape = aE.y; vSeed = aE.z;
  }
`;

const POINT_FS = /* glsl */`
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vShape; varying float vSeed;
  ${COMMON}
  void main() {
    vec2 uv = vUv;
    float r2 = dot(uv, uv);
    float inside = 1.0 - sat(r2);
    float a; vec3 col = vC.rgb;
    float k = sat(vK);
    if (vShape < 0.5) {                       // soft glow
      a = inside * inside;
      col += vec3(1.0) * pow(max(inside, 0.0001), 4.0) * 0.55 * (1.0 - k);
    } else if (vShape < 1.5) {                // hard spark: tight hot core
      a = pow(max(inside, 0.0001), 3.0);
      col += vec3(1.0) * pow(max(inside, 0.0001), 6.0) * 0.8;
    } else if (vShape < 2.5) {                // smoke puff: noisy, soft edged
      float n = vnoise(uv * 2.6 + vSeed * 17.0) * 0.6 + vnoise(uv * 5.3 - vSeed * 9.0) * 0.4;
      a = smoothstep(0.0, 0.55, inside) * (0.55 + 0.6 * n);
      a *= smoothstep(0.0, 0.12, k);
    } else if (vShape < 3.5) {                // star flare: a cross over a round core
      float ang = vSeed * 6.2831;
      float c = cos(ang), s = sin(ang);
      vec2 q = vec2(c * uv.x + s * uv.y, -s * uv.x + c * uv.y);
      float cross1 = exp(-abs(q.x) * 16.0) * exp(-abs(q.y) * 2.4);
      float cross2 = exp(-abs(q.y) * 16.0) * exp(-abs(q.x) * 2.4);
      a = sat(cross1 + cross2 + pow(max(inside, 0.0001), 2.0) * 1.2);
      col += vec3(1.0) * pow(max(inside, 0.0001), 3.0) * 0.8;
    } else {                                  // fire body: glow with a lumpy edge
      float n = vnoise(uv * 3.1 + vSeed * 31.0);
      a = pow(max(inside, 0.0001), 1.3) * (0.7 + 0.5 * n);
      col = mix(col, vec3(1.0, 0.92, 0.7), (1.0 - k) * (1.0 - k) * 0.6);
    }
    float fade = pow(max(1.0 - k, 0.0001), vShape > 1.5 && vShape < 2.5 ? 1.0 : 1.6) * smoothstep(0.0, 0.04, k + 0.04);
    float alpha = sat(a * vC.a * fade);
    gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Tracer / beam streaks: aA = a + birth, aB = b + life, aC = colour + alpha, aD = width, speed (0 = static beam), tail length, grow. */
const STREAK_VS = /* glsl */`
  attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD;
  uniform float uTime;
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vMoving;
  ${VS_COMMON}
  void main() {
    float age = uTime - aA.w;
    float life = max(aB.w, 0.001);
    float k = age / life;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    vec3 A = aA.xyz;
    vec3 d = aB.xyz - A;
    float len = max(length(d), 0.001);
    vec3 dir = d / len;
    float moving = step(0.5, aD.y);
    float head = mix(len, min(len, aD.y * max(age, 0.0)), moving);
    float tail = mix(0.0, clamp(aD.y * max(age, 0.0) - aD.z, 0.0, len), moving);
    float s = mix(tail, head, position.y + 0.5);
    vec3 p = A + dir * s;
    vec3 toCam = cameraPosition - p;
    vec3 side = cross(dir, toCam);
    float sl = length(side);
    side = sl > 0.0001 ? side / sl : vec3(0.0, 1.0, 0.0);
    float w = aD.x * (1.0 + aD.w * k) * (1.0 - 0.5 * k * (1.0 - moving)) * mix(1.0, 0.35 + 0.65 * (position.y + 0.5), moving);
    p += side * position.x * 2.0 * w;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    vC = aC; vUv = vec2(position.x * 2.0, position.y + 0.5); vK = k; vMoving = moving;
  }
`;

const STREAK_FS = /* glsl */`
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vMoving;
  uniform float uTime;
  ${COMMON}
  void main() {
    float across = abs(vUv.x);
    float core = exp(-across * across * 7.0);
    float halo = exp(-across * across * 1.4) * 0.35;
    float along = sat(vUv.y);
    float body = mix(smoothstep(0.0, 0.07, along) * smoothstep(1.0, 0.93, along) * (0.85 + 0.15 * sin(uTime * 60.0 + along * 9.0)),
                     pow(max(along, 0.0001), 1.7), vMoving);
    float k = sat(vK);
    float fade = mix(pow(max(1.0 - k, 0.0001), 1.4), 1.0, vMoving);
    vec3 col = vC.rgb * (0.6 + halo) + vec3(1.0) * core * (0.35 + 0.65 * along * vMoving + 0.3 * (1.0 - vMoving));
    float a = sat((core + halo) * body * fade * vC.a);
    gl_FragColor = vec4(max(col, vec3(0.0)), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Oriented quads (rings, telegraph discs, decals): aA = centre + birth, aB = normal + life, aC = colour + alpha, aD = r0, r1, shape, aux. */
const ORIENT_VS = /* glsl */`
  attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD;
  uniform float uTime;
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vShape; varying float vAux; varying float vSeed;
  ${VS_COMMON}
  void main() {
    float age = uTime - aA.w;
    float life = max(aB.w, 0.001);
    float k = age / life;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    vec3 n = aB.xyz;
    n = length(n) > 0.001 ? normalize(n) : vec3(0.0, 1.0, 0.0);
    vec3 helper = abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 tx = normalize(cross(helper, n));
    vec3 bx = cross(n, tx);
    float ease = 1.0 - (1.0 - sat(k)) * (1.0 - sat(k));
    float radius = mix(aD.x, aD.y, aD.z > 1.5 ? 1.0 : ease);
    vec3 p = aA.xyz + n * 0.05 + (tx * position.x + bx * position.y) * 2.0 * radius;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    vC = aC; vUv = position.xy * 2.0; vK = k; vShape = aD.z; vAux = aD.w; vSeed = fract(aA.x * 0.37 + aA.z * 0.61);
  }
`;

const ORIENT_FS = /* glsl */`
  varying vec4 vC; varying vec2 vUv; varying float vK; varying float vShape; varying float vAux; varying float vSeed;
  ${COMMON}
  void main() {
    float r = length(vUv);
    float k = sat(vK);
    float a = 0.0; vec3 col = vC.rgb;
    if (vShape < 0.5) {                       // ring: a soft band at the rim, width = aux
      float w = max(vAux, 0.02);
      a = smoothstep(1.0 - w - 0.06, 1.0 - w * 0.5, r) * (1.0 - smoothstep(1.0 - 0.04, 1.0, r));
      col += vec3(1.0) * a * 0.25 * (1.0 - k);
      a *= pow(max(1.0 - k, 0.0001), 1.3);
    } else if (vShape < 1.5) {                // telegraph disc: faint floor, bright rim, a fill that grows to the rim
      float rim = smoothstep(0.9, 0.97, r) * (1.0 - smoothstep(0.985, 1.0, r));
      float fill = (1.0 - smoothstep(k - 0.02, k + 0.02, r)) * 0.55;
      float floor_ = (1.0 - smoothstep(0.96, 1.0, r)) * 0.12;
      float pulse = 0.8 + 0.2 * sin(k * 60.0);
      a = (rim * pulse + fill * (1.0 - r * 0.4) + floor_) * smoothstep(0.0, 0.06, k + 0.06);
      col = mix(col, vec3(1.0, 0.85, 0.6), fill * 0.4);
    } else {                                  // scorch decal: dark irregular blot, normal blended
      float ang = atan(vUv.y, vUv.x);
      float edge = 0.62 + 0.22 * vnoise(vec2(ang * 1.7 + vSeed * 40.0, vSeed * 13.0)) + 0.12 * vnoise(vec2(ang * 5.0, vSeed * 7.0));
      a = (1.0 - smoothstep(edge * 0.5, edge, r)) * (1.0 - smoothstep(0.6, 1.0, k));
      col = vC.rgb * (0.6 + 0.4 * vnoise(vUv * 4.0 + vSeed * 9.0));
    }
    gl_FragColor = vec4(max(col, vec3(0.0)), sat(a * vC.a));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const sat = (x) => clamp(x, 0.0, 1.0);
const hash11 = Fn(([p]) => {
  const p2 = fract(p.mul(0.1031)).toVar();
  p2.mulAssign(p2.add(33.33));
  p2.mulAssign(p2.add(p2));
  return fract(p2);
});
const vnoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = hash11(i.x.add(i.y.mul(57.0)));
  const b = hash11(i.x.add(1.0).add(i.y.mul(57.0)));
  const c = hash11(i.x.add(i.y.add(1.0).mul(57.0)));
  const d = hash11(i.x.add(1.0).add(i.y.add(1.0).mul(57.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

const deadClip = vec4(2.0, 2.0, 2.0, 1.0);

function makePointMaterial(uTimeNode, additive) {
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const aA = attribute('aA', 'vec4');
  const aB = attribute('aB', 'vec4');
  const aC = attribute('aC', 'vec4');
  const aD = attribute('aD', 'vec4');
  const aE = attribute('aE', 'vec4');

  const age = uTimeNode.sub(aA.w);
  const life = max(aB.w, 0.001);
  const k = age.div(life);
  const alive = age.greaterThanEqual(0.0).and(k.lessThan(1.0));

  mat.vertexNode = Fn(() => {
    const t = max(age, 0.0);
    const drag = max(aD.w, 0.001);
    const travel = float(1.0).sub(exp(drag.negate().mul(t))).div(drag);
    const disp = aB.xyz.mul(travel).add(vec3(0.0, float(-0.5).mul(aD.z).mul(t).mul(t), 0.0));
    const centre = aA.xyz.add(disp);
    const size = mix(aD.x, aD.y, sat(k));
    const mv = cameraViewMatrix.mul(vec4(centre, 1.0)).toVar();
    const vel = aB.xyz.mul(exp(drag.negate().mul(t))).add(vec3(0.0, aD.z.negate().mul(t), 0.0));
    const vv = cameraViewMatrix.mul(vec4(vel, 0.0)).xy;
    const sp = length(vv);
    const dir = vv.div(max(sp, 0.0001));
    const perp = vec2(dir.y.negate(), dir.x);
    const len = size.mul(float(1.0).add(aE.x.mul(min(sp, 30.0)).mul(0.12))).mul(step(0.05, sp))
      .add(size.mul(float(1.0).sub(step(0.05, sp))));
    const offStretch = perp.mul(positionLocal.x).mul(size).add(dir.mul(positionLocal.y).mul(len));
    const off = select(aE.x.greaterThan(0.001), offStretch, positionLocal.xy.mul(size));
    mv.xy.addAssign(off);
    return select(alive, cameraProjectionMatrix.mul(mv), deadClip);
  })();

  const vC = varying(aC);
  const vUv = varying(positionLocal.xy.mul(2.0));
  const vK = varying(k);
  const vShape = varying(aE.y);
  const vSeed = varying(aE.z);

  const evalPoint = () => {
    const r2 = dot(vUv, vUv);
    const inside = float(1.0).sub(sat(r2));
    const insideSafe = max(inside, 0.0001);
    const kv = sat(vK);

    // 0: soft glow
    const a0 = inside.mul(inside);
    const c0 = vC.rgb.add(vec3(1.0).mul(pow(insideSafe, 4.0).mul(0.55).mul(float(1.0).sub(kv))));
    // 1: hard spark
    const a1 = pow(insideSafe, 3.0);
    const c1 = vC.rgb.add(vec3(1.0).mul(pow(insideSafe, 6.0).mul(0.8)));
    // 2: smoke puff
    const n2 = vnoise(vUv.mul(2.6).add(vSeed.mul(17.0))).mul(0.6)
      .add(vnoise(vUv.mul(5.3).sub(vSeed.mul(9.0))).mul(0.4));
    const a2 = smoothstep(0.0, 0.55, inside).mul(float(0.55).add(n2.mul(0.6))).mul(smoothstep(0.0, 0.12, kv));
    // 3: star flare
    const ang = vSeed.mul(6.2831);
    const ca = cos(ang), sa = sin(ang);
    const q = vec2(ca.mul(vUv.x).add(sa.mul(vUv.y)), sa.negate().mul(vUv.x).add(ca.mul(vUv.y)));
    const cross1 = exp(abs(q.x).negate().mul(16.0)).mul(exp(abs(q.y).negate().mul(2.4)));
    const cross2 = exp(abs(q.y).negate().mul(16.0)).mul(exp(abs(q.x).negate().mul(2.4)));
    const a3 = sat(cross1.add(cross2).add(pow(insideSafe, 2.0).mul(1.2)));
    const c3 = vC.rgb.add(vec3(1.0).mul(pow(insideSafe, 3.0).mul(0.8)));
    // 4: fire body
    const n4 = vnoise(vUv.mul(3.1).add(vSeed.mul(31.0)));
    const a4 = pow(insideSafe, 1.3).mul(float(0.7).add(n4.mul(0.5)));
    const c4 = mix(vC.rgb, vec3(1.0, 0.92, 0.7), float(1.0).sub(kv).mul(float(1.0).sub(kv)).mul(0.6));

    const a = select(vShape.lessThan(0.5), a0,
      select(vShape.lessThan(1.5), a1,
        select(vShape.lessThan(2.5), a2,
          select(vShape.lessThan(3.5), a3, a4))));
    const col = select(vShape.lessThan(0.5), c0,
      select(vShape.lessThan(1.5), c1,
        select(vShape.lessThan(2.5), vC.rgb,
          select(vShape.lessThan(3.5), c3, c4))));

    const isSmoke = vShape.greaterThan(1.5).and(vShape.lessThan(2.5));
    const fade = pow(max(float(1.0).sub(kv), 0.0001), select(isSmoke, 1.0, 1.6))
      .mul(smoothstep(0.0, 0.04, kv.add(0.04)));
    return { col: max(col, vec3(0.0)), alpha: sat(a.mul(vC.a).mul(fade)) };
  };

  mat.colorNode = Fn(() => evalPoint().col)();
  mat.opacityNode = Fn(() => evalPoint().alpha)();
  return mat;
}

function makeStreakMaterial(uTimeNode) {
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const aA = attribute('aA', 'vec4');
  const aB = attribute('aB', 'vec4');
  const aC = attribute('aC', 'vec4');
  const aD = attribute('aD', 'vec4');

  const age = uTimeNode.sub(aA.w);
  const life = max(aB.w, 0.001);
  const k = age.div(life);
  const alive = age.greaterThanEqual(0.0).and(k.lessThan(1.0));
  const moving = step(0.5, aD.y);

  mat.vertexNode = Fn(() => {
    const A = aA.xyz;
    const d = aB.xyz.sub(A);
    const len = max(length(d), 0.001);
    const dir = d.div(len);
    const t = max(age, 0.0);
    const head = mix(len, min(len, aD.y.mul(t)), moving);
    const tail = mix(0.0, clamp(aD.y.mul(t).sub(aD.z), 0.0, len), moving);
    const s = mix(tail, head, positionLocal.y.add(0.5));
    const p = A.add(dir.mul(s));
    const toCam = cameraPosition.sub(p);
    const sideRaw = cross(dir, toCam);
    const sl = length(sideRaw);
    const side = select(sl.greaterThan(0.0001), sideRaw.div(max(sl, 0.0001)), vec3(0.0, 1.0, 0.0));
    const w = aD.x.mul(float(1.0).add(aD.w.mul(k)))
      .mul(float(1.0).sub(float(0.5).mul(k).mul(float(1.0).sub(moving))))
      .mul(mix(1.0, float(0.35).add(positionLocal.y.add(0.5).mul(0.65)), moving));
    const wp = p.add(side.mul(positionLocal.x).mul(2.0).mul(w));
    return select(alive, cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(wp, 1.0))), deadClip);
  })();

  const vC = varying(aC);
  const vUv = varying(vec2(positionLocal.x.mul(2.0), positionLocal.y.add(0.5)));
  const vK = varying(k);
  const vMoving = varying(moving);

  const evalStreak = () => {
    const across = abs(vUv.x);
    const core = exp(across.mul(across).negate().mul(7.0));
    const halo = exp(across.mul(across).negate().mul(1.4)).mul(0.35);
    const along = sat(vUv.y);
    const beamBody = smoothstep(0.0, 0.07, along).mul(smoothstep(1.0, 0.93, along))
      .mul(float(0.85).add(sin(uTimeNode.mul(60.0).add(along.mul(9.0))).mul(0.15)));
    const body = mix(beamBody, pow(max(along, 0.0001), 1.7), vMoving);
    const kv = sat(vK);
    const fade = mix(pow(max(float(1.0).sub(kv), 0.0001), 1.4), 1.0, vMoving);
    const col = vC.rgb.mul(float(0.6).add(halo))
      .add(vec3(1.0).mul(core).mul(float(0.35).add(along.mul(vMoving).mul(0.65)).add(float(1.0).sub(vMoving).mul(0.3))));
    const a = sat(core.add(halo).mul(body).mul(fade).mul(vC.a));
    return { col: max(col, vec3(0.0)), a };
  };

  mat.colorNode = Fn(() => evalStreak().col)();
  mat.opacityNode = Fn(() => evalStreak().a)();
  return mat;
}

function makeOrientMaterial(uTimeNode, additive, extra = {}) {
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
    fog: false,
    ...extra,
  });
  const aA = attribute('aA', 'vec4');
  const aB = attribute('aB', 'vec4');
  const aC = attribute('aC', 'vec4');
  const aD = attribute('aD', 'vec4');

  const age = uTimeNode.sub(aA.w);
  const life = max(aB.w, 0.001);
  const k = age.div(life);
  const alive = age.greaterThanEqual(0.0).and(k.lessThan(1.0));

  mat.vertexNode = Fn(() => {
    const nl = length(aB.xyz);
    const n = select(nl.greaterThan(0.001), aB.xyz.div(max(nl, 0.0001)), vec3(0.0, 1.0, 0.0));
    const helper = select(abs(n.y).lessThan(0.99), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0));
    const tx = normalize(cross(helper, n));
    const bx = cross(n, tx);
    const ease = float(1.0).sub(float(1.0).sub(sat(k)).mul(float(1.0).sub(sat(k))));
    const radius = mix(aD.x, aD.y, select(aD.z.greaterThan(1.5), 1.0, ease));
    const p = aA.xyz.add(n.mul(0.05)).add(tx.mul(positionLocal.x).add(bx.mul(positionLocal.y)).mul(2.0).mul(radius));
    return select(alive, cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(p, 1.0))), deadClip);
  })();

  const vC = varying(aC);
  const vUv = varying(positionLocal.xy.mul(2.0));
  const vK = varying(k);
  const vShape = varying(aD.z);
  const vAux = varying(aD.w);
  const vSeed = varying(fract(aA.x.mul(0.37).add(aA.z.mul(0.61))));

  const evalOrient = () => {
    const r = length(vUv);
    const kv = sat(vK);
    // 0: ring
    const w = max(vAux, 0.02);
    const a0Base = smoothstep(float(1.0).sub(w).sub(0.06), float(1.0).sub(w.mul(0.5)), r)
      .mul(float(1.0).sub(smoothstep(1.0 - 0.04, 1.0, r)));
    const c0 = vC.rgb.add(vec3(1.0).mul(a0Base).mul(0.25).mul(float(1.0).sub(kv)));
    const a0 = a0Base.mul(pow(max(float(1.0).sub(kv), 0.0001), 1.3));
    // 1: telegraph disc
    const rim = smoothstep(0.9, 0.97, r).mul(float(1.0).sub(smoothstep(0.985, 1.0, r)));
    const fill = float(1.0).sub(smoothstep(kv.sub(0.02), kv.add(0.02), r)).mul(0.55);
    const floor_ = float(1.0).sub(smoothstep(0.96, 1.0, r)).mul(0.12);
    const pulse = float(0.8).add(sin(kv.mul(60.0)).mul(0.2));
    const a1 = rim.mul(pulse).add(fill.mul(float(1.0).sub(r.mul(0.4)))).add(floor_).mul(smoothstep(0.0, 0.06, kv.add(0.06)));
    const c1 = mix(vC.rgb, vec3(1.0, 0.85, 0.6), fill.mul(0.4));
    // 2: scorch decal
    const ang = atan(vUv.y, vUv.x);
    const edge = float(0.62)
      .add(vnoise(vec2(ang.mul(1.7).add(vSeed.mul(40.0)), vSeed.mul(13.0))).mul(0.22))
      .add(vnoise(vec2(ang.mul(5.0), vSeed.mul(7.0))).mul(0.12));
    const a2 = float(1.0).sub(smoothstep(edge.mul(0.5), edge, r)).mul(float(1.0).sub(smoothstep(0.6, 1.0, kv)));
    const c2 = vC.rgb.mul(float(0.6).add(vnoise(vUv.mul(4.0).add(vSeed.mul(9.0))).mul(0.4)));

    const a = select(vShape.lessThan(0.5), a0, select(vShape.lessThan(1.5), a1, a2));
    const col = select(vShape.lessThan(0.5), c0, select(vShape.lessThan(1.5), c1, c2));
    return { col: max(col, vec3(0.0)), alpha: sat(a.mul(vC.a)) };
  };

  mat.colorNode = Fn(() => evalOrient().col)();
  mat.opacityNode = Fn(() => evalOrient().alpha)();
  return mat;
}

/** Build the three material families. `uTime` is shared so one assignment advances every pool. */
export function makeVfxMaterials(uTime) {
  const uTimeNode = reference('value', 'float', uTime);
  return {
    glow: makePointMaterial(uTimeNode, true),
    smoke: makePointMaterial(uTimeNode, false),
    streak: makeStreakMaterial(uTimeNode),
    ring: makeOrientMaterial(uTimeNode, true, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    decal: makeOrientMaterial(uTimeNode, false, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
}

export const SHADER_SOURCES = { POINT_VS, POINT_FS, STREAK_VS, STREAK_FS, ORIENT_VS, ORIENT_FS };

/** A small procedural star-flare texture for the first-person muzzle sprite (no canvas, safe anywhere). */
export function makeFlareTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
      const r2 = u * u + v * v;
      const core = Math.max(0, 1 - r2) ** 2.2;
      const cross = Math.exp(-Math.abs(u) * 15) * Math.exp(-Math.abs(v) * 2.4) + Math.exp(-Math.abs(v) * 15) * Math.exp(-Math.abs(u) * 2.4);
      const a = Math.min(1, core + cross * Math.max(0, 1 - r2));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
