// Character readability (V.4): what makes a soldier, bot or Vey read at 40 m and in third person.
//   - faction armour: the race model's clothing is re-coloured toward the faction plate colour (Aurex pale with graphite
//     trim, Unbound dark scrap with rust) and gets emissive accent bands (gold / ember) on the chest, waist and shoulders;
//   - a fresnel rim light so the silhouette separates from grass and sky (preset field rimLight);
//   - a hit flash (client-side, from an hp drop) and a death dissolve (from the body's dying timer) with no pop;
//   - a soft contact blob under every actor on Low (preset field contactShadow, one InstancedMesh for all of them).
// All of it is presentation: the match decides everything. Numbers live in actor-look-data.js and quality.js.
//
// The pure helpers (factionOf, classifyMaterial, flashLevel, deathFade) have no three.js dependency in their logic so
// tests/actor-look.test.js can import this file under Node.

import * as THREE from 'three';
import { ACTOR_LOOK, FACTION_LOOK, FACTION_HUE } from './actor-look-data.js';
import { getQuality } from './quality.js';

// ------------------------------------------------------------------ pure helpers

/** 'aurex' | 'unbound' | null from a player colour (shared TEAM_SHADES are gold-ish for team 0, ember-ish for team 1). */
export function factionOf(color) {
  if (!color) return null;
  const c = new THREE.Color(color), hsl = {};
  c.getHSL(hsl);
  if (hsl.s < 0.3) return null;
  if (hsl.h <= FACTION_HUE.unboundMax || hsl.h > 0.97) return 'unbound';
  if (hsl.h <= FACTION_HUE.aurexMax) return 'aurex';
  return null;
}

/** What a model material is, from its (Mixamo/MakeHuman style) name: 'skin' | 'eye' | 'hair' | 'shoes' | 'armour'. */
export function classifyMaterial(name = '') {
  const n = name.toLowerCase();
  if (/eyebrow|eyelash|ponytail|hair|short0/.test(n)) return 'hair';
  if (/low-poly|eye/.test(n)) return 'eye';
  if (/shoes|boot/.test(n)) return 'shoes';
  if (/\.body$|body$|skin$/.test(n) && !/suit|armor|armour/.test(n)) return 'skin';
  return 'armour';
}

/** Hit flash intensity 0..1 `t` seconds after the hit (linear fade over ACTOR_LOOK.hitFlash). */
export function flashLevel(t, dur = ACTOR_LOOK.hitFlash) {
  if (!(t >= 0) || t >= dur) return 0;
  return 1 - t / dur;
}

/** Dissolve amount 0..1 `dying` seconds after death: waits deathDelay, then ramps over deathFade (smoothstep, no pop). */
export function deathFade(dying, delay = ACTOR_LOOK.deathDelay, dur = ACTOR_LOOK.deathFade) {
  if (!(dying > 0)) return 0;
  const k = Math.min(1, Math.max(0, (dying - delay) / dur));
  return k * k * (3 - 2 * k);
}

/** True when hp dropped by more than a rounding error (healing and respawns do not flash). */
export function tookDamage(prev, now) {
  return typeof prev === 'number' && typeof now === 'number' && now < prev - 0.5;
}

// ------------------------------------------------------------------ the shader patch

const VERT_DECL = 'varying vec3 vBind;\nuniform mat4 uToModel;\n';
const FRAG_DECL = `
varying vec3 vBind;
uniform float uKind;       // 0 skin/eyes/hair, 1 armour, 2 shoes
uniform float uRim, uRimPower, uFlash, uFade, uPlateMix, uTrimBelow, uAccentGlow, uEdgeWidth;
uniform vec3 uRimColor, uPlate, uTrim, uAccent, uAccent2;
uniform vec3 uBindMin;
uniform vec4 uBands;       // belt lo/hi, chest lo/hi (fractions of height)
uniform vec4 uShoulder;    // |x| lo/hi, y lo/hi (fractions of height)
float alH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float alN(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(alH(i), alH(i + vec3(1,0,0)), f.x), mix(alH(i + vec3(0,1,0)), alH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(alH(i + vec3(0,0,1)), alH(i + vec3(1,0,1)), f.x), mix(alH(i + vec3(0,1,1)), alH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

/** Patch a cloned MeshStandardMaterial. `u` holds this actor's uniforms (shared objects), `kind` the per-material kind. */
function patchMaterial(mat, u, kind, bindMin, height) {
  mat.userData.actorLook = true;
  const own = { uKind: { value: kind }, uToModel: { value: new THREE.Matrix4() } };
  mat.userData.look = own;
  mat.customProgramCacheKey = () => `actorlook1_${height.toFixed(4)}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, own);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBind = (uToModel * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float dEdge = 0.0;
        vec3 nb = (vBind - uBindMin) / ${height.toFixed(4)};
        if (uFade > 0.001) {
          float dn = alN(nb * 11.0) * 0.65 + alN(nb * 27.0) * 0.35;
          if (dn < uFade) discard;
          dEdge = 1.0 - smoothstep(0.0, uEdgeWidth, dn - uFade);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 accentEm = vec3(0.0);
        if (uKind > 0.5) {
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 plate = uPlate * (0.6 + lum * 1.2);
          vec3 trim = uTrim * (0.5 + lum * 1.2);
          vec3 c = mix(diffuseColor.rgb, plate, uPlateMix);
          c = mix(c, trim, (1.0 - smoothstep(uTrimBelow * 0.6, uTrimBelow, lum)) * uPlateMix);
          diffuseColor.rgb = uKind > 1.5 ? mix(diffuseColor.rgb, trim * 0.8, uPlateMix) : c;
          if (uKind < 1.5 && uAccentGlow > 0.0) {
            float belt = smoothstep(uBands.x - 0.004, uBands.x, nb.y) * (1.0 - smoothstep(uBands.y, uBands.y + 0.004, nb.y));
            float chest = smoothstep(uBands.z - 0.004, uBands.z, nb.y) * (1.0 - smoothstep(uBands.w, uBands.w + 0.004, nb.y));
            float sx = smoothstep(uShoulder.x - 0.004, uShoulder.x, abs(nb.x)) * (1.0 - smoothstep(uShoulder.y, uShoulder.y + 0.004, abs(nb.x)));
            float sy = smoothstep(uShoulder.z - 0.004, uShoulder.z, nb.y) * (1.0 - smoothstep(uShoulder.w, uShoulder.w + 0.004, nb.y));
            accentEm = uAccent * max(belt, sx * sy) + uAccent2 * chest;
          }
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), uRimPower);
          totalEmissiveRadiance += uRimColor * rimF * uRim;
          totalEmissiveRadiance += accentEm * uAccentGlow;
          totalEmissiveRadiance += vec3(1.0, 0.82, 0.62) * uFlash;
          totalEmissiveRadiance += uAccent * 2.2 * dEdge * step(0.001, uFade);
        }`);
  };
  mat.needsUpdate = true;
}

// ------------------------------------------------------------------ per-actor look

const _box = new THREE.Box3(), _b2 = new THREE.Box3(), _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();

/**
 * The look of one HumanModel: clones its materials (so a flash or dissolve stays on this actor), patches them and
 * keeps the uniforms. `faction` is 'aurex' | 'unbound' | null (no faction look, only rim and flash).
 */
export class ActorLook {
  constructor(model, faction) {
    this.faction = faction;
    this.F = FACTION_LOOK[faction] || null;
    this.flashT = Infinity;
    this.fade = 0;
    this.materials = [];
    const root = model.scene;
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    // Bind-pose bounds in model space (metres), from the skinned meshes' own geometry.
    _box.makeEmpty();
    const meshes = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      meshes.push(o);
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      _b2.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld));
      _box.union(_b2);
    });
    const height = Math.max(0.5, _box.max.y - _box.min.y);
    const A = ACTOR_LOOK, F = this.F, col = (c) => new THREE.Color(c);
    this.u = {
      uRim: { value: 0 }, uRimPower: { value: A.rimPower },
      uRimColor: { value: col(A.rimColor).lerp(col(F?.rimTint ?? A.rimColor), F ? A.rimFactionShare : 0) },
      uFlash: { value: 0 }, uFade: { value: 0 }, uEdgeWidth: { value: A.deathEdge },
      uPlate: { value: col(F?.plate ?? '#ffffff') }, uTrim: { value: col(F?.trim ?? '#000000') },
      uPlateMix: { value: F ? F.plateMix : 0 }, uTrimBelow: { value: F?.trimBelow ?? 0 },
      uAccent: { value: col(F?.accent ?? '#000000') }, uAccent2: { value: col(F?.accent2 ?? F?.accent ?? '#000000') }, uAccentGlow: { value: F ? F.accentGlow : 0 },
      uBindMin: { value: new THREE.Vector3(_box.min.x + (_box.max.x - _box.min.x) / 2, _box.min.y, _box.min.z + (_box.max.z - _box.min.z) / 2) },
      uBands: { value: new THREE.Vector4(...A.accent.belt, ...A.accent.chest) },
      uShoulder: { value: new THREE.Vector4(...A.accent.shoulder, ...A.accent.shoulderY) },
    };
    this.height = height;
    for (const o of meshes) {
      const src = o.material;
      if (!src || Array.isArray(src)) continue;
      const kind = classifyMaterial(src.name);
      const mat = src.clone();
      patchMaterial(mat, this.u, kind === 'armour' ? 1 : kind === 'shoes' ? 2 : 0, this.u.uBindMin.value, height);
      mat.userData.look.uToModel.value.multiplyMatrices(_inv, o.matrixWorld);
      mat.userData.kind = kind;
      o.material = mat;
      this.materials.push(mat);
    }
    this.root = root;
    this.setQuality(getQuality());
  }

  /** Apply the preset (rim strength). */
  setQuality(q) {
    this.u.uRim.value = q.rimLight ?? 0;
  }

  hit() { this.flashT = 0; }

  /** One frame: `dying` is the body's seconds since death (0 = alive). */
  update(dt, dying) {
    if (this.flashT < ACTOR_LOOK.hitFlash) this.flashT += dt;
    this.u.uFlash.value = flashLevel(this.flashT) * ACTOR_LOOK.hitFlashStrength;
    const f = deathFade(dying);
    if (f !== this.fade) {
      this.fade = f;
      this.u.uFade.value = f;
      const shadow = f < 0.6;
      this.root.traverse((o) => { if (o.isMesh && o.userData.shadowOn !== false) o.castShadow = shadow && o.userData.cast !== false; });
    }
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}

// ------------------------------------------------------------------ contact blobs (Low)

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.6)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

/** True when every ancestor of `o` is visible (so a hidden or removed actor loses its blob). */
function shown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}
function sceneOf(o) {
  let p = o;
  while (p.parent) p = p.parent;
  return p.isScene ? p : null;
}

/**
 * One InstancedMesh (one draw call per scene) of soft dark discs under every tracked actor, when the preset says
 * contactShadow: 'blob' (Low: no real shadows). It also runs the per-frame actor-look ticks on its own rAF loop, so
 * none of the game's files need a hook: hit flashes read the hp the game keeps on each body.
 */
class ActorLooks {
  constructor() {
    this.blobs = new Map();   // Object3D -> { r, ch, born }
    this.looks = new Map();   // Character -> { hp }
    this.meshes = new Map();  // Scene -> InstancedMesh
    this.cap = 160;
    this.last = 0;
    this.running = false;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._wp = new THREE.Vector3();
  }

  /** Put a blob under `obj` (any Object3D standing on the ground). `ch`: its Character, so the blob fades with a dissolve. */
  trackBlob(obj, radius, ch = null) { this.blobs.set(obj, { r: radius, ch, born: performance.now() }); this.start(); }
  untrackBlob(obj) { this.blobs.delete(obj); }
  registerLook(character) { this.looks.set(character, { hp: undefined }); this.start(); }
  unregisterLook(character) { this.looks.delete(character); }

  start() {
    if (this.running || typeof requestAnimationFrame !== 'function') return;
    this.running = true;
    this.last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.tick(dt);
      if (this.blobs.size || this.looks.size) requestAnimationFrame(loop); else this.running = false;
    };
    requestAnimationFrame(loop);
  }

  meshFor(scene) {
    let mesh = this.meshes.get(scene);
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({
        map: blobTexture(), color: 0x000000, transparent: true, depthWrite: false, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      mat.opacity = ACTOR_LOOK.blob.opacity;
      mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat, this.cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.count = 0;
      mesh.name = 'actor-blobs';
      scene.add(mesh);
      this.meshes.set(scene, mesh);
    }
    return mesh;
  }

  detachScene(scene) {
    if (!scene) return;
    const mesh = this.meshes.get(scene);
    if (mesh) {
      this.meshes.delete(scene);
      mesh.removeFromParent();
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    }
    for (const [obj] of this.blobs) if (sceneOf(obj) === scene) this.blobs.delete(obj);
  }

  tick(dt) {
    const q = getQuality();
    const game = globalThis.starfall?.game;
    // Hit flash and dissolve.
    if (this.looks.size) {
      const bodies = new Map();
      if (game?.bodies) for (const b of game.bodies.values()) bodies.set(b.character, b);
      for (const [ch, st] of this.looks) {
        const look = ch.look;
        if (!look) continue;
        look.setQuality(q);
        const b = bodies.get(ch);
        const hp = b ? b.hp : ch === game?.myBody ? game.hp : undefined;
        if (tookDamage(st.hp, hp) && (b?.alive ?? true)) look.hit();
        if (typeof hp === 'number') st.hp = hp;
        look.update(dt, b?.dying || 0);
      }
    }
    // Contact blobs, one batch per scene.
    const want = q.contactShadow === 'blob', B = ACTOR_LOOK.blob, now = performance.now();
    const counts = new Map();
    if (want) {
      const cam = game?.camera?.position;
      for (const [obj, e] of this.blobs) {
        const scene = sceneOf(obj);
        if (!scene) { if (!obj.parent && now - e.born > 5000) this.blobs.delete(obj); continue; }
        const n = counts.get(scene) || 0;
        if (n >= this.cap || !shown(obj)) continue;
        obj.getWorldPosition(this._wp);
        if (scene === game?.scene && cam && this._wp.distanceToSquared(cam) > B.maxDist * B.maxDist) continue;
        const k = 1 - (e.ch?.look?.fade ?? 0);
        if (k <= 0.02) continue;
        const rr = e.r * B.radiusScale * k;
        this._m.compose(this._p.set(this._wp.x, this._wp.y + B.lift, this._wp.z), this._q.identity(), this._s.set(rr, 1, rr));
        this.meshFor(scene).setMatrixAt(n, this._m);
        counts.set(scene, n + 1);
      }
    }
    for (const [scene, mesh] of this.meshes) {
      const n = counts.get(scene) || 0;
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

export const actorLooks = new ActorLooks();
