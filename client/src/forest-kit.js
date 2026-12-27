// The forest kit: scanned trees and bushes (client/public/models/forest.bin plus a leaf atlas and a sheet of far views, built by
// tools/vegetation/build-forest.mjs from CC0 scans) as instanced geometry and materials. Near plants are real branches with
// cards of scanned foliage; far trees are one camera-facing card each, showing the same tree baked from 8 sides and 4 heights.
// The levels hand over by a dithered cross-fade around the eye, so nothing pops. Placement is forest-plan.js, the instance
// lists trees.js and flora.js. If a file is missing the callers keep their procedural meshes.
import * as THREE from 'three';
import { MeshLambertNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, abs, asin, atan, attribute, cameraPosition, cameraViewMatrix, clamp, cos, cross, dFdx, dFdy, dot, float, floor, fract, length, log2, max, min, mix, normalMap, normalize,
  positionView, positionWorld, pow, screenCoordinate, select, sign, sin, smoothstep, step, texture, uniform, uv as uvOf, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { FOREST as F } from './forest-data.js';
import { LOOK } from './look-data.js';
import { SUN_DIR } from './atmosphere.js';
import { groundNoise } from './terrain-material.js';

let kit = null, started = null;
const listeners = [];

/** Calls `fn(kit)` now if the kit is loaded, else when it arrives (never if it fails). */
export function onForestKit(fn) { if (kit) fn(kit); else listeners.push(fn); }

/** Starts loading (once). Resolves to the kit, or null on failure. Browser only. `half`: the half-size leaf atlas and far sheets. */
export function startForestKit({ half = false } = {}) {
  if (started) return started;
  if (globalThis.location?.search?.includes('procveg')) return (started = Promise.resolve(null));
  const loader = new THREE.TextureLoader(), file = F.files;
  const tex = (url, srgb, repeat) => loader.loadAsync(url).then((t) => {
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = repeat ? 4 : 2;
    return t;
  });
  // Cut-out sheets bring their own small levels, in which leaves stay leaves (tools/vegetation/leafy-mips.py).
  const leafy = async (full, md, strip) => {
    const [t, next, small] = await Promise.all([tex(half ? md : full, true), half ? null : tex(md, true), tex(strip, true)]);
    const w = small.image.width, ratio = t.image.height / t.image.width, levels = [];
    for (let k = 0, y = 0, size = w; y + size * ratio <= small.image.height; k++, y += size * ratio, size /= 2) {
      levels.push(createImageBitmap(small.image, 0, y, size, size * ratio, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    }
    t.mipmaps = [t.image, ...(next ? [next.image] : []), ...await Promise.all(levels)];
    t.generateMipmaps = false;
    return t;
  };
  const model = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); });
  started = Promise.all([
    model(file.model),
    leafy(file.leaf, file.leafHalf, file.leafMip), tex(file.leafNormal), leafy(file.far, file.farHalf, file.farMip), tex(half ? file.farNormalHalf : file.farNormal), tex(file.bark, false, true),
    model(file.under), tex(file.underLeaf, true), tex(file.rock, true), tex(file.rockNormal),
  ]).then(([bin, leaf, leafNormal, far, farNormal, bark, small, under, rock, rockNormal]) => {
    kit = new ForestKit({ ...readForest(bin), ...readForest(small) }, { leaf, leafNormal, far, farNormal, bark, under, rock, rockNormal });
    for (const fn of listeners.splice(0)) fn(kit);
    return kit;
  }).catch((err) => { console.warn('Forest kit unavailable, keeping the built-in trees.', err); return null; });
  return started;
}

/** Parses forest.bin (layout in tools/vegetation/forest-pack.mjs): { name: { bush, conifer, height, radius, scale, lods } } with typed arrays. */
export function readForest(buffer) {
  const headLength = new DataView(buffer).getUint32(0, true), at = 4 + headLength;
  const { plants } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength)));
  const get = (Type, [o, n]) => new Type(buffer, at + o, n);
  for (const p of Object.values(plants)) {
    p.lods = p.lods.map((l) => ({
      wood: l.wood, position: get(Int16Array, l.position), normal: get(Int8Array, l.normal), uv: get(Uint16Array, l.uv), color: get(Uint8Array, l.color), index: get(Uint16Array, l.index),
    }));
  }
  return plants;
}

const sunDir = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
const sunTint = (() => { const c = new THREE.Color(LOOK.sun.color); return vec3(c.r, c.g, c.b); })();
/** Interleaved gradient noise: an even 0..1 dither that neighbouring levels share, so they fade into each other without holes. */
const dither = () => fract(fract(dot(floor(screenCoordinate.xy), vec2(0.06711056, 0.00583715))).mul(52.9829189));
const turn = (v, c, s) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));

export class ForestKit {
  constructor(plants, tex) {
    this.plants = plants;
    this.tex = tex;
    this.uTime = uniform(0);
    this.uEye = uniform(new THREE.Vector3());
    this.geos = new Map();
  }

  has(name) { return !!this.plants[name]; }
  setView(time, eye) { this.uTime.value = time; if (eye) this.uEye.value.copy(eye); }

  /** Vertex attributes of one plant and level (shared by every mesh that draws it). */
  source(name, lod) {
    const key = `${name}.${lod}`;
    let g = this.geos.get(key);
    if (!g) {
      const l = this.plants[name].lods[lod], a = (arr, n) => new THREE.BufferAttribute(arr, n, true);
      g = { position: a(l.position, 4), normal: a(l.normal, 4), uv: a(l.uv, 2), aTint: a(l.color, 4), index: new THREE.BufferAttribute(l.index, 1), wood: l.wood };
      this.geos.set(key, g);
    }
    return g;
  }

  /** An instanced mesh of one plant and level for up to `capacity` plants; `bare`: only its wood (dead trees). */
  mesh(name, lod, material, capacity, bare = false) {
    const s = this.source(name, lod), geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', s.position); geo.setAttribute('plant', s.position);
    geo.setAttribute('normal', s.normal); geo.setAttribute('uv', s.uv); geo.setAttribute('aTint', s.aTint);
    geo.setIndex(s.index);
    if (bare) geo.setDrawRange(0, s.wood);
    for (const k of ['iPos', 'iShape', 'iTint']) geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;
    const m = new THREE.Mesh(geo, material);
    m.frustumCulled = false;
    m.visible = false;
    m.userData = { plant: this.plants[name], capacity };
    return m;
  }

  /** Adds one plant to a near mesh: { x, y, z, s, rot, lean, lean2 } and its colour (r, g, b) and canopy closeness. */
  static put(mesh, t, r, g, b, crowd) {
    const geo = mesh.geometry, i = geo.instanceCount;
    if (i >= mesh.userData.capacity) return;
    const P = geo.attributes.iPos.array, S = geo.attributes.iShape.array, C = geo.attributes.iTint.array, o = i * 4;
    P[o] = t.x; P[o + 1] = t.y; P[o + 2] = t.z; P[o + 3] = t.s * mesh.userData.plant.scale;
    S[o] = Math.cos(t.rot); S[o + 1] = Math.sin(t.rot); S[o + 2] = t.lean; S[o + 3] = t.lean2;
    C[o] = r; C[o + 1] = g; C[o + 2] = b; C[o + 3] = crowd;
    geo.instanceCount = i + 1;
  }
  static clear(mesh) { mesh.geometry.instanceCount = 0; }
  static flush(mesh) {
    mesh.visible = mesh.geometry.instanceCount > 0;
    for (const k of ['iPos', 'iShape', 'iTint']) { const a = mesh.geometry.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, mesh.geometry.instanceCount * 4); a.needsUpdate = true; }
  }

  /**
   * Where the levels of detail are measured from. Moving it (`moveView`) hands over the plants whose level changed in a short
   * dissolve; a picture at rest never holds a half-dissolved plant.
   */
  static view() { return { was: uniform(new THREE.Vector3(0, 1e6, 0)), now: uniform(new THREE.Vector3(0, 1e6, 0)), t: uniform(1), start: 0 }; }
  static moveView(view, eye, time) {
    const near = view.now.value.distanceTo(eye) < F.near.slack;
    view.was.value.copy(near ? view.now.value : eye);
    view.now.value.copy(eye);
    view.start = time;
    view.t.value = near ? 0 : 1;
  }
  static stepView(view, time) { if (view.t.value < 1) view.t.value = Math.min(1, Math.max(0, (time - view.start) / F.look.dissolve)); }
  /** Whether an instance at `at` belongs to the range `from`..`to` as seen from the last and from the present place. */
  static weights(view, at, from, to) {
    return [view.was, view.now].map((eye) => { const d = at.sub(eye).length(); return step(from, d).mul(float(1.0).sub(step(to, d))); });
  }
  /** `position`, or one point for all corners of an instance outside its range, which then costs no pixels at all. */
  static folded(view, at, from, to, position) {
    const [a, b] = ForestKit.weights(view, at, from, to);
    return select(a.add(b).greaterThan(0.5), position, at);
  }
  /** Mask of an instance at `at` drawn from `from` to `to` metres: neighbouring levels share out the pixels of a dissolve. */
  static drawn(view, at, from, to) {
    const [a, b] = ForestKit.weights(view, at, from, to), w = varying(vec2(mix(a, b, view.t), b.sub(a))), noise = dither();
    return select(w.y.greaterThan(-0.5), noise.lessThan(w.x), noise.greaterThanEqual(float(1.0).sub(w.x)));
  }

  /**
   * Material of near plants, drawn between the distances `from` and `to` (uniforms, m from the eye). `detail`: bark and leaf
   * normal maps. `bush`: a low plant (little sway, no dark trunks). `map`: its cut-out leaf texture.
   */
  nearMaterial(view, from, to, { detail = true, bush = false, overWater = false, map = this.tex.leaf, gain = F.look.gain } = {}) {
    const L = F.look, W = F.wind, tex = this.tex;
    // `overWater`: drawn after the water, which then neither mirrors nor bends these thin blades into specks.
    const mat = new MeshPhysicalNodeMaterial({ roughness: 0.82, metalness: 0, side: THREE.DoubleSide, transparent: overWater, depthWrite: true });
    const plant = attribute('plant', 'vec4'), iPos = attribute('iPos', 'vec4'), iShape = attribute('iShape', 'vec4'), iTint = attribute('iTint', 'vec4');
    const vCol = attribute('aTint', 'vec4'), vUv = attribute('uv', 'vec2');
    const c = iShape.x, s = iShape.y;
    // Reeds are blades from root to tip: a clump at the eye ducks away as a whole.
    const duck = overWater ? mix(0.12, 1.0, smoothstep(L.duck[0], L.duck[1], this.uEye.xz.sub(iPos.xz).length())) : float(1.0);
    const local = turn(plant.xyz.mul(iPos.w).mul(vec3(1.0, duck, 1.0)), c, s).toVar();
    const lean = vec3(iShape.z.mul(local.y), 0.0, iShape.w.mul(local.y));

    // Wind: gusts roll over the land; stems lean with them, twigs flutter on their own.
    const t = this.uTime, at = iPos.xz;
    const gust = groundNoise(at.mul(W.gust).sub(vec2(t.mul(0.16), t.mul(0.07)))).toVar();
    const ph = t.mul(W.speed).add(at.x.mul(0.37)).add(at.y.mul(0.29));
    const swing = sin(ph).mul(0.45).add(sin(ph.mul(2.3).add(1.7)).mul(0.2)).add(0.7).mul(gust.mul(0.85).add(0.25));
    const flap = t.mul(W.flutterSpeed).add(dot(local, vec3(2.1, 1.7, 2.6))).add(at.x);
    const flutter = vec3(sin(flap), sin(flap.mul(1.31).add(2.0)).mul(0.6), cos(flap.mul(0.87))).mul(gust.mul(0.8).add(0.35));
    const blow = vec3(0.86, 0.0, 0.5).mul(swing.mul(plant.w).mul(bush ? W.sway * 0.35 : W.sway))
      .add(flutter.mul(clamp(plant.w.mul(3.0), 0.0, 1.0)).mul(W.flutter).mul(vUv.x.greaterThan(0.0).select(1.0, 0.0)));
    mat.positionNode = ForestKit.folded(view, iPos.xyz, from, to, iPos.xyz.add(local).add(lean).add(blow));

    const n = varying(turn(attribute('normal', 'vec4').xyz, c, s)), isLeaf = varying(vUv.x.greaterThan(0.0).select(1.0, 0.0));
    const uv = varying(vUv), tint = varying(iTint.rgb), base = varying(vCol), p = varying(local);
    const shade = varying(mix(1.0, mix(1.0 - L.crowd, 1.0, smoothstep(1.0, 9.0, local.y)), bush ? 0.0 : iTint.w));

    // Cut-out: thin leaves keep their cover in the small mip levels.
    const size = map.image.width;
    const mip = max(log2(max(length(dFdx(uv)), length(dFdy(uv))).mul(size)), 0.0);
    const leaf = texture(map, uv).bias(L.nearSharp).toVar();
    // Cards seen edge-on would read as streaks: they thin out instead.
    const face = normalize(cross(dFdx(positionView), dFdy(positionView))), edge = smoothstep(L.edge[0], L.edge[1], abs(dot(face, normalize(positionView))));
    const far = smoothstep(1.2, 3.2, mip);
    // ... but a clump that has shrunk to a few dozen pixels would close to one big leaf: a grain on the card opens it again.
    const grain = groundNoise(uv.mul(size * 0.06)).add(groundNoise(uv.mul(size * 0.13).add(7.3))).mul(0.5);
    const alpha = leaf.a.add(grain.sub(0.5).mul(L.nearGrain).mul(far));
    const cut = (limit, a = alpha) => isLeaf.lessThan(0.5).or(a.greaterThan(limit));
    const here = ForestKit.drawn(view, iPos.xyz, from, to);
    // Nobody bumps into a bough, so one at the eye would fill the screen: what is within reach clears away.
    // Leaves wear away from their edges inwards; wood is cut clean, and only where the eye is all but inside it.
    const reach = length(positionView), worn = smoothstep(L.atEye[1], L.atEye[0], reach);
    const wear = worn.mul(groundNoise(uv.mul(size * 0.035)).mul(0.7).add(0.65));
    const clear = isLeaf.lessThan(0.5).select(reach.greaterThan(L.woodAtEye), overWater ? true : worn.lessThan(0.98));
    mat.maskNode = cut(L.alpha, overWater ? alpha.mul(edge) : alpha.mul(edge).sub(wear)).and(here).and(clear);
    mat.maskShadowNode = cut(L.alpha * 0.8).and(here);

    const side = pow(abs(n), vec3(4.0)), wx = side.x.div(side.x.add(side.z).add(1e-4));
    const bx = texture(tex.bark, vec2(p.z, p.y.negate()).mul(L.barkScale)), bz = texture(tex.bark, vec2(p.x, p.y.negate()).mul(L.barkScale));
    const bark = mix(bz, bx, wx).toVar();
    const ao = mix(L.aoFloor, 1.0, base.a);
    const wood = pow(base.rgb, vec3(2.2)).mul(detail ? pow(bark.r, 2.2).mul(4.0 * L.wood) : L.wood);
    const col = mix(wood, leaf.rgb.mul(base.rgb).mul(1.2).mul(gain).mul(ForestKit.sunlit(n)), isLeaf).mul(tint).mul(ao).mul(shade).toVar();
    mat.colorNode = col;
    mat.roughnessNode = mix(0.92, 0.74, isLeaf);
    mat.specularIntensityNode = mix(1.0, ForestKit.sheen(L.sheen), isLeaf);

    const nView = cameraViewMatrix.mul(vec4(normalize(n), 0.0)).xyz;
    let through = float(0.6);
    if (detail) {
      const ln = texture(tex.leafNormal, uv).bias(L.nearSharp);
      through = ln.b;
      const e = ln.rg.mul(2.0).sub(1.0);
      const p1 = dFdx(positionView), p2 = dFdy(positionView), u1 = dFdx(uv), u2 = dFdy(uv);
      const flip = sign(u1.x.mul(u2.y).sub(u2.x.mul(u1.y)));
      const T = normalize(p1.mul(u2.y).sub(p2.mul(u1.y)).mul(flip).add(vec3(0.0, 1e-9, 0.0))), B = normalize(p2.mul(u1.x).sub(p1.mul(u2.x)).mul(flip).add(vec3(1e-9, 0.0, 0.0)));
      const nLeaf = nView.add(T.mul(e.x).sub(B.mul(e.y)).mul(0.6));
      const g = bark.gb.mul(2.0).sub(1.0).mul(0.9);
      const nBark = nView.add(cameraViewMatrix.mul(vec4(vec3(g.x.mul(float(1.0).sub(wx)), g.y, g.x.mul(wx)), 0.0)).xyz);
      mat.normalNode = normalize(mix(nBark, nLeaf, isLeaf));
    } else mat.normalNode = normalize(nView);
    // Light from above also seeps through the crowns: leaves seen from below in the shade are green, not black.
    mat.emissiveNode = col.mul(sunTint).mul(ForestKit.back(n, through).mul(ao).add(through.mul(L.seep))).mul(isLeaf);
    return mat;
  }

  /** A scanned rock as ordinary instancing parts: { geometry, material } (float positions in metres, base near y = 0). */
  rock(name, lod = 0) {
    const key = `rock.${name}.${lod}`;
    let r = this.geos.get(key);
    if (!r) {
      const s = this.source(name, lod), k = this.plants[name].scale / 32767, n = s.position.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { pos[i * 3 + a] = s.position.array[i * 4 + a] * k; nor[i * 3 + a] = s.normal.array[i * 4 + a] / 127; }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geometry.setAttribute('uv', s.uv); geometry.setAttribute('aTint', s.aTint); geometry.setIndex(s.index);
      geometry.computeBoundingSphere();
      if (!this.rockMat) {
        const m = (this.rockMat = new MeshStandardNodeMaterial({ roughness: 0.93, metalness: 0 }));
        const stone = texture(this.tex.rock, uvOf()).rgb;
        m.colorNode = mix(vec3(dot(stone, vec3(0.3, 0.6, 0.1))), stone, F.look.rockColor).mul(mix(0.45, 1.0, attribute('aTint', 'vec4').w)).mul(vec3(...F.look.rock));
        m.normalNode = normalMap(texture(this.tex.rockNormal, uvOf()), vec2(1.0, -1.0));
      }
      this.geos.set(key, r = { geometry, material: this.rockMat });
    }
    return r;
  }

  /** Leaves in the low amber sun keep their green: its red would turn them to straw. */
  static sunlit(n) { return mix(vec3(1.0), vec3(...F.look.sunlit), smoothstep(-0.2, 0.7, dot(normalize(n), sunDir))); }

  /** How much leaves mirror the light. Looking towards the low sun a crown would mirror it whole and turn beige: there it falls to `against`. */
  static sheen(against) { return mix(1.0, against, smoothstep(F.look.sheenView[0], F.look.sheenView[1], dot(normalize(positionWorld.sub(cameraPosition)), sunDir))); }

  /** Sunlight that comes through the leaves: strongest looking into the sun, a little on every shaded side. */
  static back(n, through) {
    const view = normalize(positionWorld.sub(cameraPosition));
    const into = pow(max(dot(view, sunDir), 0.0), 3.0), away = clamp(dot(normalize(n), sunDir).negate().mul(0.6).add(0.5), 0.0, 1.0);
    return into.mul(away.mul(0.6).add(0.4)).mul(F.look.through).add(away.mul(F.look.wrap)).mul(through).mul(vec3(...F.look.throughTint));
  }

  /**
   * Every tree of the map beyond the distance `from`, up to `to`, as one mesh. `trees`: [{ x, y, z, s, rot, lean, lean2, sheet (row in
   * FOREST.sheet), r, g, b, crowd }].
   */
  farMesh(trees, view, from, to, lite = false) {
    const L = F.look, S = F.farSheet, tex = this.tex, n = trees.length;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const P = new Float32Array(n * 4), A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    trees.forEach((t, i) => {
      const plant = this.plants[F.sheet[t.sheet]], o = i * 4;
      P.set([t.x, t.y, t.z, t.s], o);
      A.set([Math.cos(t.rot), Math.sin(t.rot), t.sheet, t.crowd], o);
      B.set([t.lean, t.lean2, plant.height * 0.5, Math.max(plant.height * 0.54, plant.radius * 1.08)], o);
      C.set([t.r, t.g, t.b, Math.min(1, (plant.radius * 1.08) / B[o + 3])], o);   // w: how much of the square tile a slim tree fills
    });
    for (const [k, a] of [['iPos', P], ['iShape', A], ['iBox', B], ['iTint', C]]) geo.setAttribute(k, new THREE.InstancedBufferAttribute(a, 4));
    geo.setAttribute('iSet', new THREE.InstancedBufferAttribute(Float32Array.from(trees, (t) => F.sheetSet[t.sheet]), 1));   // its leaves in the near sheet
    geo.instanceCount = n;

    const mat = lite ? new MeshLambertNodeMaterial({ side: THREE.DoubleSide }) : new MeshPhysicalNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    const iPos = attribute('iPos', 'vec4'), iShape = attribute('iShape', 'vec4'), iBox = attribute('iBox', 'vec4'), iTint = attribute('iTint', 'vec4');
    const corner = attribute('position', 'vec3').xy.mul(vec2(iTint.w, 1.0));
    const c = iShape.x, s = iShape.y, mid = iPos.xyz.add(vec3(0.0, iBox.z.mul(iPos.w), 0.0));
    const reach = iBox.w.mul(iPos.w);
    const lean = (y) => vec3(iBox.x.mul(y), 0.0, iBox.y.mul(y));
    // A card square to `V` (unit, from the tree to the eye or the sun) and which baked view belongs to it.
    const card = (V) => {
      const right = normalize(cross(vec3(0.0, 1.0, 0.0), V)), up = cross(V, right);
      const q = mid.add(right.mul(corner.x).add(up.mul(corner.y)).mul(reach));
      return q.add(lean(q.y.sub(iPos.y)));
    };
    const pose = (V) => {
      const e = asin(clamp(V.y, 0.0, 0.999)).mul(180 / Math.PI);
      const row = select(e.lessThan(20.0), e.div(20.0), select(e.lessThan(45.0), e.sub(20.0).div(25.0).add(1.0), e.sub(45.0).div(30.0).add(2.0)));
      return vec2(atan(V.x.mul(c).sub(V.z.mul(s)), V.x.mul(s).add(V.z.mul(c))).div(Math.PI * 2).mul(S.az).add(S.az), row);
    };
    const toEye = normalize(this.uEye.sub(mid));
    mat.positionNode = ForestKit.folded(view, iPos.xyz, from, to, card(toEye));
    mat.castShadowPositionNode = ForestKit.folded(view, iPos.xyz, from, to, card(sunDir));
    // Trees shade each other, not themselves: the shadow lookup sits in front of the card, towards the sun.
    mat.receivedShadowPositionNode = positionWorld.add(sunDir.mul(varying(reach.mul(1.15))));

    const q = varying(corner), block = varying(vec2(iShape.z.mod(2.0).mul(S.blockW), floor(iShape.z.div(2.0)).mul(S.blockH)));
    // The baked view nearest to a direction; a change of view dissolves like a change of level.
    const nearest = (V) => { const v = pose(V); return varying(vec2(floor(v.x.add(0.5)).mod(S.az), clamp(floor(v.y.add(0.5)), 0.0, S.rows - 1))); };
    const eyeOf = (eye) => nearest(normalize(eye.sub(mid)));
    const sample = (view) => {
      const col = floor(view.x.add(0.5)), row = floor(view.y.add(0.5));
      const inTile = vec2(q.x.mul(0.5).add(0.5), float(0.5).sub(q.y.mul(0.5))).mul(S.tile - 2).add(1.0);
      return { uv: block.add(vec2(col, row).mul(S.tile)).add(inTile).div(vec2(S.w, S.h)), smooth: inTile.div(vec2(S.w, S.h)) };
    };
    const eyeView = sample(mix(eyeOf(view.was), eyeOf(view.now), step(dither(), view.t))), sunView = sample(nearest(sunDir));
    const pick = (map, v) => texture(map, v.uv).grad(dFdx(v.smooth).mul(L.farSharp), dFdy(v.smooth).mul(L.farSharp));
    const leaf = pick(tex.far, eyeView).toVar();
    const here = ForestKit.drawn(view, iPos.xyz, from, to);
    // Seen larger than it was baked, a crown would be a smooth lump: sprays of the near trees' leaf sheet, at their real size, are
    // laid over it and break up its light, its gaps and its outline. Trunks are left alone.
    const spray = (shift) => {
      const D = L.farSpray, at = q.mul(varying(reach)).div(D.size).add(varying(iPos.xz)).add(shift), id = floor(at), h = fract(sin(dot(id, vec2(12.9898, 78.233))).mul(43758.5453));
      const f = at.sub(id), side = vec2(select(fract(h.mul(7.0)).lessThan(0.5), f.x, float(1.0).sub(f.x)), f.y), n = varying(attribute('iSet', 'float')).add(0.5).floor().mul(D.tiles).add(floor(h.mul(D.tiles)));
      const corner = vec2(n.mod(D.cols), floor(n.div(D.cols))), size = vec2(D.tile / D.w, D.tile / D.h);
      return texture(tex.leaf, corner.add(side.mul(0.96).add(0.02)).mul(size)).grad(dFdx(at).mul(size), dFdy(at).mul(size));
    };
    const near = lite ? float(0.0) : smoothstep(1.3, 0.55, max(length(dFdx(q)), length(dFdy(q))).mul(S.tile / 2)).mul(smoothstep(1.0, 1.25, leaf.g.div(leaf.r.add(0.002)))).toVar();
    const s1 = lite ? null : spray(vec2(0.0)).toVar(), s2 = lite ? null : spray(vec2(0.5, 0.37)).toVar();
    const over = lite ? null : mix(s2, s1, step(L.alpha, s1.a)).toVar(), lum = (v) => dot(v, vec3(0.3, 0.6, 0.1));
    const fine = lite ? float(1.0) : mix(1.0, mix(L.farSpray.gap, clamp(lum(over.rgb).div(L.farSpray.mean), 0.5, 1.9), smoothstep(0.2, 0.6, over.a)), near);
    // Around the foot of the card the cut-out is generous, or thin trunks would vanish and leave a crown in the air.
    const grain = lite ? float(0.5) : groundNoise(q.mul(23.0).add(varying(iPos.xz))).add(groundNoise(q.mul(51.0).add(varying(iPos.zx)))).mul(0.5).add(float(1.0).sub(over.a).mul(near).mul(L.farSpray.bite));
    mat.maskNode = here.and(leaf.a.greaterThan(select(abs(q.x).lessThan(0.09).and(q.y.lessThan(0.25)), 0.2, grain.sub(0.5).mul(L.farGrain).add(L.farAlpha))));
    mat.maskShadowNode = here.and(pick(tex.far, sunView).a.greaterThan(L.alpha));

    const h = varying(corner.y.add(1.0).mul(reach));
    const shade = mix(1.0, mix(1.0 - L.crowd, 1.0, smoothstep(1.0, 9.0, h)), varying(iShape.w));
    const N = lite ? normalize(varying(vec3(0.0, 0.5, 0.0).add(toEye))) : turn(pick(tex.farNormal, eyeView).xyz.mul(2.0).sub(1.0), varying(c), varying(s)).toVar();
    const col = leaf.rgb.mul(L.gain).mul(varying(iTint.rgb)).mul(shade).mul(ForestKit.sunlit(N)).mul(fine).toVar();
    mat.colorNode = col;
    if (!lite) mat.specularIntensityNode = ForestKit.sheen(L.farSheen);
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(N), 0.0)).xyz);
    mat.emissiveNode = col.mul(sunTint).mul(ForestKit.back(N, float(L.farThrough)));

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'trees-far';
    return mesh;
  }
}
