// Streams terrain chunks in and out around the player. Each chunk is generated on the
// client from the shared seed: no terrain data goes over the network.

import * as THREE from 'three';
import { CHUNK_SIZE, SEA_LEVEL } from '../../shared/constants.js';
import { hash2 } from '../../shared/terrain.js';
import { getQuality, viewRadiusFor } from './quality.js';

// View radius (chunks in each direction) and mesh detail (quads per chunk edge) come from the
// graphics preset; applyToGame() calls setDetail() when it changes.
const MAX_VIEW_RADIUS = 8;   // sizes the sea plane
const SHADOW_SLACK = 1.35;   // chunks within shadowExtent x this of the camera cast shadows
const BUILDS_PER_FRAME = 2;  // limits stutter while moving fast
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

    this.groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });

    // Shared prop geometry and materials (reused by every chunk).
    this.crystalGeo = new THREE.OctahedronGeometry(1, 0).scale(0.45, 1.6, 0.45).translate(0, 1.2, 0);
    this.spireGeo = new THREE.ConeGeometry(1, 1, 5).translate(0, 0.5, 0);
    this.obeliskGeo = new THREE.BoxGeometry(2, 16, 2).translate(0, 7, 0);
    this.obeliskGlowGeo = new THREE.BoxGeometry(2.08, 0.35, 2.08);
    this.crystalMats = [
      new THREE.MeshStandardMaterial({ color: '#7ff9ff', emissive: '#19c8e0', emissiveIntensity: 1.2, roughness: 0.2, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: '#ff8ff0', emissive: '#d0189f', emissiveIntensity: 1.1, roughness: 0.2, flatShading: true }),
    ];
    this.spireMat = new THREE.MeshStandardMaterial({ color: '#7a3e2a', roughness: 1, flatShading: true });
    this.obeliskMat = new THREE.MeshStandardMaterial({ color: '#16131f', metalness: 0.6, roughness: 0.35 });
    this.obeliskGlowMat = new THREE.MeshBasicMaterial({ color: '#ffb238' });

    // Acid sea: one large plane that follows the player.
    this.sea = new THREE.Mesh(
      new THREE.PlaneGeometry(CHUNK_SIZE * (MAX_VIEW_RADIUS * 2 + 4), CHUNK_SIZE * (MAX_VIEW_RADIUS * 2 + 4)).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: '#3fd99a', emissive: '#147a55', transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.4,
      }),
    );
    this.sea.position.y = SEA_LEVEL;
    scene.add(this.sea);
  }

  /** Changes draw distance and mesh detail; chunks are rebuilt or streamed on the next update(). */
  setDetail({ viewRadius = this.viewRadius, segments = this.segments, propRadius = this.propRadius, shadowExtent = this.shadowExtent } = {}) {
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

  update(pos) {
    const cx = Math.floor(pos.x / CHUNK_SIZE);
    const cz = Math.floor(pos.z / CHUNK_SIZE);
    this.sea.position.x = pos.x;
    this.sea.position.z = pos.z;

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
    const cx = Math.floor(pos.x / CHUNK_SIZE), cz = Math.floor(pos.z / CHUNK_SIZE);
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const key = `${cx + dx},${cz + dz}`;
        if (!this.chunks.has(key)) this.chunks.set(key, this.buildChunk(cx + dx, cz + dz));
      }
    }
  }

  buildChunk(cx, cz, props = true) {
    const t = this.terrain;
    const group = new THREE.Group();
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
    const SEGMENTS = this.segments;
    const step = CHUNK_SIZE / SEGMENTS;
    const n = SEGMENTS + 1;

    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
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
        t.colorAt(x, z, h, slope, col);
        // colorAt works in sRGB; the renderer expects linear vertex colors.
        colors[k] = col[0] ** 2.2; colors[k + 1] = col[1] ** 2.2; colors[k + 2] = col[2] ** 2.2;
      }
    }
    const indices = new Uint32Array(SEGMENTS * SEGMENTS * 6);
    let q = 0;
    for (let j = 0; j < SEGMENTS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        indices[q++] = a; indices[q++] = c; indices[q++] = b;
        indices[q++] = b; indices[q++] = c; indices[q++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const ground = new THREE.Mesh(geo, this.groundMat);
    ground.receiveShadow = true;
    ground.castShadow = true;
    group.add(ground);

    if (props) this.scatterProps(group, x0, z0);
    this.scene.add(group);
    return { cx, cz, group, ground, hasProps: props, props: group.children.filter((o) => o !== ground), casting: true };
  }

  /** Deterministic props: every player sees the same crystal in the same place. */
  scatterProps(group, x0, z0) {
    const t = this.terrain, seed = t.seed;
    const crystals = [[], []], spires = [], obelisks = [];
    const cells = CHUNK_SIZE / PROP_CELL;
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const gx = x0 / PROP_CELL + i, gz = z0 / PROP_CELL + j;
        const r = hash2(gx, gz, seed);
        const x = (gx + hash2(gx, gz, seed + 1)) * PROP_CELL;
        const z = (gz + hash2(gx, gz, seed + 2)) * PROP_CELL;
        const h = t.heightAt(x, z);
        if (h < SEA_LEVEL + 0.5) continue;
        const ci = t.cityInfluence(x, z);
        if (ci && ci.t > 0.05) continue; // cities bring their own props
        const s = hash2(gx, gz, seed + 3);
        const rot = hash2(gx, gz, seed + 4) * Math.PI * 2;

        if (r > 0.9985) { obelisks.push({ x, y: h - 1, z, s: 1, rot }); continue; }
        const w = t.weights(x, z);
        if (w.plains > 0.5 && r < 0.1) crystals[s < 0.5 ? 0 : 1].push({ x, y: h - 0.3, z, s: 0.7 + s * 1.6, rot });
        else if (w.high > 0.5 && r < 0.07) crystals[0].push({ x, y: h - 0.3, z, s: 1 + s * 2.2, rot });
        else if (w.wastes > 0.5 && r < 0.05) spires.push({ x, y: h - 0.5, z, s: 2 + s * 4, rot, tall: 6 + s * 14 });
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
    addInstanced(this.crystalGeo, this.crystalMats[0], crystals[0], (sc, it) => sc.setScalar(it.s));
    addInstanced(this.crystalGeo, this.crystalMats[1], crystals[1], (sc, it) => sc.setScalar(it.s));
    addInstanced(this.spireGeo, this.spireMat, spires, (sc, it) => sc.set(it.s, it.tall, it.s));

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
}
