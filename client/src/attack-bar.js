// Attack timing bar (A.6): HUD widget below the crosshair in tab and aim mode.
// Reads the live arsenal, weapon data, aim-mode nextAt and tab-mode range/LOS state.

import './attack-bar.css';
import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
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

  /** Called when an attack is fired (aim mode) or resolved (tab mode). */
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

    let targetInRange = true;
    let targetLos = true;
    if (!aimOn && g.engaged && a?.cur) {
      const info = g.targeting?.describe?.(g.engaged);
      const wc = WEAPON_COMBAT[a.cur];
      if (!info) {
        targetInRange = false;
      } else if (wc) {
        targetInRange = info.dist <= wc.range;
        targetLos = !!info.los;
      }
    }

    const st = computeAttackBarState({
      enabled: this._enabled,
      mode: g.mode,
      alive: !!s?.alive,
      arsenal: a,
      now,
      aimOn,
      aimNextAt: aim?.nextAt ?? 0,
      aimLookOk: aim?.lookOk ? aim.lookOk() : true,
      aimPending: aim?.pending ?? false,
      engaged: !!g.engaged,
      targetInRange,
      targetLos,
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

    const tagText = st.state === 'reloading' ? 'RELOAD' : st.state === 'paused' ? (st.pauseReason === 'los' ? 'NO LOS' : 'RANGE') : '';
    if (this.tag.textContent !== tagText) this.tag.textContent = tagText;

    const ammoText = st.finite ? (st.mag ? `${st.ammo}/${a?.reserve ? Math.floor(a.reserve[a.cur] ?? 0) : st.mag}` : `${st.ammo}`) : '';
    if (this.ammo.textContent !== ammoText) this.ammo.textContent = ammoText;
  }

  dispose() {
    this.el.remove();
  }
}
