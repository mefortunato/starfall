// Dusk sky dome with stars, a sun glow and a ringed gas giant on the horizon.

import * as THREE from 'three';

export const HORIZON = new THREE.Color('#dc8668');                              // peach: sky horizon and aerial-perspective fog
export const SUN_DIR = new THREE.Vector3(0.62, 0.36, -0.5).normalize();         // ~24 deg: late-dusk golden hour

export function createSky(scene) {
  const root = new THREE.Group();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color('#120a2b') },
        mid: { value: new THREE.Color('#5a2a6e') },
        horizon: { value: HORIZON },
        sunDir: { value: SUN_DIR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top, mid, horizon, sunDir;
        varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.22, h));
          col = mix(col, top, smoothstep(0.2, 0.7, h));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.75, 0.5) * (pow(s, 600.0) * 4.0 + pow(s, 24.0) * 0.45 + pow(s, 4.0) * 0.12);
          vec3 cell = floor(d * 350.0);
          float star = step(0.9975, hash(cell)) * smoothstep(0.15, 0.6, h);
          col += star * (0.6 + 0.4 * hash(cell + 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  dome.renderOrder = -2;
  root.add(dome);

  // Gas giant with a ring, made from a procedural banded texture.
  const canvas = document.createElement('canvas');
  canvas.width = 16; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const bands = ['#7b5fb8', '#a17ed6', '#6a4aa0', '#c79bd9', '#8a6cc4', '#5a3f91', '#b58fd8'];
  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = bands[(y * 7 + (y >> 4)) % bands.length];
    ctx.fillRect(0, y, 16, 8 + (y % 3) * 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const planet = new THREE.Group();
  planet.add(new THREE.Mesh(
    new THREE.SphereGeometry(110, 48, 32),
    new THREE.MeshLambertMaterial({ map: tex, fog: false, emissive: '#2a1240' }),
  ));
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(150, 235, 96),
    new THREE.MeshBasicMaterial({ color: '#f1c9a0', transparent: true, opacity: 0.4, side: THREE.DoubleSide, fog: false, depthWrite: false }),
  );
  ring.rotation.x = Math.PI / 2 - 0.25;
  planet.add(ring);
  planet.position.set(-420, 260, -520);
  planet.rotation.z = 0.35;
  root.add(planet);

  scene.add(root);
  return {
    // The sky stays centred on the camera so it always looks infinitely far away.
    update(camera) { root.position.copy(camera.position); },
  };
}
