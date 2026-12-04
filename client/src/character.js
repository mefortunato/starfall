// A simple low-poly armored explorer built from boxes, with a procedural walk cycle.
// The model faces +Z; group.rotation.y is the facing angle.

import * as THREE from 'three';

const suitMat = new THREE.MeshStandardMaterial({ color: '#8d93a8', metalness: 0.1, roughness: 0.6 });
const darkMat = new THREE.MeshStandardMaterial({ color: '#3a3d4c', metalness: 0.1, roughness: 0.8 });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function makeLabel(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 128, 32);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(2.8, 0.7, 1);
  sprite.position.y = 2.75;
  return sprite;
}

export class Character {
  constructor(color, name) {
    const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.4 });
    this.accent = accent;
    this.group = new THREE.Group();
    const body = new THREE.Group();
    this.body = body;
    this.group.add(body);

    body.add(box(0.72, 0.8, 0.42, suitMat, 0, 1.38, 0));          // torso
    body.add(box(0.5, 0.3, 0.06, accent, 0, 1.5, 0.23));          // chest plate
    body.add(box(0.6, 0.22, 0.38, darkMat, 0, 0.92, 0));          // belt
    body.add(box(0.5, 0.6, 0.28, darkMat, 0, 1.42, -0.34));       // backpack
    body.add(box(0.06, 0.45, 0.04, accent, 0, 1.42, -0.49));      // backpack glow strip
    const head = new THREE.Group();
    head.position.y = 1.98;
    head.add(box(0.46, 0.46, 0.46, suitMat));
    head.add(box(0.38, 0.14, 0.06, accent, 0, 0.03, 0.23));       // visor
    head.add(box(0.05, 0.22, 0.05, darkMat, 0.2, 0.32, -0.1));    // antenna
    body.add(head);

    const limb = (x, y, w, h, mat) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.add(box(w, h, w, mat, 0, -h / 2, 0));
      body.add(pivot);
      return pivot;
    };
    this.legL = limb(-0.18, 0.92, 0.24, 0.92, suitMat);
    this.legR = limb(0.18, 0.92, 0.24, 0.92, suitMat);
    this.armL = limb(-0.48, 1.72, 0.18, 0.76, suitMat);
    this.armR = limb(0.48, 1.72, 0.18, 0.76, suitMat);

    if (name) this.group.add(makeLabel(name, color));
    this.phase = 0;
    this.time = 0;
  }

  /** speed: horizontal speed in units/s; airborne: true while jumping/falling. */
  animate(dt, speed, airborne) {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 12);
    let legA = 0, armA = 0, bob = 0, lean = 0;
    if (airborne) {
      legA = 0.5; armA = -0.9;
    } else if (speed > 0.5) {
      this.phase += dt * (3 + speed * 0.75);
      const amp = Math.min(speed / 8, 1.3) * 0.65;
      legA = Math.sin(this.phase) * amp;
      armA = -legA * 0.8;
      bob = Math.abs(Math.cos(this.phase)) * 0.06 * Math.min(speed / 8, 1.5);
      lean = Math.min(speed / 16, 1) * 0.2;
    } else {
      bob = Math.sin(this.time * 2) * 0.015;
    }
    const lerp = (a, b) => a + (b - a) * k;
    this.legL.rotation.x = lerp(this.legL.rotation.x, legA);
    this.legR.rotation.x = lerp(this.legR.rotation.x, airborne ? -0.3 : -legA);
    this.armL.rotation.x = lerp(this.armL.rotation.x, armA);
    this.armR.rotation.x = lerp(this.armR.rotation.x, airborne ? armA : -armA);
    this.body.position.y = lerp(this.body.position.y, bob);
    this.body.rotation.x = lerp(this.body.rotation.x, lean);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) o.geometry.dispose();
      if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); }
    });
    this.accent.dispose();
  }
}
