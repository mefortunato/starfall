// Sky dome: the clear-sky gradient of atmosphere.js, a sun disc, a photographed cloud layer relit by our sun (its size per
// preset), mountain silhouettes on the horizon and K-7's ringed gas giant. Values come from look-data.js. skyWithClouds() is
// the same sky for anything that mirrors it (the ponds).

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, positionLocal, positionWorld, normalWorld, normalize, dot, max, pow, mix, smoothstep, cameraPosition, cameraProjectionMatrix, modelViewMatrix,
  clamp, floor, fract, vec2, vec3, vec4, float, abs, atan, asin, texture, length, step,
} from 'three/tsl';
import { LOOK } from './look-data.js';
import { HORIZON, SUN_DIR, hazeColor, skyRadiance } from './atmosphere.js';
import { getQuality, onQualityChange } from './quality.js';

export { HORIZON, SUN_DIR };

const c3 = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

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

const tslFbm = (p, octaves = 5) => {
  let acc = float(0.0), amp = 0.5, cur = p;
  for (let i = 0; i < octaves; i++) {
    acc = acc.add(tslVnoise(cur).mul(amp));
    cur = vec2(cur.x.mul(0.8).sub(cur.y.mul(0.6)), cur.x.mul(0.6).add(cur.y.mul(0.8))).mul(2.03).add(11.7); // rotated octaves: no grid
    amp *= 0.5;
  }
  return acc;
};

// ---------------------------------------------------------------- clouds

const C = LOOK.sky.clouds;
const uDrift = uniform(0);
const clear = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
clear.needsUpdate = true;
const cloudMap = texture(clear);
const loaded = new Map();

/** Points the shared cloud layer at the preset's file (one download per size; the sky is clear until it arrives). */
function useClouds(preset) {
  if (typeof document === 'undefined') return;
  const url = preset.cloudTexture === 'full' ? C.mapFull : C.map;
  if (!loaded.has(url)) {
    loaded.set(url, null);
    new THREE.TextureLoader().load(url, (t) => {
      t.wrapS = THREE.RepeatWrapping;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.colorSpace = THREE.NoColorSpace;
      loaded.set(url, t);
      useClouds(getQuality());
    });
  }
  const t = loaded.get(url);
  if (t && cloudMap.value !== t) cloudMap.value = t;
}

/** Cloud light and cover in direction `d` (unit): { light, cover }, both 0..1. */
const cloudsAt = (d) => {
  const h = clamp(d.y, 0.0, 1.0);
  const turn = atan(d.z, d.x).sub(Math.atan2(SUN_DIR.z, SUN_DIR.x)).add(uDrift).div(Math.PI * 2);
  const tex = cloudMap.sample(vec2(turn.add(C.sunU), pow(asin(h).div(Math.PI / 2), C.pow))).level(0);
  return { light: tex.r, cover: smoothstep(C.cut[0], C.cut[1], tex.g).mul(smoothstep(0.004, 0.05, h)) };
};

/** The clear sky with the cloud layer over it (no sun disc). `d` is a unit direction above the horizon. */
export const skyWithClouds = (d) => {
  const s = max(dot(d, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)), 0.0).toVar(), h = d.y;
  const { light, cover } = cloudsAt(d);
  const c = cover.toVar();
  const lining = pow(s, 14.0).mul(c.mul(float(1.0).sub(c)).mul(4.0)).mul(C.lining);
  const lit = mix(c3(C.lit), c3(C.litSun), pow(s, 2.0)).mul(C.gain);
  const body = mix(c3(C.shade), lit, pow(light, C.depth)).add(c3(LOOK.sky.sunColor).mul(lining));
  const hazed = mix(hazeColor(s, h), body, smoothstep(C.haze[0], C.haze[1], h));
  return { color: mix(skyRadiance(d), hazed, c), cover: c, s };
};

export function createSky(scene) {
  const root = new THREE.Group();
  const S = LOOK.sky;
  const sun = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
  useClouds(getQuality());

  const skyColorNode = Fn(() => {
    const d = normalize(positionLocal).toVar();
    const h = d.y;
    const sky = skyWithClouds(d), s = sky.s;
    const col = sky.color.toVar();
    col.addAssign(c3(S.sunColor).mul(smoothstep(0.99955, 0.99975, s).mul(S.sunDisc).mul(float(1.0).sub(sky.cover.mul(0.92)))));

    // Mountain ranges beyond the map.
    const az = normalize(d.xz);
    S.ridges.forEach(([elev, freq, haze], i) => {
      const a = az.mul(freq).add(i * 13.7 + 3.0);
      const peak = float(1.0).sub(abs(tslFbm(a).sub(0.5).mul(3.2))).max(0.0);   // ridged noise: sharp crests
      const top = peak.mul(0.7).add(tslFbm(a.mul(4.0)).mul(0.3)).mul(elev);
      const m = smoothstep(top, top.sub(0.0016), h);
      const facet = tslVnoise(vec2(az.x.sub(az.y).mul(freq * 9.0), h.mul(130.0))).sub(0.5).mul(0.3);
      const face = c3(S.ridgeColor).mul(float(0.95).add(facet)).add(c3(S.sunColor).mul(max(facet, 0.0).mul(0.35)));
      const mistUp = smoothstep(elev * 1.1, 0.0, h).mul(1.0 - haze);
      col.assign(mix(col, mix(face, hazeColor(s, h), clamp(mistUp.add(haze), 0.0, 1.0)), m));
    });
    return vec4(col, 1.0);
  })();

  const domeMat = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  domeMat.colorNode = skyColorNode;
  domeMat.vertexNode = Fn(() => {   // at the far plane, behind everything whatever the draw distance
    const p = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1.0))).toVar();
    return vec4(p.xy, p.w.mul(0.999999), p.w);
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), domeMat);
  dome.renderOrder = 5;   // last of the opaque things: only the pixels left open are shaded, none at all looking down
  root.add(dome);

  // Gas giant: banded storms, a soft terminator from the real sun direction and a night side that vanishes into the blue, as a
  // moon does by day. The ring passes in front of and behind it; each throws its shadow on the other.
  const P = S.planet, planet = new THREE.Group();
  planet.position.set(...P.position);
  planet.rotation.set(0.42, 0.0, 0.35);
  planet.updateMatrix();
  const axis = new THREE.Vector3(0, 1, 0).applyEuler(planet.rotation), ringN = vec3(axis.x, axis.y, axis.z);
  const middle = positionWorld.sub(vec3(...P.position)).sub(cameraPosition);   // the sky root follows the camera
  const ringLanes = (r) => {                                       // r: distance from the axis in planet radii
    const k = r.sub(P.ringRange[0]).div(P.ringRange[1] - P.ringRange[0]);
    const lanes = tslVnoise(vec2(k.mul(7.0), 2.5)).mul(0.62).add(tslVnoise(vec2(k.mul(22.0), 7.5)).mul(0.26)).add(tslVnoise(vec2(k.mul(60.0), 3.5)).mul(0.12)).add(0.12);
    const gap = float(1.0).sub(smoothstep(0.02, 0.0, abs(k.sub(0.62))).mul(0.85));
    return smoothstep(0.18, 0.75, lanes).mul(gap).mul(smoothstep(0.0, 0.06, k)).mul(smoothstep(1.0, 0.9, k));
  };
  const planetMat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const lat = positionLocal.y.div(P.radius), lon = atan(positionLocal.z, positionLocal.x);
  const curl = tslFbm(vec2(lon.mul(3.0), lat.mul(16.0)), 4).sub(0.5).mul(0.075).add(tslVnoise(vec2(lon.mul(1.3), lat.mul(5.0))).sub(0.5).mul(0.06));
  const y = lat.add(curl);
  const band = tslVnoise(vec2(y.mul(8.0), 0.5)).mul(0.55).add(tslVnoise(vec2(y.mul(21.0), 4.5)).mul(0.3)).add(tslVnoise(vec2(y.mul(55.0), 9.5)).mul(0.15));
  const nl = dot(normalWorld, sun);
  const facing = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))));
  const day = smoothstep(-0.1, 0.55, nl);
  const up = dot(normalWorld, ringN), toRing = up.negate().div(dot(sun, ringN));
  const onRing = length(normalWorld.add(sun.mul(toRing)).sub(ringN.mul(dot(normalWorld.add(sun.mul(toRing)), ringN))));
  const ringShade = ringLanes(onRing).mul(step(0.0, toRing)).mul(0.6);
  planetMat.colorNode = mix(mix(c3(P.bands[0]), c3(P.bands[1]), smoothstep(0.25, 0.55, band)), c3(P.bands[2]), smoothstep(0.5, 0.78, band))
    .mul(mix(0.72, 1.0, smoothstep(0.0, 0.5, facing))).mul(float(1.0).sub(ringShade)).mul(day.mul(1.08).add(0.1));
  const behind = (n) => n.mul(float(1.0).sub(cloudsAt(normalize(positionWorld.sub(cameraPosition))).cover));   // clouds pass in front
  planetMat.opacityNode = behind(day.mul(P.opacity).mul(smoothstep(0.0, 0.1, facing)));
  planet.add(new THREE.Mesh(new THREE.SphereGeometry(P.radius, 96, 64), planetMat));
  const ringMat = new MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const m = middle.div(P.radius), ray = normalize(positionWorld.sub(cameraPosition));
  // Hidden where the line of sight meets the planet before the ring; dark where the planet stands between the ring and the sun.
  const b1 = dot(m, ray), hidden = step(length(m.sub(ray.mul(b1))), 1.0).mul(step(0.0, b1));
  const s1 = dot(m, sun), off = length(m.sub(sun.mul(s1))), dark = smoothstep(1.12, 0.8, off).mul(smoothstep(0.1, -0.3, s1));
  ringMat.colorNode = c3(P.ring).mul(tslVnoise(vec2(length(m).mul(14.0), 1.5)).mul(0.25).add(0.85));
  ringMat.opacityNode = behind(ringLanes(length(m)).mul(float(1.0).sub(hidden)).mul(float(1.0).sub(dark.mul(P.ringShadow))).mul(P.opacity * 0.62));
  const ring = new THREE.Mesh(new THREE.RingGeometry(P.radius * P.ringRange[0], P.radius * P.ringRange[1], 160), ringMat);
  ring.rotation.x = Math.PI / 2;
  planet.add(ring);
  for (const o of planet.children) o.renderOrder = -1;
  root.add(planet);

  const unsub = onQualityChange(useClouds);
  scene.add(root);
  return {
    dispose() { unsub(); },
    // The sky stays centred on the camera so it always looks infinitely far away.
    update(camera, t = 0) { root.position.copy(camera.position); uDrift.value = Math.sin(t / C.period * Math.PI * 2) * C.drift; },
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
