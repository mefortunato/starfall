// Client half of the profession extras (shared/game/systems/extras.js, DESIGN §17.20): the charge bar with its moves, and what the
// moves look like. The match decides everything; windups arrive as ordinary `swing` messages (systems/guard.js draws the body),
// everything else as `extra` { k }. `extras-ui-data.js` holds the looks.
//
// game.extraKit: { info(prof) → its EXTRAS entry, mine() → { prof, rank, charge } } for the yard's panel.

import * as THREE from 'three';
import './extras.css';
import { TEAMS } from '../../../shared/game/data.js';
import { EXTRAS, EXTRA_FX as FX, ACTION_BY_ID } from '../../../shared/game/extras-data.js';
import { WEAPONS } from '../../../shared/game/data.js';
import { tierOfWeapon } from '../../../shared/game/units-data.js';
import { EXTRAS_UI as U } from '../extras-ui-data.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';
import { spareSize } from '../../../shared/game/arsenal.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => v ** 2.2); };

export default function extras(game) {
  let on = false, state = [0, 0, 0, 0], shown = '', clock = 0;
  const running = [];                    // { until, every, next, draw } looks that last
  const vfx = () => game.effects.vfx, mine = () => `p${game.myId}`;
  const say = (text, tone) => game.guardCtl?.say(text, tone);
  const ground = (x, z) => game.terrain.heightAt(x, z);
  const prof = () => (game.duelExtras ? game.duelExtras[0]?.prof : game.prof ?? game.roster.get(game.myId)?.prof) ?? null;
  const last = (seconds, every, draw) => running.push({ until: clock + seconds, every, next: clock, draw });

  // ---------------------------------------------------------------- the bar

  const bar = h('div'), charge = h('div', 'xb-charge'), fill = h('i'), label = h('span'), moves = h('div', 'xb-moves'), ill = h('span', 'xb-ill');
  bar.id = 'extra-bar'; bar.hidden = true;
  moves.style.display = 'contents';
  charge.append(fill, label); bar.append(charge, moves, ill);

  const guns = () => (game.soldier.arsenal?.items ?? []).filter((w) => WEAPONS[w].mag);
  function build(E, id, rank) {
    bar.style.setProperty('--extra', U.colors[id] ?? '#7fe9ff');
    const acts = E.actions.slice(0, rank);
    charge.replaceChildren(fill, ...acts.filter(Boolean).map((a) => { const u = h('u'); u.style.left = `${ACTION_BY_ID[a].charge}%`; return u; }), label);
    const gunKeys = E.ammo && game.duelExtras ? U.gunKeys.map(([key, name]) => { const e = h('span', 'xb-move ok'); e.dataset.price = 0; e.append(h('kbd', null, key), h('span', null, name)); return e; }) : [];
    moves.replaceChildren(...gunKeys, ...acts.map((a, i) => {
      if (!a) { const e = h('span', 'xb-move ok', E.ranks[i].name); e.title = E.ranks[i].text; e.dataset.price = 0; return e; }        // no button: it is simply there
      const e = h('span', 'xb-move'), rec = ACTION_BY_ID[a];
      e.title = rec.desc; e.dataset.price = rec.charge;
      if (game.duelExtras) e.append(h('kbd', null, U.keys[i].label));
      e.append(h('span', null, rec.name), h('em', null, String(rec.charge)));
      return e;
    }));
  }
  function render() {
    const [n, rank, doses, slowed] = state, id = prof(), E = EXTRAS[id], has = !!E && rank > 0, key = `${id}/${rank}/${!!game.duelExtras}`;
    bar.hidden = game.mode !== 'soldier' || (!has && !doses && !slowed);
    document.body.classList.toggle('poisoned', doses > 0 && game.soldier.alive);
    if (has && key !== shown) build(E, id, rank);
    shown = has ? key : '';
    charge.hidden = !has; if (!has) moves.replaceChildren();
    if (E?.ammo) {          // the Deadeye counts rounds, not charge
      const a = game.soldier.arsenal, w = a && (WEAPONS[a.cur]?.mag ? a.cur : a.items.find((x) => WEAPONS[x].mag)), left = w && a.reserve ? Math.floor(a.reserve[w] ?? 0) : 0;
      fill.style.width = `${w && a.reserve ? Math.min(100, left / spareSize(a, w) * 100) : 0}%`;
      label.textContent = w ? `${WEAPONS[w].name} ${a.ammo[w]} · ${left}` : U.text.noGun;
      charge.classList.toggle('dry', !!w && !left && !a.ammo[w]);
    } else { fill.style.width = `${n}%`; label.textContent = `${U.text.charge} ${n}`; charge.classList.remove('dry'); }
    for (const e of moves.children) e.classList.toggle('ok', n >= +e.dataset.price);
    ill.textContent = [doses ? U.text.doses(doses) : '', slowed > 0 ? U.text.slowed : ''].filter(Boolean).join(' · ');
  }

  // ---------------------------------------------------------------- the looks

  /** Where someone's left hand is, about. */
  const hand = (id) => {
    const p = game.posOf(id); if (!p) return null;
    const me = id === mine() && !game.soldier.rig.thirdPerson, yaw = id === mine() ? game.soldier.yaw : (game.bodyOf(id)?.character?.group?.rotation.y ?? 0) - Math.PI, k = me ? 0.45 : 0.35;
    return [p[0] - Math.sin(yaw) * 0.5 - Math.cos(yaw) * k, p[1] - (me ? 0.3 : 0.1), p[2] - Math.cos(yaw) * 0.5 + Math.sin(yaw) * k];
  };
  /** Marks a cone on the ground for `dur` s: where the Shockwave will go. */
  function cone(p, yaw, range, arc, dur, color) {
    const c = rgb(color), at = (a, r) => { const x = p[0] - Math.sin(yaw + a) * r, z = p[2] - Math.cos(yaw + a) * r; return [x, ground(x, z) + 0.08, z]; };
    const line = (a, b, w) => vfx().strip(...a, ...b, dur, w, 0, 0, 0.6, c, 1.3, 0.9);
    for (const s of [-1, 1]) for (let r = 0.8; r < range - 0.1; r += 1.3) line(at(arc * s, r), at(arc * s, Math.min(range, r + 1.3)), 0.06);
    for (let i = 0; i < 6; i++) line(at(arc * (i / 3 - 1), range), at(arc * ((i + 1) / 3 - 1), range), 0.08);
  }
  const DRAW = {
    slam(m) {
      const p = game.posOf(m.a); if (!p) return;
      const F = U.fault, S = FX.shockwave, V = vfx(), dust = rgb('#8c7e68'), hot = rgb(U.colors.aegis);
      // a fault line that runs out through the ground, row after row
      for (let r = 0; r < F.rows; r++) {
        const d = S.range * (r + 1) / F.rows, n = V.n(F.puffs / F.rows), sp = V.n(F.sparks / F.rows), delay = r * 0.028;
        for (let i = 0; i < n + sp; i++) {
          const a = m.y + V.r(-S.arc, S.arc), x = p[0] - Math.sin(a) * d, z = p[2] - Math.cos(a) * d, y = ground(x, z) + 0.1;
          if (i < n) V.put(V.smoke, x, y, z, -Math.sin(a) * 1.5, V.r(0.8, 2.4), -Math.cos(a) * 1.5, V.r(0.6, 1.1), 0.35, 1.3, dust, 1, 0.55, 1, 2, 0, 2, delay);
          else V.put(V.glow, x, y, z, -Math.sin(a) * 3, V.r(F.rise[0], F.rise[1]), -Math.cos(a) * 3, V.r(0.3, 0.7), 0.1, 0.02, hot, 1.6, 1, 16, 0.6, 1.8, 1, delay);
        }
        const L = (a) => { const x = p[0] - Math.sin(a) * d, z = p[2] - Math.cos(a) * d; return [x, ground(x, z) + 0.14, z]; };
        for (let i = 0; i < 4; i++) V.strip(...L(m.y + S.arc * (i / 2 - 1)), ...L(m.y + S.arc * ((i + 1) / 2 - 1)), 0.2, 0.16, 0, 0, -0.6, hot, 1.5, 0.9, delay);
      }
      sfx.extra('slam', p);
      game.guardCtl?.punch(-0.03, 0, 0.012);
      for (const [id, n, s] of m.hit) {
        const v = game.posOf(id); if (!v) continue;
        if (id === mine()) { game.guardCtl?.punch(0.07, 0, 0.05); if (s) say(U.text.slammed, 'bad'); }
        if (m.a === mine()) { game.combatText.onHit({ a: m.a, v: id, w: 'blade', r: 1, n }); game.hud.hitmarker(false, false); if (s) say(U.text.slamHit, 'good'); }
        if (s) { game.guardCtl?.stagger(id, s); V.stun(v); }
      }
    },
    hook(m) {
      const C = U.chain, V = vfx(), c = rgb(U.colors.aegis), from = hand(m.a); if (!from) return;
      const p = game.posOf(m.a), yaw = m.a === mine() ? game.soldier.yaw : (game.bodyOf(m.a)?.character?.group?.rotation.y ?? 0) - Math.PI;
      const far = [p[0] - Math.sin(yaw) * FX.chain.range, p[1], p[2] - Math.cos(yaw) * FX.chain.range];
      const start = clock;
      last(m.r === 'hit' ? C.lasts : 0.3, C.every, () => {
        const a = hand(m.a), v = m.v ? game.posOf(m.v) : null, b = v || far; if (!a) return;
        const reach = m.r === 'hit' ? Math.min(1, (clock - start) / 0.06 + 0.4) : Math.max(0.05, 1 - Math.abs((clock - start) / 0.15 - 1)), len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * reach, n = Math.max(2, Math.round(len / C.link)), sag = C.sag * (1 - reach * 0.8);
        const at = (i) => { const u = i / n * reach; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - Math.sin(i / n * Math.PI) * sag, a[2] + (b[2] - a[2]) * u]; };
        for (let i = 0; i < n; i++) { const q = at(i + 0.12), w = at(i + 0.88); V.strip(...q, ...w, C.every * 1.6, i % 2 ? C.width : C.width * 1.7, 0, 0, 0, i % 2 ? c : rgb('#fff0d0'), 1.2, 1); }
        V.put(V.glow, ...at(n), 0, 0, 0, C.every * 1.6, 0.3, 0.3, c, 1.5, 0.9);
      });
      sfx.extra('chain', p);
      const v = m.v && game.posOf(m.v);
      if (v && m.r === 'hit') { V.slashHit(v, yaw + Math.PI, false, U.colors.aegis); if (m.v === mine()) { game.guardCtl?.punch(0.05, 0, -0.04); say(U.text.hooked, 'bad'); } }
      if (v && m.r === 'guard') { V.clash(v, yaw, false, U.colors.aegis); sfx.guard('soft', v); if (m.v === mine()) say(U.text.stoppedHook, 'good'); }
      if (m.a === mine()) say(U.text[{ hit: 'caught', guard: 'blocked', miss: 'missed' }[m.r]], m.r === 'hit' ? 'good' : 'bad');
    },
    back(m) {
      const a = game.posOf(m.a), v = game.posOf(m.v); if (!a || !v) return;
      vfx().beam(a, v, U.colors.aegis, 0.16, 0.05, -0.5, 1.6);
      if (m.a === mine()) game.combatText.onHit({ a: m.a, v: m.v, w: 'blade', r: 1, n: m.n });
    },
    coat(m) {
      const b = game.guardCtl?.body(m.a), p = game.posOf(m.a); if (!p) return;
      if (b) { b.coatUntil = performance.now() + m.s * 1000; b.coat = U.colors.lifewright; }
      for (let i = 0, V = vfx(); i < V.n(16); i++) V.put(V.glow, p[0] + V.r(-0.4, 0.4), p[1] + V.r(-0.2, 0.5), p[2] + V.r(-0.4, 0.4), V.r(-0.5, 0.5), V.r(0.4, 1.8), V.r(-0.5, 0.5), V.r(0.3, 0.7), 0.12, 0.02, rgb(U.colors.lifewright), 1.4, 1, 3, 1);
      sfx.extra('coat', p);
    },
    dose(m) {
      const b = game.guardCtl?.body(m.v), p = game.posOf(m.v); if (!p) return;
      if (b) { b.dosed = performance.now() + m.s * 1000; b.doses = m.n; }
      for (let i = 0, V = vfx(); i < V.n(6 + 4 * m.n); i++) V.put(V.glow, p[0], p[1] + 0.1, p[2], V.r(-2.4, 2.4), V.r(0, 3), V.r(-2.4, 2.4), V.r(0.25, 0.6), 0.13, 0.02, rgb(U.colors.lifewright), 1.5, 1, 9, 1.2, 1.4, 1);
      sfx.extra('dose', p);
    },
    vial(m) {
      const a = hand(m.a), [x, y, z] = m.at, C = U.cloud, V = vfx(), c = rgb(U.colors.lifewright), dark = rgb(C.dark); if (!a) return;
      // the throw: an arc that lands when the cloud opens
      const g = 14, vy = (y - a[1]) / m.f + g * m.f / 2;
      V.put(V.glow, ...a, (x - a[0]) / m.f, vy, (z - a[2]) / m.f, m.f, 0.3, 0.26, c, 1.6, 1, g, 0.001, 1.2, 1);
      V.put(V.glow, ...a, (x - a[0]) / m.f, vy, (z - a[2]) / m.f, m.f, 0.22, 0.18, rgb('#ffffff'), 1.4, 1, g, 0.001);
      sfx.extra('vial', a);
      const open = clock + m.f;
      let burst = false;
      last(m.f + m.s - 0.5, C.every, () => {
        if (clock < open) return;
        if (!burst) {
          burst = true; sfx.extra('burst', [x, y + 0.5, z]);
          V.plate(V.ring, x, y + 0.1, z, 0, 1, 0, m.s, m.r, m.r, 0, 0.05, c, 0.8);
          for (let i = 0; i < V.n(24); i++) { const k = V.r(0, 6.283), s = V.r(2, 7); V.put(V.glow, x, y + 0.2, z, Math.cos(k) * s, V.r(1, 5), Math.sin(k) * s, V.r(0.3, 0.6), 0.1, 0.02, c, 1.5, 1, 12, 1, 1.4, 1); }
        }
        for (let i = 0; i < V.n(C.puffs); i++) {
          const k = V.r(0, 6.283), d = m.r * Math.sqrt(V.r(0, 1)) * 0.92, px = x + Math.cos(k) * d, pz = z + Math.sin(k) * d;
          V.put(V.smoke, px, ground(px, pz) + 0.25, pz, -Math.sin(k) * 0.8, C.rise * V.r(0.4, 1.4), Math.cos(k) * 0.8, C.life, C.size[0], C.size[1], i % 2 ? dark : c, 1, C.alpha, 0, 1, 0, 2);
        }
      });
    },
  };

  /** A streak from where a leap was to where it is, and dust where it ends. */
  function leap(m) {
    if (m.r === 'miss') { if (m.a === mine()) say(U.text.noVault, 'bad'); return; }
    const V = vfx(), c = rgb(U.colors.ravager), W = U.vault, FL = FX.vault, dust = rgb('#8c7e68'), start = clock, me = m.a === mine();
    const at = (k) => [m.f[0] + (m.to[0] - m.f[0]) * k, m.f[1] + (m.to[1] - m.f[1]) * k + FL.rise * 4 * k * (1 - k), m.f[2] + (m.to[2] - m.f[2]) * k];
    if (me) {
      let k = 0;
      game.soldier.carry = (dt) => {
        const was = k, S = game.soldier;
        k = Math.min(1, k + dt / m.s);
        S.pos.fromArray(at(k)); S.yaw += m.u * (k - was);
        if (k >= 1) { S.onGround = true; game.guardCtl?.punch(0.03, 0, 0); return false; }
        return true;
      };
    }
    let before = 0;
    last(m.s, W.every, () => {
      const k = Math.min(1, (clock - start) / m.s), a = at(before), b = at(k);
      before = k;
      if (!me || game.soldier.rig.thirdPerson) for (const h0 of [0.5, 1, 1.5]) V.strip(a[0], a[1] + h0, a[2], b[0], b[1] + h0, b[2], W.lasts, W.width * 0.3, 0, 0, -0.8, c, 1.2, 0.5);
    });
    for (const [p, delay] of [[m.f, 0], [m.to, m.s]]) for (let i = 0; i < V.n(10); i++) { const a = V.r(0, 6.283), s = V.r(1, 3); V.put(V.smoke, p[0], p[1] + 0.15, p[2], Math.cos(a) * s, V.r(0.2, 0.9), Math.sin(a) * s, V.r(0.4, 0.8), 0.25, 0.9, dust, 1, 0.45, 0, 2, 0, 2, delay); }
    sfx.extra('vault', m.f);
    if (me) say(U.text.vaulted, 'good'); else if (m.v === mine()) say(U.text.leapt, 'bad');
  }
  function veil(m) {
    const n = +m.a.slice(1), p = game.posOf(m.a), V = vfx(), c = rgb(U.colors.ravager), me = m.a === mine();
    game.systems.find((s) => s.id === 'inventory')?.ghost?.(n, m.s);
    if (me) document.body.classList.toggle('veiled', m.s > 0);
    if (!p) return;
    for (let i = 0; i < V.n(18); i++) V.put(V.glow, p[0] + V.r(-0.4, 0.4), p[1] + V.r(-0.9, 0.6), p[2] + V.r(-0.4, 0.4), V.r(-0.8, 0.8), V.r(-0.2, 1.4), V.r(-0.8, 0.8), V.r(0.25, 0.6), 0.1, 0.02, c, 1.2, 0.8, 0, 1.5);
    if (m.s) sfx.extra('veil', p);
    if (me) say(m.s ? U.text.veiled : U.text.unveiled, m.s ? 'good' : 'bad');
  }

  /** A planted Standard: pole, spearhead and a waving cloth in its side's colour, a ring on the ground as far as it reaches. */
  const banners = new Map();
  function raise(m) {
    lowerBanner(m.b);
    const B = U.banner, g = new THREE.Group(), color = TEAMS[m.m].color, own = m.m === game.team, [w, hgt] = B.cloth, H = FX.standard.height;
    const metal = new THREE.MeshStandardMaterial({ color: '#c9b98a', roughness: 0.5, metalness: 0.2 }), cloth = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.8, side: THREE.DoubleSide });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(B.pole, B.pole, H, 8).translate(0, H / 2, 0), metal), tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.34, 6).translate(0, H + 0.15, 0), metal), bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, w + 0.2, 6).rotateZ(Math.PI / 2).translate(0, H - 0.12, 0.05), metal);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt, 6, 8).translate(0, H - 0.12 - hgt / 2, 0.06), cloth), rest = flag.geometry.attributes.position.array.slice();
    // a swallow tail
    for (let i = 0; i < rest.length; i += 3) if (rest[i + 1] < H - 0.12 - hgt + 0.01) rest[i + 1] += 0.3 * (1 - Math.abs(rest[i]) / (w / 2));
    const ring = new THREE.Mesh(new THREE.RingGeometry(m.r - 0.09, m.r, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: own ? U.colors.herald : '#ff5a36', transparent: true, opacity: B.ring, depthWrite: false }));
    const P = ring.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) P.setY(i, ground(m.at[0] + P.getX(i), m.at[2] + P.getZ(i)) - m.at[1] + 0.09);
    g.position.fromArray(m.at);
    g.rotation.y = game.soldier.yaw;
    g.traverse((o) => { o.castShadow = o.isMesh && o !== ring; });
    g.add(pole, tip, bar, flag); game.scene.add(g); ring.position.copy(g.position); game.scene.add(ring);
    banners.set(m.b, { g, ring, flag, rest, m, born: clock, height: H, own });
    const V = vfx(), c = rgb(U.colors.herald);
    V.plate(V.ring, m.at[0], m.at[1] + 0.12, m.at[2], 0, 1, 0, 0.6, 0.5, m.r, 0, 0.12, c, 0.9);
    for (let i = 0; i < V.n(18); i++) { const a = V.r(0, 6.283), s = V.r(1, 4); V.put(V.glow, m.at[0], m.at[1] + 0.2, m.at[2], Math.cos(a) * s, V.r(1, 5), Math.sin(a) * s, V.r(0.4, 0.8), 0.1, 0.02, c, 1.5, 1, 9, 1, 1.4, 1); }
    sfx.extra('banner', m.at);
  }
  function lowerBanner(id, why) {
    const b = banners.get(id);
    if (!b) return;
    banners.delete(id);
    for (const o of [b.g, b.ring]) { game.scene.remove(o); o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose?.(); }); }
    if (!why) return;
    sfx.extra('furl', b.m.at);
    if (why === 'down' && b.m.a === mine()) say(U.text.furled, 'bad');
  }
  function wave(b) {
    const A = b.flag.geometry.attributes.position, R = b.rest, top = b.height - 0.12, t = clock * U.banner.wave;
    for (let i = 0; i < R.length; i += 3) { const k = (top - R[i + 1]) / U.banner.cloth[1]; A.array[i] = R[i]; A.array[i + 1] = R[i + 1]; A.array[i + 2] = R[i + 2] + Math.sin(t - k * 4 + R[i] * 2.5) * 0.11 * k; }
    A.needsUpdate = true;
    b.g.scale.y = Math.min(1, 0.05 + (clock - b.born) * 6);
  }

  function rooted(m) {
    const a = game.posOf(m.a), v = m.v && game.posOf(m.v), V = vfx(), c = rgb(U.colors.herald);
    if (!v) { if (m.a === mine()) say(U.text.noHold, 'bad'); return; }
    if (a) V.beam(a, v, U.colors.herald, 0.2, 0.05, -0.5, 1.6);
    sfx.extra('hold', v);
    // rings that close around the legs, and stay
    last(m.s, U.hold.every, () => {
      const p = game.posOf(m.v); if (!p) return;
      const y = ground(p[0], p[2]);
      for (let i = 0; i < U.hold.rings; i++) V.plate(V.ring, p[0], y + 0.12 + i * 0.32, p[2], 0, 1, 0, U.hold.every * 1.8, 0.62, 0.55, 0, 0.12, c, 0.9);
    });
    if (m.v === mine()) say(U.text.held, 'bad'); else if (m.a === mine()) say(U.text.holds, 'good');
  }
  function compelled(m) {
    const own = m.m === game.team, c = rgb(own ? U.colors.herald : '#ff5a36'), V = vfx();
    last(m.s, U.thrall.every, () => {
      const p = game.posOf(m.v); if (!p) return;
      V.plate(V.ring, p[0], ground(p[0], p[2]) + 0.12, p[2], 0, 1, 0, U.thrall.every * 1.3, 1.1, 1.2, 0, 0.1, c, 0.9);
      V.put(V.glow, p[0], p[1] + 0.9, p[2], 0, 0.5, 0, U.thrall.every * 1.4, 0.24, 0.1, c, 1.5, 0.9);
    });
    const p = game.posOf(m.v); if (p) sfx.extra('command', p);
    if (m.a === mine()) say(U.text.compelled, 'good');
  }
  Object.assign(DRAW, {
    vault: leap, veil, banner: raise, furl: (m) => lowerBanner(m.b, m.r), hold: rooted, compel: compelled,
    blood(m) { const a = game.posOf(m.a), v = game.posOf(m.v); if (a && v) vfx().beam(v, a, U.colors.ravager, 0.18, 0.05, -0.5, 1.5); },
  });

  // ---- the beast's leap and cry, the Tripwires

  const wires = new Map();
  function wire(m) {
    unwire(m.w);
    const own = m.m === game.team, color = own ? U.colors.dronewright : '#ff5a36', g = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.1, 8).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: '#39424c', roughness: 0.5, metalness: 0.4 }));
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6).translate(0, 0.13, 0), new THREE.MeshBasicMaterial({ color }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(FX.tripwire.radius - 0.05, FX.tripwire.radius, 40).rotateX(-Math.PI / 2).translate(0, 0.07, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
    g.add(shell, light, ring); g.position.fromArray(m.at); game.scene.add(g);
    wires.set(m.w, { g, light, ring, armed: clock + m.s });
    sfx.extra('wire', m.at);
  }
  function unwire(id) {
    const w = wires.get(id);
    if (!w) return;
    wires.delete(id); game.scene.remove(w.g);
    w.g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }
  Object.assign(DRAW, {
    wire, unwire: (m) => unwire(m.w),
    trip(m) {
      const v = game.posOf(m.v);
      game.effects.explosion([m.at[0], m.at[1] + 0.3, m.at[2]], 2); sfx.boom(m.at);
      if (m.a === mine()) { game.combatText.onHit({ a: m.a, v: m.v, w: 'blade', r: 1, n: m.n }); say(U.text.tripped, 'good'); }
      if (m.v === mine()) { game.guardCtl?.punch(0.06, 0, 0.04); say(U.text.stepped, 'bad'); }
      if (v && m.s) game.guardCtl?.stagger(m.v, m.s);
    },
    crouch(m) {
      const p = game.posOf(m.b), V = vfx(), bad = m.v === mine(), c = rgb(bad ? '#ff5a36' : U.colors.beastcaller);
      if (p) sfx.extra('growl', p);
      if (bad) say(U.text.crouch, 'bad');
      last(m.s, 0.06, () => {        // whom it means to jump
        const b = game.posOf(m.b), v = game.posOf(m.v); if (!b || !v) return;
        V.strip(b[0], ground(b[0], b[2]) + 0.12, b[2], v[0], ground(v[0], v[2]) + 0.12, v[2], 0.09, 0.1, 0, 0, -0.5, c, 1.3, 0.8);
        V.plate(V.ring, v[0], ground(v[0], v[2]) + 0.1, v[2], 0, 1, 0, 0.09, 1, 0.9, 0, 0.1, c, 0.8);
      });
    },
    pin(m) {
      const v = m.v && game.posOf(m.v); if (!v) return;
      if (m.r === 'guard') { vfx().clash(v, 0, true, U.colors.beastcaller); sfx.guard('clash', v); if (m.v === mine()) say(U.text.fended, 'good'); return; }
      vfx().slashHit(v, 0, true, U.colors.beastcaller); sfx.impact(true, v);
      if (m.s) { game.guardCtl?.stagger(m.v, m.s); vfx().stun(v); }
      if (m.v === mine()) { game.guardCtl?.punch(0.09, 0, 0.05); say(U.text.pinned, 'bad'); } else if (ownPet(m.b)) say(U.text.pins, 'good');
    },
    cry(m) {
      const p = game.posOf(m.b), V = vfx(), own = ownPet(m.b), c = rgb(own ? U.colors.beastcaller : '#ff5a36'); if (!p) return;
      const y = ground(p[0], p[2]) + 0.12;
      if (m.s) { game.systems.find((s) => s.id === 'pets')?.cry?.(m.b, m.s + 0.4); sfx.extra('gather', p); V.plate(V.ring, p[0], y, p[2], 0, 1, 0, m.s, m.r, m.r, 0, 0.05, c, 0.7); return; }
      sfx.extra('cry', p);
      for (let i = 0; i < 3; i++) V.plate(V.ring, p[0], y + i * 0.5, p[2], 0, 1, 0, 0.4, 0.4, m.r, 0, 0.1, c, 0.8, i * 0.07);
      const me = game.soldier; if (!own && Math.hypot(me.pos.x - p[0], me.pos.z - p[2]) <= m.r) say(U.text.cry, 'bad');
    },
  });
  const ownPet = (id) => game.systems.find((s) => s.id === 'pets')?.targets().find((t) => t.id === id)?.team === game.team;

  // ---- ranks, the Deadeye's rounds and Dead Rest

  Object.assign(DRAW, {
    rank(m) {
      const E = EXTRAS[prof()], R = E?.ranks[m.n - 1]; if (!R) return;
      state = [state[0], m.n, state[2], state[3]];
      game.hud.toast(U.text.rank(E.name, 'I'.repeat(m.n), R), 'good', 9000);
      sfx.confirm();
      const p = game.posOf(mine()), V = vfx(); if (!p || !game.soldier.alive) return;
      V.plate(V.ring, p[0], ground(p[0], p[2]) + 0.12, p[2], 0, 1, 0, 0.8, 0.4, 3, 0, 0.12, rgb(U.colors[prof()]), 1);
    },
    ammo(m) { const a = game.soldier.arsenal; if (a?.reserve) { for (const id in m.r) if (id in a.reserve) a.reserve[id] = m.r[id]; render(); } },
    rest(m) {
      const p = game.posOf(m.a), me = m.a === mine(); if (!p) return;
      if (me) { document.body.classList.toggle('dead-rest', !!m.on); if (m.on) say(U.text.rest, 'good'); }
      if (!m.on) { glints.delete(m.a); return; }
      glints.add(m.a); sfx.extra('rest', p);
    },
  });
  const glints = new Set(); let glintAt = 0;

  function onExtra(m) { DRAW[m.k]?.(m); }

  // ---------------------------------------------------------------- the yard's own keys

  function onDown(e) {
    if (!game.duelExtras || game.disposed || game.chatting || e.repeat || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    if (EXTRAS[prof()]?.ammo && state[1] && (e.code === U.keys[0].code || e.code === U.keys[1].code)) {        // gun or blade, reload
      const a = game.soldier.arsenal, g = guns();
      e.preventDefault(); e.stopImmediatePropagation();
      if (!a || !g.length) return;
      if (e.code === U.keys[1].code) game.soldier.reload(); else game.soldier.select(WEAPONS[a.cur].mag ? a.items.find((w) => tierOfWeapon(w)) : g[0]);
      return;
    }
    const i = U.keys.findIndex((k) => k.code === e.code), id = EXTRAS[prof()]?.actions[i];
    if (i < 0 || !id || i >= state[1]) return;
    e.preventDefault(); e.stopImmediatePropagation();
    game.net.send({ t: 'action', id });
  }

  return {
    id: 'extras',
    onWelcome(data) {
      on = game.extrasOn = !!data?.on;      // (before systems/pets.js draws its first pet)
      if (!on) return;
      game.myArms = () => ({ prof: prof(), rank: state[1] });       // what the deploy sheet may offer (arms-data.js)
      placePanel(bar, 'extra-bar');
      window.addEventListener('keydown', onDown, true);
    },
    onSnap(d) { state = d || [0, 0, 0, 0]; if (on) render(); },
    messages: {
      extra: onExtra,
      },
    /** A windup (systems/guard.js passes every swing on): the Shockwave shows where it will go. */
    onWindup(m) {
      const p = game.posOf(m.a);
      if (!p) return;
      if (m.k === 'hold') {        // a line grows toward whoever it is for: step out of sight
        const V = vfx(), c = rgb(m.a === mine() ? U.colors.herald : '#ff5a36'), start = clock;
        last(m.s, 0.03, () => {
          const a = hand(m.a); if (!a) return;
          const y = m.a === mine() ? game.soldier.yaw : (game.bodyOf(m.a)?.character?.group?.rotation.y ?? 0) - Math.PI, d = FX.hold.range * Math.min(1, (clock - start) / m.s);
          V.strip(...a, a[0] - Math.sin(y) * d, a[1] - 0.2, a[2] - Math.cos(y) * d, 0.05, 0.05, 0, 0, 0, c, 1.4, 0.8);
        });
        sfx.extra('command', p);
        return;
      }
      if (m.k !== 'slam') return;
      const yaw = m.a === mine() ? game.soldier.yaw : (game.bodyOf(m.a)?.character?.group?.rotation.y ?? 0) - Math.PI;
      cone(p, yaw, FX.shockwave.range, FX.shockwave.arc, m.s, m.a === mine() ? U.colors.aegis : '#ff5a36');
      sfx.extra('gather', p);
    },
    clear() { running.length = 0; glints.clear(); document.body.classList.remove('dead-rest'); },

    frame(dt) {
      if (!on) return;
      clock += dt;
      for (let i = running.length - 1; i >= 0; i--) {
        const R = running[i];
        if (clock > R.until) { running.splice(i, 1); continue; }
        if (clock >= R.next) { R.next = clock + R.every; R.draw(); }
      }
      for (const b of banners.values()) wave(b);
      if (EXTRAS[prof()]?.ammo && state[1]) render();        // rounds change without a message
      if (glints.size && clock >= glintAt) {                 // a rifle held dead still glints: the others are warned
        glintAt = clock + 0.12;
        for (const id of glints) { const p = game.posOf(id), b = p && hand(id); if (b && (id !== mine() || game.soldier.rig.thirdPerson)) vfx().put(vfx().glow, b[0], b[1] + 0.15, b[2], 0, 0, 0, 0.2, 0.3, 0.12, rgb(id === mine() ? U.colors.deadeye : '#ff5a36'), 1.8, 0.9); }
      }
      for (const w of wires.values()) { const live = clock >= w.armed; w.ring.visible = live; w.light.visible = live ? (clock * 1.5) % 1 < 0.7 : (clock * 6) % 1 < 0.5; }
      // poison drips off whoever carries it
      const now = performance.now(), V = vfx();
      for (const n of game.bodies.keys()) {
        const id = `p${n}`, b = game.guardCtl?.body(id);
        if (!b?.dosed || b.dosed < now || (b.dripAt ?? 0) > now || (id === mine() && !game.soldier.rig.thirdPerson)) continue;
        b.dripAt = now + U.drip.every * 1000 / b.doses;
        const p = game.posOf(id); if (p) V.put(V.glow, p[0] + V.r(-0.3, 0.3), p[1] + V.r(-0.3, 0.5), p[2] + V.r(-0.3, 0.3), 0, V.r(0.3, 0.9), 0, 0.7, 0.15, 0.03, rgb(U.colors.lifewright), 1.3, 0.9);
      }
    },
    dispose() { window.removeEventListener('keydown', onDown, true); document.body.classList.remove('poisoned', 'veiled', 'dead-rest'); for (const id of [...banners.keys()]) lowerBanner(id); for (const id of [...wires.keys()]) unwire(id); bar.remove(); running.length = 0; },
  };
}
