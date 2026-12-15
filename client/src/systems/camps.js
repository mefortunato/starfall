// Client half of the camps system (shared/game/systems/camps.js): Brood camp markers on the minimap (a cleared camp is
// drawn hollow) and the camp boss's reflect shield, a glowing aura that shrinks as its small mobs die, with "Reflect N%"
// on its nameplate and target frame. The mobs and the boss themselves are drawn by the aliens view.
//
// Data: welcome.sys.camps { camps: [{ id, x, z, side, kind, n, a, b, r }] } and the `camp` message { id, n, a, b, r }
// (n starting mobs, a alive, b boss alien number or 0). The reflect share is shared/game/camps-data.js
// reflectFraction(a, n), the same function the match uses, so no per-tick data is needed.
//
// The Lure (N.5c, shared/game/systems/lure.js): the `lure` message { k: 'pull' | 'alert' | 'drop', v, a?, s?, why? } marks a
// pulled Vey "Lured" on its nameplate and target frame for the hold, and tells the caster when a neighbour noticed or the
// lured one gave up. The tether itself is the action's look (vfx-data.js ACTION_FX['basic.lure']); refusals arrive as the
// action engine's `err` with the reason text.
//
// Like the aliens half it wraps hud.drawMinimap (the minimap has no hook for systems) and, to put the reflect on the
// boss's target record, wraps the aliens system's targets() once all systems exist (onWelcome).

import * as THREE from 'three';
import { CAMPS, reflectFraction } from '../../../shared/game/camps-data.js';
import { ALIENS } from '../../../shared/game/aliens-data.js';

const AURA = {
  color: '#7fe6ff',     // a cool shield against the green Vey and the grass
  radius: 3.7,          // m at a full ring (shrinks with the reflect)
  minScale: 0.42,       // share of the radius left with one mob alive
  lift: 1.9,            // m above the boss's feet
  pulse: 0.05,
  viewRange: 260,       // m: the aura is drawn within this distance of the camera
};

const auraMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending,
  uniforms: { uColor: { value: new THREE.Color(AURA.color) }, uTime: { value: 0 }, uAlpha: { value: 1 } },
  vertexShader: `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vP = position;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uColor; uniform float uTime; uniform float uAlpha;
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.2);
      float hex = 0.5 + 0.5 * sin(vP.y * 9.0 + uTime * 1.6) * sin(vP.x * 9.0 - uTime * 1.1) * sin(vP.z * 9.0 + uTime * 0.7);
      // Polish (V.5): energy bands climbing the shell, and a bright contact rim where it meets the ground.
      float band = smoothstep(0.82, 1.0, 0.5 + 0.5 * sin(vP.y * 7.0 - uTime * 2.2));
      float gy = (vP.y + 0.5) * 7.0;
      float rim = exp(-gy * gy);
      float a = (0.07 + 0.75 * f + 0.16 * band * (0.3 + f) + 0.5 * rim) * (0.75 + 0.25 * hex) * uAlpha;
      gl_FragColor = vec4(uColor * (0.6 + 0.9 * f + 0.5 * rim + 0.25 * band), clamp(a, 0.0, 1.0));
    }`,
});

export default function camps(game) {
  const scene = game.scene;
  const root = new THREE.Group();
  root.name = 'camps';
  scene.add(root);
  const geo = new THREE.SphereGeometry(1, 28, 18);
  const mat = auraMaterial();

  const byId = new Map();       // id → { id, x, z, side, kind, n, a, b, aura }
  const lured = new Map();      // alien target id → performance.now() when its Lure hold ends
  const base = CAMPS.reflect.base;
  const pct = (c) => Math.round(reflectFraction(c.a, c.n, base) * 100);
  const cleared = (c) => c.b === 0 && c.a === 0;
  let t0 = performance.now();

  function setCamp(row) {
    let c = byId.get(row.id);
    if (!c) { c = { id: row.id, x: row.x ?? 0, z: row.z ?? 0, side: row.side ?? 0, kind: row.kind ?? 'open', n: 0, a: 0, b: 0, aura: null }; byId.set(c.id, c); }
    if (row.n !== undefined) { c.n = row.n; c.a = row.a; c.b = row.b; c.live = true; } // U.4: no `n` = a remembered site (no state known)
    return c;
  }

  const alienView = () => game.systems?.find((s) => s.id === 'aliens');

  // ---------------------------------------------------------------- the reflect label on the target frame and plate

  const al = { sys: null, orig: null };
  function wrapTargets() {
    const sys = alienView();
    if (!sys?.targets || al.sys) return;
    al.sys = sys; al.orig = sys.targets;
    sys.targets = function targets() {
      const out = al.orig.call(this);
      if (lured.size) {
        const now = performance.now();
        for (const r of out) {
          const until = lured.get(r.id);
          if (until === undefined) continue;
          if (now > until) { lured.delete(r.id); continue; }
          r.sub = r.sub ? `Lured · ${r.sub}` : 'Lured';
        }
      }
      for (const c of byId.values()) {
        if (!c.b) continue;
        const r = out.find((t) => t.id === `a${c.b}`);
        if (!r) continue;
        const p = pct(c);
        r.max = ALIENS[CAMPS.boss].hp;
        r.sub = p > 0 ? `Camp boss · shielded, ${c.a} of ${c.n} mobs left` : 'Camp boss · shield down';
        if (p > 0) r.name = `${r.name} · Reflect ${p}%`;
      }
      return out;
    };
  }

  // ---------------------------------------------------------------- the aura

  function auraFor(c) {
    if (c.aura) return c.aura;
    const m = new THREE.Mesh(geo, mat.clone());
    m.renderOrder = 6;
    m.visible = false;
    root.add(m);
    c.aura = m;
    return m;
  }

  function frame() {
    const t = (performance.now() - t0) / 1000;
    const view = alienView()?.debug?.ents;
    const cam = game.camera.position;
    for (const c of byId.values()) {
      const e = c.b && view ? view.get(c.b) : null;
      const k = reflectFraction(c.a, c.n, base) / base;   // 1 at a full ring, 0 with none
      if (!e || e.shown === false || k <= 0) { if (c.aura) c.aura.visible = false; continue; }
      const dx = e.x - cam.x, dz = e.z - cam.z;
      if (dx * dx + dz * dz > AURA.viewRange * AURA.viewRange) { if (c.aura) c.aura.visible = false; continue; }
      const m = auraFor(c);
      const target = AURA.radius * (AURA.minScale + (1 - AURA.minScale) * k);
      c.r = c.r === undefined ? target : c.r + (target - c.r) * Math.min(1, 6 * 0.016); // ease to the new size
      const s = c.r * (1 + AURA.pulse * Math.sin(t * 2.4 + c.b));
      m.position.set(e.x, e.y + AURA.lift, e.z);
      m.scale.setScalar(s);
      m.material.uniforms.uTime.value = t;
      m.material.uniforms.uAlpha.value = 0.55 + 0.45 * k;
      m.visible = true;
    }
  }

  // ---------------------------------------------------------------- minimap

  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  let patched = null;
  if (origDraw && hud.mctx) {
    patched = function patchedDraw() {
      origDraw.call(this);
      try { drawMinimap(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patched;
  }

  function drawMinimap(h) {
    const ctx = h.mctx, N = h.minimap.width;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const c of byId.values()) {
      const [x, y] = h.map(c.x, c.z, N);
      const r = 4.2, mem = !c.live || game.vision?.markState(c.x, c.z, 10) === 'mem', done = !mem && cleared(c);
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.lineWidth = 1.6;
      if (mem) { // U.4: out of vision a camp is only a remembered mark: no alive or cleared state, no shield arc
        ctx.globalAlpha = 0.55; ctx.strokeStyle = '#a89c84'; ctx.stroke(); ctx.globalAlpha = 1;
      } else if (done) { ctx.strokeStyle = '#9a9a8a'; ctx.stroke(); } else {
        ctx.fillStyle = c.a > 0 ? '#e8a13a' : '#7fe6ff';   // amber while a ring stands; cyan once only the boss is left
        ctx.fill();
        ctx.strokeStyle = '#2a1a06';
        ctx.stroke();
        if (c.a > 0 && c.b) { // a tiny shield arc: how much reflect is left
          ctx.beginPath();
          ctx.arc(x, y, r + 2.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * reflectFraction(c.a, c.n, base) / base);
          ctx.strokeStyle = '#7fe6ff'; ctx.lineWidth = 1.4; ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- system interface

  return {
    id: 'camps',

    onWelcome(data) {
      for (const row of data?.camps || []) setCamp(row);
      wrapTargets();
    },

    messages: {
      camp(msg) { setCamp(msg); wrapTargets(); },
      lure(msg) {
        if (typeof msg?.v !== 'string') return;
        const mine = msg.a === `p${game.myId}`;
        if (msg.k === 'pull') { lured.set(msg.v, performance.now() + (msg.s ?? CAMPS.lure.holdSeconds) * 1000); wrapTargets(); }
        else if (msg.k === 'drop') {
          lured.delete(msg.v);
          if (mine) game.hud?.toast(msg.why === 'far' ? 'Too far: the lured creature went home.' : 'The lured creature went home.', 'info', 2500);
        } else if (msg.k === 'alert' && mine) game.hud?.toast('A neighbour noticed the Lure!', 'alert', 2500);
      },
    },

    frame,

    /** For tests and the console: the camps as the client knows them. */
    lured: () => [...lured.keys()],
    list: () => [...byId.values()].map((c) => ({ id: c.id, x: c.x, z: c.z, side: c.side, kind: c.kind, n: c.n, a: c.a, b: c.b, reflect: pct(c) / 100, cleared: cleared(c) })),

    dispose() {
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw;
      if (al.sys && al.orig) al.sys.targets = al.orig;
      for (const c of byId.values()) c.aura?.material.dispose();
      geo.dispose(); mat.dispose();
      scene.remove(root);
      byId.clear();
    },
  };
}
