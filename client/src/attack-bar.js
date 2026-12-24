// Attack timing bar (A.6): HUD widget below the crosshair.
// Reads the live arsenal, weapon data and the nextAt of systems/aim.js.

import './attack-bar.css';
import { ATTACK_BAR, ATTACK_BAR_OPTION } from './attack-bar-data.js';
import { computeAttackBarState, loadAttackBarOption, saveAttackBarOption } from './attack-bar-logic.js';

const el = (tag, cls) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

export class AttackBar {
  constructor(game, root) {
    this.g = game;
    this._enabled = loadAttackBarOption();
    this.shotStart = 0;
    this.shotEnd = 0;
    this.pulseUntil = 0;

    this.el = el('div');
    this.el.id = 'attack-bar';
    this.el.hidden = true;
    const track = el('div', 'atkbar-track');
    this.fill = el('i', 'atkbar-fill');
    track.append(this.fill);
    const meta = el('div', 'atkbar-meta');
    this.tag = el('span', 'atkbar-tag');
    this.ammo = el('span', 'atkbar-ammo');
    meta.append(this.tag, this.ammo);
    this.el.append(track, meta);
    root?.append(this.el);
  }

  get enabled() { return this._enabled; }

  setEnabled(on) {
    this._enabled = !!on;
    saveAttackBarOption(this._enabled);
    if (!this._enabled) this.el.hidden = true;
    this.g.hud?.toast?.(`${ATTACK_BAR_OPTION.name}: ${this._enabled ? 'on' : 'off'}`, 'info', 1400);
  }

  /** Called when an attack goes out. */
  onAttack(now, nextAt = 0) {
    const a = this.g.soldier?.arsenal;
    const end = Math.max(nextAt || 0, a?.nextFire || 0);
    this.shotStart = now;
    this.shotEnd = end > now ? end : now;
    this.pulseUntil = now + ATTACK_BAR.pulseSec;
  }

  frame() {
    const g = this.g;
    const s = g.soldier;
    const a = s?.arsenal;
    const now = s?.now ?? performance.now() / 1000;
    const aim = g.inputMode;
    const aimOn = !!aim && g.role === 'soldier';

    const st = computeAttackBarState({
      enabled: this._enabled,
      mode: g.mode,
      alive: !!s?.alive,
      arsenal: a,
      now,
      aimOn,
      aimNextAt: aim?.nextAt ?? 0,
      aimLookOk: aim?.lookOk ? aim.lookOk() : true,
      shotStart: this.shotStart,
      shotEnd: this.shotEnd,
      pulseUntil: this.pulseUntil,
    });

    this.el.hidden = !st.visible;
    if (!st.visible) return;

    this.el.dataset.state = st.state;
    this.el.dataset.inactive = st.inactive ? '1' : '0';
    this.el.dataset.pulse = st.pulse ? '1' : '0';
    this.fill.style.width = `${(st.progress * 100).toFixed(1)}%`;

    const tagText = st.state === 'reloading' ? 'RELOAD' : '';
    if (this.tag.textContent !== tagText) this.tag.textContent = tagText;

    const ammoText = st.finite ? (st.mag ? `${st.ammo}/${a?.reserve ? Math.floor(a.reserve[a.cur] ?? 0) : st.mag}` : `${st.ammo}`) : '';
    if (this.ammo.textContent !== ammoText) this.ammo.textContent = ammoText;
  }

  dispose() {
    this.el.remove();
  }
}
