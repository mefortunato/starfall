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
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, normalView, positionView, positionLocal, normalize, dot, clamp,
  pow, sin, smoothstep, exp, float,
} from 'three/tsl';
import { CAMPS, reflectFraction } from '../../../shared/game/camps-data.js';
import { ALIENS } from '../../../shared/game/aliens-data.js';
import { ARMOR_FAMILIES, PIECE_LABELS } from '../../../shared/game/items-data.js';

const AURA = {
  color: '#7fe6ff',     // a cool shield against the green Vey and the grass
  radius: 3.7,          // m at a full ring (shrinks with the reflect)
  minScale: 0.42,       // share of the radius left with one mob alive
  lift: 1.9,            // m above the boss's feet
  pulse: 0.05,
  crystals: [0.15, 1.35], // light of the boss's crystals: with its pack dead, and at a full ring
  viewRange: 260,       // m: the aura is drawn within this distance of the camera
};

const auraMaterial = () => {
  const uColor = uniform(new THREE.Color(AURA.color));
  const uTime = uniform(0);
  const uAlpha = uniform(1);
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
  });
  mat.userData.uniforms = { uColor, uTime, uAlpha };

  const evalAura = () => {
    const f = pow(float(1.0).sub(clamp(dot(normalize(normalView), normalize(positionView.negate())), 0.0, 1.0)), 2.2);
    const hex = float(0.5).add(
      sin(positionLocal.y.mul(9.0).add(uTime.mul(1.6)))
        .mul(sin(positionLocal.x.mul(9.0).sub(uTime.mul(1.1))))
        .mul(sin(positionLocal.z.mul(9.0).add(uTime.mul(0.7))))
        .mul(0.5),
    );
    const band = smoothstep(0.82, 1.0, float(0.5).add(sin(positionLocal.y.mul(7.0).sub(uTime.mul(2.2))).mul(0.5)));
    const gy = positionLocal.y.add(0.5).mul(7.0);
    const rim = exp(gy.mul(gy).negate());
    return { f, hex, band, rim };
  };

  mat.colorNode = Fn(() => {
    const { f, band, rim } = evalAura();
    return uColor.mul(float(0.6).add(f.mul(0.9)).add(rim.mul(0.5)).add(band.mul(0.25)));
  })();

  mat.opacityNode = Fn(() => {
    const { f, hex, band, rim } = evalAura();
    const a = float(0.07)
      .add(f.mul(0.75))
      .add(band.mul(0.16).mul(f.add(0.3)))
      .add(rim.mul(0.5))
      .mul(float(0.75).add(hex.mul(0.25)))
      .mul(uAlpha);
    return clamp(a, 0.0, 1.0);
  })();

  return mat;
};

export default function camps(game) {
  const scene = game.scene;
  const root = new THREE.Group();
  root.name = 'camps';
  scene.add(root);
  const geo = new THREE.SphereGeometry(1, 28, 18);

  const byId = new Map();       // id → { id, x, z, side, kind, n, a, b, aura }
  const lured = new Map();      // alien target id → performance.now() when its Lure hold ends
  const base = CAMPS.reflect.base;
  const pct = (c) => Math.round(reflectFraction(c.a, c.n, base) * 100);
  const cleared = (c) => c.b === 0 && c.a === 0;
  let t0 = performance.now();

  function setCamp(row) {
    let c = byId.get(row.id);
    if (!c) {
      c = {
        id: row.id, x: row.x ?? 0, z: row.z ?? 0, side: row.side ?? 0, kind: row.kind ?? 'open',
        tier: row.tier ?? 1, sig: row.sig ?? null, st: null, sk: 0, n: 0, a: 0, b: 0, aura: null,
      };
      byId.set(c.id, c);
    }
    if (row.tier !== undefined) c.tier = row.tier;
    if (row.sig !== undefined) c.sig = row.sig;
    if (row.st !== undefined) c.st = row.st;
    if (row.sk !== undefined) c.sk = row.sk;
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
    const m = new THREE.Mesh(geo, auraMaterial());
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
      e?.model?.kit?.setCharge(AURA.crystals[0] + (AURA.crystals[1] - AURA.crystals[0]) * k);   // its crystals go dark with its pack
      if (!e || e.shown === false || k <= 0) { if (c.aura) c.aura.visible = false; continue; }
      const dx = e.x - cam.x, dz = e.z - cam.z;
      if (dx * dx + dz * dz > AURA.viewRange * AURA.viewRange) { if (c.aura) c.aura.visible = false; continue; }
      const m = auraFor(c);
      const target = AURA.radius * (AURA.minScale + (1 - AURA.minScale) * k);
      c.r = c.r === undefined ? target : c.r + (target - c.r) * Math.min(1, 6 * 0.016); // ease to the new size
      const s = c.r * (1 + AURA.pulse * Math.sin(t * 2.4 + c.b));
      m.position.set(e.x, e.y + AURA.lift, e.z);
      m.scale.setScalar(s);
      m.material.userData.uniforms.uTime.value = t;
      m.material.userData.uniforms.uAlpha.value = 0.55 + 0.45 * k;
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
      // G.6: tier pips (1..3 dots below the diamond).
      const tier = Math.max(1, Math.min(3, c.tier ?? 1));
      ctx.fillStyle = mem ? '#a89c84' : done ? '#9a9a8a' : '#f7d378';
      ctx.globalAlpha = mem ? 0.65 : 0.95;
      for (let i = 0; i < tier; i++) {
        const px = x + (i - (tier - 1) / 2) * 3.1;
        ctx.beginPath();
        ctx.arc(px, y + r + 3.4, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- minimap marker tooltip (G.6)

  let tip = null;
  function ensureTip() {
    if (tip || typeof document === 'undefined') return tip;
    tip = document.createElement('div');
    tip.id = 'camp-tip';
    tip.style.cssText = 'position:fixed;display:none;pointer-events:none;z-index:50;background:rgba(12,16,22,0.92);border:1px solid rgba(232,161,58,0.55);border-radius:6px;padding:6px 9px;color:#e8eef5;font:12px/1.35 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,0.45);white-space:nowrap;';
    document.body.appendChild(tip);
    return tip;
  }

  function formatCampTip(c, mem, done) {
    const status = mem ? 'Remembered' : done ? 'Cleared' : c.a > 0 ? `Shield ${pct(c)}%` : 'Boss exposed';
    const head = `Brood Camp · Tier ${c.tier ?? 1} · ${status}`;
    const fam = c.sig ? (ARMOR_FAMILIES[c.sig.family]?.name ?? c.sig.family) : null;
    const pcs = c.sig?.pieces?.map((p) => PIECE_LABELS[p] ?? p).join(', ');
    const sigLine = fam && pcs ? `${fam}: ${pcs}` : '';
    const streakLine = c.sk > 0 && c.st != null ? `Clear streak: ${c.sk} (${c.st === game.myTeam ? 'ours' : 'enemy'})` : '';
    return [head, sigLine, streakLine].filter(Boolean).join('\n');
  }

  function onMapMove(e) {
    if (!hud?.minimap || !hud.map || !byId.size) return;
    const rect = hud.minimap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const N = hud.minimap.width;
    const mx = (e.clientX - rect.left) / rect.width * N;
    const my = (e.clientY - rect.top) / rect.height * N;
    const hitR = 11 * (N / rect.width);
    let best = null, bd = hitR;
    for (const c of byId.values()) {
      if (game.vision?.markState(c.x, c.z, 10) === 'unseen') continue;
      const [cx, cy] = hud.map(c.x, c.z, N);
      const d = Math.hypot(cx - mx, cy - my);
      if (d <= bd) { bd = d; best = c; }
    }
    const el = ensureTip();
    if (!el) return;
    if (!best) { el.style.display = 'none'; return; }
    const mem = !best.live || game.vision?.markState(best.x, best.z, 10) === 'mem';
    const done = !mem && cleared(best);
    el.textContent = formatCampTip(best, mem, done);
    el.style.whiteSpace = 'pre';
    el.style.display = 'block';
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX - el.offsetWidth - 12))}px`;
    el.style.top = `${Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY - el.offsetHeight - 8))}px`;
  }

  function onMapLeave() {
    if (tip) tip.style.display = 'none';
  }

  if (hud?.minimap?.addEventListener) {
    hud.minimap.addEventListener('mousemove', onMapMove);
    hud.minimap.addEventListener('mouseleave', onMapLeave);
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
    list: () => [...byId.values()].map((c) => ({
      id: c.id, x: c.x, z: c.z, side: c.side, kind: c.kind, tier: c.tier, sig: c.sig,
      streakTeam: c.st, streak: c.sk, n: c.n, a: c.a, b: c.b, reflect: pct(c) / 100, cleared: cleared(c),
    })),

    dispose() {
      if (hud?.minimap?.removeEventListener) {
        hud.minimap.removeEventListener('mousemove', onMapMove);
        hud.minimap.removeEventListener('mouseleave', onMapLeave);
      }
      if (tip) { tip.remove(); tip = null; }
      if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw;
      if (al.sys && al.orig) al.sys.targets = al.orig;
      for (const c of byId.values()) c.aura?.material.dispose();
      geo.dispose();
      scene.remove(root);
      byId.clear();
    },
  };
}
