// Vision and the fog of war (B.1, DESIGN §17.13), with the Scout Beacon item.
//
//  * Vision: a team sees what is within the radius of one of its sources: living soldiers, structures (the stronghold
//    farther, turrets their range plus a margin), pets and planted Scout Beacons (vision-data.js VISION.radius,
//    SCOUT.reveal). A fight reveals its fighters to each other's teams for VISION.revealOnAttack s. The terrain and the map
//    shape (bases, wells, camp and nest sites, outposts) are always known.
//  * The filter (authoritative, in the match, never in the client): every broadcast, welcome and snapshot passes the
//    filterMessage hook. Snapshots keep only the enemy soldiers, aliens, pets, structures and turret aims the receiver's
//    team sees; events about unseen places are dropped, trimmed or deferred until the place is seen (see FILTERS below).
//    The commander gets the same team filter (no sources of their own). Enemy structures become "known" to a team when
//    first seen (sent as `sadd` then) and their removal is told when the spot is seen again; aliens likewise (`alienadd`
//    when first seen). Bots perceive through match.vision.canSee (bots.js perceive).
//  * The Scout Beacon: bought at the stronghold services or ticked in the loadout window (`scout { op: 'want', on }`,
//    SCOUT.cost per charge, SCOUT.carry charges, lost on death); planted by the action `item.scout` (a SCOUT.channel s
//    cast broken by damage; ground point within SCOUT.placeRange, or the soldier's feet) as an entity `v<n>` with SCOUT.hp.
//    Its team sees SCOUT.reveal m around it. The enemy sees it only up close or in plain sight (SCOUT.detect) and can then
//    target and destroy it (it is targetable only while that team has found it); splash hurts it anyway. Limits per
//    soldier (oldest replaced) and per team (refused); it burns out after SCOUT.life s. Bots: a trivial default (buy with
//    spare credits, plant on the approach out of the base); B.3 brings the real plan.
//
// Messages: scout { op: 'want', on } (client → match); scout { k: 'state', want, n } (own, on change); vis { k: 'add', b:
// [row] } / { k: 'del', id, why } / { k: 'hp', id, hp } (beacons: own team always, the enemy while it has found them; row =
// { id, team, x, y, z, hp, max, by, until }); welcome.sys.vision (see welcome below). The channel uses the C.2 `cast` and
// the refusals `err` with id 'item.scout'. No snapshot data.
// API: match.vision = { on, visibleTo(team, x, z, pad?), canSee(viewer, obj), sources(team), beacons(team), detected(team),
// place(p, x?, z?), plant(p, x, z), buy(p, n?), n(p), want(p, on), stats }.

import { VISION as V, SCOUT as S, SCOUT_ID, SCOUT_TEXT as T, ACTION_LIST } from '../vision-data.js';
import { beaconSeen, placementError, affordable, botBuys, botOnApproach, structureRadius, exploreGrid, cellsInCircle, encodeCells, locKey } from '../vision.js';
import { STRUCTURES, MATCH } from '../data.js';
import { ECONOMY } from '../economy-data.js';
import { SEA_LEVEL } from '../../constants.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const TEAMS2 = [0, 1];

export default function vision(match) {
  const st0 = match.settings ?? {};
  const on = st0.vision === undefined ? (st0.sandbox ? V.sandbox : V.enabled) : st0.vision !== false;
  const stats = {
    on, bought: 0, planted: 0, refused: 0, destroyed: 0, expired: 0, replaced: 0, left: 0, found: 0, lost: 0, killedBy: { soldier: 0, other: 0 },
    revealedStructures: 0, revealedAliens: 0, deferred: 0, flushed: 0, dropped: 0, trimmed: 0, rowsCut: 0,
    bot: { bought: 0, planted: 0, tries: 0, killed: 0 },
  };

  // ---------------------------------------------------------------- state
  const beacons = new Map();                    // id → beacon entity
  let nextNum = 1;
  const detected = TEAMS2.map(() => new Map()); // team → Map(enemy beacon id → seen until)
  const revealed = TEAMS2.map(() => new Map()); // team → Map(target id 'p3' / 's12' / 'a5' → until): fighters shown
  const known = TEAMS2.map(() => new Map());    // team → Map(enemy structure id → { x, z, r }) the team has seen
  const inView = TEAMS2.map(() => new Set());   // team → enemy structure ids in vision at the last pass
  const knownAliens = TEAMS2.map(() => new Set());
  const pending = TEAMS2.map(() => new Map());  // team → Map(key → { x, z, pad, msg }): events told when the spot is seen
  const structTeam = new Map();                 // structure id → team (an sdel arrives after the structure is gone)
  const sentProj = TEAMS2.map(() => new Set()); // team → projectile ids it was told about (their boom always follows)
  const carry = new WeakMap();                  // soldier → { want, n, sent }
  const botAt = new WeakMap();                  // bot → next think time

  // U.4: the enemy stronghold is a location like the others, known once seen (VISION.discover.knownEnemyStronghold = the old rule).
  const D = V.discover;
  const discoverOn = on && D.enabled;
  if (!discoverOn || D.knownEnemyStronghold) {
    for (const t of TEAMS2) for (const u of TEAMS2) {
      const s = match.teams[u].stronghold;
      if (s && u !== t) known[t].set(s.id, { x: s.x, z: s.z, r: STRUCTURES.stronghold.radius });
    }
  }
  // U.4: the discovered locations and explored cells per team (see "exploration" below).
  const disc = TEAMS2.map(() => new Set());          // team → location keys ('camp:c0', 'field:2', ...)
  const explored = TEAMS2.map(() => new Set());      // team → explored cell numbers
  const fresh = TEAMS2.map(() => ({ loc: [], cells: [] })); // told to the team's clients at the next reveal pass
  const grid = exploreGrid(match.map.radius, D.cell);
  stats.disc = { found: 0, cells: 0, msgs: 0, byKind: {}, firstAt: {}, sent: 0, bytes: 0 };

  const isTeam = (t) => t === 0 || t === 1;
  const tickKey = () => match.tickCount ?? 0;
  const combat = () => match.combat;

  // ---------------------------------------------------------------- vision maths
  // Who the sources are is memoised per tick (and dropped when a beacon, a spawn or a death changes it); their positions are
  // read live, so a soldier moved between ticks (tests, tools, the movement of this tick) is seen where it stands.

  const memo = TEAMS2.map(() => ({ key: -1, src: null }));
  function invalidate() { for (const f of memo) f.src = null; }

  /** The team's sources as [{ o (live object with x, z), r }]. */
  function liveSources(team) {
    const f = memo[team], k = tickKey();
    if (f.key === k && f.src) return f.src;
    f.key = k;
    const out = [], R = V.radius;
    for (const q of match.players.values()) if (q.alive && q.team === team && q.role === 'soldier') out.push({ o: q.pos, r: R.soldier });
    for (const s of match.structures.values()) {
      if (s.team !== team || s.hp <= 0) continue;
      let r = structureRadius(s.type);
      if (STRUCTURES[s.type].turret) r = Math.max(r, match.turretRange(s) + R.turretMargin);
      out.push({ o: s, r });
    }
    for (const b of beacons.values()) if (b.team === team && b.alive) out.push({ o: b.pos, r: S.reveal });
    for (const e of match.entities.values()) if (e.pet && e.alive && e.team === team) out.push({ o: e.pos, r: R.pet });
    f.src = match.reduce('visionSources', out, team); // P3.4: systems add places (the Uplink fields)
    return f.src;
  }
  const sources = (team) => liveSources(team).map(({ o, r }) => ({ x: o.x, z: o.z, r }));

  function visibleTo(team, x, z, pad = 0) {
    if (!on || !isTeam(team)) return true;
    const src = liveSources(team);
    for (let i = 0; i < src.length; i++) {
      const { o, r } = src[i], rr = r + pad, dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz <= rr * rr) return true;
    }
    return false;
  }

  const isStructure = (o) => typeof o?.type === 'string' && match.structures.get(o.id) === o;
  const revealedTo = (team, key) => (revealed[team].get(key) ?? -1) >= match.time;

  /** Does `viewer` (a player or a team number) see `obj` (a soldier, structure or entity)? Own team: always. */
  function canSee(viewer, obj) {
    const team = typeof viewer === 'number' ? viewer : viewer?.team;
    if (!on || !isTeam(team) || !obj) return true;
    if (obj.team === team) return true;
    let r;
    if (obj.beacon) r = detected[team].has(obj.id);
    else if (isStructure(obj)) r = revealedTo(team, `s${obj.id}`) || visibleTo(team, obj.x, obj.z, V.structurePad ? STRUCTURES[obj.type].radius : 0);
    else if (typeof obj.id === 'string') r = revealedTo(team, obj.id) || (!!obj.pos && visibleTo(team, obj.pos.x, obj.pos.z, obj.radius ?? 0));
    else r = !!obj.pos && (revealedTo(team, `p${obj.id}`) || visibleTo(team, obj.pos.x, obj.pos.z));
    return r;
  }

  /** canSee for a typed id ('p3', 's12', 'a5'); unknown ids count as unseen. */
  function seenId(team, id) {
    if (typeof id !== 'string') return false;
    const t = combat().resolve(id);
    return !!t && canSee(team, t.obj);
  }

  function reveal(team, key) {
    if (!isTeam(team) || !key) return;
    revealed[team].set(key, match.time + V.revealOnAttack);
  }

  // ---------------------------------------------------------------- sending

  function toTeam(team, msg) {
    for (const c of match.clients) if (c.player?.team === team) c.send(msg);
  }
  const hasClients = (team) => { for (const c of match.clients) if (c.player?.team === team) return true; return false; };

  function defer(team, key, x, z, pad, msg) {
    pending[team].set(key, { x, z, pad, msg });
    stats.deferred++;
    return null;
  }

  // ---------------------------------------------------------------- the beacon item: carrying and buying

  const cs = (p) => {
    let c = carry.get(p);
    if (!c) { c = { want: false, n: 0, sent: '' }; carry.set(p, c); }
    return c;
  };
  function sync(p) {
    if (!p.client) return;
    const c = cs(p), msg = { t: 'scout', k: 'state', want: c.want, n: c.n };
    const key = `${c.want}|${c.n}`;
    if (c.sent === key) return;
    c.sent = key;
    p.client.send(msg);
  }
  const sendErr = (p, m) => p.client?.send({ t: 'err', m, id: SCOUT_ID });
  const techOk = (team) => S.req.every((r) => match.teams[team].tech.has(r));

  /** Buys up to `k` charges for p now (capped by carry and credits). Returns the number bought, or the reason. */
  function buy(p, k = S.carry) {
    const c = cs(p);
    const room = S.carry - c.n;
    if (room <= 0) return T.owned;
    if (!techOk(p.team)) return T.tech;
    const n = affordable(p.credits, Math.min(k, room));
    if (n <= 0) return T.credits(S.cost);
    p.credits -= n * S.cost;
    c.n += n;
    stats.bought += n;
    if (p.bot) stats.bot.bought += n;
    sync(p);
    return n;
  }

  function want(p, onOff) {
    const c = cs(p);
    c.want = !!onOff;
    if (c.want && p.alive && p.role === 'soldier' && p.arsenal && c.n < S.carry) {
      if (!match.services?.canUseServices(p)) sendErr(p, T.services);
      else { const r = buy(p); if (typeof r === 'string') sendErr(p, r); }
    }
    sync(p);
  }

  // ---------------------------------------------------------------- planted beacons

  const rowOf = (b) => ({ id: b.id, team: b.team, x: r2(b.pos.x), y: r2(b.pos.y), z: r2(b.pos.z), hp: Math.ceil(b.hp), max: b.maxHp, by: b.owner, until: b.until === null ? null : r1(b.until) });
  const tellBeacon = (b, msg) => {
    toTeam(b.team, msg);
    const e = 1 - b.team;
    if (detected[e].has(b.id)) toTeam(e, msg);
  };

  function remove(b, why, by = null) {
    if (!beacons.has(b.id)) return;
    beacons.delete(b.id);
    match.removeEntity(b);
    invalidate();
    if (why === 'destroyed') { stats.destroyed++; if (by?.role === 'soldier') stats.killedBy.soldier++; else stats.killedBy.other++; if (by?.bot) stats.bot.killed++; }
    else if (why === 'expired') stats.expired++;
    else if (why === 'replaced') stats.replaced++;
    else if (why === 'left') stats.left++;
    const msg = { t: 'vis', k: 'del', id: b.id, why };
    if (by) msg.by = by.id;
    tellBeacon(b, msg);
    for (const t of TEAMS2) detected[t].delete(b.id);
    const owner = match.players.get(b.owner);
    if (owner && T.lost[why]) owner.client?.send({ t: 'note', m: T.lost[why] });
  }

  function hurt(b, dmg, attacker) {
    if (!b.alive || dmg <= 0) return;
    b.hp -= dmg;
    if (b.hp <= 0 && attacker?.role === 'soldier' && attacker.team !== b.team) attacker.credits = Math.min(MATCH.maxCredits, attacker.credits + S.killCredits);
    if (b.hp <= 0) { remove(b, 'destroyed', attacker); return; }
    tellBeacon(b, { t: 'vis', k: 'hp', id: b.id, hp: Math.ceil(b.hp) });
  }

  const teamBeacons = (team) => [...beacons.values()].filter((b) => b.team === team);

  /** Why p cannot plant at (x, z) now, as a text, or null. */
  function plantError(p, x, z) {
    if (match.over) return T.over;
    if (!p?.alive || p.role !== 'soldier') return T.dead;
    if (cs(p).n < 1) return T.none;
    const y = match.terrain.heightAt(x, z);
    const own = teamBeacons(p.team);
    const err = placementError({
      x, z, y, sea: SEA_LEVEL, radius: match.map.radius,
      blocked: match.colliders.pointBlocked(x, y + 0.3, z),
      own, teamCount: own.length,
    });
    return err ? T[err] : null;
  }

  /** Plants a beacon for p at (x, z) at once (the end of the channel). Returns the beacon or an error text. */
  function plant(p, x, z) {
    const err = plantError(p, x, z);
    if (err) { stats.refused++; return err; }
    const c = cs(p);
    c.n--;
    const mine = teamBeacons(p.team).filter((b) => b.owner === p.id).sort((a, b) => a.born - b.born);
    while (mine.length >= S.perSoldier) remove(mine.shift(), 'replaced');
    const num = nextNum++;
    const y = match.terrain.heightAt(x, z);
    const b = {
      id: `v${num}`, num, team: p.team, owner: p.id, kind: 'beacon', beacon: true,
      pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, radius: S.radius, height: S.height,
      hp: S.hp, maxHp: S.hp, born: match.time, until: S.life > 0 ? match.time + S.life : null,
      // Turrets and bots see it only once its enemy has found it.
      get targetable() { return !on || detected[1 - this.team].has(this.id); },
      damage(dmg, attacker) { hurt(b, dmg, attacker); },
    };
    match.addEntity(b);
    beacons.set(b.id, b);
    invalidate();
    stats.planted++;
    if (p.bot) { stats.bot.planted++; match.aiVision?.planted(p, b); }
    toTeam(p.team, { t: 'vis', k: 'add', b: [rowOf(b)] });
    sync(p);
    return b;
  }

  /** Starts planting for p (the action, with its channel): at (x, z) if given, else at p's feet. Null or a reason. */
  function place(p, x, z) {
    const ground = Number.isFinite(x) && Number.isFinite(z) ? [x, z] : null;
    if (match.actions) return match.actions.use(p, SCOUT_ID, null, ground);
    const b = plant(p, ground ? x : p.pos.x, ground ? z : p.pos.z);
    return typeof b === 'string' ? b : null;
  }

  if (match.actions?.register) {
    const rec = match.actions.register(ACTION_LIST[0], (p, ctx) => {
      let x = p.pos.x, z = p.pos.z;
      if (ctx.ground) {
        if (Math.hypot(ctx.ground[0] - p.pos.x, ctx.ground[1] - p.pos.z) > S.placeRange + S.moveSlack) { stats.refused++; return T.far; }
        [x, z] = ctx.ground;
      }
      const b = plant(p, x, z);
      return typeof b === 'string' ? b : undefined;
    });
    match.actions.provide((p) => (carry.get(p)?.n > 0 ? [rec.id] : null));
  }


  // ---------------------------------------------------------------- exploration (U.4)
  // The locations a team can discover are the map's sites and the systems' places: wells, nests, outposts, Control Fields, ore
  // seams, Brood camps (the stronghold and other enemy structures use `known`). A location is discovered when its centre is
  // first in the team's vision (VISION.discover.pad on top of its own radius) and stays so. What a team is told of a location
  // it has discovered: the static row at once (`disc` event, or the welcome), the live state only while it is in vision (the
  // deferred events below carry it later). A modified client therefore never holds an undiscovered camp, nest, field or seam.

  let locList = null;
  function locs() {
    if (locList) return locList;
    locList = [];
    const add = (kind, id, o, radius = 0) => locList.push({ key: locKey(kind, id), kind, id, x: o.x, z: o.z, pad: D.pad[kind] + radius });
    for (const w of match.map.wells ?? []) add('well', w.id, w);
    for (const n of match.map.nests ?? []) add('nest', n.id, n, n.radius ?? 10);
    for (const o of match.map.outposts ?? []) add('outpost', o.id, o, o.radius ?? 0);
    for (const f of match.map.fields ?? []) add('field', f.n, f, f.radius ?? 0);
    for (const s of match.gathering?.seams ?? []) add('seam', s.id, s);
    for (const c of match.camps?.sites ?? []) add('camp', c.id, c);
    return locList;
  }
  const locByKey = new Map();
  const locOf = (kind, id) => { if (!locByKey.size) for (const l of locs()) locByKey.set(l.key, l); return locByKey.get(locKey(kind, id)) ?? null; };

  /** Does `team` know the location? (true with the fog or the exploration off, and for no team: spectators, tools). */
  function knows(team, kind, id) {
    if (!discoverOn || !isTeam(team)) return true;
    return disc[team].has(locKey(kind, id));
  }
  /** 'live' (discovered and in vision now), 'mem' (discovered, out of vision) or null (undiscovered). */
  function locState(team, kind, id) {
    if (!discoverOn || !isTeam(team)) return 'live';
    if (!disc[team].has(locKey(kind, id))) return null;
    const l = locOf(kind, id);
    return !l || visibleTo(team, l.x, l.z, l.pad) ? 'live' : 'mem';
  }

  let discKey = [-1, -1];
  /** Finds what `team` now has in vision: new locations and new cells go to the team's `fresh` lists (once per tick per team). */
  function discoverPass(team) {
    if (!discoverOn || discKey[team] === tickKey()) return;
    discKey[team] = tickKey();
    const f = fresh[team], set = disc[team], ex = explored[team];
    for (const l of locs()) {
      if (set.has(l.key) || !visibleTo(team, l.x, l.z, l.pad)) continue;
      set.add(l.key);
      f.loc.push(l.key);
      stats.disc.found++;
      stats.disc.byKind[l.kind] = (stats.disc.byKind[l.kind] ?? 0) + 1;
      (stats.disc.firstAt[team] ??= {})[l.kind] ??= r1(match.time);
    }
    for (const { o, r } of liveSources(team)) {
      for (const c of cellsInCircle(grid, o.x, o.z, r)) if (!ex.has(c)) { ex.add(c); f.cells.push(c); stats.disc.cells++; }
    }
  }

  // The four systems whose welcome rows describe locations; rows are cut to what the team may hold (shapeSys).
  const sysWelcome = (id) => match.systems.find((s) => s.id === id)?.welcome?.();
  /** A Control Field window row `[n, state, left, pct, team, contested, c0, c1]` without the capture progress and head counts (the field is out of vision). */
  const windowOnly = (r) => [r[0], r[1], r[2], 0, -1, 0, 0, 0];
  const STATIC_CAMP = (r) => ({ id: r.id, x: r.x, z: r.z, side: r.side, kind: r.kind });

  /**
   * The location rows of a welcome-shaped `sys` (camps, aliens.nests, fields, gathering.seams) cut for `team`: only discovered
   * locations (only those in `only` when given); live state only while in vision, otherwise the static row and the live
   * state deferred until the place is seen. Returns a new sys object (the original is left as it is).
   */
  function shapeSys(team, sys, only = null) {
    const out = { ...sys };
    const pick = (kind, id) => (only && !only.has(locKey(kind, id)) ? null : locState(team, kind, id));
    const hold = (key, kind, id, msg) => { const l = locOf(kind, id); if (l) pending[team].set(key, { x: l.x, z: l.z, pad: l.pad, msg }); };
    if (sys.camps?.camps) {
      const camps = [];
      for (const r of sys.camps.camps) {
        const st = pick('camp', r.id);
        if (!st) continue;
        if (st === 'live') { camps.push(r); pending[team].delete(`camp:${r.id}`); } else { camps.push(STATIC_CAMP(r)); hold(`camp:${r.id}`, 'camp', r.id, { t: 'camp', ...r }); }
      }
      out.camps = { ...sys.camps, camps };
    }
    if (sys.aliens?.nests) {
      const nests = [];
      for (const n of sys.aliens.nests) {
        const st = pick('nest', n.id);
        if (!st) continue;
        if (st === 'live' || n.alive) { nests.push(n); pending[team].delete(`nest:${n.id}`); } else { nests.push({ ...n, alive: true }); hold(`nest:${n.id}`, 'nest', n.id, { t: 'nest', id: n.id, alive: false, regrowAt: null }); }
      }
      out.aliens = { ...sys.aliens, nests };
    }
    if (sys.fields?.f) {
      const f = [], o = [], w = [];
      sys.fields.f.forEach((r, i) => {
        const st = pick('field', r.n);
        if (!st) return;
        f.push(r);
        const own = sys.fields.o?.[i] ?? -1;
        if (st === 'live') { o.push(own); pending[team].delete(`fld:${r.n}`); } else { o.push(-1); if (own !== -1) hold(`fld:${r.n}`, 'field', r.n, { t: 'fld', k: 'own', f: r.n, o: own }); }
      });
      for (const row of sys.fields.w ?? []) {
        const st = pick('field', row[0]);
        if (st) w.push(st === 'live' ? row : windowOnly(row));
      }
      out.fields = { ...sys.fields, f, o, w };
    }
    if (sys.gathering?.seams) {
      const seams = [];
      sys.gathering.seams.forEach((r, i) => {
        const st = pick('seam', r.id);
        if (!st) return;
        seams.push(st === 'mem' ? { ...r, i, stock: ECONOMY.kinds[r.kind]?.stock ?? r.stock } : { ...r, i }); // the stock of an unseen seam is not told
        if (st === 'mem') hold(`ore:${i}`, 'seam', r.id, { t: 'ore', k: 'stock', s: [[i, r.stock]] });
      });
      out.gathering = { ...sys.gathering, seams, drops: (sys.gathering.drops ?? []).filter((d) => at(team, d.x, d.z)) };
    }
    return out;
  }

  /** The `disc` event for team: new location keys and cells, with the rows of the places that need server data. Null when nothing is new. */
  function discEvent(team) {
    const f = fresh[team];
    if (!f.loc.length && !f.cells.length) return null;
    const msg = { t: 'disc' };
    if (f.loc.length) {
      msg.loc = f.loc;
      const only = new Set(f.loc);
      const full = { camps: sysWelcome('camps'), aliens: sysWelcome('aliens'), fields: sysWelcome('fields'), gathering: sysWelcome('gathering') };
      const shaped = shapeSys(team, full, only);
      const sys = {};
      if (shaped.camps?.camps?.length) sys.camps = { camps: shaped.camps.camps };
      if (shaped.aliens?.nests?.length) sys.aliens = { nests: shaped.aliens.nests };
      if (shaped.fields?.f?.length) sys.fields = { f: shaped.fields.f, o: shaped.fields.o, w: shaped.fields.w };
      if (shaped.gathering?.seams?.length) sys.gathering = { seams: shaped.gathering.seams };
      if (Object.keys(sys).length) msg.sys = sys;
    }
    if (f.cells.length) msg.cells = f.cells;
    fresh[team] = { loc: [], cells: [] };
    return msg;
  }

  // ---------------------------------------------------------------- the reveal pass (every VISION.refresh s)

  function detectPass() {
    const t = match.time;
    const soldiers = TEAMS2.map(() => []), turrets = TEAMS2.map(() => []);
    for (const q of match.players.values()) if (q.alive && q.role === 'soldier' && isTeam(q.team)) soldiers[q.team].push(q);
    for (const s of match.structures.values()) {
      const tu = STRUCTURES[s.type].turret;
      if (tu && s.progress >= 1 && s.hp > 0 && isTeam(s.team)) turrets[s.team].push({ x: s.x, y: s.y, z: s.z, range: match.turretRange(s), muzzle: tu.muzzle });
    }
    const los = (a, b) => match.los(a, b);
    for (const b of beacons.values()) {
      const e = 1 - b.team;
      if (beaconSeen(b, soldiers[e], turrets[e], los)) {
        const was = detected[e].has(b.id);
        detected[e].set(b.id, t + S.detect.hold);
        if (!was) { stats.found++; toTeam(e, { t: 'vis', k: 'add', b: [rowOf(b)] }); }
      } else if (detected[e].has(b.id) && detected[e].get(b.id) < t) {
        detected[e].delete(b.id);
        stats.lost++;
        toTeam(e, { t: 'vis', k: 'del', id: b.id, why: 'lost' });
      }
    }
  }

  function revealPass() {
    for (const team of TEAMS2) {
      for (const [k, until] of revealed[team]) if (until < match.time) revealed[team].delete(k);
      discoverPass(team);
      if (!hasClients(team)) { fresh[team] = { loc: [], cells: [] }; continue; }
      const ev = discEvent(team);
      if (ev) { stats.disc.msgs++; stats.disc.bytes += JSON.stringify(ev).length; toTeam(team, ev); }
      // Enemy structures: seen for the first time → sadd; back in view → their hp and progress; gone and the spot seen → sdel.
      const view = new Set();
      for (const s of match.structures.values()) {
        structTeam.set(s.id, s.team);
        if (s.team === team || !canSee(team, s)) continue;
        view.add(s.id);
        if (!known[team].has(s.id)) {
          known[team].set(s.id, { x: s.x, z: s.z, r: STRUCTURES[s.type].radius });
          stats.revealedStructures++;
          toTeam(team, { t: 'sadd', s: structureEntry(s) });
        } else if (!inView[team].has(s.id)) match.dirty.add(s.id);
      }
      inView[team] = view;
      for (const [id, k] of known[team]) {
        if (match.structures.has(id)) continue;
        if (visibleTo(team, k.x, k.z, k.r)) { known[team].delete(id); toTeam(team, { t: 'sdel', id, by: null, boom: false }); }
      }
      // Aliens: first seen → alienadd (with its hp); the snapshots carry it from then on.
      for (const a of match.aliens?.all?.() ?? []) { // all: the compelled and tamed ones too
        if (!a.alive || knownAliens[team].has(a.id) || !canSee(team, a)) continue;
        knownAliens[team].add(a.id);
        stats.revealedAliens++;
        toTeam(team, { t: 'alienadd', id: a.id, type: a.typeIndex, x: r1(a.pos.x), y: r1(a.pos.y), z: r1(a.pos.z), nest: a.nest ?? null, ...(a.tamed !== undefined && { m: a.tamed }) });
        if (a.hp < a.maxHp) toTeam(team, { t: 'alienhit', id: a.id, hp01: r2(Math.max(0, a.hp / a.maxHp)) });
      }
      // Deferred events whose spot is now seen.
      for (const [key, d] of pending[team]) {
        if (!visibleTo(team, d.x, d.z, d.pad)) continue;
        pending[team].delete(key);
        stats.flushed++;
        toTeam(team, d.msg);
      }
    }
  }

  // ---------------------------------------------------------------- the filter

  const players = (id) => match.players.get(id);
  const hidePlayer = (e) => ({ ...e, pos: null, alive: false, hid: 1 });
  const drop = () => { stats.dropped++; return null; };
  const at = (team, x, z, pad = 0) => visibleTo(team, x, z, pad);

  // Snapshot trimming, memoised per team per tick (the ps / st / aims arrays are shared by all clients in a tick).
  const snapMemo = TEAMS2.map(() => ({ ps: null, psOut: null, st: null, stOut: null, aims: null, aimsOut: null }));
  function trimRows(team, rows, keep, slot) {
    const m = snapMemo[team];
    if (m[slot] === rows) return m[`${slot}Out`];
    const out = rows.filter(keep);
    stats.rowsCut += rows.length - out.length;
    m[slot] = rows; m[`${slot}Out`] = out;
    return out;
  }
  const seeStructure = (team, id) => {
    const s = match.structures.get(id);
    return !s || s.team === team || (known[team].has(id) && canSee(team, s));
  };

  function filterSnap(msg, team) {
    const ps = trimRows(team, msg.ps, (r) => { const q = players(r[0]); return !q || q.team === team || canSee(team, q); }, 'ps');
    const st = trimRows(team, msg.st, (r) => seeStructure(team, r[0]), 'st');
    const aims = trimRows(team, msg.aims, (r) => seeStructure(team, r[0]), 'aims');
    let sys = msg.sys;
    if (sys?.aliens?.a) {
      const a = sys.aliens.a.filter((r) => { const e = match.entities.get(`a${r[0]}`); return !e || (knownAliens[team].has(e.id) && canSee(team, e)); });
      if (a.length !== sys.aliens.a.length) { stats.rowsCut += sys.aliens.a.length - a.length; sys = { ...sys, aliens: { ...sys.aliens, a } }; }
    }
    if (sys?.pets?.p) {
      const pp = sys.pets.p.filter((r) => { const o = players(r[1]); if (o?.team === team) return true; const e = match.entities.get(`k${r[0]}`); return !e || e.team === team || canSee(team, e); });
      if (pp.length !== sys.pets.p.length) { stats.rowsCut += sys.pets.p.length - pp.length; sys = { ...sys, pets: { ...sys.pets, p: pp } }; }
    }
    if (discoverOn && sys?.fields?.w) {
      let cut = 0;
      const w = [];
      for (const r of sys.fields.w) { const st = locState(team, 'field', r[0]); if (st === 'live') w.push(r); else { cut++; if (st) w.push(windowOnly(r)); } }
      if (cut) { stats.rowsCut += cut; sys = { ...sys, fields: { ...sys.fields, w } }; }
    }
    if (ps === msg.ps && st === msg.st && aims === msg.aims && sys === msg.sys) return msg;
    stats.trimmed++;
    const out = { ...msg, ps, st, aims };
    if (sys) out.sys = sys;
    return out;
  }

  function filterWelcome(msg, team) {
    discoverPass(team);
    const out = { ...msg };
    out.players = msg.players.map((e) => {
      if (e.team === team) return e;
      const q = players(e.id);
      return q && q.alive && canSee(team, q) ? e : hidePlayer(e);
    });
    out.structures = msg.structures.filter((e) => {
      if (e.team === team) return true;
      const s = match.structures.get(e.id);
      if (s && canSee(team, s) && !known[team].has(s.id)) known[team].set(s.id, { x: s.x, z: s.z, r: STRUCTURES[s.type].radius });
      return known[team].has(e.id);
    });
    out.projectiles = msg.projectiles.filter((pr) => pr.team === team || at(team, pr.pos[0], pr.pos[2]));
    out.teams = msg.teams.map((t) => (t.team === team ? t : { team: t.team, commander: t.commander, order: null, tech: [], flux: 0, cooldowns: {} }));
    if (msg.sys?.aliens?.aliens) {
      const aliens = msg.sys.aliens.aliens.filter((r) => {
        const e = match.entities.get(r[0]);
        if (e && !canSee(team, e)) return false;
        if (e) knownAliens[team].add(e.id);
        return true;
      });
      out.sys = { ...out.sys, aliens: { ...msg.sys.aliens, aliens } };
    }
    if (msg.sys?.pets?.pets) {
      const pets = msg.sys.pets.pets.filter((r) => { const o = players(r[1]); const e = match.entities.get(`k${r[0]}`); return o?.team === team || !e || canSee(team, e); });
      out.sys = { ...out.sys, pets: { ...msg.sys.pets, pets } };
    }
    if (msg.sys?.inventory?.loot) {
      const loot = msg.sys.inventory.loot.filter((c) => at(team, c.x, c.z));
      out.sys = { ...out.sys, inventory: { ...msg.sys.inventory, loot } };
    }
    if (msg.sys?.modules?.zones) {
      const zones = msg.sys.modules.zones.filter((z) => z.team === team || at(team, z.x, z.z, z.r));
      out.sys = { ...out.sys, modules: { ...msg.sys.modules, zones } };
    }
    if (discoverOn && msg.sys) { // U.4: only the locations the team has discovered
      const shaped = shapeSys(team, msg.sys);
      out.sys = { ...out.sys };
      for (const id of ['camps', 'aliens', 'fields', 'gathering']) if (msg.sys[id]) out.sys[id] = id === 'aliens' ? { ...out.sys.aliens, nests: shaped.aliens.nests } : shaped[id]; // the aliens rows were cut above
    }
    return out;
  }

  // Per message type: (msg, team, p) → msg | a trimmed copy | null. Types not listed are global (scores, the end, chat,
  // team state of one's own team, threat, perks, notes...) and pass unchanged.
  const FILTERS = {
    snap: (msg, team) => filterSnap(msg, team),
    welcome: (msg, team) => filterWelcome(msg, team),
    pj: (msg, team) => {
      const q = players(msg.p.id);
      return msg.p.team === team || !msg.p.alive || (q && canSee(team, q)) ? msg : { ...msg, p: hidePlayer(msg.p) };
    },
    team: (msg, team) => (msg.team === team ? msg : { ...msg, order: null, tech: [], flux: 0, cooldowns: {} }),
    rdp: (msg, team) => { const q = players(msg.id); return !q || q.team === team ? msg : drop(); },
    spawn: (msg, team) => {
      const q = players(msg.id);
      return !q || q.team === team || at(team, msg.pos[0], msg.pos[2]) ? msg : drop();
    },
    die: (msg, team) => {
      const v = players(msg.id), k = msg.by != null ? players(msg.by) : null;
      if (!v || v.team === team || k?.team === team || msg.st === team || at(team, v.pos.x, v.pos.z)) return msg;
      stats.trimmed++;
      return { t: 'die', id: msg.id, by: msg.by, w: null, s: null, st: null, silent: msg.silent, respawn: msg.respawn, hid: 1 };
    },
    shot: (msg, team) => (seenId(team, msg.a) || seenId(team, msg.v) ? msg : drop()),
    mend: (msg, team) => { const q = players(msg.id); return !q || canSee(team, q) ? msg : drop(); },
    act: (msg, team) => {
      if (msg.id === SCOUT_ID) { const q = combat().resolve(msg.a); return q?.team === team ? msg : drop(); } // planting is quiet
      return seenId(team, msg.a) || (msg.v && seenId(team, msg.v)) ? msg : drop();
    },
    dash: (msg, team) => (seenId(team, msg.a) || at(team, msg.f[0], msg.f[2]) || at(team, msg.to[0], msg.to[2]) ? msg : drop()),
    ability: (msg, team) => { const q = players(msg.p); return !q || q.team === team || at(team, msg.x, msg.z) ? msg : drop(); },
    recall: (msg, team) => {
      const q = players(msg.id);
      return !q || q.team === team || (msg.at && at(team, msg.at[0], msg.at[2])) || (msg.to && at(team, msg.to[0], msg.to[2])) ? msg : drop();
    },
    proj: (msg, team) => {
      if (msg.team === team || at(team, msg.pos[0], msg.pos[2])) { sentProj[team].add(msg.id); return msg; }
      return drop();
    },
    boom: (msg, team) => {
      if (msg.id && sentProj[team].delete(msg.id)) return msg;
      return at(team, msg.pos[0], msg.pos[2]) ? msg : drop();
    },
    power: (msg, team) => (msg.team === team || at(team, msg.x, msg.z) ? msg : drop()),
    modules: (msg, team) => (!msg.zone || msg.zone.team === team || at(team, msg.zone.x, msg.zone.z, msg.zone.r) ? msg : drop()),
    sadd: (msg, team) => {
      structTeam.set(msg.s.id, msg.s.team);
      if (msg.s.team === team || known[team].has(msg.s.id)) return msg;
      const s = match.structures.get(msg.s.id);
      if (s && canSee(team, s)) { known[team].set(s.id, { x: s.x, z: s.z, r: STRUCTURES[s.type].radius }); return msg; }
      return drop(); // the reveal pass sends it once the spot is seen
    },
    sdel: (msg, team) => {
      const k = known[team].get(msg.id);
      if (!k) { const owner = structTeam.get(msg.id); return owner === undefined || owner === team ? msg : drop(); }
      if (visibleTo(team, k.x, k.z, k.r)) { known[team].delete(msg.id); return msg; }
      return drop(); // the reveal pass tells it when the spot is seen again
    },
    alienadd: (msg, team) => {
      const e = match.entities.get(msg.id);
      if (e && canSee(team, e)) { knownAliens[team].add(msg.id); return msg; }
      return drop();
    },
    aliendel: (msg, team) => (knownAliens[team].delete(msg.id) ? msg : drop()),
    alienhit: (msg, team) => { const e = match.entities.get(msg.id); return knownAliens[team].has(msg.id) && (!e || canSee(team, e)) ? msg : drop(); },
    alienatk: (msg, team) => (at(team, msg.x, msg.z) || at(team, msg.tx, msg.tz) ? msg : drop()),
    lure: (msg, team) => { const e = match.entities.get(msg.v); return !e || canSee(team, e) || players(msg.a)?.team === team ? msg : drop(); },
    nest: (msg, team) => {
      const n = match.aliens?.nestById?.(msg.id);
      if (!knows(team, 'nest', msg.id)) return drop();
      if (!n || at(team, n.x, n.z, n.radius ?? 10)) { pending[team].delete(`nest:${msg.id}`); return msg; }
      return defer(team, `nest:${msg.id}`, n.x, n.z, n.radius ?? 10, msg);
    },
    camp: (msg, team) => {
      const c = match.camps?.byId?.(msg.id);
      if (!knows(team, 'camp', msg.id)) return drop(); // U.4: an undiscovered camp does not exist for the team
      if (!c || at(team, c.x, c.z, 10)) { pending[team].delete(`camp:${msg.id}`); return msg; }
      return defer(team, `camp:${msg.id}`, c.x, c.z, 10, msg);
    },
    petadd: (msg, team) => (players(msg.o)?.team === team || at(team, msg.x, msg.z) ? msg : drop()),
    petatk: (msg, team) => (at(team, msg.x, msg.z) || seenId(team, msg.v) ? msg : drop()),
    loot: (msg, team) => (at(team, msg.x, msg.z) ? (pending[team].delete(`loot:${msg.id}`), msg) : defer(team, `loot:${msg.id}`, msg.x, msg.z, 0, msg)),
    lootdel: (msg, team) => { pending[team].delete(`loot:${msg.id}`); return msg; },
    // U.4: Control Field news. Windows (ann, open) are announced to everyone who knows the field; the holder changes (flip,
    // close) and the rest only while the field is in vision, else the holder is told silently (`own`) when it is seen again.
    fld: (msg, team) => {
      if (msg.k === 'next') return msg;
      const ids = Array.isArray(msg.f) ? msg.f : [msg.f];
      const known_ = ids.filter((n) => knows(team, 'field', n));
      if (!known_.length) return drop();
      if (msg.k === 'ann' || msg.k === 'open') return known_.length === ids.length ? msg : { ...msg, f: known_ };
      const n = known_[0], l = locOf('field', n);
      if (!l || at(team, l.x, l.z, l.pad)) { pending[team].delete(`fld:${n}`); return msg; }
      if (msg.k === 'flip' || msg.k === 'close') return defer(team, `fld:${n}`, l.x, l.z, l.pad, { t: 'fld', k: 'own', f: n, o: msg.o });
      return drop();
    },
    // Ore seams: the stock only while the seam is in vision (deferred per seam), loose ore only where it is seen.
    ore: (msg, team) => {
      if (msg.k === 'stock') {
        const seams = match.gathering?.seams ?? [], keep = [];
        for (const row of msg.s ?? []) {
          const sm = seams[row[0]], st = sm ? locState(team, 'seam', sm.id) : 'live';
          if (st === 'live') { keep.push(row); pending[team].delete(`ore:${row[0]}`); } else if (st === 'mem') { const l = locOf('seam', sm.id); pending[team].set(`ore:${row[0]}`, { x: l.x, z: l.z, pad: l.pad, msg: { t: 'ore', k: 'stock', s: [row] } }); }
        }
        if (keep.length === (msg.s ?? []).length) return msg;
        stats.rowsCut += (msg.s ?? []).length - keep.length;
        return keep.length ? { ...msg, s: keep } : drop();
      }
      if (msg.k === 'drop' && msg.x !== undefined) return at(team, msg.x, msg.z) ? msg : drop();
      return msg;
    },
  };

  // ---------------------------------------------------------------- bots: the trivial default (B.3 replaces it)

  function botThink(p) {
    if (match.aiVision) return; // B.3 plays the beacon for bots (systems/ai-vision.js)
    const c = carry.get(p);
    if (!c?.n || match.actions?.casting(p)) return;
    const t = match.time;
    if ((botAt.get(p) ?? 0) > t) return;
    botAt.set(p, t + S.bot.think);
    const home = match.teams[p.team].stronghold;
    if (!home) return;
    const d = Math.hypot(p.pos.x - home.x, p.pos.z - home.z);
    if (!botOnApproach(d, Math.hypot(p.pos.x, p.pos.z), Math.hypot(home.x, home.z))) return;
    if (plantError(p, p.pos.x, p.pos.z)) return;
    stats.bot.tries++;
    place(p);
  }

  match.vision = {
    on, visibleTo, canSee, seenId, sources,
    beacons: (team) => teamBeacons(team).map(rowOf),
    detected: (team) => (isTeam(team) ? [...detected[team].keys()].map((id) => beacons.get(id)).filter(Boolean) : []),
    beaconById: (id) => beacons.get(id) ?? null,
    place, plant, plantError, buy, want, n: (p) => carry.get(p)?.n ?? 0,
    // U.4: exploration. knows(team, kind, id): is the location discovered (true with the exploration off); state(team, kind, id):
    // 'live' | 'mem' | null; discovered(team): the keys; explored(team): the cells; exploredShare(team): 0..1 of the map's cells
    /** The team learns of these locations without seeing them (the Deep Scan module); the events go out at the next pass. */
    discover(team, kind, ids) {
      if (!isTeam(team)) return;
      for (const id of ids) { const key = locKey(kind, id); if (locOf(kind, id) && !disc[team].has(key)) { disc[team].add(key); fresh[team].loc.push(key); } }
    },
    /** Tests and tools: the team (or both) knows every location from now on (the events go out at the next pass). */
    discoverAll(team = null) {
      for (const t of team === null ? TEAMS2 : [team]) for (const l of locs()) if (!disc[t].has(l.key)) { disc[t].add(l.key); fresh[t].loc.push(l.key); }
    },
    discoverOn, knows, state: locState, locations: () => locs().map((l) => ({ ...l })), grid,
    discovered: (team) => (isTeam(team) ? [...disc[team]] : []),
    explored: (team) => (isTeam(team) ? [...explored[team]] : []),
    exploredShare: (team) => (isTeam(team) ? explored[team].size / Math.max(1, grid.n * grid.n * 0.78) : 1),
    stats,
  };

  let acc = V.refresh; // the first pass runs on the first tick
  return {
    id: 'vision',

    tick(dt) {
      for (const b of [...beacons.values()]) if (b.until !== null && match.time >= b.until) remove(b, 'expired');
      for (const p of match.players.values()) if (p.bot && p.alive) botThink(p);
      acc += dt;
      if (acc < V.refresh) return;
      acc = 0;
      detectPass();
      if (on) revealPass();
    },

    onJoin(p) { sync(p); },

    onSpawn(p) {
      invalidate();
      const c = cs(p);
      c.n = 0;
      if (p.bot) { if (!match.aiVision) { const k = botBuys(p.credits, 0); if (k > 0) buy(p, k); } }
      else if (c.want) buy(p);
      sync(p);
    },

    onKill(victim) {
      invalidate();
      const c = carry.get(victim);
      if (c) { c.n = 0; sync(victim); }
    },

    onLeave(p) {
      if (!S.keepOnLeave) for (const b of teamBeacons(p.team)) if (b.owner === p.id) remove(b, 'left');
      carry.delete(p);
      botAt.delete(p);
      for (const t of TEAMS2) revealed[t].delete(`p${p.id}`);
    },

    onStructureDestroyed() { invalidate(); },

    onFinish() {
      for (const b of [...beacons.values()]) { beacons.delete(b.id); match.removeEntity(b); }
    },

    // Fighting reveals the fighters to each other's teams.
    onAttack(attacker, targetId) {
      if (!on || !attacker) return;
      const t = combat().resolve(targetId);
      if (!t) return;
      const aid = combat().idOf(attacker);
      if (isTeam(t.team) && t.team !== attacker.team) reveal(t.team, aid);
      if (isTeam(attacker.team) && t.team !== attacker.team) reveal(attacker.team, targetId);
    },
    modifyPlayerDamage(dmg, victim, attacker) {
      if (on && dmg > 0 && attacker && attacker.team !== victim.team) { reveal(victim.team, `p${attacker.id}`); reveal(attacker.team, `p${victim.id}`); }
      return dmg;
    },
    modifyStructureDamage(dmg, s, attacker) {
      if (on && dmg > 0 && attacker && attacker.team !== s.team) { reveal(s.team, `p${attacker.id}`); reveal(attacker.team, `s${s.id}`); }
      return dmg;
    },

    filterMessage(msg, p) {
      if (!on || !isTeam(p?.team)) return msg;
      const f = Object.hasOwn(FILTERS, msg.t) ? FILTERS[msg.t] : null;
      return f ? f(msg, p.team, p) : msg;
    },

    messages: {
      scout(p, msg) { if (msg?.op === 'want') want(p, msg.on === true); },
    },

    welcome(p) {
      const team = p.team, c = cs(p);
      discoverPass(team); // a welcome before the first tick (or between passes) already holds the base area
      const R = V.radius;
      return {
        on,
        r: { soldier: R.soldier, pet: R.pet, beacon: S.reveal, structure: Object.fromEntries(Object.keys(STRUCTURES).map((k) => [k, structureRadius(k)])) },
        pad: !!V.structurePad,
        scout: { cost: S.cost, carry: S.carry, channel: S.channel, placeRange: S.placeRange, hp: S.hp, life: S.life, perSoldier: S.perSoldier, perTeam: S.perTeam },
        beacons: isTeam(team) ? [...beacons.values()].filter((b) => b.team === team || detected[team].has(b.id)).map(rowOf) : [],
        state: { want: c.want, n: c.n },
        // U.4: what the team has discovered (location keys) and the explored cells (hex), as the `disc` events continue them.
        disc: discoverOn && isTeam(team) ? { loc: [...disc[team]], cells: encodeCells(explored[team], grid), cell: grid.cell } : null,
      };
    },
  };
}

function structureEntry(s) {
  return { id: s.id, team: s.team, type: s.type, x: s.x, y: s.y, z: s.z, rot: s.rot, hp: Math.ceil(s.hp), maxHp: Math.ceil(s.maxHp), progress: s.progress, well: s.well };
}
