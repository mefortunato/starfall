// Client half of team commands (shared/game/systems/comms.js, N.10c, DESIGN §17.10): the command key (K.1: tap = attack the
// fighting target or rally here; hold = the quick command menu, point commands at my own position),
// typed /phrases, a minimap ping, the world marker and minimap marker of the active command, the toast and log line when a
// command arrives, the "Commands: everyone" chip, the commander's field-commander panel, the field commander badge and the
// chat filter. The pure logic is in command-ui.js, numbers in command-ui-data.js.
//
// Receives cmdinfo { k, x, z, id, idk, by, name, role, since, until, to? } (own team; `to` = a direct command to me) and
// fcmd { perm, fields }; welcome.sys.comms = { perm, fields, active }. Sends cmd { k, x?, z?, id? } and fcmd { op, id?, perm? }.
// Hooks other code calls: game.commsUi.{ open, release, menuKey, phrase, onMinimap, isField, badge }. Audio cues are a later
// package: it listens for the `starfall:commandHeard` event on document (detail = the command record).

import './comms.css';
import { MENU, MARKER, PRESS, CHAT_FILTER_LABEL, PERMS, PERM_LABEL } from '../command-ui-data.js';
import { parsePhrase, cmdPayload, classifyPress, menuSnapshotAt, tapIntent, markerState, recTarget, chatVisible, nextFilter, loadFilter, saveFilter, cmdLine, permText } from '../command-ui.js';
import { COMMANDS } from '../../../shared/game/comms-data.js';
import { TEAMS } from '../../../shared/game/data.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};
const def = (k) => MENU.find((m) => m.k === k);

export default function comms(game) {
  let perm = 'everyone';
  let fields = new Set();
  let active = null;     // the team's command record
  let direct = null;     // a command given to me alone
  let filter = loadFilter(localStorage);
  let menuOpen = false, hovered = -1, snap = null;
  let pressAt = null, pinged = false, lastTap = -1e9; // K.1: the command key's press time (performance.now seconds)
  const clock = () => performance.now() / 1000;
  const hud = document.getElementById('hud');
  const chat = document.getElementById('chat');
  const log = document.getElementById('chat-log');

  // ---------------------------------------------------------------- DOM
  const menu = el('div', 'cu-menu');
  menu.hidden = true;
  menu.append(el('div', 'cu-head', 'Command'));
  MENU.forEach((m, i) => {
    const b = el('button', 'cu-item');
    b.type = 'button';
    b.style.setProperty('--c', m.color);
    b.append(el('kbd', null, m.key), el('i', null, m.glyph), el('span', null, COMMANDS[m.k].label));
    b.title = COMMANDS[m.k].hint;
    b.onmouseenter = () => { hovered = i; paintMenu(); };
    b.onmouseleave = () => { if (hovered === i) { hovered = -1; paintMenu(); } };
    b.onclick = () => { choose(m.k); close(); };
    menu.append(b);
  });
  menu.append(el('small', 'cu-foot', 'Digit, G or click · acts at your position · release to close'));
  hud.append(menu);

  const bar = el('div', 'cu-bar');
  const chip = el('button', 'cu-chip');
  chip.type = 'button';
  const filterBtn = el('button', 'cu-filter');
  filterBtn.type = 'button';
  filterBtn.title = 'Which bot chat lines show: all, orders and acknowledgements only, or none';
  filterBtn.onclick = () => { filter = nextFilter(filter); saveFilter(localStorage, filter); paintFilter(); };
  bar.append(chip, filterBtn);
  chat.insertBefore(bar, log);

  const panel = el('div', 'cu-panel');
  panel.hidden = true;
  hud.append(panel);
  chip.onclick = () => { if (iAmCommander()) { panel.hidden = !panel.hidden; if (!panel.hidden) paintPanel(); } };

  const marker = el('div', 'cu-marker');
  marker.hidden = true;
  const dmarker = el('div', 'cu-marker direct');
  dmarker.hidden = true;
  hud.append(marker, dmarker);

  function paintFilter() {
    filterBtn.textContent = CHAT_FILTER_LABEL[filter];
    log.dataset.hide = ['callout', 'order', 'ack'].filter((k) => !chatVisible(k, filter)).join(' ');
  }
  function paintChip() {
    chip.textContent = permText(perm);
    chip.disabled = !iAmCommander();
    chip.title = iAmCommander() ? 'Click to appoint field commanders and set who may command' : 'Who may give team commands (the commander sets it)';
  }

  // ---------------------------------------------------------------- who am I, who is a field commander
  const me = () => game.roster?.get(game.myId);
  const iAmCommander = () => me()?.role === 'commander' || game.mode === 'commander';
  const isField = (id) => fields.has(id);

  function paintPanel() {
    panel.replaceChildren();
    panel.append(el('h4', null, 'Command bar'));
    const row = el('div', 'cu-perms');
    row.append(el('span', null, 'Who may command'));
    for (const p of PERMS) {
      const b = el('button', p === perm ? 'on' : '', PERM_LABEL[p]);
      b.type = 'button';
      b.onclick = () => game.net.send({ t: 'fcmd', op: 'perm', perm: p });
      row.append(b);
    }
    panel.append(row);
    panel.append(el('h5', null, 'Field commanders'));
    const list = el('div', 'cu-list');
    const mates = [...(game.roster?.values() ?? [])].filter((r) => r.team === game.team && r.role === 'soldier').sort((a, b) => a.name.localeCompare(b.name));
    if (!mates.length) list.append(el('div', 'muted', 'No soldiers on your team yet.'));
    for (const r of mates) {
      const line = el('div', 'cu-row');
      const n = el('b', null, `${isField(r.id) ? '◆ ' : ''}${r.name}${r.bot ? ' · bot' : ''}`);
      n.style.color = TEAMS[r.team].color;
      const b = el('button', isField(r.id) ? 'on' : '', isField(r.id) ? 'Revoke' : 'Appoint');
      b.type = 'button';
      b.dataset.id = r.id;
      b.onclick = () => game.net.send({ t: 'fcmd', op: isField(r.id) ? 'revoke' : 'appoint', id: r.id });
      const ore = el('button', 'cu-gather', 'Gather');
      ore.type = 'button';
      ore.dataset.id = r.id;
      ore.title = 'Order this soldier to gather ore';
      ore.onclick = () => game.net.send({ t: 'cmd', k: 'gather', to: r.id });
      line.append(n, b, ore);
      list.append(line);
    }
    panel.append(list, el('small', 'muted', `Up to 2. Field commanders can command even when only they may.`));
    const close = el('button', 'cu-close', '×');
    close.type = 'button';
    close.onclick = () => { panel.hidden = true; };
    panel.append(close);
  }

  // ---------------------------------------------------------------- the menu
  function paintMenu() { [...menu.querySelectorAll('.cu-item')].forEach((b, i) => b.classList.toggle('hot', i === hovered)); }

  /** The point under the crosshair (a commander: the camera's focus) and what is aimed at, taken when the menu opens. */
  function aimSnapshot() {
    let ground = null;
    if (game.mode === 'commander') ground = [game.commanderCtl.target.x, game.commanderCtl.target.y];
    else {
      const at = game.soldier.rig.lookPoint(false);
      ground = [at[0], at[2]];
    }
    const id = game.targeting?.aim ?? null;
    const dsc = id ? game.targeting.describe(id) : null;
    return { ground, aim: id ? { id, hostile: !!dsc?.hostile } : null };
  }

  function canMenu() { return game.mode === 'soldier' && game.soldier.alive && !game.chatting; }
  /** The command key went down: a tap or a hold is decided when it comes up (or the threshold passes: frame() opens the menu). */
  function open() {
    if (pressAt !== null || menuOpen || !canMenu()) return false;
    pressAt = clock(); pinged = false;
    return true;
  }
  function openMenu() {
    menuOpen = true; hovered = -1;
    snap = menuSnapshotAt(aimSnapshot(), game.soldier.pos); // point commands use where I stand, targets keep the aim
    paintMenu();
    menu.hidden = false;
  }
  function close() { menuOpen = false; menu.hidden = true; hovered = -1; }
  /** Quick press: attack my marked enemy or the one I am fighting, else rally at my own position. */
  function tap() {
    const t = clock();
    if (t - lastTap < PRESS.tapCooldown || !canMenu()) return;
    const r = tapIntent({ enemy: game.targeting.describe(game.targeting.aim)?.hostile ? game.targeting.aim : game.engaged, pos: game.soldier.pos });
    if (r.error) { game.hud.toast(r.error, 'err', 2200); return; }
    lastTap = t;
    game.net.send(r.msg);
  }
  /** The menu key was let go: a quick press is a tap; after a long press pick the highlighted entry, if any. */
  function release() {
    if (pressAt === null) return;
    const held = clock() - pressAt;
    pressAt = null;
    if (!menuOpen) { if (!pinged && classifyPress(held) === 'tap') tap(); return; }
    const k = hovered >= 0 ? MENU[hovered].k : null;
    close();
    if (k) choose(k);
  }
  /** While the menu is open the digit keys pick and Escape closes. Returns true when the key was consumed. */
  function menuKey(e) {
    if (!menuOpen) return false;
    const m = MENU.find((x) => e.code === `Digit${x.key}` || e.code === `Numpad${x.key}` || e.code === `Key${x.key}`);
    if (m) { choose(m.k); close(); return true; }
    if (e.code === 'Escape') { close(); return true; }
    return false;
  }

  /** Sends command k at the snapshot (or a fresh one). */
  function choose(k, at = null) {
    const s = at ?? snap ?? aimSnapshot();
    const r = cmdPayload(k, s);
    if (r.error) { game.hud.toast(r.error, 'err', 2200); return false; }
    game.net.send(r.msg);
    return true;
  }
  /** Typed chat: "/rally" and friends. True when the text was a command (it is not sent as chat). */
  function phrase(text) {
    const k = parsePhrase(text);
    if (!k) return false;
    if (!(game.mode === 'commander' || canMenu() || game.soldier?.alive)) { game.hud.toast('Commands need a living soldier or the commander.', 'err', 2200); return true; }
    choose(k, aimSnapshot());
    return true;
  }
  /** A minimap click (hud.onMinimap): with the menu key held, left = rally there, right = attack there. True when handled. */
  function onMinimap(e, world) {
    if (!game.controls?.down_('commandMenu') || game.mode !== 'soldier') return false;
    pinged = true; // the ping is this press's command: its release is not also a tap
    choose(e.button === 2 ? 'attack' : 'rally', { ground: world, aim: null });
    return true;
  }

  // ---------------------------------------------------------------- markers
  const now = () => game.time ?? 0;
  const worldPos = (rec) => {
    const t = recTarget(rec);
    const at = t ? game.posOf(t) : null;
    if (at) return { x: at[0], y: at[1] + 3, z: at[2] };
    if (!Number.isFinite(rec.x)) return null;
    return { x: rec.x, y: game.terrain.heightAt(rec.x, rec.z) + 4, z: rec.z };
  };
  function place(node, rec, label) {
    const st = markerState(rec, now());
    if (!st || game.mode === 'over') { node.hidden = true; return; }
    const w = worldPos(rec);
    const p = w ? game.project(w.x, w.y, w.z) : null;
    if (!p) { node.hidden = true; return; }
    const d = def(rec.k);
    node.hidden = false;
    node.style.left = `${Math.min(innerWidth - 70, Math.max(70, p.x))}px`;
    node.style.top = `${Math.min(innerHeight - 90, Math.max(70, p.y))}px`;
    node.style.opacity = st.alpha;
    node.style.setProperty('--c', d?.color ?? '#fff');
    node.style.setProperty('--r', MARKER.roleColor[rec.role] ?? '#fff');
    const sp = game.mode === 'soldier' ? game.soldier.pos : null;
    const dist = sp ? ` ${Math.round(Math.hypot(w.x - sp.x, w.z - sp.z))} m` : '';
    const text = `${COMMANDS[rec.k]?.label ?? rec.k}${dist}`;
    const by = rec.name ? `${rec.name}${MARKER.roleName[rec.role] ? ` (${MARKER.roleName[rec.role]})` : ''}` : '';
    if (node.dataset.t !== text + by + (d?.glyph ?? '')) {
      node.dataset.t = text + by + (d?.glyph ?? '');
      node.replaceChildren(el('i', null, d?.glyph ?? '•'), el('b', null, text), el('small', null, [label, by].filter(Boolean).join(' ')));
    }
  }

  const origDraw = game.hud?.drawMinimap;
  let patched = null;
  if (origDraw && game.hud.mctx) {
    patched = function patchedDraw() {
      origDraw.call(this);
      try { drawMini(this); } catch { /* never break the HUD */ }
    };
    game.hud.drawMinimap = patched;
  }
  function drawMini(h) {
    const ctx = h.mctx, N = h.minimap.width, s = h.mmScale || 1, t = performance.now() / 1000;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    for (const rec of [active, direct]) {
      const st = markerState(rec, now());
      const w = st ? worldPos(rec) : null;
      if (!w) continue;
      const [x, y] = h.map(w.x, w.z, N);
      const d = def(rec.k);
      const pulse = 1 + 0.25 * Math.sin(t * 5);
      ctx.globalAlpha = st.alpha;
      ctx.strokeStyle = '#05030c';
      ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.arc(x, y, 6.5 * s * pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = d?.color ?? '#fff';
      ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.arc(x, y, 6.5 * s * pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = d?.color ?? '#fff';
      ctx.beginPath(); ctx.arc(x, y, 2 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- messages
  function heard(rec) {
    if (rec.by !== game.myId && rec.name && game.social?.muted(rec.name)) return; // muted: the marker stays (it is the team's plan), the noise goes
    const text = cmdLine(rec, game.myId);
    if (text && rec.by !== game.myId) game.hud.toast(text, 'info', MARKER.toastMs);
    if (text) game.hud.chat(null, text, 'sys cmdline');
    document.dispatchEvent(new CustomEvent('starfall:commandHeard', { detail: rec })); // the audio package listens here
  }
  function setFields(list, quiet) {
    const next = new Set(list ?? []);
    if (!quiet) {
      for (const id of next) if (!fields.has(id)) game.hud.chat(null, `${game.roster.get(id)?.name ?? 'A soldier'} is now a field commander.`, 'sys');
      for (const id of fields) if (!next.has(id)) game.hud.chat(null, `${game.roster.get(id)?.name ?? 'A soldier'} is no longer a field commander.`, 'sys');
    }
    fields = next;
  }

  const api = {
    id: 'comms',
    open, release, menuKey, phrase, onMinimap, isField,
    /** True while a command marker is on screen: the older team-order marker (hud.orderMarker) steps aside. */
    hasMarker: () => !!active && !!markerState(active, now()),
    /** A small badge for a target id (p3) or roster id: a field commander. */
    badge: (id) => { const n = typeof id === 'string' && /^p\d+$/.test(id) ? +id.slice(1) : id; return fields.has(n); },
    state: () => ({ perm, fields: [...fields], active, direct, filter, menuOpen }),
    choose,

    onWelcome(d) {
      if (!d) return;
      perm = d.perm ?? perm;
      setFields(d.fields, true);
      active = d.active?.k ? d.active : null;
      paintChip();
    },
    messages: {
      cmdinfo(msg) {
        if (msg.to !== undefined && msg.to !== null) { direct = msg; heard(msg); return; }
        const had = active;
        active = msg.k ? msg : null;
        if (msg.k) heard(msg);
        else if (had) { /* expired: the marker is gone with it */ }
      },
      fcmd(msg) {
        if (msg.perm !== perm) { perm = msg.perm; game.hud.chat(null, permText(perm), 'sys'); }
        setFields(msg.fields, false);
        paintChip();
        if (!panel.hidden) paintPanel();
      },
    },

    frame() {
      if (direct && !markerState(direct, now())) direct = null;
      if (active && !markerState(active, now())) active = null;
      place(marker, active, '');
      place(dmarker, direct, 'for you:');
      if (pressAt !== null && !menuOpen && !pinged && classifyPress(clock() - pressAt) === 'hold') { if (canMenu()) openMenu(); else pressAt = null; }
      if (!menuOpen && !menu.hidden) menu.hidden = true;
      if (menuOpen && !canMenu()) { close(); pressAt = null; }
      const showChip = game.mode !== 'over';
      if (bar.hidden === showChip) bar.hidden = !showChip;
      if (chip.disabled !== !iAmCommander()) paintChip();
      if (!panel.hidden && !iAmCommander()) panel.hidden = true;
    },

    dispose() {
      if (game.hud && patched && game.hud.drawMinimap === patched) game.hud.drawMinimap = origDraw;
      for (const n of [menu, panel, marker, dmarker, bar]) n.remove();
      delete log.dataset.hide;
      if (game.commsUi === api) delete game.commsUi;
    },
  };
  game.commsUi = api;
  paintFilter();
  paintChip();
  return api;
}

