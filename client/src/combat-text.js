// Floating combat text and the combat log, both fed by `hit` events (docs/contracts/combat.md): miss, hit, crit
// and heal numbers rise from the target (or from you when you are hit); damage others do to your target shows
// small. The log keeps the last lines and toggles with a key.

import { WEAPONS, structureName } from '../../shared/game/data.js';
import { CONTROLS as C } from './controls-data.js';
import { placePanel } from './hud-layout.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class CombatText {
  constructor(game) {
    this.g = game;
    this.floats = [];
    this.layer = h('div', 'ct-layer');
    this.log = h('div', 'ct-log sheet');
    this.log.hidden = true;
    const head = h('header');
    head.append(h('b', null, 'Combat log'));
    const close = h('button', 'ghost small', 'x');
    close.onclick = () => this.toggleLog(false);
    head.append(close);
    this.lines = h('div', 'ct-lines');
    this.log.append(head, this.lines);
    const hud = document.getElementById('hud');
    hud.append(this.layer);
    placePanel(this.log, 'combat-log');
  }

  dispose() { this.layer.remove(); this.log.remove(); }

  toggleLog(on = this.log.hidden) { this.log.hidden = !on; if (on) this.lines.scrollTop = this.lines.scrollHeight; }

  nameOf(id) {
    const g = this.g;
    if (id === `p${g.myId}`) return 'You';
    if (/^p\d+$/.test(id)) return g.roster.get(+id.slice(1))?.name || id;
    if (/^s\d+$/.test(id)) { const s = g.structures.get(+id.slice(1))?.data; return s ? structureName(s.type, s.team) : id; }
    return g.targeting?.describe(id)?.name || id;
  }

  weaponName(w) {
    if (!w) return '';
    if (WEAPONS[w]) return WEAPONS[w].name;
    return g_name(this.g, w);
  }

  /** A `hit` event: { a, v, r (0 miss, 1 hit, 2 crit), n, w, heal? }. */
  onHit(msg) {
    const g = this.g, me = `p${g.myId}`;
    const mineOut = msg.a === me, mineIn = msg.v === me;
    const onMyTarget = (msg.v === g.target || msg.v === g.engaged) && !mineOut;
    this.line(msg, mineOut, mineIn);
    this.drawEffect(msg);
    if (!mineOut && !mineIn && !onMyTarget) return;
    const heal = !!msg.heal;
    let text, cls;
    if (msg.r === 0) { text = 'Miss'; cls = 'miss'; } else if (heal) { text = `+${msg.n}`; cls = 'heal'; } else if (msg.r === 2) { text = `${msg.n}!`; cls = 'crit'; } else { text = String(msg.n); cls = 'hit'; }
    if (mineIn && !mineOut) cls = heal ? 'heal' : msg.r === 0 ? 'miss in' : `${cls === 'crit' ? 'crit ' : ''}taken`;
    if (!mineOut && !mineIn) cls += ' small';
    this.spawn(mineIn && !mineOut ? me : msg.v, text, cls);
  }

  /** The look of a resolved hit that no tracer draws: heals as green and white motes, Stagger as an amber ring. */
  drawEffect(msg) {
    const fx = this.g.effects;
    if (!fx || msg.r === 0) return;
    if (msg.heal) {
      const at = this.g.posOf(msg.v);
      if (at) fx.heal(at);
    } else if (msg.w === 'melee.stagger') {
      const at = this.g.posOf(msg.v);
      if (at) fx.stun([at[0], at[1] + 0.6, at[2]]);
    }
  }

  spawn(id, text, cls) {
    const g = this.g, at = g.posOf(id);
    if (!at) return;
    const el = h('div', `ct-float ${cls}`, text);
    el.style.transform = 'translate(-999px, -999px)';   // out of sight until its first frame() places it
    this.layer.append(el);
    this.floats.push({ el, at: [at[0], at[1] + 0.9, at[2]], born: performance.now(), dx: (Math.random() - 0.5) * 50 });
    while (this.floats.length > 40) this.floats.shift().el.remove();
  }

  line(msg, mineOut, mineIn) {
    const g = this.g;
    if (!mineOut && !mineIn && msg.v !== g.target && msg.v !== g.engaged) return;
    const who = this.nameOf(msg.a), to = this.nameOf(msg.v), w = this.weaponName(msg.w);
    const act = mineOut ? '' : 's';
    const verb = msg.heal ? `heal${act}` : msg.r === 0 ? `miss${mineOut ? '' : 'es'}` : `hit${act}`;
    const tail = msg.r === 0 ? '' : ` for ${msg.n}${msg.r === 2 ? ' (crit)' : ''}`;
    const e = h('div', `ct-line${msg.heal ? ' heal' : mineOut ? ' out' : mineIn ? ' in' : ''}${msg.r === 2 ? ' crit' : ''}`, `${who} ${verb} ${mineIn && !mineOut ? 'you' : to}${w ? ` with ${w}` : ''}${tail}`);
    this.lines.append(e);
    while (this.lines.children.length > C.combatLogLines) this.lines.firstChild.remove();
    if (!this.log.hidden) this.lines.scrollTop = this.lines.scrollHeight;
  }

  /** Every frame: move the floating numbers up and keep them over what they are about. */
  frame() {
    const now = performance.now(), life = C.floatLife * 1000;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i], age = now - f.born;
      if (age > life) { f.el.remove(); this.floats.splice(i, 1); continue; }
      const p = this.g.project(f.at[0], f.at[1], f.at[2]);
      if (!p) { f.el.style.opacity = 0; continue; }
      const k = age / life;
      f.el.style.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      f.el.style.transform = `translate(${Math.round(p.x + f.dx * k)}px, ${Math.round(p.y - k * C.floatRise)}px) translate(-50%, -50%)`;
    }
  }
}

function g_name(game, id) { return game.actionBar?.record(id)?.name || id; }
