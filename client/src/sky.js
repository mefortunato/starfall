// Sky dome: the clear-sky gradient of atmosphere.js, a sun disc, a lit procedural cloud deck with thin cirrus above it (octaves
// per preset), mountain silhouettes on the horizon and K-7's ringed gas giant. Values come from look-data.js.

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, positionLocal, positionWorld, normalWorld, normalize, dot, max, pow, mix, smoothstep, cameraPosition,
  clamp, floor, fract, vec2, vec3, vec4, float, int, select, If, abs,
} from 'three/tsl';
import { LOOK } from './look-data.js';
import { HORIZON, SUN_DIR, hazeColor, skyRadiance } from './atmosphere.js';
import { getQuality, onQualityChange } from './quality.js';

export { HORIZON, SUN_DIR };

const c3 = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };
const MAX_OCTAVES = 5;

const tslHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(123.34, 456.21))).toVar();
  p2.addAssign(dot(p2, p2.add(45.32)));
  return fract(p2.x.mul(p2.y));
});

const tslVnoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(
    mix(tslHash(i), tslHash(i.add(vec2(1, 0))), u.x),
    mix(tslHash(i.add(vec2(0, 1))), tslHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

const tslFbm = (p, uOctaves, most = MAX_OCTAVES) => {
  let acc = float(0.0);
  let amp = 0.5;
  let cur = p;
  for (let i = 0; i < most; i++) {
    acc = acc.add(select(uOctaves.greaterThan(i), tslVnoise(cur).mul(amp), amp * 0.5));
    cur = vec2(cur.x.mul(0.8).sub(cur.y.mul(0.6)), cur.x.mul(0.6).add(cur.y.mul(0.8))).mul(2.03).add(11.7); // rotated octaves: no grid
    amp *= 0.5;
  }
  return acc;
};

export function createSky(scene) {
  const root = new THREE.Group();
  const S = LOOK.sky;
  const uOctaves = uniform(Math.max(1, getQuality().cloudOctaves | 0), 'int');
  const uTime = uniform(0);
  const sun = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);

  const skyColorNode = Fn(() => {
    const d = normalize(positionLocal).toVar();
    const h = d.y;
    const s = max(dot(d, sun), 0.0);
    const col = skyRadiance(d).toVar();

    // Clouds: a sheared, domain-warped deck. Light is the density difference towards the sun (bright rims facing it, blue-grey
    // undersides), plus a silver lining where a thin edge crosses the sun.
    If(h.greaterThan(0.015), () => {
      const p = d.xz.div(h.add(S.cloudHeight)).mul(1.35).add(vec2(uTime.mul(S.cloudSpeed), 0.0)).toVar();
      const cu = d.xz.div(h.add(1.1)).mul(3.2);
      const cir = tslFbm(vec2(cu.x.mul(0.7).add(cu.y.mul(0.4)), cu.y.mul(2.1).sub(cu.x.mul(1.2))).add(tslVnoise(cu.mul(1.5)).mul(1.3)), uOctaves, 4);
      col.assign(mix(col, c3(S.cloudColor).mul(0.95), smoothstep(0.5, 0.86, cir).mul(S.cirrus).mul(smoothstep(0.08, 0.4, h))));
      const warp = vec2(tslVnoise(p.mul(1.7).add(3.1)), tslVnoise(p.mul(1.7).add(17.7))).sub(0.5).mul(0.5);
      const q = p.mul(1.5).add(warp).toVar();
      const n = tslFbm(q, uOctaves).toVar();
      const cov = float(1.0 - S.cloudCover);
      const c = smoothstep(cov, cov.add(S.cloudSoftness), n).toVar();
      const n2 = tslFbm(q.add(normalize(sun.xz).mul(0.2)), uOctaves);
      const lit = clamp(n.sub(n2).mul(2.6).add(0.62).sub(c.mul(0.24)), 0.0, 1.0);
      const lining = pow(s, 10.0).mul(c.mul(float(1.0).sub(c)).mul(4.0)).mul(1.5);
      const body = mix(c3(S.cloudShade), c3(S.cloudColor).mul(1.18), lit).add(c3(S.sunColor).mul(lining));
      const hazed = mix(hazeColor(s, h), body, smoothstep(0.02, 0.3, h));
      col.assign(mix(col, hazed, c.mul(0.95).mul(smoothstep(0.015, 0.16, h))));
      col.addAssign(c3(S.sunColor).mul(smoothstep(0.99955, 0.99975, s).mul(S.sunDisc).mul(float(1.0).sub(c.mul(0.92)))));
    });

    // Mountain ranges beyond the map.
    const az = normalize(d.xz);
    S.ridges.forEach(([elev, freq, haze], i) => {
      const a = az.mul(freq).add(i * 13.7 + 3.0);
      const peak = float(1.0).sub(abs(tslFbm(a, int(5)).sub(0.5).mul(3.2))).max(0.0);   // ridged noise: sharp crests
      const top = peak.mul(0.7).add(tslFbm(a.mul(4.0), int(5)).mul(0.3)).mul(elev);
      const m = smoothstep(top, top.sub(0.0016), h);
      const facet = tslVnoise(vec2(az.x.sub(az.y).mul(freq * 9.0), h.mul(130.0))).sub(0.5).mul(0.3);
      const face = c3(S.ridgeColor).mul(float(0.95).add(facet)).add(c3(S.sunColor).mul(max(facet, 0.0).mul(0.35)));
      const mistUp = smoothstep(elev * 0.9, 0.0, h).mul(1.0 - haze);
      col.assign(mix(col, mix(face, hazeColor(s, h), clamp(mistUp.add(haze), 0.0, 1.0)), m));
    });
    return vec4(col, 1.0);
  })();

  const domeMat = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  domeMat.colorNode = skyColorNode;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), domeMat);
  dome.renderOrder = -2;
  root.add(dome);

  // Gas giant: banded storms, a terminator from the real sun direction and a night side that vanishes into the blue.
  const P = S.planet;
  const planetMat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const lat = positionLocal.y.div(P.radius);
  const swirl = tslVnoise(vec2(positionLocal.x.mul(0.03), lat.mul(9.0))).sub(0.5).mul(0.09);
  const band = tslVnoise(vec2(lat.add(swirl).mul(11.0), 0.5)).mul(0.65).add(tslVnoise(vec2(lat.add(swirl).mul(31.0), 4.5)).mul(0.35));
  const nl = dot(normalWorld, sun);
  const facing = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))));
  const day = smoothstep(-0.12, 0.65, nl);
  planetMat.colorNode = mix(c3('#a48fc0'), c3(P.tint), smoothstep(0.2, 0.8, band)).mul(day.mul(1.05).add(0.12));
  planetMat.opacityNode = day.mul(P.opacity).mul(smoothstep(0.0, 0.18, facing));
  const planet = new THREE.Group();
  planet.add(new THREE.Mesh(new THREE.SphereGeometry(P.radius, 64, 40), planetMat));
  const ringMat = new MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const rr = positionLocal.xy.length().sub(P.radius * 1.35).div(P.radius * 0.95);   // 0 inner .. 1 outer edge
  const lanes = tslVnoise(vec2(rr.mul(16.0), 2.5)).mul(0.6).add(tslVnoise(vec2(rr.mul(47.0), 7.5)).mul(0.4));
  ringMat.colorNode = c3(P.ring);
  ringMat.opacityNode = lanes.mul(smoothstep(0.0, 0.08, rr)).mul(smoothstep(1.0, 0.86, rr)).mul(P.opacity * 0.36);
  const ring = new THREE.Mesh(new THREE.RingGeometry(P.radius * 1.35, P.radius * 2.3, 128), ringMat);
  ring.rotation.x = Math.PI / 2 - 0.25;
  planet.add(ring);
  planet.position.set(...P.position);
  planet.rotation.z = 0.35;
  planet.renderOrder = -1;
  for (const m of planet.children) m.renderOrder = -1;
  root.add(planet);

  const unsub = onQualityChange((q) => {
    const o = Math.max(1, q.cloudOctaves | 0);
    if (uOctaves.value !== o) uOctaves.value = o;
  });
  scene.add(root);
  return {
    dispose() { unsub(); },
    // The sky stays centred on the camera so it always looks infinitely far away.
    update(camera, t = 0) { root.position.copy(camera.position); uTime.value = t; },
  };
}

/**
 * Lightweight HDR sky scene for PMREMGenerator IBL baking (V.3): matches LOOK.sky + ground bounce
 * with an HDR sun lobe so PBR metals and armour catch crisp speculars without external HDRI files.
 */
export function createSkyEnvScene() {
  const S = LOOK.sky;
  const I = LOOK.lighting.ibl;
  const envScene = new THREE.Scene();
  const envMat = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  envMat.colorNode = Fn(() => {
    const d = normalize(positionLocal);
    const s = max(dot(d, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)), 0.0);
    return vec4(skyRadiance(d).add(c3(S.sunColor).mul(pow(s, I.sunPower).mul(I.sunGlow).add(pow(s, 12.0).mul(0.35)))), 1.0);
  })();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), envMat));
  return envScene;
}
