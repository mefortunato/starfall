// The practice yard's ring on screen: the wall (also solid for my own prediction) and a circle on the ground.

import * as THREE from 'three';
import { ringWalls } from '../../shared/game/duel-ring.js';
import { DUEL_UI as U } from './guard-ui-data.js';

export function yardRing(game) {
  const built = [];
  let walls = [];
  function dispose() {
    for (const w of walls) game.colliders.remove(w);
    walls = [];
    for (const m of built.splice(0)) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
  }
  function build(ring) {
    dispose();
    walls = ringWalls(ring, (x, z) => game.terrain.heightAt(x, z));
    const ground = (x, z) => game.terrain.heightAt(x, z);
    const wallMat = new THREE.MeshStandardMaterial({ color: U.wall.color, roughness: 0.85, metalness: 0.2, emissive: U.wall.glow });
    const lightMat = new THREE.MeshBasicMaterial({ color: U.wall.edge });
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); game.scene.add(m); built.push(m); return m; };
    for (const w of walls) {
      game.colliders.add(w);
      const height = w.top - w.y0, box = add(new THREE.BoxGeometry(w.hx * 2, height, w.hz * 2), wallMat);
      box.position.set(w.x, w.y0 + height / 2, w.z); box.rotation.y = w.yaw; box.castShadow = box.receiveShadow = true;
      const edge = add(new THREE.BoxGeometry(w.hx * 2, U.wall.edgeHeight, w.hz * 2.1), lightMat);
      edge.position.set(w.x, w.top + U.wall.edgeHeight / 2, w.z); edge.rotation.y = w.yaw;
    }
    // A thin circle on the ground, half way out: it shows distance and slope.
    const r = ring.r / 2, n = 72, pos = [], idx = [];
    for (let i = 0; i <= n; i++) for (const d of [0, U.floor.width]) {
      const a = i / n * Math.PI * 2, x = ring.x + Math.sin(a) * (r + d), z = ring.z + Math.cos(a) * (r + d);
      pos.push(x, ground(x, z) + 0.05, z);
    }
    for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    add(g, new THREE.MeshBasicMaterial({ color: U.floor.color, transparent: true, opacity: U.floor.opacity, side: THREE.DoubleSide, depthWrite: false }));
  }
  return { build, dispose };
}
