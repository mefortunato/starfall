// Client half of the profession extras (shared/game/systems/extras.js, DESIGN §17.20): the charge bar with its moves, and what the
// moves look like. The match decides everything; windups arrive as ordinary `swing` messages (systems/guard.js draws the body),
// everything else as `extra` { k }. `extras-ui-data.js` holds the looks.
//
// game.extraKit: { info(prof) → its EXTRAS entry, mine() → { prof, rank, charge } } for the yard's panel.

import './extras.css';
import { EXTRAS, EXTRA_FX as FX, ACTION_BY_ID } from '../../../shared/game/extras-data.js';
import { EXTRAS_UI as U } from '../extras-ui-data.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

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

  function build(E, id, rank) {
    bar.style.setProperty('--extra', U.colors[id] ?? '#7fe9ff');
    const acts = E.actions.slice(0, rank);
    charge.replaceChildren(fill, ...acts.map((a) => { const u = h('u'); u.style.left = `${ACTION_BY_ID[a].charge}%`; return u; }), label);
    moves.replaceChildren(...acts.map((a, i) => {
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
    fill.style.width = `${n}%`; label.textContent = `${U.text.charge} ${n}`;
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

  function onExtra(m) { DRAW[m.k]?.(m); }

  // ---------------------------------------------------------------- the yard's own keys

  function onDown(e) {
    if (!game.duelExtras || game.disposed || game.chatting || e.repeat || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    const i = U.keys.findIndex((k) => k.code === e.code), id = EXTRAS[prof()]?.actions[i];
    if (i < 0 || !id || i >= state[1]) return;
    e.preventDefault(); e.stopImmediatePropagation();
    game.net.send({ t: 'action', id });
  }

  return {
    id: 'extras',
    onWelcome(data) {
      on = !!data?.on;
      if (!on) return;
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
      if (m.k !== 'slam' || !p) return;
      const yaw = m.a === mine() ? game.soldier.yaw : (game.bodyOf(m.a)?.character?.group?.rotation.y ?? 0) - Math.PI;
      cone(p, yaw, FX.shockwave.range, FX.shockwave.arc, m.s, m.a === mine() ? U.colors.aegis : '#ff5a36');
      sfx.extra('gather', p);
    },
    clear() { running.length = 0; },

    frame(dt) {
      if (!on) return;
      clock += dt;
      for (let i = running.length - 1; i >= 0; i--) {
        const R = running[i];
        if (clock > R.until) { running.splice(i, 1); continue; }
        if (clock >= R.next) { R.next = clock + R.every; R.draw(); }
      }
      // poison drips off whoever carries it
      const now = performance.now(), V = vfx();
      for (const n of game.bodies.keys()) {
        const id = `p${n}`, b = game.guardCtl?.body(id);
        if (!b?.dosed || b.dosed < now || (b.dripAt ?? 0) > now || (id === mine() && !game.soldier.rig.thirdPerson)) continue;
        b.dripAt = now + U.drip.every * 1000 / b.doses;
        const p = game.posOf(id); if (p) V.put(V.glow, p[0] + V.r(-0.3, 0.3), p[1] + V.r(-0.3, 0.5), p[2] + V.r(-0.3, 0.3), 0, V.r(0.3, 0.9), 0, 0.7, 0.15, 0.03, rgb(U.colors.lifewright), 1.3, 0.9);
      }
    },
    dispose() { window.removeEventListener('keydown', onDown, true); document.body.classList.remove('poisoned'); bar.remove(); running.length = 0; },
  };
}
