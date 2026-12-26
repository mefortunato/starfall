// Client half of the Last Stand (shared/game/systems/laststand.js, DESIGN §17.29): the commander's cards, a chip for everyone else and the shield dome over the
// stronghold. Receives welcome.sys.laststand and `stand`; sends `stand` { id }.

import * as THREE from 'three';
import './gambits.css';
import { STRUCTURES } from '../../../shared/game/data.js';
import { TOP_TIER, unitUnlocked } from '../../../shared/game/units-data.js';
import { LAST_STAND as L, STAND, STAND_IDS, STAND_TEXT as T } from '../../../shared/game/laststand-data.js';
import { STAND_VIEW as V, STAND_UI as U } from '../gambits-data.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };

export default function laststand(game) {
  let gone = [[], []], shield = [0, 0], ask = null, drawn = '';
  const geo = new THREE.SphereGeometry(V.radius, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const domes = [0, 1].map(() => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: V.dome, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: V.dome, transparent: true, opacity: 0.25, wireframe: true, depthWrite: false })));
    m.visible = false; m.scale.y = V.height;
    game.scene.add(m);
    return m;
  });
  const chip = el('div', 'gmb-chip shield'), picker = el('div', 'gmb-stand');
  chip.hidden = picker.hidden = true;
  placePanel(chip, 'stand-chip'); placePanel(picker, 'stand-picker');
  const left = (t) => Math.max(0, Math.ceil(t - game.time));

  /** Why the card is no use now, or null (the match has the last word). */
  function why(id) {
    if (gone[game.team].includes(id)) return T.locked.gone;
    if (id === 'guns' && [...game.structures.values()].filter((s) => s.data.team === game.team && STRUCTURES[s.data.type].turret && s.data.progress >= 1).length < L.minTurrets) return T.locked.guns;
    return id === 'elite' && !unitUnlocked(TOP_TIER, game.tech) ? T.locked.elite : null;
  }
  function cards() {
    const s = left(ask.until), key = `${s}|${STAND_IDS.map(why).join()}`;
    if (key === drawn) return;
    drawn = key;
    if (!picker.firstChild) {
      const box = el('div', 'gmb-cards');
      for (const id of STAND_IDS) {
        const b = el('button');
        b.dataset.stand = id;
        b.append(el('b', null, STAND[id].names[game.team]), el('span'));
        b.onclick = () => { if (why(id)) { sfx.deny(); return; } game.net.send({ t: 'stand', id }); sfx.confirm(); };
        box.append(b);
      }
      picker.append(el('div', 'gmb-head'), box);
    }
    picker.firstChild.textContent = U.head(ask.pct, s);
    for (const b of picker.querySelectorAll('button')) { const w = why(b.dataset.stand); b.classList.toggle('locked', !!w); b.lastChild.textContent = w ?? STAND[b.dataset.stand].cost; }
  }

  return {
    id: 'laststand',
    onWelcome(d) { gone = d?.gone ?? [[], []]; shield = d?.shield ?? [0, 0]; ask = d?.ask ?? null; },
    messages: {
      stand(m) {
        if (m.k === 'ask') { ask = m; sfx.alarm(); game.hud.toast(T.open(m.pct), 'alert', 5000); } else if (m.k === 'done') ask = null;
        else if (m.k === 'raise') {
          const own = m.team === game.team;
          if (own) ask = null;
          gone[m.team] = m.gone;
          game.hud.toast(own || game.spectating ? T.raised(m.id) : T.enemy(m.id), 'info', 6000);
        } else if (m.k === 'up') {
          const own = m.team === game.team;
          shield[m.team] = m.until;
          if (!own || game.mode !== 'commander') game.hud.toast(T.up(own), 'alert', 5000); // the commander gets the question instead
          const s = game.strongholdOf(m.team)?.data;
          if (s) { game.effects.vfx.pulse(s.x, s.y + 0.5, s.z, 2, V.radius * 1.3, 1, V.dome, 0.9, 0.1); sfx.boom([s.x, s.y, s.z]); }
        }
      },
    },
    frame() {
      const t = performance.now() / 1000, over = game.mode === 'over';
      domes.forEach((m, team) => {
        const s = game.strongholdOf(team)?.data;
        m.visible = !!s && shield[team] > game.time;
        if (!m.visible) return;
        m.position.set(s.x, s.y, s.z);
        m.rotation.y = t * 0.3;
        m.material.opacity = 0.14 + 0.08 * Math.abs(Math.sin(t * 3));
      });
      const mine = !!ask && ask.until > game.time - 1 && !game.spectating && !over, pick = mine && game.mode === 'commander';
      if (picker.hidden === pick) { picker.hidden = !pick; drawn = ''; }
      if (pick) cards();
      const own = shield[game.team] > game.time, foe = shield[1 - game.team] > game.time;
      const text = over ? null : mine && !pick ? U.asking(left(ask.until)) : own || foe ? U.shield(own, left(own ? shield[game.team] : shield[1 - game.team])) : null;
      if (chip.hidden !== !text) chip.hidden = !text;
      if (text && chip.textContent !== text) chip.textContent = text;
    },
    dispose() {
      for (const m of domes) { game.scene.remove(m); m.material.dispose(); m.children[0].material.dispose(); }
      geo.dispose();
      chip.remove(); picker.remove();
    },
    get state() { return { gone, shield, ask, picker: !picker.hidden, chip: chip.hidden ? null : chip.textContent, domes: domes.map((m) => m.visible) }; },
  };
}
