// Streams terrain chunks in and out around the player. Each chunk is generated on the
// client from the shared seed: no terrain data goes over the network.

import * as THREE from 'three';
import { CHUNK_SIZE, SEA_LEVEL } from '../../shared/constants.js';
import { hash2 } from '../../shared/terrain.js';
import { LOOK } from './look-data.js';
import { getQuality, viewRadiusFor } from './quality.js';
import { createTerrainMaterial, farGroundMaterial, setGroundMap, setTerrainDetail } from './terrain-material.js';
import { Trees } from './trees.js';
import { Ponds } from './ponds.js';
import { Flora } from './flora.js';
import { FOREST } from './forest-data.js';
import { pickWeighted } from './vegetation-logic.js';
import { onForestKit } from './forest-kit.js';
import { buildBasePads, grassOnly } from './base-pad.js';
import { GrassField } from './grass-field.js';
import { GroundMap } from './ground-map.js';
import { rockGeometry, surfaceMaterial } from './props.js';

// View radius (chunks in each direction) and mesh detail (quads per chunk edge) come from the
// graphics preset; applyToGame() calls setDetail() when it changes.
const MAX_VIEW_RADIUS = 8;   // chunks
const SHADOW_SLACK = 1.35;   // chunks within shadowExtent x this of the camera cast shadows
const BUILDS_PER_FRAME = 2;  // limits stutter while moving fast
const BACKDROP_STEP = 8;     // m between the vertices of the far ground (a divisor of CHUNK_SIZE)
const BACKDROP_TILES = 6;    // tiles of it along each side, skipped when out of view
const BACKDROP_BEYOND = 90;  // m of it past the arena radius
const PROP_CELL = 8;         // prop scatter grid inside a chunk

export class World {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.chunks = new Map();
    this.pending = [];
    this.center = null;
    this.viewRadius = viewRadiusFor(getQuality());
    this.segments = getQuality().terrainSegments;
    this.propRadius = getQuality().propRadius;
    this.shadowExtent = getQuality().shadowExtent;

    this.trees = new Trees(scene, terrain); // visual-only groves (trees.js)
    this.ponds = new Ponds(scene, terrain); // visual-only water in low basins (ponds.js)
    this.clearing = null;   // { x, z, r }: nothing grows or lies here; set before the ground is first drawn (the Duel Yard's ring)
    this.trees.exclude = (x, z) => this.cleared(x, z) || this.ponds.near(x, z);
    this.flora = new Flora(scene, terrain); // near-field tufts, flowers, pebbles, boulders (flora.js)
    this.flora.exclude = (x, z) => this.cleared(x, z) || this.ponds.near(x, z, 0.4);
    // The stronghold flats are drawn as a paved pad with a grass edge (base-pad.js): the terrain under and around it
    // stays grass, so the pad blends into the land instead of being a flat pale tint.
    this.groundColors = grassOnly(terrain);
    this.grass = new GrassField(scene, terrain, this.groundColors, (x, z) => this.flora.allowed(x, z));
    this.pads = buildBasePads(terrain);
    if (this.pads) scene.add(this.pads);
    this.groundMat = createTerrainMaterial();
    setTerrainDetail(this.groundMat, getQuality().terrainDetail, getQuality().terrainShader);
    this.backdrop = null;   // the land beyond the streamed chunks, coarse (buildBackdrop)

    // Shared prop geometry and materials (reused by every chunk).
    // Boulders: one squashed, jittered icosahedron, instanced per chunk.
    this.rockGeo = rockGeometry(1, 17, { detail: 1, squash: 0.62, moss: 0.4 }).translate(0, 0.1, 0);
    this.rockMat = surfaceMaterial({ roughness: 1 });
    this.rockVariants = null;   // the forest kit's scanned rocks once loaded (geometry + material each)
    onForestKit((kit) => {
      if (this.gone) return;
      this.rockVariants = FOREST.under.boulders.map((e) => kit.rock(e.name, 1));
      // Chunks built before the kit arrived are rebuilt with the new boulders.
      for (const chunk of this.chunks.values()) chunk.stale = true;
      this.center = null;
    });
    this.obeliskGeo = new THREE.BoxGeometry(2, 16, 2).translate(0, 7, 0);
    this.obeliskGlowGeo = new THREE.BoxGeometry(2.08, 0.35, 2.08);
    this.obeliskMat = new THREE.MeshStandardMaterial({ color: '#16131f', metalness: 0.6, roughness: 0.35 });
    this.obeliskGlowMat = new THREE.MeshBasicMaterial({ color: '#ffb238' });
  }

  cleared(x, z) { const c = this.clearing; return !!c && (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r; }

  /** Changes draw distance and mesh detail; chunks are rebuilt or streamed on the next update(). */
  setDetail({ viewRadius = this.viewRadius, segments = this.segments, propRadius = this.propRadius, shadowExtent = this.shadowExtent, terrainDetail = getQuality().terrainDetail, terrainShader = getQuality().terrainShader } = {}) {
    setTerrainDetail(this.groundMat, terrainDetail, terrainShader);
    for (const { mesh } of this.backdrop?.tiles ?? []) mesh.material = farGroundMaterial(this.groundMat);
    this.trees.setDetail(getQuality());
    this.ponds.setDetail(getQuality());
    this.flora.setDetail(getQuality());
    this.grass.setDetail(getQuality());
    viewRadius = Math.min(MAX_VIEW_RADIUS, viewRadius);
    this.shadowExtent = shadowExtent;
    if (viewRadius === this.viewRadius && segments === this.segments && propRadius === this.propRadius) return;
    const propChanged = propRadius !== this.propRadius;
    this.propRadius = propRadius;
    if (segments !== this.segments || propChanged) {
      // Keep the current chunks on screen until their replacements are built.
      for (const chunk of this.chunks.values()) chunk.stale = true;
    }
    this.viewRadius = viewRadius;
    this.segments = segments;
    this.center = null; // re-plan on the next update
  }

  /** pos: the view's focus (the camera, or the commander's ground target at y = 0); eye: the camera. */
  update(pos, eye = pos) {
    this.mapGround();
    this.trees.update(pos, performance.now() / 1000, eye);
    this.ponds.update(performance.now() / 1000, pos.y === 0, eye);
    // The commander's view passes its ground target (y = 0); a soldier's camera is always above the terrain.
    this.flora.update(pos, performance.now() / 1000, pos.y === 0);
    this.grass.update(pos, performance.now() / 1000, pos.y === 0);
    const cx = Math.floor(pos.x / CHUNK_SIZE);
    const cz = Math.floor(pos.z / CHUNK_SIZE);

    if (!this.center || this.center.x !== cx || this.center.z !== cz) {
      this.center = { x: cx, z: cz };
      // Unload chunks that fell out of range (with one chunk of slack).
      for (const [key, chunk] of this.chunks) {
        if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) > this.viewRadius + 1) {
          this.disposeChunk(chunk);
          this.chunks.delete(key);
        }
      }
      // Queue missing chunks, nearest first.
      this.pending = [];
      const r = this.viewRadius;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const key = `${cx + dx},${cz + dz}`;
          const c = this.chunks.get(key);
          if (c && !c.stale && c.hasProps !== (Math.max(Math.abs(dx), Math.abs(dz)) <= this.propRadius)) c.stale = true; // crossed the prop range
          if (!c || c.stale) this.pending.push({ cx: cx + dx, cz: cz + dz, d: dx * dx + dz * dz });
        }
      }
      this.pending.sort((a, b) => b.d - a.d); // pop() takes the nearest
      if (!this.backdrop) this.buildBackdrop();
      this.clipBackdrop(cx, cz);
    }

    for (let i = 0; i < BUILDS_PER_FRAME && this.pending.length; i++) {
      const { cx: x, cz: z } = this.pending.pop();
      const key = `${x},${z}`;
      const old = this.chunks.get(key);
      if (old && !old.stale) continue;
      this.chunks.set(key, this.buildChunk(x, z, Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= this.propRadius));
      if (old) this.disposeChunk(old);
    }

    // Only chunks near the camera need to cast shadows into the sun's box.
    const reach = (this.shadowExtent * SHADOW_SLACK + CHUNK_SIZE * 0.71) ** 2;
    for (const chunk of this.chunks.values()) {
      const dx = (chunk.cx + 0.5) * CHUNK_SIZE - pos.x, dz = (chunk.cz + 0.5) * CHUNK_SIZE - pos.z;
      const cast = dx * dx + dz * dz < reach;
      if (cast !== chunk.casting) {
        chunk.casting = cast;
        chunk.ground.castShadow = cast;
        for (const m of chunk.props) m.castShadow = cast;
      }
    }
  }

  /** Builds everything at once (used for the first frame so the player never sees a void). */
  warmUp(pos, radius = 2) {
    this.mapGround();
    const cx = Math.floor(pos.x / CHUNK_SIZE), cz = Math.floor(pos.z / CHUNK_SIZE);
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const key = `${cx + dx},${cz + dz}`;
        if (!this.chunks.has(key)) this.chunks.set(key, this.buildChunk(cx + dx, cz + dz));
      }
    }
  }

  /** Exposure for an eye at `eye`: eyes open up under a closed canopy (LOOK.adapt), and settle over a second or so. */
  exposureAt(eye, dt) {
    const A = LOOK.adapt, base = getQuality().exposure;
    if (!this.groundMap) return base;
    let cover = 0;
    for (const [x, z] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) cover += this.groundMap.coverAt(eye.x + x, eye.z + z) / 5;
    const low = Math.min(1, Math.max(0, 1 - (eye.y - this.terrain.heightAt(eye.x, eye.z) - A.height[0]) / (A.height[1] - A.height[0])));
    const want = cover * low, cut = !this.eyeWas || this.eyeWas.distanceTo(eye) > 20;     // a jump of the camera settles at once
    const k = cut ? 1 : 1 - Math.exp(-dt / A.seconds);
    (this.eyeWas ??= new THREE.Vector3()).copy(eye);
    this.shadeSeen = (this.shadeSeen ?? 0) + (want - (this.shadeSeen ?? 0)) * k;
    return base * (1 + A.gain * this.shadeSeen);
  }

  /** The canopy and water map of the arena, once: after `clearing` is set, before anything is drawn. */
  mapGround() {
    if (this.groundMap) return;
    this.groundMap = new GroundMap(this.trees.grow(), this.ponds.list);
    this.flora.canopy = this.grass.canopy = (x, z) => this.groundMap.coverAt(x, z);
    setGroundMap(this.groundMat, this.groundMap.texture);
  }

  /**
   * The whole arena once more, coarse: tiles that share one vertex grid, so those out of view are skipped. Quads under loaded chunks are
   * left out (the indices are refilled when the centre moves), and the rest is drawn after the ground and trees that may hide it.
   */
  buildBackdrop() {
    const t = this.terrain, S = BACKDROP_STEP, R = Math.ceil(((t.arena?.radius ?? 512) + BACKDROP_BEYOND) / CHUNK_SIZE) * CHUNK_SIZE, n = (R * 2) / S;
    const grid = this.groundGeometry(-R, -R, S, n + 1), size = Math.ceil(n / BACKDROP_TILES), group = new THREE.Group(), tiles = [];
    const P = grid.attributes.position.array, box = new THREE.Box3(), v = new THREE.Vector3();
    group.name = 'ground-far';
    for (let j0 = 0; j0 < n; j0 += size) for (let i0 = 0; i0 < n; i0 += size) {
      const i1 = Math.min(n, i0 + size), j1 = Math.min(n, j0 + size), geo = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(grid.attributes)) geo.setAttribute(name, attribute);
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array((i1 - i0) * (j1 - j0) * 6), 1).setUsage(THREE.DynamicDrawUsage));
      box.makeEmpty();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) box.expandByPoint(v.fromArray(P, (j * (n + 1) + i) * 3));
      geo.boundingBox = box.clone();
      geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geo, farGroundMaterial(this.groundMat));
      mesh.renderOrder = 4;            // before the sky (5), after everything else that is solid
      mesh.receiveShadow = false;
      group.add(mesh);
      tiles.push({ mesh, i0, i1, j0, j1 });
    }
    this.backdrop = { group, tiles, all: grid.index.array, n, R, S };
    this.scene.add(group);
  }

  /** Leaves out what the chunks around (cx, cz) cover, but for a rim that hides the seam. */
  clipBackdrop(cx, cz) {
    const b = this.backdrop, r = this.viewRadius, lo = [(cx - r) * CHUNK_SIZE, (cz - r) * CHUNK_SIZE], hi = [(cx + r + 1) * CHUNK_SIZE, (cz + r + 1) * CHUNK_SIZE];
    for (const { mesh, i0, i1, j0, j1 } of b.tiles) {
      const index = mesh.geometry.index;
      let k = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const x = -b.R + i * b.S, z = -b.R + j * b.S;
        if (x >= lo[0] && x + b.S <= hi[0] && z >= lo[1] && z + b.S <= hi[1]) continue;
        index.array.set(b.all.subarray((j * b.n + i) * 6, (j * b.n + i + 1) * 6), k);
        k += 6;
      }
      index.needsUpdate = true;
      mesh.geometry.setDrawRange(0, k);
      mesh.visible = k > 0;
    }
  }

  /** An n x n vertex grid of ground from (x0, z0), `step` m apart. */
  groundGeometry(x0, z0, step, n) {
    const t = this.terrain, SEGMENTS = n - 1;

    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const normals = new Float32Array(n * n * 3);
    const biomes = new Float32Array(n * n * 3);
    const col = [0, 0, 0];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        const h = t.heightAt(x, z);
        const gx = t.heightAt(x + 1, z) - t.heightAt(x - 1, z);
        const gz = t.heightAt(x, z + 1) - t.heightAt(x, z - 1);
        const slope = Math.min(1, Math.hypot(gx, gz) / 4);
        const k = (j * n + i) * 3;
        positions[k] = x; positions[k + 1] = h; positions[k + 2] = z;
        // Normals from the shared height function: continuous across chunk edges, smooth shading.
        const nl = Math.hypot(gx * 0.5, 1, gz * 0.5);
        normals[k] = -gx * 0.5 / nl; normals[k + 1] = 1 / nl; normals[k + 2] = -gz * 0.5 / nl;
        this.groundColors.colorAt(x, z, h, slope, col);
        // colorAt works in sRGB; the renderer expects linear vertex colors.
        colors[k] = col[0] ** 2.2; colors[k + 1] = col[1] ** 2.2; colors[k + 2] = col[2] ** 2.2;
        const w = t.weights(x, z);
        biomes[k] = w.wastes; biomes[k + 1] = w.plains; biomes[k + 2] = w.high;
      }
    }
    const indices = new Uint32Array(SEGMENTS * SEGMENTS * 6);
    let q = 0;
    for (let j = 0; j < SEGMENTS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        // Split each quad along its flatter diagonal: cliff rims run smooth instead of in sawteeth.
        const ya = positions[a * 3 + 1], yb = positions[b * 3 + 1], yc = positions[c * 3 + 1], yd = positions[d * 3 + 1];
        if (Math.abs(ya - yd) < Math.abs(yb - yc)) {
          indices[q++] = a; indices[q++] = c; indices[q++] = d;
          indices[q++] = a; indices[q++] = d; indices[q++] = b;
        } else {
          indices[q++] = a; indices[q++] = c; indices[q++] = b;
          indices[q++] = b; indices[q++] = c; indices[q++] = d;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('biome', new THREE.BufferAttribute(biomes, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.computeBoundingSphere();
    return geo;
  }

  buildChunk(cx, cz, props = true) {
    const group = new THREE.Group();
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
    const geo = this.groundGeometry(x0, z0, CHUNK_SIZE / this.segments, this.segments + 1);
    const ground = new THREE.Mesh(geo, this.groundMat);
    ground.receiveShadow = true;
    ground.castShadow = true;
    group.add(ground);

    if (props) this.scatterProps(group, x0, z0);
    this.scene.add(group);
    return { cx, cz, group, ground, hasProps: props, props: group.children.filter((o) => o !== ground), casting: true };
  }

  /** Deterministic props: every player sees the same boulder in the same place. */
  scatterProps(group, x0, z0) {
    const t = this.terrain, seed = t.seed;
    const rocks = [], obelisks = [];
    const cells = CHUNK_SIZE / PROP_CELL;
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const gx = x0 / PROP_CELL + i, gz = z0 / PROP_CELL + j;
        const r = hash2(gx, gz, seed);
        const x = (gx + hash2(gx, gz, seed + 1)) * PROP_CELL;
        const z = (gz + hash2(gx, gz, seed + 2)) * PROP_CELL;
        if (this.cleared(x, z)) continue;
        const h = t.heightAt(x, z);
        if (h < SEA_LEVEL + 0.5) continue;
        const ci = t.cityInfluence(x, z);
        if (ci && ci.t > 0.05) continue; // cities bring their own props
        const s = hash2(gx, gz, seed + 3);
        const rot = hash2(gx, gz, seed + 4) * Math.PI * 2;

        if (r > 0.9985) { obelisks.push({ x, y: h - 1, z, s: 1, rot }); continue; }
        const w = t.weights(x, z);
        if (r < 0.025 + w.high * 0.05) rocks.push({ x, y: h - 0.25, z, s: 0.5 + s * s * 1.8, rot, pick: hash2(gx, gz, seed + 5) });
      }
    }

    const dummy = new THREE.Object3D();
    const addInstanced = (geo, mat, items, scaleFn) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, k) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rot, 0);
        scaleFn(dummy.scale, it);
        dummy.updateMatrix();
        mesh.setMatrixAt(k, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    };
    const stretch = (sc, it) => sc.set(it.s * 1.2, it.s, it.s);
    if (this.rockVariants) {
      this.rockVariants.forEach((rv, i) => addInstanced(rv.geometry, rv.material, rocks.filter((r) => pickWeighted(FOREST.under.boulders, r.pick) === i), stretch));
    } else addInstanced(this.rockGeo, this.rockMat, rocks, stretch);

    // Landmark obelisks: rare, tall, with glowing bands you can see from far away.
    for (const o of obelisks) {
      const ob = new THREE.Mesh(this.obeliskGeo, this.obeliskMat);
      ob.position.set(o.x, o.y, o.z);
      ob.rotation.y = o.rot;
      ob.castShadow = true;
      for (const y of [3, 8, 13]) {
        const band = new THREE.Mesh(this.obeliskGlowGeo, this.obeliskGlowMat);
        band.position.y = y;
        ob.add(band);
      }
      group.add(ob);
    }
  }

  disposeChunk(chunk) {
    this.scene.remove(chunk.group);
    chunk.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh && o.geometry !== this.obeliskGeo && o.geometry !== this.obeliskGlowGeo) o.geometry.dispose();
    });
  }

  dispose() {
    this.gone = true;
    for (const chunk of this.chunks.values()) this.disposeChunk(chunk);
    this.chunks.clear();
    this.trees?.dispose?.();
    this.ponds?.dispose?.();
    this.flora?.dispose?.();
    this.grass?.dispose?.();
    if (this.backdrop) { this.backdrop.group.removeFromParent(); for (const { mesh } of this.backdrop.tiles) mesh.geometry.dispose(); }
    this.pads?.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    this.pads?.removeFromParent?.();
    this.groundMat?.dispose?.();
    this.groundMap?.dispose();
    this.rockGeo?.dispose?.();
    this.rockMat?.dispose?.();
    this.obeliskGeo?.dispose?.();
    this.obeliskGlowGeo?.dispose?.();
    this.obeliskMat?.dispose?.();
    this.obeliskGlowMat?.dispose?.();
  }
}
