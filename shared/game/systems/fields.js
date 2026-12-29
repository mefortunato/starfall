// Control Fields (DESIGN §8, roadmap P3.1 + P3.2): the match half. Sites come from the map (shared/game/fields-map.js,
// match.map.fields); this system owns the towers (indestructible solids), the capture windows and the capture itself.
// Numbers: ../fields-data.js. Bots: ../bots-roles-data.js FIELD_AI and ../bot-fields.js (the AI commander's planning is P3.6).
//
// - Fields start neutral and change hands only during windows. The opening window (3:00, 90 s) opens EVERY field; after that one
//   field window every 3 minutes (90 s), announced 30 s ahead. The field that opens is the one whose last window is oldest, then
//   the one held longest (neutral = longest), then a seeded rank. (Fields start overrun by a nest in DESIGN §8.1: that part waits
//   for the nests/Broodmother work, so every field is claimable at the opening window.)
// - In an open window the soldiers standing in the 20 m zone capture it: 1 soldier 40 s, 2 28 s, 3+ 22 s. Both teams in the zone =
//   contested, the bar freezes. A lone team that is not the holder builds its bar (or undoes the other team's first); the holder
//   alone in the zone undoes the attackers' bar; an empty zone loses progress slowly. A field can flip again in the same window.
//   The holder need not stand in the zone. At the end of a window the bar is lost; a window still contested then stays open while
//   it stays contested, up to 30 s more.
// - A flip pays each soldier of the new owner in the zone WINDOWS.captureCredits and calls match.hook('onFieldFlip', view, from, to, capturers)
//   (capturers: the soldiers of the new owner in the zone; P3.3 field-outposts.js collapses the pad structures, P3.4 dominance.js pays bounties). A field's owner and a held-since time are all the other systems need: match.fields.owned(team).
//
// API (match.fields): list() → field views, get(n), at(x, z, extra) → view | null, owned(team) → number of fields team holds,
//   windows() → views with a window (announced, open or extended), nextWindow() → { at, kind } | null, zone(n) → { counts, contested },
//   botGoal(bot) → a goal for Bot.goal or null, stats.
//   View: { id, n, name, kind, side, type, x, z, radius, owner (-1 | 0 | 1), since, last (when its last window opened, public), win: null | { state ('announced' | 'open' |
//   'extended'), openAt, closeAt, seq }, prog { team, v }, counts [n0, n1], contested, pads [{ id, x, z, r }], tower }.
// Wire (messages: contracts in docs/ARCHITECTURE.md): fld { k: 'ann' | 'open' | 'ext' | 'close' | 'flip' | 'next', ... } on each
//   change; welcome.sys.fields = { f: [field rows], o: [owner per field], w: [window rows], nx: { in, kind } | null }; snapshot
//   sys.fields = { w: [[n, state, left, pct, team, contested, n0, n1]] } for fields with a window (omitted when none).

import { mulberry32 } from '../../terrain.js';
import { MATCH, TEAMS } from '../data.js';
import { FIELDS as F, WINDOWS as W } from '../fields-data.js';
import { fieldAt } from '../fields-map.js';
import { fieldBotGoal } from '../bot-fields.js';

const r1 = (v) => Math.round(v * 10) / 10;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const STATE = { announced: 0, open: 1, extended: 2 };

export default function fields(match) {
  const enabled = match.settings.fields !== false && (match.map.fields?.length ?? 0) > 0;
  const rnd = mulberry32((match.seed ^ F.seedSalt ^ 0x77a1) >>> 0);
  const list = enabled ? match.map.fields.map((f) => ({
    f, owner: -1, since: 0, lastWindow: -1e9, win: null, prog: { team: -1, v: 0 }, counts: [0, 0], contested: false, rank: rnd(),
    firstContestAt: null,
  })) : [];
  const stats = {
    fields: list.length, windows: 0, opening: 0, announced: 0, extended: 0, closed: 0, flips: [0, 0], reflips: 0, firstFlipAt: null,
    early: [0, 0], defended: [0, 0], contestedSeconds: 0, zoneSeconds: [0, 0], botZoneSeconds: [0, 0], held: [0, 0], credits: 0, lostBars: 0, bySeat: { bot: 0, person: 0 },
  };
  let seq = 0;
  let next = enabled ? { at: W.openingAt, kind: 'opening', announced: false, ids: [], told: [false, false] } : null;
  let acc = 0;
  let windowsLive = false;   // some field has a window (announced, open or extended): bots look at it

  // ---------------------------------------------------------------- the towers

  if (enabled) {
    const solids = [];
    for (const e of list) {
      const t = e.f.tower, ground = match.terrain.heightAt(t.x, t.z);
      solids.push(match.colliders.add({
        kind: 'box', x: t.x, z: t.z, yaw: 0, hx: t.r, hz: t.r, y0: ground - 1.5, top: ground + t.h, owner: `field:${e.f.n}`, piece: 'tower', nav: F.tower.nav,
      }));
    }
    match.nav.setBlockers(solids.filter((c) => c.nav), 0.7);
  }

  // ---------------------------------------------------------------- helpers

  const soldierIn = (p, f) => p.role === 'soldier' && p.alive && !!p.pos && flat(p.pos, f) <= f.radius;
  // Window Intel (commander module): a team with it learns of a field window `lead` s before everybody else. Until the
  // public announcement that window exists only for that team: in its views, messages, welcome and snapshot.
  const early = (e, team) => (next && !next.announced && next.told[team] && next.ids.includes(e.f.n)
    ? { state: 'announced', openAt: next.at, closeAt: next.at + W.seconds, seq: seq + 1, kind: next.kind } : null);
  const winOf = (e, team) => e.win ?? early(e, team);
  const view = (e, team, win = winOf(e, team)) => ({
    id: e.f.id, n: e.f.n, name: e.f.name, kind: e.f.kind, side: e.f.side, type: e.f.type, x: e.f.x, z: e.f.z, radius: e.f.radius,
    owner: e.owner, since: e.since, last: e.lastWindow, win: win ? { ...win } : null, prog: { ...e.prog }, counts: [...e.counts], contested: e.contested,
    pads: e.f.pads, tower: e.f.tower,
  });
  const winRow = (e, team, win = winOf(e, team)) => (win ? [
    e.f.n, STATE[win.state], Math.max(0, Math.ceil(
      win.state === 'announced' ? win.openAt - match.time : win.state === 'open' ? win.closeAt - match.time : win.closeAt + W.extendMax - match.time)),
    Math.round(e.prog.v * 100), e.prog.team, e.contested ? 1 : 0, e.counts[0], e.counts[1],
  ] : null);
  const count = (e) => {
    const c = [0, 0];
    for (const p of match.players.values()) if (soldierIn(p, e.f)) c[p.team]++;
    return c;
  };
  const say = (m) => match.broadcast({ t: 'alert', m, b: 1 }); // b: 1 = the client shows a banner for this (client/src/systems/fields.js), no toast
  const secs = (v) => `${Math.round(v)} s`;

  // ---------------------------------------------------------------- the schedule

  /** The fields of the next field window: oldest last window, then held longest (neutral first), then the seeded rank. */
  function pick() {
    // `windows` counts the opening window too: the first field window is number 1.
    const centre = W.centreEvery > 0 && stats.windows % W.centreEvery === 1 % W.centreEvery ? list.find((e) => e.f.kind === 'centre' && !e.win) : null;
    if (centre) return centre;
    let best = null;
    for (const e of list) {
      if (e.win) continue;
      if (!best || e.lastWindow < best.lastWindow || (e.lastWindow === best.lastWindow && (e.since < best.since || (e.since === best.since && e.rank < best.rank)))) best = e;
    }
    return best;
  }

  const newNext = (at, kind) => ({ at, kind, announced: false, ids: [], told: [false, false] });
  /** The field of the next field window, chosen once (at the first announcement to anyone). */
  const choose = () => (next.ids.length ? next.ids : (next.ids = [pick()].filter(Boolean).map((e) => e.f.n)));
  const annMsg = (ids, dur) => ({ t: 'fld', k: 'ann', f: ids, in: r1(Math.max(0, next.at - match.time)), dur, w: next.kind });
  const opensLine = (n) => `${list[n].f.name} opens for capture in ${secs(next.at - match.time)}.`;

  /** Window Intel: tell the teams that hear of the next field window early. */
  function intel() {
    for (const t of [0, 1]) {
      const lead = match.teamModules?.(t)?.fieldIntel ?? 0;
      if (!(lead > 0) || next.told[t] || match.time < next.at - W.announce - lead) continue;
      const [n] = choose();
      if (n === undefined) continue;
      next.told[t] = true;
      stats.early[t]++;
      match.toTeam(t, annMsg(next.ids, W.seconds));
      match.toTeam(t, { t: 'alert', m: `Window Intel: ${opensLine(n)}`, b: 1 });
    }
  }

  function announce() {
    const opening = next.kind === 'opening';
    if (opening) next.ids = list.filter((e) => !e.win).map((e) => e.f.n);
    else choose();
    next.announced = true;
    const dur = opening ? W.openingSeconds : W.seconds;
    seq++;
    for (const n of next.ids) list[n].win = { state: 'announced', openAt: next.at, closeAt: next.at + dur, seq, kind: next.kind };
    stats.announced++;
    const fresh = (p) => !next.told[p.team]; // a team that heard early is not told twice (spectators have no team)
    match.broadcast(annMsg(next.ids, dur), fresh);
    match.broadcast({ t: 'alert', m: opening ? `Control Fields open for capture in ${secs(next.at - match.time)}: every field can be claimed.`
      : next.ids.length ? opensLine(next.ids[0]) : `A field opens for capture in ${secs(next.at - match.time)}.`, b: 1 }, fresh);
  }

  function open() {
    const opening = next.kind === 'opening';
    for (const n of next.ids) {
      const e = list[n];
      if (!e?.win) continue;
      e.win.state = 'open';
      e.lastWindow = match.time;
      e.prog = { team: -1, v: 0 };
      e.firstContestAt = null;
      e.openOwner = e.owner;
      e.defenders = new Set();
    }
    stats.windows++;
    if (opening) stats.opening++;
    match.broadcast({ t: 'fld', k: 'open', f: next.ids, left: r1(opening ? W.openingSeconds : W.seconds), w: next.kind });
    say(opening ? 'The Control Fields are open: hold a zone to claim it!' : `${list[next.ids[0]].f.name} is open: hold the zone to capture it!`);
    // The window after this one: one field window `every` s after this window opened (the opening window counts).
    next = newNext(next.at + W.every, 'field');
    match.broadcast({ t: 'fld', k: 'next', in: r1(Math.max(0, next.at - match.time)), w: next.kind });
  }

  function close(e) {
    if (e.prog.v > 0) stats.lostBars++;
    // Defended: the holder at the window's opening still holds it, and these soldiers stood in the zone against an attacker.
    if (e.owner >= 0 && e.owner === e.openOwner && e.defenders?.size) {
      stats.defended[e.owner]++;
      match.hook('onFieldHeld', view(e), e.owner, [...e.defenders].map((id) => match.players.get(id)).filter((p) => p?.team === e.owner));
    }
    e.win = null;
    e.prog = { team: -1, v: 0 };
    e.contested = false;
    stats.closed++;
    match.broadcast({ t: 'fld', k: 'close', f: [e.f.n], o: e.owner });
  }

  // ---------------------------------------------------------------- capture

  function flip(e, team, inZone) {
    const from = e.owner;
    if (e.win && e.flippedIn === e.win.seq) stats.reflips++;
    e.flippedIn = e.win?.seq;
    e.owner = team;
    e.since = match.time;
    e.prog = { team: -1, v: 0 };
    e.defenders?.clear();
    stats.flips[team]++;
    stats.firstFlipAt ??= match.time;
    for (const p of inZone) {
      if (p.team !== team) continue;
      p.credits = Math.min(MATCH.maxCredits, p.credits + W.captureCredits);
      stats.credits += W.captureCredits;
      stats.bySeat[p.bot ? 'bot' : 'person']++;
    }
    match.broadcast({ t: 'fld', k: 'flip', f: e.f.n, o: team, from, n: inZone.filter((p) => p.team === team).length });
    say(`${TEAMS[team].short} captured ${e.f.name}!`);
    match.hook('onFieldFlip', view(e), from, team, inZone.filter((p) => p.team === team));
  }

  /** One zone step of an open (or extended) window: dt seconds of presence. */
  function capture(e, dt) {
    const inZone = [];
    const c = [0, 0];
    for (const p of match.players.values()) if (soldierIn(p, e.f)) { c[p.team] += 1 + (match.abilities?.beaconWeight?.(p) ?? 0); inZone.push(p); }
    e.counts = c;
    e.contested = c[0] > 0 && c[1] > 0;
    if (e.owner >= 0 && c[1 - e.owner] > 0) for (const p of inZone) if (p.team === e.owner) e.defenders?.add(p.id);
    if (c[0] + c[1] > 0) for (const p of inZone) { stats.zoneSeconds[p.team] += dt; if (p.bot) stats.botZoneSeconds[p.team] += dt; }
    if (e.contested) { stats.contestedSeconds += dt; return; }
    const team = c[0] > 0 ? 0 : c[1] > 0 ? 1 : -1;
    if (team < 0) {
      e.prog.v = Math.max(0, e.prog.v - W.idleDecay * dt);
      if (e.prog.v === 0) e.prog.team = -1;
      return;
    }
    const n = c[team];
    const rate = 1 / W.captureSeconds[Math.min(n, W.captureSeconds.length) - 1];
    if (e.owner === team) {
      // The holder alone in the zone: it undoes the attackers' bar.
      if (e.prog.v > 0) e.prog.v = Math.max(0, e.prog.v - rate * W.holderBack * dt);
      if (e.prog.v === 0) e.prog.team = -1;
      return;
    }
    if (e.prog.v <= 0 || e.prog.team === team) {
      e.prog.team = team;
      e.prog.v += rate * dt;
      if (e.prog.v >= 1) flip(e, team, inZone);
      return;
    }
    // Another team's bar stands (a neutral field): undo it first.
    e.prog.v = Math.max(0, e.prog.v - rate * W.holderBack * dt);
    if (e.prog.v === 0) e.prog.team = -1;
  }

  /** Window bookkeeping for an open field: capture, then end or extend the window. */
  function step(e, dt) {
    capture(e, dt);
    if (match.time < e.win.closeAt) return;
    if (e.contested && match.time < e.win.closeAt + W.extendMax) {
      if (e.win.state !== 'extended') {
        e.win.state = 'extended';
        stats.extended++;
        match.broadcast({ t: 'fld', k: 'ext', f: e.f.n, left: r1(e.win.closeAt + W.extendMax - match.time) });
        say(`${e.f.name} is contested: the window stays open.`);
      }
      return;
    }
    close(e);
  }

  // ---------------------------------------------------------------- bots

  const api = {
    // `team` (optional): as that team knows them (Window Intel shows it a window before the public announcement).
    list: (team) => list.map((e) => view(e, team)),
    get: (n, team) => (list[n] ? view(list[n], team) : null),
    at: (x, z, extra = 0) => { const f = fieldAt(list.map((e) => e.f), x, z, extra); return f ? view(list[f.n]) : null; },
    owned: (team) => list.reduce((n, e) => n + (e.owner === team ? 1 : 0), 0),
    windows: (team) => list.filter((e) => winOf(e, team)).map((e) => view(e, team)),
    nextWindow: (team) => (next ? { at: next.at, kind: next.kind, announced: next.announced || !!next.told[team] } : null),
    zone: (n) => ({ counts: [...list[n].counts], contested: list[n].contested }),
    /** Hands field n to `team` as a capture would (tests, tools): the flip pays `by` (soldiers of that team) and calls onFieldFlip. */
    capture: (n, team, by = []) => { if (list[n] && list[n].owner !== team) flip(list[n], team, by); },
    botGoal: (bot) => (enabled ? fieldBotGoal(match, bot, () => api.windows(bot.p.team).filter((v) => !match.vision?.knows || match.vision.knows(bot.p.team, 'field', v.n)), windowsLive) : null),
    stats,
  };
  match.fields = api;

  // ---------------------------------------------------------------- hooks

  return {
    id: 'fields',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      if (!enabled) return;
      if (next && !next.announced && match.time >= next.at - (next.kind === 'opening' ? W.openingAnnounce : W.announce)) announce();
      if (next && !next.announced && next.kind === 'field') intel();
      if (next && next.announced && match.time >= next.at) open();
      windowsLive = list.some((e) => e.win) || !!next?.told.some(Boolean);
      acc += dt;
      if (acc < W.tick) return;
      const step_ = acc;
      acc = 0;
      for (const e of list) {
        if (e.owner >= 0) stats.held[e.owner] += step_;
        if (e.win && e.win.state !== 'announced') step(e, step_);
      }
    },

    welcome(p) {
      if (!enabled) return undefined;
      const rows = list.map((e) => ({
        n: e.f.n, id: e.f.id, nm: e.f.name, k: e.f.kind, s: e.f.side, ty: e.f.type, x: r1(e.f.x), z: r1(e.f.z), r: e.f.radius,
        t: [r1(e.f.tower.r), e.f.tower.h], pads: e.f.pads.map((p) => [r1(p.x), r1(p.z), p.r]),
      }));
      return {
        f: rows, o: list.map((e) => e.owner), w: list.map((e) => winRow(e, p?.team)).filter(Boolean),
        nx: next ? { in: r1(Math.max(0, next.at - match.time)), kind: next.kind, announced: api.nextWindow(p?.team).announced } : null,
        dom: match.dominance?.state(), // P3.4: bonuses, Bulwark, dominance (dom message shape)
      };
    },

    snapshot(p) {
      if (!enabled) return undefined;
      let w;
      for (const e of list) { const row = winRow(e, p?.team); if (row) (w ??= []).push(row); }
      return w ? { w } : undefined;
    },
  };
}
