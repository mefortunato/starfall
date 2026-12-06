// Everything drawn over the 3D view: vitals, team status, kill feed, toasts, chat,
// the minimap, the respawn / loadout shop, the commander's build bar, the scoreboard and
// the end-of-match screen. Plain DOM; the game calls in with its state.

import {
  TEAMS, STRUCTURES, BUILD_MENU, WEAPONS, PRIMARIES, POWERS, POWER_IDS, MATCH,
  structureName, powerName, loadoutCost, weaponUnlocked,
} from '../../shared/game/data.js';
import { sfx } from './sfx.js';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../../shared/game/professions-data.js';
import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { chooseDefaultLoadout } from '../../shared/game/default-loadout.js';
import { loadRememberedLoadout, saveRememberedLoadout } from './keybinds.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Hud {
  constructor(game) {
    this.g = game;
    this.root = $('hud');
    this.root.hidden = false;
    for (const id of ['killfeed', 'toasts', 'chat-log', 'cmd-build', 'cmd-powers', 'cmd-selected', 'scoreboard', 'endscreen', 'respawn-body']) $(id).replaceChildren();
    this.minimap = $('minimap');
    this.mctx = this.minimap.getContext('2d');
    this.mapBg = null;
    // The loadout: the player's own pick for this profession if they ever made one (remembered per player and profession),
    // else the smart default (default-loadout.js), re-derived while the respawn sheet is open so it follows tech and credits.
    const remembered = loadRememberedLoadout(game.myName, this.profession());
    this.loadoutChosen = !!remembered;
    this.loadout = remembered || this.defaultLoadout();
    this.spawnAt = null;
    this.respawnKey = '';
    this.cmdKey = '';
    this.minimap.onmousedown = (e) => this.onMinimap(e);
    // Phones: the commander's module panel is docked behind this toggle so it does not cover the map.
    $('cmd-mods').onclick = () => this.root.classList.toggle('show-mods');
    $('vignette').style.opacity = 0;
    this.hurtT = 0;
    // Deploy button on the respawn sheet (people choose when to go back in; bots deploy at once).
    this.deployBtn = $('deploy-btn') || el('button', 'deploy-btn');
    this.deployBtn.id = 'deploy-btn';
    this.deployBtn.type = 'button';
    $('respawn').insertBefore(this.deployBtn, $('respawn-body'));
    this.deployBtn.onclick = () => this.toggleDeploy();
    this.onDeployKey = (e) => {
      if (e.code !== 'Space' || this.g.mode !== 'dead' || e.repeat) return;
      const t = document.activeElement?.tagName;
      if (t === 'INPUT' || t === 'TEXTAREA') return;
      e.preventDefault();
      this.toggleDeploy();
    };
    addEventListener('keydown', this.onDeployKey);
  }

  /** Queue (or cancel) deploying: the match spawns us once the respawn wait is over. */
  toggleDeploy() {
    const on = !this.g.deployQueued;
    this.g.deployQueued = on; // optimistic; the next snapshot confirms
    this.g.net.send({ t: 'deploy', on });
    sfx.ui();
  }

  dispose() {
    removeEventListener('keydown', this.onDeployKey);
    this.root.hidden = true;
    $('respawn').hidden = true;
    $('endscreen').hidden = true;
    $('cmdbar').hidden = true;
  }

  // ---------------------------------------------------------------- events

  toast(text, cls = 'info', ms = 4000) {
    const box = $('toasts');
    const e = el('div', `toast ${cls}`, text);
    box.prepend(e);
    while (box.children.length > 5) box.lastChild.remove();
    setTimeout(() => e.classList.add('faded'), ms);
    setTimeout(() => e.remove(), ms + 1200);
  }

  chat(from, text, cls, team) {
    const log = $('chat-log');
    const e = el('div', cls);
    if (from) {
      const n = el('b', null, `${team ? '[team] ' : ''}${from.name}: `);
      n.style.color = from.color;
      e.append(n);
    }
    e.append(text);
    log.append(e);
    while (log.children.length > 40) log.firstChild.remove();
    setTimeout(() => { if (!this.g.chatting) e.classList.add('faded'); }, 12000);
  }

  kill(killer, victim, weapon, structure) {
    const feed = $('killfeed');
    const e = el('div', 'kf');
    const name = (p, fallback) => {
      const b = el('b', null, p ? p.name : fallback);
      b.style.color = p ? TEAMS[p.team].color : fallback ? '#ddd' : '#ddd';
      return b;
    };
    const how = structure ? structureName(structure.type, structure.team) : weapon === 'strike' ? 'orbital strike' : WEAPONS[weapon]?.name || weapon || '';
    if (killer && killer !== victim) e.append(name(killer), ` [${how}] `, name(victim));
    else if (structure) {
      const sb = el('b', null, structureName(structure.type, structure.team));
      sb.style.color = TEAMS[structure.team].color;
      e.append(sb, ' ✕ ', name(victim));
    } else e.append(name(victim), how ? ` [${how}]` : ' ✕');
    if (killer?.id === this.g.myId || victim?.id === this.g.myId) e.classList.add('me');
    feed.prepend(e);
    while (feed.children.length > 6) feed.lastChild.remove();
    setTimeout(() => e.remove(), 8000);
  }

  hitmarker(kill, structure) {
    const h = $('hitmarker');
    h.className = kill ? 'kill' : structure ? 'struct' : 'hit';
    h.style.opacity = 1;
    clearTimeout(this.hmT);
    this.hmT = setTimeout(() => { h.style.opacity = 0; }, kill ? 350 : 120);
    if (!structure) sfx.hit(kill);
  }

  hurt(dmg, from) {
    this.hurtT = Math.min(1, this.hurtT + dmg / 40);
    sfx.hurt();
    if (from) {
      const g = this.g, s = g.soldier;
      const ang = Math.atan2(from[0] - s.pos.x, from[1] - s.pos.z);
      const rel = ang - Math.atan2(-Math.sin(s.yaw), -Math.cos(s.yaw));
      const d = $('dmg-dir');
      d.style.transform = `translate(-50%, -50%) rotate(${-rel}rad)`;
      d.style.opacity = 1;
      clearTimeout(this.ddT);
      this.ddT = setTimeout(() => { d.style.opacity = 0; }, 700);
    }
  }

  // ---------------------------------------------------------------- per frame / periodic

  frame(dt) {
    this.hurtT = Math.max(0, this.hurtT - dt * 1.2);
    const lowHp = this.g.mode === 'soldier' && this.g.hp < 30 ? 0.35 + Math.sin(performance.now() / 200) * 0.1 : 0;
    $('vignette').style.opacity = Math.max(this.hurtT, lowHp);
    this.orderMarker();
  }

  /** Slower updates (about 8 per second). */
  update() {
    const g = this.g;
    const mode = g.mode;
    // A dot while the cursor is hidden (mouse-look) or in first person; the free cursor needs no crosshair.
    $('crosshair').hidden = !(mode === 'soldier' && (g.controls.right || g.controls.orbiting || g.soldier.rig.firstPerson));
    $('vitals').hidden = mode !== 'soldier';
    $('cmdbar').hidden = mode !== 'commander';
    if (mode !== 'commander') this.root.classList.remove('show-mods');
    $('help').textContent = mode === 'commander'
      ? 'WASD/edges pan · Q/E turn · wheel zoom · 1-9 build · R rotate · Shift+click keep building · right-click order · Z/X powers · C clear order · Space home · Tab scores'
      : 'RMB look · LMB orbit · wheel zoom · WASD/ZC move · Tab/click target · Q attack · 1-9 R F V B G actions · E use · I gear · K perks · N actions · F10 keys';
    this.topbar();
    this.vitals();
    if (mode === 'commander') this.commandBar();
    this.respawnPanel();
    this.drawMinimap();
    if (g.showScores) this.scoreboard();
    $('scoreboard').hidden = !g.showScores;
  }

  topbar() {
    const g = this.g;
    const box = $('topbar');
    box.replaceChildren();
    for (const t of TEAMS) {
      const s = g.strongholdOf(t.id);
      const hp = s ? Math.max(0, s.data.hp / STRUCTURES.stronghold.hp) : 0;
      const side = el('div', `sh ${t.id === g.team ? 'mine' : ''}`);
      const label = el('span', null, `${t.short}${t.id === g.team ? ' (you)' : ''}`);
      label.style.color = t.color;
      const bar = el('i');
      const fill = el('em');
      fill.style.width = `${hp * 100}%`;
      fill.style.background = t.color;
      bar.append(fill);
      const cmd = g.teamInfo[t.id]?.commander;
      const who = el('small', null, cmd ? `Cmdr ${g.roster.get(cmd)?.name || '?'}` : 'Cmdr AI');
      side.append(label, bar, who);
      box.append(side);
      if (t.id === 0) {
        const mid = el('div', 'clock', fmtTime(g.time));
        box.append(mid);
      }
    }
  }

  vitals() {
    const g = this.g;
    $('flux').textContent = `◆ ${g.flux} flux`;
    $('flux').style.color = g.teamDef.color;
    $('credits').textContent = `¤ ${g.credits}`;
    if (g.mode !== 'soldier') return;
    const max = g.race.hp;
    $('hp-fill').style.width = `${Math.max(0, g.hp / max) * 100}%`;
    $('hp-fill').style.background = g.hp / max > 0.5 ? '#6dff7a' : g.hp / max > 0.25 ? '#ffd24a' : '#ff4a3a';
    $('hp-text').textContent = `${Math.max(0, Math.ceil(g.hp))}`;
  }

  orderMarker() {
    const g = this.g;
    const o = g.teamInfo[g.team]?.order;
    const m = $('order-marker');
    if (!o || g.mode === 'over') { m.hidden = true; return; }
    const p = g.project(o.x, g.terrain.heightAt(o.x, o.z) + 4, o.z);
    if (!p) { m.hidden = true; return; }
    m.hidden = false;
    m.style.left = `${Math.min(innerWidth - 60, Math.max(60, p.x))}px`;
    m.style.top = `${Math.min(innerHeight - 60, Math.max(60, p.y))}px`;
    const dist = g.mode === 'soldier' ? Math.round(Math.hypot(o.x - g.soldier.pos.x, o.z - g.soldier.pos.z)) : null;
    const label = { attack: 'ATTACK', defend: 'DEFEND', move: 'RALLY' }[o.kind] || o.kind;
    m.className = `order ${o.kind}`;
    m.textContent = `${label}${dist !== null ? ` · ${dist} m` : ''}`;
  }

  // ---------------------------------------------------------------- respawn & loadout

  respawnPanel() {
    const g = this.g;
    const panel = $('respawn');
    const show = g.mode === 'dead';
    panel.hidden = !show;
    if (!show) { this.respawnKey = ''; return; }
    if (!this.loadoutChosen) this.loadout = this.defaultLoadout();
    const tech = g.tech;
    const points = g.spawnPoints();
    const key = [...tech].join() + points.map((s) => s.data.id).join() + JSON.stringify(this.loadout) + this.spawnAt + Math.floor(g.credits / 10) + (g.teamInfo[g.team]?.commander ?? 'ai');
    const wait = Math.ceil(g.respawnIn);
    $('respawn-timer').textContent = g.respawnIn > 0 ? `You can deploy in ${wait} s` : 'Ready to deploy';
    this.deployBtn.classList.toggle('queued', !!g.deployQueued);
    this.deployBtn.classList.toggle('ready', g.respawnIn <= 0);
    this.deployBtn.textContent = g.deployQueued
      ? (g.respawnIn > 0 ? `Deploying in ${wait} s · Space to cancel` : 'Deploying…')
      : (g.respawnIn > 0 ? `Deploy when ready (Space) · ${wait} s` : 'Deploy (Space)');
    if (key === this.respawnKey) return;
    this.respawnKey = key;

    const body = $('respawn-body');
    body.replaceChildren();
    const l = this.loadout;
    const set = (patch) => { this.pick(patch); this.respawnKey = ''; sfx.ui(); };

    this.loadoutShop(body, l, set);
    const cost = loadoutCost({
      primary: l.primary && weaponUnlocked(l.primary, tech) ? l.primary : null,
      mender: l.mender && weaponUnlocked('mender', tech), grenades: l.grenades && weaponUnlocked('grenade', tech),
    });
    const sum = el('p', `cost ${cost > g.credits ? 'short' : ''}`, `Loadout ¤ ${cost} · you have ¤ ${g.credits}${cost > g.credits ? ' — extras you can\'t afford are left behind' : ''}`);
    body.append(sum);
    if (l.primary && !weaponUnlocked(l.primary, tech)) {
      const fallback = chooseDefaultLoadout({ profession: this.profession(), tech, credits: g.credits }).primary;
      body.append(el('p', 'cost short', `${WEAPONS[l.primary].name} isn't unlocked yet, so you'll deploy with ${fallback ? WEAPONS[fallback].name : 'the sidearm'}. Pick another weapon, or ask your commander to build what it needs.`));
    }

    body.append(el('h3', null, 'Deploy at'));
    const sp = el('div', 'spawns');
    for (const s of points) {
      const b = el('button', `item ${(this.spawnAt ?? points[0].data.id) === s.data.id ? 'on' : ''}`);
      const d = Math.round(Math.hypot(s.data.x - g.map.bases[1 - g.team].x, s.data.z - g.map.bases[1 - g.team].z));
      b.append(el('b', null, structureName(s.data.type, g.team)), el('small', null, `${d} m from the enemy`));
      b.onclick = () => { this.spawnAt = s.data.id; this.sendLoadout(); this.respawnKey = ''; sfx.ui(); };
      sp.append(b);
    }
    body.append(sp);
    if (g.teamInfo[g.team]?.commander == null) {
      const cmd = el('button', 'take-command', 'Take command of the team');
      cmd.onclick = () => g.net.send({ t: 'role', role: 'commander' });
      body.append(cmd);
    }
  }

  /**
   * Draws the primary-weapon and extras pickers for loadout `l` into `body`; set(patch) is called
   * with the change a click makes. Shared by the respawn screen and the stronghold services screen.
   */
  loadoutShop(body, l, set) {
    const g = this.g;
    const tech = g.tech;
    body.append(el('h3', null, 'Primary weapon'));
    const grid = el('div', 'shop');
    for (const id of [null, ...PRIMARIES]) {
      const w = id ? WEAPONS[id] : null;
      const unlocked = !id || weaponUnlocked(id, tech);
      const picked = l.primary === id || (!id && l.primary && !weaponUnlocked(l.primary, tech));
      const b = el('button', `item ${picked && unlocked ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.append(el('b', null, w ? w.name : 'Sidearm only'), el('span', null, w ? `¤ ${w.cost}` : 'free'));
      if (!unlocked) b.append(el('small', null, `Needs ${w.req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)).join(' + ')}`));
      else b.append(el('small', null, w ? weaponBlurb(id) : 'Pulse Pistol'));
      b.onclick = () => {
        if (!unlocked) { this.toast(`${w.name} isn't unlocked yet: your team needs ${w.req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)).join(' + ')}`, 'info', 2500); return; }
        set({ primary: id });
      };
      grid.append(b);
    }
    body.append(grid);
    body.append(el('h3', null, 'Extras'));
    const extras = el('div', 'shop');
    for (const [key2, wid] of [['mender', 'mender'], ['grenades', 'grenade']]) {
      const w = WEAPONS[wid];
      const unlocked = weaponUnlocked(wid, tech);
      const b = el('button', `item ${l[key2] && unlocked ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.append(el('b', null, w.name), el('span', null, `¤ ${w.cost}`));
      b.append(el('small', null, unlocked ? weaponBlurb(wid) : `Needs ${w.req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)).join(' + ')}`));
      b.onclick = () => {
        if (!unlocked) { this.toast(`${w.name} isn't unlocked yet: your team needs ${w.req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)).join(' + ')}`, 'info', 2500); return; }
        set({ [key2]: !l[key2] });
      };
      extras.append(b);
    }
    body.append(extras);
  }

  /** My profession (the roster says; the key of the remembered loadout and of the action bar layout). */
  profession() { return this.g.roster.get(this.g.myId)?.prof || DEFAULT_PROFESSION; }

  /** What the match would give me with no pick of mine: the smart default for my profession, tech and credits. */
  defaultLoadout() { return chooseDefaultLoadout({ profession: this.profession(), tech: this.g.tech, credits: this.g.credits }); }

  /** The player picks (part of) a loadout: remembered for this profession, sent to the match. */
  pick(patch) {
    this.loadout = { ...this.loadout, ...patch };
    this.loadoutChosen = true;
    saveRememberedLoadout(this.g.myName, this.profession(), this.loadout);
    this.sendLoadout();
  }

  /** Tell the match my loadout (my pick, or `auto`: use the smart default at every spawn) and spawn point. */
  sendLoadout() {
    this.g.net.send({ t: 'loadout', ...(this.loadoutChosen ? this.loadout : { auto: true }), spawn: this.spawnAt });
  }

  // ---------------------------------------------------------------- commander

  commandBar() {
    const g = this.g, cmd = g.commanderCtl;
    if (!cmd) return;
    const tech = g.tech;
    const info = g.teamInfo[g.team] || {};
    const sel = cmd.selected && g.structures.get(cmd.selected);
    const key = [...tech].join() + Math.floor(g.flux / 10) + (cmd.placing?.type || '') + (cmd.power || '') + JSON.stringify(info.cooldowns || {}) + Math.floor(g.time) + (sel ? sel.data.id + ':' + Math.round(sel.data.hp) : '');
    if (key === this.cmdKey) return;
    this.cmdKey = key;

    const build = $('cmd-build');
    build.replaceChildren();
    BUILD_MENU.forEach((type, i) => {
      const def = STRUCTURES[type];
      const missing = (def.req || []).filter((r) => !tech.has(r));
      const b = el('button', `bb ${cmd.placing?.type === type ? 'on' : ''} ${missing.length ? 'locked' : g.flux < def.cost ? 'poor' : ''}`);
      b.append(el('kbd', null, String(i + 1)), el('b', null, structureName(type, g.team)), el('span', null, `◆ ${def.cost}`));
      b.title = `${def.blurb}${missing.length ? `\nRequires: ${missing.map((r) => structureName(r, g.team)).join(', ')}` : ''}\nHealth ${def.hp} · builds in ${def.time} s`;
      b.onclick = () => { cmd.startPlacing(type); sfx.ui(); };
      build.append(b);
    });

    const pw = $('cmd-powers');
    pw.replaceChildren();
    POWER_IDS.forEach((id, i) => {
      const def = POWERS[id];
      const cd = Math.max(0, (info.cooldowns?.[id] || 0) - g.time);
      const b = el('button', `bb power ${cmd.power === id ? 'on' : ''} ${cd > 0 ? 'locked' : g.flux < def.cost ? 'poor' : ''}`);
      b.append(el('kbd', null, i ? 'X' : 'Z'), el('b', null, powerName(id, g.team)), el('span', null, cd > 0 ? `${Math.ceil(cd)} s` : `◆ ${def.cost}`));
      b.title = def.blurb;
      b.onclick = () => { cmd.startPower(id); sfx.ui(); };
      pw.append(b);
    });

    const selBox = $('cmd-selected');
    selBox.replaceChildren();
    if (sel) {
      const d = sel.data, def = STRUCTURES[d.type];
      const name = el('b', null, structureName(d.type, d.team));
      name.style.color = TEAMS[d.team].color;
      selBox.append(name, el('div', null, d.progress < 1 ? `Building ${Math.round(d.progress * 100)}%` : `Health ${Math.max(0, Math.ceil(d.hp))} / ${def.hp}`));
      if (d.team === g.team && d.type !== 'stronghold') {
        const del = el('button', 'small', 'Demolish (Del)');
        del.onclick = () => cmd.demolish();
        selBox.append(del);
      }
    } else {
      selBox.append(el('div', 'muted', info.order ? `Order: ${info.order.kind}` : 'No order: soldiers choose their own targets'));
    }
    $('cmd-leave').onclick = () => g.net.send({ t: 'role', role: 'soldier' });
  }

  // ---------------------------------------------------------------- minimap

  buildMapBg() {
    const g = this.g, N = 110, R = g.map.radius;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    const col = [0, 0, 0];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const [x, z] = this.unmap(i + 0.5, j + 0.5, N);
        const h = g.terrain.heightAt(x, z);
        const gx = g.terrain.heightAt(x + 3, z) - h;
        g.terrain.colorAt(x, z, h, Math.min(1, Math.abs(gx) / 3), col);
        const shade = 0.75 + Math.max(-0.3, Math.min(0.3, gx * 0.15));
        const k = (j * N + i) * 4;
        const out = Math.hypot(x, z) > R - 50;
        img.data[k] = col[0] * 255 * shade * (out ? 0.4 : 1);
        img.data[k + 1] = col[1] * 255 * shade * (out ? 0.4 : 1);
        img.data[k + 2] = col[2] * 255 * shade * (out ? 0.4 : 1);
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapBg = c;
  }

  /** Map pixel → world, with the player's base at the bottom of the map. */
  unmap(px, py, N) {
    const g = this.g, R = g.map.radius;
    const u = (px / N) * 2 - 1, v = (py / N) * 2 - 1;
    const a = this.mapAngle();
    const lx = u * R, lz = v * R;
    return [lx * Math.cos(a) + lz * Math.sin(a), -lx * Math.sin(a) + lz * Math.cos(a)];
  }
  map(x, z, N) {
    const g = this.g, R = g.map.radius, a = this.mapAngle();
    const lx = x * Math.cos(a) - z * Math.sin(a), lz = x * Math.sin(a) + z * Math.cos(a);
    return [(lx / R + 1) / 2 * N, (lz / R + 1) / 2 * N];
  }
  /** Rotation that puts the player's base at the bottom. */
  mapAngle() {
    const b = this.g.map.bases[this.g.team];
    return Math.atan2(b.x, b.z);
  }

  drawMinimap() {
    const g = this.g;
    if (!this.mapBg) this.buildMapBg();
    const c = this.minimap, ctx = this.mctx, N = c.width;
    ctx.clearRect(0, 0, N, N);
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(this.mapBg, 0, 0, N, N);
    const k = N / (g.map.radius * 2);
    for (const w of g.map.wells) {
      const [x, y] = this.map(w.x, w.z, N);
      ctx.fillStyle = '#5dffc8';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
    for (const s of g.structures.values()) {
      const d = s.data, [x, y] = this.map(d.x, d.z, N);
      const r = Math.max(2, STRUCTURES[d.type].radius * k * 1.4);
      ctx.fillStyle = TEAMS[d.team].color;
      ctx.globalAlpha = d.progress < 1 ? 0.5 : 1;
      if (d.type === 'stronghold') { ctx.fillRect(x - 5, y - 5, 10, 10); ctx.strokeStyle = '#000'; ctx.strokeRect(x - 5, y - 5, 10, 10); } else ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    // Soldiers: allies always, enemies when someone on the team can see them (close to an ally or a structure).
    const allies = [];
    for (const [id, b] of g.bodies) if (b.alive && g.roster.get(id)?.team === g.team) allies.push(b.pos);
    if (g.mode === 'soldier') allies.push(g.soldier.pos);
    const ownStructs = [...g.structures.values()].filter((s) => s.data.team === g.team).map((s) => s.data);
    for (const [id, b] of g.bodies) {
      const r = g.roster.get(id);
      if (!b.alive || !r) continue;
      const enemy = r.team !== g.team;
      if (enemy) {
        const seen = allies.some((p) => Math.hypot(p.x - b.pos.x, p.z - b.pos.z) < 70) || ownStructs.some((s) => Math.hypot(s.x - b.pos.x, s.z - b.pos.z) < 55);
        if (!seen) continue;
      }
      const [x, y] = this.map(b.pos.x, b.pos.z, N);
      ctx.fillStyle = enemy ? '#ff3040' : TEAMS[r.team].light;
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Order.
    const o = g.teamInfo[g.team]?.order;
    if (o) {
      const [x, y] = this.map(o.x, o.z, N);
      ctx.strokeStyle = o.kind === 'attack' ? '#ff6a4a' : o.kind === 'defend' ? '#6ab8ff' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Me / camera.
    if (g.mode === 'soldier' || g.mode === 'commander') {
      const pos = g.mode === 'soldier' ? g.soldier.pos : { x: g.commanderCtl.target.x, z: g.commanderCtl.target.y };
      const yaw = g.mode === 'soldier' ? g.soldier.yaw : g.commanderCtl.yaw;
      const [x, y] = this.map(pos.x, pos.z, N);
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const [ax, ay] = this.map(pos.x + fx * 30, pos.z + fz * 30, N);
      const ang = Math.atan2(ay - y, ax - x);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * 7, y + Math.sin(ang) * 7);
      ctx.lineTo(x + Math.cos(ang + 2.5) * 5, y + Math.sin(ang + 2.5) * 5);
      ctx.lineTo(x + Math.cos(ang - 2.5) * 5, y + Math.sin(ang - 2.5) * 5);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = g.teamDef.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  onMinimap(e) {
    const g = this.g;
    if (g.mode !== 'commander') return;
    const r = this.minimap.getBoundingClientRect();
    const N = this.minimap.width;
    const [x, z] = this.unmap((e.clientX - r.left) / r.width * N, (e.clientY - r.top) / r.height * N, N);
    if (e.button === 2) g.net.send({ t: 'order', kind: 'move', x, z });
    else g.commanderCtl.focus(x, z);
  }

  // ---------------------------------------------------------------- scores & the end

  scoreboard(stats = null, target = $('scoreboard')) {
    const g = this.g;
    target.replaceChildren();
    const rows = stats || [...g.roster.values()].map((r) => ({ ...r }));
    for (const t of TEAMS) {
      const col = el('div', 'sb-team');
      const h = el('h3', null, t.name);
      h.style.color = t.color;
      col.append(h);
      const table = el('table');
      const head = el('tr');
      for (const c of ['', 'K', 'D', 'A', 'Dmg']) head.append(el('th', null, c));
      table.append(head);
      for (const r of rows.filter((x) => x.team === t.id).sort((a, b) => (b.kills - a.kills) || (b.damage - a.damage))) {
        const tr = el('tr', r.id === g.myId ? 'me' : '');
        const name = el('td', null, `${r.name}${PROFESSIONS[r.prof] ? ` (${PROFESSIONS[r.prof].name})` : ''}${r.role === 'commander' ? ' ★ cmdr' : ''}${r.bot ? ' · bot' : ''}`);
        tr.append(name, el('td', null, r.kills ?? 0), el('td', null, r.deaths ?? 0), el('td', null, r.assists ?? 0), el('td', null, Math.round(r.damage ?? 0)));
        table.append(tr);
      }
      col.append(table);
      target.append(col);
    }
  }

  end(winner, time, stats, online, onAgain, onMenu) {
    const g = this.g;
    const box = $('endscreen');
    box.hidden = false;
    box.replaceChildren();
    const won = winner === g.team;
    const title = el('h1', won ? 'win' : 'lose', won ? 'VICTORY' : 'DEFEAT');
    const sub = el('p', null, `${TEAMS[winner].name} destroyed the enemy stronghold after ${fmtTime(time)}.`);
    const scores = el('div', 'sb');
    this.scoreboard(stats, scores);
    const actions = el('div', 'actions');
    if (online) actions.append(el('p', 'muted', `Next battle starts in ${MATCH.restartDelay} seconds…`));
    else {
      const again = el('button', null, 'Play again');
      again.onclick = onAgain;
      actions.append(again);
    }
    const menu = el('button', 'ghost', 'Main menu');
    menu.onclick = onMenu;
    actions.append(menu);
    box.append(title, sub, scores, actions);
  }
}

function weaponBlurb(id) {
  const w = WEAPONS[id], c = WEAPON_COMBAT[id];
  const per = (n) => Math.round(n / c.interval);
  if (id === 'mender') return `Heals allies ~${per((c.heal[0] + c.heal[1]) / 2)}/s, repairs & builds ~${per((c.repair[0] + c.repair[1]) / 2)}/s`;
  if (id === 'grenade') return `${w.count} frags, big splash`;
  if (w.melee) return `${w.blurb} ${c.dmg[0]}-${c.dmg[1]} dmg · ${(1 / c.interval).toFixed(1)}/s · ${c.range} m`;
  if (w.projectile) return 'Rockets: devastating vs structures';
  return `${c.dmg[0]}-${c.dmg[1]} dmg · ${(1 / c.interval).toFixed(1)}/s · ${c.range} m`;
}
