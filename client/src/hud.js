// Everything drawn over the 3D view: vitals, team status, kill feed, toasts, chat,
// the minimap, the respawn / loadout shop, the commander's build bar, the scoreboard and
// the end-of-match screen. Plain DOM; the game calls in with its state.

import { createFigure } from './shell/loadout-figure.js';
import { actionIconKey, actionIconSvg } from './action-icons-data.js';
import './shell/loadout.css';
import {
  TEAMS, STRUCTURES, BUILD_MENU, WEAPONS, PRIMARIES, POWERS, POWER_IDS, MATCH,
  structureName, powerName, loadoutCost, weaponUnlocked,
} from '../../shared/game/data.js';
import { sfx } from './sfx.js';
import { initHudLayout, setHudMode } from './hud-layout.js';
import { initHudWindows } from './hud-windows.js';
import { DAMAGE_DIR, damageAngle, damageCenter } from './damage-dir.js';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../../shared/game/professions-data.js';
import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { ARMS, mayCarry } from '../../shared/game/arms-data.js';
import { EXTRAS, RANKS } from '../../shared/game/extras-data.js';
import { chooseDefaultLoadout } from '../../shared/game/default-loadout.js';
import { UNIT_TIERS, unitTier, unitInfo, unitUnlocked } from '../../shared/game/units-data.js';
import { getRace } from '../../shared/races.js';
import { primaryLoadoutIssue, unitIssue, unitLines, UNIT_TEXT } from './loadout-logic.js';
import { targetMarks, targetPulse, makeView, worldToMap, mapToWorld, yawToArrow, horizontalFov, coneHalf, markScale, pulseRings, rimDirection, nextZoom, toggleOrient, loadPrefs, savePrefs } from './minimap.js';
import { ZOOMS, ORIENT_LABEL, ORIENT_BUTTON, SIZES, COLORS, PULSE, TARGET } from './minimap-data.js';
import { BUILD_EXTRA_KEYS } from './vault-view-data.js';
import { POWER_KEYS } from './war-room-data.js';
import { loadRememberedLoadout, saveRememberedLoadout } from './keybinds.js';
import { DeployMap, renderSpecials } from './deploy-ui.js';
import { weaponSpecials, specialsSummary, specialsText } from './special-info.js';
import { DEPLOY_TEXT } from './deploy-map-data.js';
import { SPECIAL_TEXT } from './special-info-data.js';
import { AttackBar } from './attack-bar.js';
import { makeTabs } from './ui-tabs.js';
import { SPECTATE_TEXT } from './spectate-data.js';

/** The line drawing of a weapon, for the loadout screen (systems add items without one: they get the generic mark). */
function weaponIcon(id) {
  const box = document.createElement('i');
  box.className = 'lo-icon';
  box.innerHTML = actionIconSvg(actionIconKey(`weapon.${id}`) || 'generic');
  return box;
}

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
    this.root.classList.toggle('spectating', !!game.spectating);
    initHudLayout(this.root);
    initHudWindows(this.root);
    for (const id of ['killfeed', 'toasts', 'chat-log', 'cmd-build', 'cmd-powers', 'cmd-selected', 'scoreboard', 'endscreen', 'respawn-body']) $(id).replaceChildren();
    this.minimap = $('minimap');
    this.mctx = this.minimap.getContext('2d');
    this.mapBg = null;
    this.mapView = null;
    this.mmPrefs = loadPrefs(localStorage);
    $('mm-orient').onclick = () => this.mapToggleOrient();
    $('mm-zoom').onclick = () => this.mapNextZoom();
    this.mapButtons();
    // The loadout: the player's own pick for this profession if they ever made one (remembered per player and profession),
    // else the smart default (default-loadout.js), re-derived while the respawn sheet is open so it follows tech and credits.
    const remembered = loadRememberedLoadout(game.myName, this.profession());
    this.loadoutChosen = !!remembered;
    this.loadout = remembered || this.defaultLoadout();
    this.spawnAt = null;
    this.deployMap = new DeployMap(this); // the map on the deploy screen and the spawn marker on the minimap (deploy-ui.js)
    this.shopTab = 'unit'; // the open tab of the loadout pickers (deploy sheet and services screen)
    this.specPin = null;  // the weapon whose special attacks the player pinned open (info button), else the hovered or picked one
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
    this.attackBar = new AttackBar(game, this.root);
    this.figure = createFigure(); // the soldier in the middle of the loadout screen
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
    this.attackBar.dispose();
    this.figure.dispose();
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
    if (from?.kind) e.dataset.kind = from.kind; // callout / order / ack: the chat filter hides by it (systems/comms.js)
    if (from) {
      if (from.spec) { e.classList.add('spec'); e.append(el('span', 'spec-tag', SPECTATE_TEXT.tag)); } // set by the server, so no name can fake or hide it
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
    const how = structure ? structureName(structure.type, structure.team) : weapon === 'strike' ? 'orbital strike' : weapon === 'star' ? 'falling star' : WEAPONS[weapon]?.name || weapon || '';
    if (killer && killer !== victim) e.append(name(killer), how ? ` [${how}] ` : ' ✕ ', name(victim)); // no weapon when the kill was out of sight (die.hid)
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
      const d = $('dmg-dir'), K = DAMAGE_DIR;
      const body = s.rig.firstPerson ? null : g.project(s.pos.x, s.pos.y + g.race.height * K.chestFrac, s.pos.z);
      const c = damageCenter(s.rig.firstPerson, body, innerWidth, innerHeight);
      d.style.left = `${Math.round(c.x)}px`;
      d.style.top = `${Math.round(c.y)}px`;
      d.style.transform = `translate(-50%, -50%) rotate(${damageAngle(s.pos, s.yaw, from)}rad)`;
      d.style.opacity = 1;
      clearTimeout(this.ddT);
      this.ddT = setTimeout(() => { d.style.opacity = 0; }, K.holdMs);
    }
  }

  // ---------------------------------------------------------------- per frame / periodic

  frame(dt) {
    this.hurtT = Math.max(0, this.hurtT - dt * 1.2);
    const lowHp = this.g.mode === 'soldier' && this.g.hp < 30 ? 0.35 + Math.sin(performance.now() / 200) * 0.1 : 0;
    $('vignette').style.opacity = Math.max(this.hurtT, lowHp);
    this.orderMarker();
    this.drawMinimap(); // every frame: the arrow and a turning map must follow the camera smoothly
    this.drawMinimapTargets();
    this.drawMinimapSelf();
    this.deployMap.frame(); // the chosen spawn point on the deploy map and the minimap while dead
    this.attackBar.frame();
  }

  /** Slower updates (about 8 per second). */
  update() {
    const g = this.g;
    const mode = g.mode;
    $('crosshair').hidden = mode !== 'soldier';
    setHudMode(mode);
    $('vitals').hidden = mode !== 'soldier';
    $('cmdbar').hidden = mode !== 'commander';
    if (mode !== 'commander') this.root.classList.remove('show-mods');
    $('help').textContent = g.spectating ? '' : mode === 'commander'
      ? 'W/S pan · A/D turn · Z/C strafe · edges pan · wheel zoom · 1-0 build · R rotate · drag select · N all units · right-click order · Q/X/Y/U powers · M assault · J feint · E clear order · Space home · Tab scores'
      : g.inputMode?.helpText() ?? '';
    this.topbar();
    this.vitals();
    if (mode === 'commander') this.commandBar();
    this.respawnPanel();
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
      const side = el('div', `sh ${t.id === g.team && !g.spectating ? 'mine' : ''}`);
      const label = el('span', null, `${t.short}${t.id === g.team && !g.spectating ? ' (you)' : ''}`);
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
    const max = g.maxHp || g.race.hp;
    $('hp-fill').style.width = `${Math.max(0, g.hp / max) * 100}%`;
    $('hp-fill').style.background = g.hp / max > 0.5 ? '#7edc93' : g.hp / max > 0.25 ? '#f4c871' : '#ff5a48';
    $('hp-text').textContent = `${Math.max(0, Math.ceil(g.hp))}`;
  }

  orderMarker() {
    const g = this.g;
    const o = g.teamInfo[g.team]?.order;
    const m = $('order-marker');
    if (!o || g.spectating || g.mode === 'over' || g.commsUi?.hasMarker()) { m.hidden = true; return; }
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

  /** What a deploy button says now: on the sheet, and on the card of systems/team-view.js. */
  deployState() {
    const g = this.g, wait = Math.ceil(g.respawnIn), queued = !!g.deployQueued, ready = g.respawnIn <= 0;
    return { queued, ready, text: queued ? (ready ? 'Deploying…' : `Deploying in ${wait} s · Space to cancel`) : ready ? 'Deploy (Space)' : `Deploy when ready (Space) · ${wait} s` };
  }

  respawnPanel() {
    const g = this.g;
    const panel = $('respawn');
    const show = g.mode === 'dead' && !g.quickRespawn && !g.teamView?.on;   // quickRespawn: the match deploys us itself (the Duel Yard)
    panel.hidden = !show;
    if (!show) { // deployed: the deploy map and its marker go with the sheet
      this.respawnKey = '';
      this.deployMap.clear();
      const body = $('respawn-body');
      if (body.firstChild) body.replaceChildren();
      return;
    }
    if (!this.loadoutChosen) this.loadout = this.defaultLoadout();
    const tech = g.tech, who = g.myArms?.() ?? null;
    const points = g.spawnPoints();
    const chooseSpawn = (id) => { this.spawnAt = id; this.deployMap.hover = null; this.sendLoadout(); this.respawnKey = ''; sfx.ui(); };
    this.deployMap.setPoints(points, this.spawnAt, chooseSpawn);
    const key = [...tech].join() + (who ? `${who.prof}${who.rank}` : '') + points.map((s) => s.data.id).join() + JSON.stringify(this.loadout) + this.spawnAt + Math.floor(g.credits / 10) + (g.teamInfo[g.team]?.commander ?? 'ai');
    const wait = Math.ceil(g.respawnIn), d = this.deployState();
    $('respawn-timer').textContent = g.respawnIn > 0 ? `You can deploy in ${wait} s` : 'Ready to deploy';
    this.deployBtn.classList.toggle('queued', d.queued);
    this.deployBtn.classList.toggle('ready', d.ready);
    this.deployBtn.textContent = d.text;
    if (key === this.respawnKey) return;
    this.respawnKey = key;

    const body = $('respawn-body');
    body.replaceChildren();
    const l = this.loadout;
    const set = (patch) => { this.pick(patch); this.respawnKey = ''; sfx.buy(); };

    // Three columns: what you can buy, your soldier and what they carry, where you deploy; the cost and warnings underneath.
    const cols = el('div', 'rs-cols');
    const panel2 = (title) => { const p = el('div', 'lo-panel'); if (title) p.append(el('h3', 'lo-head', title)); return p; };
    const armory = panel2('Weapons'), soldier = panel2('Units');
    const parts = { unit: el('div'), primary: el('div'), extras: el('div') };
    armory.append(parts.primary, el('h3', 'lo-head', 'Items'), parts.extras);
    soldier.append(parts.unit);
    this.loadoutShop(armory, l, set, parts);
    this.loadoutFigure(soldier, l, who);
    const where = el('div', 'rs-where');
    cols.append(armory, soldier, where);
    body.append(cols);
    const cost = loadoutCost({
      unit: unitUnlocked(l.unit, tech) ? l.unit : 1,
      primary: l.primary && weaponUnlocked(l.primary, tech, who) ? l.primary : null,
      mender: l.mender && weaponUnlocked('mender', tech, who), grenades: l.grenades && weaponUnlocked('grenade', tech),
    });
    const foot = el('div', 'rs-foot');
    const notes = el('div', 'rs-notes');
    notes.append(el('p', `cost ${cost > g.credits ? 'short' : ''}`, `Loadout ¤ ${cost} · you have ¤ ${g.credits}${cost > g.credits ? ' — extras you can\'t afford are left behind' : ''}`));
    const ui = unitIssue({ unit: l.unit, tech, credits: g.credits });
    if (ui) {
      const race = g.race.id, pick = unitInfo(race, l.unit).name, get = unitInfo(race, ui.fallback).name;
      notes.append(el('p', 'cost short', ui.kind === 'locked' ? `${pick} isn't unlocked yet, so you'll deploy as ${get}.` : `${pick} costs ¤ ${unitTier(l.unit).cost} (you have ¤ ${g.credits}), so you'll deploy as ${get}.`));
    }
    const issue = primaryLoadoutIssue({ primary: l.primary, tech, credits: g.credits, profession: this.profession(), who });
    if (issue?.kind === 'locked') {
      notes.append(el('p', 'cost short', `${WEAPONS[l.primary].name} isn't unlocked yet, so you'll deploy with ${issue.fallback ? WEAPONS[issue.fallback].name : 'no gun but the sidearm'}. Pick another weapon, or ask your commander to build what it needs.`));
    } else if (issue?.kind === 'cost') {
      notes.append(el('p', 'cost short', `${WEAPONS[l.primary].name} costs ¤ ${WEAPONS[l.primary].cost} (you have ¤ ${g.credits}), so you'll deploy with ${issue.fallback ? WEAPONS[issue.fallback].name : 'the sidearm'}.`));
    }
    foot.append(notes);
    body.append(foot);

    where.append(el('h3', null, DEPLOY_TEXT.heading));
    where.append(el('p', 'dm-hint', DEPLOY_TEXT.hint));
    const dm = this.deployMap, deployAt = el('div', 'deploy-at');
    const sp = el('div', 'spawns');
    for (const s of points) {
      const b = el('button', `item ${dm.chosenId === s.data.id ? 'on' : ''}`);
      b.dataset.spawn = s.data.id;
      b.append(el('b', null, dm.nameOf(s.data.id)), el('small', null, DEPLOY_TEXT.option(dm.fromEnemy(s.data))));
      b.onclick = () => chooseSpawn(s.data.id);
      // Pointing at or focusing an option shows it on the map before it is picked (touch: the tap that picks it also shows it).
      b.onmouseenter = b.onfocus = () => dm.setHover(s.data.id);
      b.onmouseleave = b.onblur = () => dm.setHover(null);
      sp.append(b);
    }
    deployAt.append(dm.mount(), sp);
    where.append(deployAt);
    if (g.teamInfo[g.team]?.commander == null) {
      const cmd = el('button', 'take-command', 'Take command of the team');
      cmd.onclick = () => g.net.send({ t: 'role', role: 'commander' });
      foot.append(cmd);
    }
  }

  /**
   * Draws the unit, primary-weapon and extras pickers for loadout `l` into `body`; set(patch) is called
   * with the change a click makes. Shared by the respawn screen and the stronghold services screen. With `parts`
   * ({ unit, primary, extras } elements) all three show at once in those; without it they are tabs in `body`.
   */
  loadoutShop(body, l, set, parts = null) {
    const g = this.g;
    const tech = g.tech, who = g.myArms?.() ?? null;
    // Special attacks (special-info.js): a short line on each card, the full explanation in a panel under the extras that
    // follows what you point at (hover or focus), else the weapon you pinned with its info button, else your primary.
    const me = g.roster.get(g.myId);
    const detail = el('div', 'spec-detail');
    // The panel's height must not follow the weapon explained, or the sheet (centred on screen) jumps and the card under a
    // still mouse changes: hidden copies of every explanation share its grid cell, so it is always as tall as the longest.
    const detailWrap = el('div', 'spec-wrap');
    const sids = [];
    let hovered = null;
    const showSpecials = () => {
      // On the extras tab with nothing pointed at or pinned, explain the first extra you carry (else the first one listed).
      const extra = this.shopTab === 'extras' ? (['mender', 'grenade'].find((w) => l[w === 'grenade' ? 'grenades' : w]) || 'mender') : null;
      const id = hovered ?? this.specPin ?? (this.shopTab === 'unit' ? unitTier(l.unit).weapon : null) ?? extra ?? l.primary ?? 'pistol';
      if (detail.dataset.weapon !== id || detail.dataset.race !== `${me?.race}.${me?.prof}`) {
        renderSpecials(detail, weaponSpecials(id, me));
        detail.dataset.race = `${me?.race}.${me?.prof}`;
        if (parts && weaponBlurb(id)) detail.prepend(el('p', 'spec-blurb', `${WEAPONS[id].name}: ${weaponBlurb(id)}`));
      }
    };
    /** The card for weapon `wid` (null = the sidearm): the pick button, its special-attack line and an info button for touch. */
    const cell = (b, wid) => {
      const sid = wid || 'pistol', w = el('div', 'cell');
      sids.push(sid);
      b.append(el('small', 'spec', specialsSummary(sid, me)));
      b.title = specialsText(sid, me);
      const info = el('button', `info ${this.specPin === sid ? 'on' : ''}`, SPECIAL_TEXT.infoButton);
      info.type = 'button';
      info.title = SPECIAL_TEXT.infoTitle(WEAPONS[sid].name);
      info.setAttribute('aria-label', info.title);
      info.onclick = (e) => {
        e.stopPropagation();
        this.specPin = this.specPin === sid ? null : sid;
        hovered = null;
        for (const i of body.querySelectorAll('.cell .info')) i.classList.toggle('on', i === info && this.specPin === sid);
        showSpecials();
        detail.scrollIntoView?.({ block: 'nearest' });
        sfx.ui();
      };
      const enter = () => { hovered = sid; showSpecials(); }, leave = () => { hovered = null; showSpecials(); };
      w.onmouseenter = enter; w.onmouseleave = leave;
      b.addEventListener('focus', enter); b.addEventListener('blur', leave);
      w.append(b, info);
      return w;
    };
    // Unit, primary weapon and extras are three tabs (ui-tabs.js), so the screen needs no scroll bar; the open tab survives the
    // rebuild a pick causes. The explanation panel sits under both.
    const tabs = parts ? { pane: (id) => parts[id], setNote() {} } : makeTabs({
      cls: 'shop-tabs',
      tabs: [{ id: 'unit', label: 'Unit' }, { id: 'primary', label: 'Primary weapon' }, { id: 'extras', label: 'Extras' }],
      active: this.shopTab,
      onChange: (id) => { this.shopTab = id; hovered = null; showSpecials(); },
    });
    // The three units of my race: each a body with a melee weapon of its own (units-data.js). A stage has one health, speed, price.
    const units = el('div', 'shop units'), race = me?.race ?? g.race.id;
    const mineUnit = unitUnlocked(l.unit, tech) ? unitTier(l.unit).tier : 1;
    for (const U of UNIT_TIERS) {
      const info = unitInfo(race, U.tier), unlocked = unitUnlocked(U.tier, tech), on = U.tier === mineUnit;
      const need = U.req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)).join(' + ');
      if (on) tabs.setNote('unit', info.name);
      const b = el('button', `item ${on ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.dataset.unit = U.tier;
      b.append(el('b', null, info.name), el('span', null, U.cost ? `¤ ${U.cost}` : 'free'), el('small', 'unit-weapon', `${info.weapon} · ${U.style}`));
      if (!unlocked) b.append(el('small', null, need ? `Needs ${need}` : 'Given up for the Last Stand'));
      for (const t of unitLines(U, getRace(race))) b.append(el('small', null, t));
      if (parts) b.prepend(weaponIcon(U.weapon));
      const w = cell(b, U.weapon);
      b.title = `${info.text}\n${UNIT_TEXT[U.style]}`;
      b.onclick = () => {
        if (!unlocked) { this.toast(`${info.name} isn't unlocked yet: your team needs ${need}`, 'info', 2500); return; }
        this.specPin = null;
        set({ unit: U.tier });
      };
      units.append(w);
    }
    tabs.pane('unit').append(units);
    /** What is missing before weapon `id` may be bought: buildings, and the rank of the profession's extra (arms-data.js). */
    const needs = (id) => [...WEAPONS[id].req.filter((r) => !tech.has(r)).map((r) => structureName(r, g.team)), ...(mayCarry(id, who) ? [] : [`${EXTRAS[who.prof].name} ${'I'.repeat(ARMS[id][who.prof])}`])].join(' + ');
    const grid = el('div', 'shop');
    if (who && EXTRAS[who.prof]) grid.append(this.extraCard(who, tech));
    for (const id of [null, ...PRIMARIES.filter((w) => mayCarry(w, who && { ...who, rank: 3 }))]) {      // what this profession can never carry is not offered
      const w = id ? WEAPONS[id] : null;
      const unlocked = !id || weaponUnlocked(id, tech, who);
      const picked = l.primary === id || (!id && l.primary && !weaponUnlocked(l.primary, tech, who));
      if (picked) tabs.setNote('primary', w && unlocked ? w.name : 'No gun');
      const b = el('button', `item ${picked && unlocked ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.dataset.weapon = id || 'pistol';
      b.append(el('b', null, w ? w.name : 'No gun'), el('span', null, w ? `¤ ${w.cost}` : 'free'));
      if (!unlocked) b.append(el('small', null, `Needs ${needs(id)}`));
      else { const t = w ? weaponBlurb(id) : who && !mayCarry('pistol', who) ? 'Your unit\'s weapon alone' : 'Your unit\'s weapon and the Pulse Pistol'; const sm = el('small', 'blurb', t); sm.title = t; b.append(sm); }
      b.onclick = () => {
        if (!unlocked) { this.toast(`${w.name} isn't unlocked yet: it needs ${needs(id)}`, 'info', 2500); return; }
        this.specPin = null;
        set({ primary: id });
      };
      grid.append(cell(b, id));
    }
    tabs.pane('primary').append(grid);
    const extras = el('div', 'shop');
    for (const [key2, wid] of [['mender', 'mender'], ['grenades', 'grenade']]) {
      if (!mayCarry(wid, who)) continue;
      const w = WEAPONS[wid];
      const unlocked = weaponUnlocked(wid, tech, who);
      const b = el('button', `item ${l[key2] && unlocked ? 'on' : ''} ${unlocked ? '' : 'locked'}`);
      b.dataset.weapon = wid;
      b.append(el('b', null, w.name), el('span', null, `¤ ${w.cost}`));
      b.append(el('small', unlocked ? 'blurb' : null, unlocked ? weaponBlurb(wid) : `Needs ${needs(wid)}`));
      b.onclick = () => {
        if (!unlocked) { this.toast(`${w.name} isn't unlocked yet: it needs ${needs(wid)}`, 'info', 2500); return; }
        set({ [key2]: !l[key2] });
      };
      extras.append(cell(b, wid));
    }
    for (const sys of g.systems || []) sys.loadoutExtras?.(extras, l, set); // systems add their own consumables (N.9 Recall Beacon)
    tabs.pane('extras').append(extras);
    const on = [...extras.querySelectorAll('.item.on')].map((b) => b.querySelector('b')?.textContent).filter(Boolean);
    tabs.setNote('extras', on.length ? (on.length > 2 ? `${on.length} picked` : on.join(', ')) : 'None picked');
    if (parts) for (const b of [...parts.primary.querySelectorAll('.item'), ...parts.extras.querySelectorAll('.item')]) b.prepend(weaponIcon(b.dataset.weapon));
    else body.append(tabs.bar, tabs.body);
    showSpecials();
    detailWrap.append(detail);
    for (const sid of sids) {
      const ghost = el('div', 'spec-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      renderSpecials(ghost, weaponSpecials(sid, me));
      detailWrap.append(ghost);
    }
    body.append(detailWrap);
  }

  /** The middle of the loadout screen: the soldier you will deploy as, and the hands' worth of things they carry. */
  loadoutFigure(box, l, who) {
    const g = this.g, me = g.roster.get(g.myId), race = me?.race ?? g.race.id;
    const tier = unitUnlocked(l.unit, g.tech) ? l.unit : 1;
    const melee = unitTier(tier).weapon, gun = l.primary && weaponUnlocked(l.primary, g.tech, who) ? l.primary : null;
    box.append(this.figure.canvas, el('p', 'lo-name', unitInfo(race, unitTier(tier).tier).name));
    const carry = el('div', 'lo-carry');
    const items = [melee, gun, l.mender && weaponUnlocked('mender', g.tech, who) && 'mender', l.grenades && weaponUnlocked('grenade', g.tech) && 'grenade'].filter(Boolean);
    for (const id of items) { const slot = el('span'); slot.append(weaponIcon(id), document.createTextNode(WEAPONS[id].name)); carry.append(slot); }
    box.append(carry);
    this.figure.show({ race, faction: g.teamDef.faction, color: g.teamDef.color, team: g.team, prof: me?.prof, weapon: gun || melee });
  }

  /** My profession (the roster says; the key of the remembered loadout and of the action bar layout). */
  profession() { return this.g.roster.get(this.g.myId)?.prof || DEFAULT_PROFESSION; }

  /** What the match would give me with no pick of mine: the smart default for my profession, tech and credits. */
  /** What my profession fights with besides the blade: its three ranks, and what opens the next one (DESIGN §17.20). */
  extraCard(who, tech) {
    const E = EXTRAS[who.prof], card = el('div', 'extra-card');
    card.append(el('b', null, E.name));
    E.ranks.forEach((r, i) => {
      const open = who.rank > i, R = RANKS[i], row = el('p', open ? 'open' : '');
      row.append(el('i', null, 'I'.repeat(i + 1)), el('span', null, `${r.name}: ${r.text}`));
      if (!open) row.append(el('small', null, `Personal level ${R.level}${R.needs && !tech.has(R.needs) ? ` and ${structureName(R.needs, this.g.team)}` : ''}`));
      card.append(row);
    });
    return card;
  }

  defaultLoadout() { return chooseDefaultLoadout({ profession: this.profession(), tech: this.g.tech, credits: this.g.credits, who: this.g.myArms?.() ?? null }); }

  /** The player picks (part of) a loadout: remembered for this profession, sent to the match. */
  pick(patch) {
    this.loadout = { ...this.loadout, ...patch };
    this.loadoutChosen = true;
    saveRememberedLoadout(this.g.myName, this.profession(), this.loadout);
    this.sendLoadout();
  }

  /** Tell the match my loadout (my pick, or `auto`: use the smart default at every spawn) and spawn point. */
  sendLoadout() {
    if (this.g.spectating) return;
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
      const noSeams = def.depot && !g.map.seams?.length; // N.6d: a depot needs ore seams
      const b = el('button', `bb ${cmd.placing?.type === type ? 'on' : ''} ${missing.length || noSeams ? 'locked' : g.flux < def.cost ? 'poor' : ''}`);
      b.dataset.type = type;
      b.append(el('kbd', null, i < 10 ? String((i + 1) % 10) : BUILD_EXTRA_KEYS[type]?.label ?? ''), el('b', null, structureName(type, g.team)), el('span', null, `◆ ${def.cost}`));
      b.title = `${def.blurb}${missing.length ? `\nRequires: ${missing.map((r) => structureName(r, g.team)).join(', ')}` : ''}\nHealth ${def.hp} · builds in ${def.time} s`;
      b.onclick = () => { cmd.startPlacing(type); sfx.ui(); };
      build.append(b);
    });

    const pw = $('cmd-powers');
    pw.replaceChildren();
    POWER_IDS.filter((id) => !POWERS[id].perk || g.perksUi?.owns(POWERS[id].perk)).forEach((id) => {
      const def = POWERS[id];
      const cd = Math.max(0, (info.cooldowns?.[id] || 0) - g.time);
      const why = g.assaultUi?.powerLock(id) ?? null; // §17.21: what it still needs
      const b = el('button', `bb power ${cmd.power === id ? 'on' : ''} ${cd > 0 || why ? 'locked' : g.flux < def.cost ? 'poor' : ''}`);
      b.append(el('kbd', null, POWER_KEYS[id].label), el('b', null, powerName(id, g.team)), el('span', null, cd > 0 ? `${Math.ceil(cd)} s` : `◆ ${def.cost}`));
      b.title = why ? `${def.blurb}\n${why}` : def.blurb;
      b.dataset.power = id;
      b.onclick = () => { cmd.startPower(id); sfx.ui(); };
      pw.append(b);
    });

    const selBox = $('cmd-selected');
    selBox.replaceChildren();
    if (sel) {
      const d = sel.data, def = STRUCTURES[d.type];
      const name = el('b', null, structureName(d.type, d.team));
      name.style.color = TEAMS[d.team].color;
      selBox.append(name, el('div', null, d.progress < 1 ? (g.constructionUi?.status(d) ?? `Building ${Math.round(d.progress * 100)}%`) : `Health ${Math.max(0, Math.ceil(d.hp))} / ${Math.ceil(g.maxHpOf?.(d) ?? def.hp)}`));
      if (d.team === g.team) selBox.append(...(g.constructionUi?.buttons(d, el) ?? [])); // N.6c: send workers to a site, repair
      if (d.team === g.team && d.type !== 'stronghold') {
        const del = el('button', 'small', g.constructionUi?.cancelLabel(d) ?? 'Demolish (Del)');
        del.onclick = () => cmd.demolish();
        selBox.append(del);
      }
    } else {
      selBox.append(el('div', 'muted', info.order ? `Order: ${info.order.kind}` : 'No order: soldiers choose their own targets'));
    }
    $('cmd-leave').onclick = () => g.net.send({ t: 'role', role: 'soldier' });
  }

  // ---------------------------------------------------------------- minimap (maths in minimap.js, numbers in minimap-data.js)

  /** The terrain as one image in world orientation (x right, z down), drawn turned and scaled by drawMinimap. */
  buildMapBg() {
    const g = this.g, N = 220, R = g.map.radius;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    const col = [0, 0, 0];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N * 2 - 1) * R, z = ((j + 0.5) / N * 2 - 1) * R;
        const h = g.terrain.heightAt(x, z);
        const gx = g.terrain.heightAt(x + 3, z) - h;
        g.terrain.colorAt(x, z, h, Math.min(1, Math.abs(gx) / 3), col);
        const shade = 0.75 + Math.max(-0.3, Math.min(0.3, gx * 0.15));
        const k = (j * N + i) * 4;
        const out = Math.hypot(x, z) > R - 50 ? 0.4 : 1;
        img.data[k] = col[0] * 255 * shade * out;
        img.data[k + 1] = col[1] * 255 * shade * out;
        img.data[k + 2] = col[2] * 255 * shade * out;
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapBg = c;
  }

  /** What the map is centred on and which way it faces: your soldier, or the commander's camera. */
  mapSubject() {
    const g = this.g;
    if (g.spectateCtl) return g.spectateCtl.mapSubject();
    const mate = g.teamView?.mapSubject();
    if (mate) return mate;
    if (g.mode === 'commander') return { pos: { x: g.commanderCtl.target.x, z: g.commanderCtl.target.y }, yaw: g.commanderCtl.yaw, shown: true };
    return { pos: g.soldier.pos, yaw: g.soldier.yaw, shown: g.mode === 'soldier' };
  }

  /** The current view (refreshed every frame by drawMinimap); the systems' overlays map through hud.map(). */
  mapViewNow() {
    const g = this.g, s = this.mapSubject();
    this.mapView = makeView({ orient: this.mmPrefs.orient, zoom: this.mmPrefs.zoom, radius: g.map.radius, base: g.map.bases[g.team], pos: s.pos, yaw: s.yaw });
    return this.mapView;
  }

  /** World to minimap pixels (the canvas is N pixels wide). */
  map(x, z, N) { return worldToMap(x, z, this.mapView || this.mapViewNow(), N); }
  /** Minimap pixels to world. */
  unmap(px, py, N) { return mapToWorld(px, py, this.mapView || this.mapViewNow(), N); }

  mapSetPrefs(p) {
    this.mmPrefs = { ...this.mmPrefs, ...p };
    savePrefs(localStorage, this.mmPrefs);
    this.mapView = null;
    this.mapButtons();
  }
  mapToggleOrient() { this.mapSetPrefs({ orient: toggleOrient(this.mmPrefs.orient) }); }
  mapNextZoom() { this.mapSetPrefs({ zoom: nextZoom(this.mmPrefs.zoom) }); }

  /** The two small buttons on the map's corners: label and tooltip follow the options. */
  mapButtons() {
    const o = $('mm-orient'), z = $('mm-zoom');
    if (o) { o.textContent = ORIENT_BUTTON[this.mmPrefs.orient]; o.title = ORIENT_LABEL[this.mmPrefs.orient]; o.classList.toggle('on', this.mmPrefs.orient === 'rotate'); }
    if (z) { z.textContent = `${ZOOMS[this.mmPrefs.zoom]}x`; z.title = 'Minimap zoom: click for the next level'; z.classList.toggle('on', this.mmPrefs.zoom > 0); }
  }

  drawMinimap() {
    const g = this.g;
    if (!this.mapBg) this.buildMapBg();
    const c = this.minimap, ctx = this.mctx, N = c.width, R = g.map.radius;
    const v = this.mapViewNow();
    // Marker sizes follow the displayed size of the map (smaller on phones), measured now and then, not every frame.
    if (!this.mmScale || (this.mmFrames = (this.mmFrames || 0) + 1) % 40 === 0) this.mmScale = markScale(N, c.clientWidth);
    const s = this.mmScale;
    ctx.clearRect(0, 0, N, N);
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#070511';
    ctx.fillRect(0, 0, N, N);
    ctx.save();
    ctx.translate(N / 2, N / 2);
    ctx.scale(N / (2 * v.span), N / (2 * v.span));
    ctx.rotate(v.angle);
    ctx.translate(-v.cx, -v.cz);
    ctx.drawImage(this.mapBg, -R, -R, R * 2, R * 2);
    g.vision?.drawFog(ctx, R); // fog of war over the terrain (systems/vision.js); the sites and markers below stay clear
    ctx.restore();
    const k = N / (v.span * 2);
    for (const w of g.map.wells) {
      if (g.vision && !g.vision.knows('well', w.id)) continue; // U.4: a well shows once the team has seen it
      const [x, y] = this.map(w.x, w.z, N);
      ctx.fillStyle = '#5dffc8';
      ctx.globalAlpha = g.vision?.markState(w.x, w.z, 6) === 'mem' ? 0.5 : 1; // remembered: dimmed
      ctx.fillRect(x - 2 * s, y - 2 * s, 4 * s, 4 * s);
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = Math.max(1, s * 0.9);
    ctx.strokeStyle = COLORS.allyEdge;
    for (const st of g.structures.values()) {
      const d = st.data, [x, y] = this.map(d.x, d.z, N);
      const r = d.type === 'stronghold' ? SIZES.strongholdHalf * s : Math.max(2 * s, STRUCTURES[d.type].radius * k * 1.4);
      ctx.fillStyle = TEAMS[d.team].color;
      ctx.globalAlpha = d.progress < 1 ? 0.5 : 1;
      if (d.team !== g.team && g.vision?.markState(d.x, d.z, STRUCTURES[d.type].radius) === 'mem') ctx.globalAlpha *= 0.55; // a remembered enemy structure
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      if (d.type === 'stronghold' || d.progress >= 1) ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    // Soldiers: allies always, enemies when someone on the team can see them (close to an ally or a structure).
    const allies = [];
    for (const [id, b] of g.bodies) if (b.alive && g.roster.get(id)?.team === g.team) allies.push(b.pos);
    if (g.mode === 'soldier') allies.push(g.soldier.pos);
    const ownStructs = [...g.structures.values()].filter((st) => st.data.team === g.team).map((st) => st.data);
    ctx.lineWidth = SIZES.dotOutline * s;
    for (const [id, b] of g.bodies) {
      const r = g.roster.get(id);
      if (!b.alive || !r) continue;
      const enemy = r.team !== g.team && !g.spectating;
      if (enemy) {
        const seen = g.vision?.on ? !b.hidden : allies.some((p) => Math.hypot(p.x - b.pos.x, p.z - b.pos.z) < 70) || ownStructs.some((st) => Math.hypot(st.x - b.pos.x, st.z - b.pos.z) < 55);
        if (!seen) continue;
      }
      const [x, y] = this.map(b.pos.x, b.pos.z, N);
      ctx.fillStyle = enemy ? COLORS.enemy : TEAMS[r.team].light;
      ctx.strokeStyle = enemy ? COLORS.enemyEdge : COLORS.allyEdge;
      ctx.beginPath();
      ctx.arc(x, y, (enemy ? SIZES.enemy : SIZES.ally) * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Order.
    for (const t of g.spectating ? [0, 1] : [g.team]) {
      const o = g.teamInfo[t]?.order;
      if (!o) continue;
      const [x, y] = this.map(o.x, o.z, N);
      ctx.strokeStyle = g.spectating ? TEAMS[t].color : o.kind === 'attack' ? '#ff6a4a' : o.kind === 'defend' ? '#6ab8ff' : '#ffffff';
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(x, y, 6 * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Home: when the map is turned or zoomed and your base is off it, a small arrow on the rim points the way.
    const hb = g.map.bases[g.team], [hx, hy] = this.map(hb.x, hb.z, N), dir = rimDirection(hx, hy, N);
    if (dir && !g.spectating) {
      const px = N / 2 + dir[0] * (N / 2 - 7 * s), py = N / 2 + dir[1] * (N / 2 - 7 * s), a = Math.atan2(dir[1], dir[0]);
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * 5 * s, py + Math.sin(a) * 5 * s);
      ctx.lineTo(px + Math.cos(a + 2.3) * 5 * s, py + Math.sin(a + 2.3) * 5 * s);
      ctx.lineTo(px + Math.cos(a - 2.3) * 5 * s, py + Math.sin(a - 2.3) * 5 * s);
      ctx.closePath();
      ctx.fillStyle = g.teamDef.color;
      ctx.strokeStyle = COLORS.homeArrow;
      ctx.lineWidth = 1.2 * s;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = g.spectating ? COLORS.allyEdge : g.teamDef.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  /**
   * You: drawn after everything else, including the systems' overlays (camps, Vey), so nothing covers it. A big
   * outlined arrow in its own colour, a view cone showing where you look and how wide, and a pulse right after spawning.
   */
  /** Targeted enemies, drawn over the dots and the systems' overlays: the enemy I am fighting gets a pulsing red double ring with
   *  cross ticks, the one marked with Tab a white ring; one off the map's edge shows as a coloured arrow on the rim. */
  drawMinimapTargets() {
    const g = this.g, t = g.targeting;
    if (g.mode !== 'soldier' || !t) return;
    const marks = targetMarks(t.aim, g.engaged);
    if (!marks.length) return;
    const ctx = this.mctx, N = this.minimap.width, s = this.mmScale || 1;
    const phase = targetPulse(performance.now() / 1000, TARGET.pulseSeconds);
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
    ctx.clip();
    for (const m of marks) {
      const p = g.posOf(m.id);
      if (!p) continue;
      const [x, y] = this.map(p[0], p[2], N);
      const col = m.kind === 'fight' ? TARGET.fight : TARGET.aim;
      const dir = rimDirection(x, y, N);
      ctx.lineWidth = TARGET.width * s;
      ctx.strokeStyle = col;
      if (dir) { // off the map: an arrow on the rim
        const px = N / 2 + dir[0] * (N / 2 - TARGET.rim * s * 1.6), py = N / 2 + dir[1] * (N / 2 - TARGET.rim * s * 1.6), a = Math.atan2(dir[1], dir[0]);
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * TARGET.rim * s, py + Math.sin(a) * TARGET.rim * s);
        ctx.lineTo(px + Math.cos(a + 2.4) * TARGET.rim * s, py + Math.sin(a + 2.4) * TARGET.rim * s);
        ctx.lineTo(px + Math.cos(a - 2.4) * TARGET.rim * s, py + Math.sin(a - 2.4) * TARGET.rim * s);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.strokeStyle = TARGET.edge;
        ctx.fill();
        ctx.stroke();
        continue;
      }
      const r = TARGET.ringInner * s;
      // Dark halo under the ring so it reads on any terrain.
      ctx.strokeStyle = TARGET.edge;
      ctx.lineWidth = (TARGET.width + 2) * s;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = TARGET.width * s;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      if (m.kind === 'fight') {
        ctx.globalAlpha = 1 - phase;
        ctx.beginPath(); ctx.arc(x, y, r + (TARGET.ringOuter - TARGET.ringInner + TARGET.pulseGrow * phase) * s, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        const a0 = r + 1 * s, a1 = r + TARGET.tick * s;
        ctx.beginPath();
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * a0, y + dz * a0); ctx.lineTo(x + dx * a1, y + dz * a1); }
        ctx.stroke();
      } else {
        ctx.setLineDash([3 * s, 2 * s]);
        ctx.beginPath(); ctx.arc(x, y, r + 2 * s, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  drawMinimapSelf() {
    const g = this.g, ctx = this.mctx, N = this.minimap.width, s = this.mmScale || 1;
    const sub = this.mapSubject();
    if (!sub.shown) { this.mmShown = false; return; }
    const now = performance.now();
    if (!this.mmShown) { this.mmShown = true; this.mmPulseAt = now; }
    const v = this.mapView || this.mapViewNow();
    const [x, y] = worldToMap(sub.pos.x, sub.pos.z, v, N);
    const ang = yawToArrow(sub.yaw, v), half = coneHalf(horizontalFov(g.camera.fov * Math.PI / 180, g.camera.aspect));
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    // View cone.
    const len = SIZES.cone * s;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, len);
    grad.addColorStop(0, 'rgba(56, 242, 255, 0.55)');
    grad.addColorStop(1, 'rgba(56, 242, 255, 0.05)');
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, len, ang - half, ang + half);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = COLORS.coneEdge;
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(ang - half) * len, y + Math.sin(ang - half) * len);
    ctx.lineTo(x, y);
    ctx.lineTo(x + Math.cos(ang + half) * len, y + Math.sin(ang + half) * len);
    ctx.stroke();
    // Spawn pulse.
    for (const ring of pulseRings((now - this.mmPulseAt) / 1000)) {
      ctx.strokeStyle = COLORS.own;
      ctx.globalAlpha = ring.alpha;
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.arc(x, y, (SIZES.own + ring.r * PULSE.maxRadius) * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // The arrow: white halo, dark outline, bright fill.
    const L = SIZES.own * s, cs = Math.cos(ang), sn = Math.sin(ang);
    const pt = (fwd, side) => [x + cs * fwd - sn * side, y + sn * fwd + cs * side];
    const poly = [pt(L, 0), pt(-L * 0.8, L * 0.75), pt(-L * 0.35, 0), pt(-L * 0.8, -L * 0.75)];
    ctx.beginPath();
    poly.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ownRing;
    ctx.lineWidth = (SIZES.ownOutline * 2 + 2) * s;
    ctx.stroke();
    ctx.strokeStyle = COLORS.ownEdge;
    ctx.lineWidth = SIZES.ownOutline * 1.4 * s;
    ctx.stroke();
    ctx.fillStyle = COLORS.own;
    ctx.fill();
    ctx.restore();
  }

  onMinimap(e) {
    const g = this.g;
    if (g.mode !== 'commander' && !g.commsUi && !g.spectateCtl) return;
    const r = this.minimap.getBoundingClientRect();
    const N = this.minimap.width;
    const [x, z] = this.unmap((e.clientX - r.left) / r.width * N, (e.clientY - r.top) / r.height * N, N);
    if (g.spectateCtl) { g.spectateCtl.flyTo(x, z); return; }
    if (g.commsUi?.onMinimap(e, [x, z])) return; // the command key held: ping a team command there
    if (g.mode !== 'commander') return;
    if (e.button === 2 && g.warbandUi?.orderAt(x, z, e.shiftKey)) return; // §17.21: selected units go there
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
        const name = el('td', null, `${r.name}${PROFESSIONS[r.prof] ? ` (${PROFESSIONS[r.prof].name})` : ''}${r.role === 'commander' ? ' ★ cmdr' : ''}${g.commsUi?.isField(r.id) ? ' ◆ field cmdr' : ''}${r.bot ? ' · bot' : ''}`);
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
    const title = g.spectating ? el('h1', 'win', SPECTATE_TEXT.won(TEAMS[winner].name)) : el('h1', won ? 'win' : 'lose', (won && g.endText?.win) || (won ? 'VICTORY' : 'DEFEAT'));
    const sub = el('p', null, (won && g.endText?.sub) || `${TEAMS[winner].name} destroyed the enemy stronghold after ${fmtTime(time)}.`);
    const scores = el('div', 'sb');
    this.scoreboard(stats, scores);
    const actions = el('div', 'actions');
    if (online) actions.append(el('p', 'muted', `Next battle starts in ${MATCH.restartDelay} seconds…`));
    else {
      const again = el('button', null, g.endText?.again ?? (g.net.replay ? SPECTATE_TEXT.againReplay : g.spectating ? SPECTATE_TEXT.againSolo : 'Play again'));
      again.onclick = onAgain;
      actions.append(again);
      if (g.net.recording?.ready && g.onReplay) {
        const replay = el('button', 'ghost', SPECTATE_TEXT.endReplay);
        replay.onclick = () => g.onReplay();
        actions.append(replay);
      }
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
  if (w.melee) return `${w.blurb ? `${w.blurb} ` : ''}${c.dmg[0]}-${c.dmg[1]} dmg · ${(1 / c.interval).toFixed(1)}/s · ${c.range} m`;
  if (w.projectile) return 'Rockets: devastating vs structures';
  return `${c.dmg[0]}-${c.dmg[1]} dmg · ${(1 / c.interval).toFixed(1)}/s · ${c.range} m`;
}
