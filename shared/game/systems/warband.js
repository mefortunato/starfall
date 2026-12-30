// The Warband (DESIGN §17.21): combat units the commander trains at the Machine Works (systems/production.js) and orders directly. A unit
// is a match entity 'w<n>' (match.addEntity), so soldiers, turrets, splash and bots treat it as an enemy of the other team. It fights
// only what its team can see (match.vision). Numbers: warband-data.js. Deterministic: no dice.
//
// Orders (WARBAND_ORDERS): advance x z (fight on the way, then hold there), move x z (ignore enemies until there), attack id (a soldier,
// structure, creature or unit), escort id (own soldier, Hauler, unit or structure: stay with it and guard it), hold. A unit without an
// order guards the spot it stands on.
//
// API (match.warband): spawn(team, kind, structure?, rally?) -> unit, order(team, ids|null, order) -> { n } | { error }, list(), of(team),
//   byId(id), supplyUsed(team), refit(team) (max health after research), mend(team, x, z, range, share), kill(u, killer?), stats.
// Wire (docs/ARCHITECTURE.md): client -> match `wbc`; match -> client `wb` (add, del, hp) and `wbatk` (a shot); welcome / snap.sys.warband
//   { w: own rows, e: enemy rows in sight }, rows [num, kind index, x, z, yaw, state].

import { cliffStop } from '../physics.js';
import { walkableLine } from '../lanes.js';
import { intelOf } from '../ai-vision.js';
import { STRUCTURES, MATCH } from '../data.js';
import { WARBAND, WARBAND_KINDS, WARBAND_SYSTEM as S, WARBAND_TEXT as T, WARBAND_ORDERS, BS } from '../warband-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a, b) => { const d = (b - a) % (Math.PI * 2); return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d; };

export default function warband(match) {
  const units = new Map();
  const shells = [];                    // crawler shells in flight: { at, u, team, sid, dmg, x, y, z }
  const bitten = new WeakMap();         // alien -> when it may bite a unit again
  const alertAt = [-1e9, -1e9];
  let nextNum = 1, contactAt = 0, rowsKey = -1, rowsCache = null;
  const per = () => ({ trained: 0, lost: 0, kills: 0, workers: 0, structDmg: 0, unitDmg: 0, orders: 0 });
  const stats = { byTeam: [per(), per()], byKind: Object.fromEntries(WARBAND_KINDS.map((k) => [k, 0])) };

  const list = () => [...units.values()];
  const of = (team) => list().filter((u) => u.team === team);
  const ground = (x, z) => match.terrain.heightAt(x, z);
  const sees = (team, o) => !match.vision || match.vision.canSee(team, o);
  const fx = (team, key) => match.production?.fx(team, key) ?? 0;
  const rangeOf = (u) => u.def.range + (u.type === 'crawler' ? fx(u.team, 'crawlerRange') : 0);
  const nameOf = (u) => u.def.names[u.team];
  const commanderOf = (team) => match.players.get(match.teams[team].commander) ?? null;
  const tell = (u, msg) => match.broadcast(msg, (p) => p.team === u.team || sees(p.team, u));

  // ---------------------------------------------------------------- life and death

  function spawn(team, type, at = null, rally = null) {
    const def = WARBAND[type], from = at ?? match.teams[team].stronghold, num = nextNum++;
    const yaw = Math.atan2(from.x, from.z) + ((num % 5) - 2) * 0.5, r = STRUCTURES[from.type].radius + S.spawnOffset;
    const pos = { x: from.x - Math.sin(yaw) * r, y: 0, z: from.z - Math.cos(yaw) * r };
    const u = {
      id: `w${num}`, num, team, kind: 'warband', type, def, targetable: true, pos, vel: { x: 0, y: 0, z: 0 }, yaw,
      radius: def.radius, height: def.height, body: { radius: def.radius, height: def.height, step: def.step }, defense: def.defense,
      hp: 0, maxHp: 0, hpSent: 100, hpAt: 0, state: BS.IDLE, order: null, post: null, foe: null, foeAt: 0, nextShot: 0,
      thinkAt: match.time + (num % 6) * 0.05, moving: false, wx: 0, wz: 0, pace: 1, lx: 0, lz: 0, stuck: 0, slide: 0,
      damage(dmg, attacker) { hurt(u, dmg, attacker); },
    };
    u.maxHp = u.hp = def.hp * (1 + fx(team, 'unitHp'));
    match.colliders.resolve(pos, u.body, pos.x, pos.z);
    pos.y = ground(pos.x, pos.z);
    u.lx = pos.x; u.lz = pos.z;
    u.post = { x: pos.x, z: pos.z };
    match.addEntity(u);
    units.set(u.id, u);
    rowsCache = null;
    stats.byTeam[team].trained++; stats.byKind[type]++;
    match.toTeam(team, { t: 'wb', k: 'add', id: u.id, kind: type, x: r1(pos.x), z: r1(pos.z), hp: 100 });
    if (rally) setOrder(u, { k: 'advance', x: rally.x, z: rally.z });
    return u;
  }

  function kill(u, killer = null) {
    if (!u.alive) return;
    match.removeEntity(u);
    units.delete(u.id);
    rowsCache = null;
    stats.byTeam[u.team].lost++;
    const q = killer?.role === 'soldier' && killer.arsenal && killer.team !== u.team ? killer : null;
    if (q) q.credits = Math.min(MATCH.maxCredits, q.credits + S.killCredits);
    tell(u, { t: 'wb', k: 'del', id: u.id, by: q?.id ?? null, x: r1(u.pos.x), z: r1(u.pos.z) });
    commanderOf(u.team)?.client?.send({ t: 'alert', m: T.lost(nameOf(u)), x: r1(u.pos.x), z: r1(u.pos.z) });
  }

  function hurt(u, dmg, attacker) {
    if (!u.alive || match.over || !(dmg > 0)) return;
    u.hp -= dmg;
    if (u.hp <= 0) { kill(u, attacker); return; }
    if (match.time - alertAt[u.team] > S.alertEvery) {
      alertAt[u.team] = match.time;
      commanderOf(u.team)?.client?.send({ t: 'alert', m: T.hit(nameOf(u)), x: r1(u.pos.x), z: r1(u.pos.z) });
    }
    if (!u.foe) u.foeAt = u.thinkAt = match.time; // look for who did it at once
  }

  function refit(team) {
    for (const u of of(team)) {
      const max = u.def.hp * (1 + fx(team, 'unitHp'));
      if (max > u.maxHp) { u.hp += max - u.maxHp; u.maxHp = max; }
    }
  }
  function mend(team, x, z, range, share) {
    for (const u of units.values()) if (u.team === team && u.hp < u.maxHp && Math.hypot(u.pos.x - x, u.pos.z - z) < range) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * share);
  }

  // ---------------------------------------------------------------- targets

  const edge = (u, t) => flat(u.pos, t.pos) - (t.kind === 'structure' ? STRUCTURES[t.obj.type].radius * 0.8 : 0);
  const resolve = (id) => { const t = id ? match.combat.resolve(id) : null; return t?.alive ? t : null; };
  const allowed = (u, t) => t.team !== u.team && (!u.def.structuresOnly || t.kind === 'structure') && sees(u.team, t.obj);
  function clearShot(u, t) {
    if (u.def.structuresOnly) return true; // lobbed over everything
    return match.los([u.pos.x, u.pos.y + u.def.height * 0.8, u.pos.z], match.combat.aimPoint(t), t.kind === 'structure' ? t.obj.id : null);
  }

  /** The best enemy near unit u: those that shoot back first, then Haulers, then structures. */
  function pickFoe(u, reach) {
    let best = null, bs = Infinity;
    const add = (id, weight) => {
      const t = resolve(id);
      if (!t || !allowed(u, t)) return;
      const d = edge(u, t);
      if (d > reach || (u.def.minRange && d < u.def.minRange)) return;
      const score = d + weight;
      if (score < bs && clearShot(u, t)) { bs = score; best = id; }
    };
    if (!u.def.structuresOnly) {
      for (const p of match.players.values()) if (p.alive && p.team !== u.team && p.role === 'soldier') add(`p${p.id}`, 0);
      for (const e of match.entities.values()) {
        if (e === u || !e.alive || e.targetable === false || e.team === u.team || flat(e.pos, u.pos) > reach + 2) continue;
        if (e.kind === 'alien' && (e.dormant || e.type === 'tyrant' || (e.camp && !e.ai?.tp))) continue;
        add(e.id, e.kind === 'worker' ? (u.type === 'skimmer' ? -8 : 4) : e.kind === 'alien' ? 6 : 0);
      }
    }
    for (const s of match.structures.values()) {
      if (s.team === u.team || s.type === 'wall') continue;
      add(`s${s.id}`, u.def.structuresOnly ? (STRUCTURES[s.type].turret ? -30 : 0) : 14);
    }
    return best;
  }

  // ---------------------------------------------------------------- fighting

  function shoot(u, id, t) {
    const d = u.def, bonus = match.assault?.bonusOf(u) ?? 0;
    u.nextShot = match.time + d.every;
    u.yaw = Math.atan2(-(t.pos.x - u.pos.x), -(t.pos.z - u.pos.z));
    const to = match.combat.aimPoint(t);
    const msg = { t: 'wbatk', a: u.id, v: id, e: to.map(r1) };
    match.broadcast(msg, (p) => p.team === u.team || sees(p.team, u) || (match.vision?.visibleTo(p.team, to[0], to[2]) ?? true));
    if (d.structuresOnly) {
      shells.push({ at: match.time + d.flight, team: u.team, sid: t.obj.id, dmg: d.dmg * (1 + fx(u.team, 'crawlerDamage')) * (1 + bonus) });
      return;
    }
    const S0 = stats.byTeam[u.team];
    if (t.kind === 'player') {
      S0.unitDmg += match.damagePlayer(t.obj, d.dmg, null, 'warband');
      if (!t.obj.alive) { S0.kills++; match.teams[u.team].kills++; match.teams[u.team].flux += S.killFlux; }
    } else if (t.kind === 'structure') S0.structDmg += match.damageStructure(t.obj, d.dmg * d.structMul * (1 + bonus), null);
    else {
      const worker = t.obj.kind === 'worker';
      match.damageEntity(t.obj, d.dmg * (worker ? d.workerMul : 1), null, null);
      if (worker && !t.obj.alive) S0.workers++;
    }
  }

  function landShells() {
    for (let i = shells.length - 1; i >= 0; i--) {
      const h = shells[i];
      if (h.at > match.time) continue;
      shells.splice(i, 1);
      const s = match.structures.get(h.sid);
      if (s && s.hp > 0) stats.byTeam[h.team].structDmg += match.damageStructure(s, h.dmg, null);
    }
  }

  // ---------------------------------------------------------------- moving

  function steer(u, x, z) {
    u.moving = true; u.wx = x; u.wz = z;
    if ((x - u.pos.x) ** 2 + (z - u.pos.z) ** 2 <= S.directRange ** 2 && walkableLine(match.terrain, u.pos.x, u.pos.z, x, z, S.lineStep)) return;
    let gx = Math.round(x / S.navSnap) * S.navSnap, gz = Math.round(z / S.navSnap) * S.navSnap;
    if (match.terrain.lanes && !match.terrain.walkable(gx, gz, 0)) { gx = x; gz = z; }
    const f = match.nav?.fieldBudgeted(u.team, { kind: 'point', x: gx, z: gz }, match.time), n = f && match.nav.next(f, u.pos.x, u.pos.z);
    if (n) { u.wx = n.x; u.wz = n.z; }
  }
  function halt(u, state) { u.moving = false; u.pace = 1; u.state = state; }

  /** Fights foe id: closes in or shoots. chase: may it walk toward the foe. False when the foe is gone or out of the question. */
  function fight(u, id, chase) {
    const t = resolve(id);
    if (!t || t.team === u.team) return false;
    const visible = allowed(u, t), d = edge(u, t), range = rangeOf(u);
    if (visible && d <= range && clearShot(u, t)) {
      if (u.def.minRange && d < u.def.minRange) return false;
      halt(u, BS.FIGHTING);
      if (match.time >= u.nextShot) shoot(u, id, t);
      return true;
    }
    if (!chase) return false;
    if (u.def.structuresOnly && d <= range) { halt(u, BS.WAITING); return true; } // in reach but blind: it needs a spotter
    u.state = BS.MOVING;
    steer(u, t.pos.x, t.pos.z);
    return true;
  }

  function think(u) {
    const t = match.time, o = u.order;
    u.thinkAt = t + S.thinkEvery;
    if (u.moving && Math.hypot(u.pos.x - u.lx, u.pos.z - u.lz) < u.def.speed * S.thinkEvery * 0.12) u.stuck += S.thinkEvery; else u.stuck = 0;
    u.lx = u.pos.x; u.lz = u.pos.z;
    if (u.stuck >= S.stuckTime) { u.stuck = 0; u.slide = (t + 1.2) * (u.num % 2 ? 1 : -1); }
    u.pace = 1;

    if (o?.k === 'attack') {
      if (fight(u, o.id, true)) return;
      u.order = null; u.post = { x: u.pos.x, z: u.pos.z };
    }
    if (o?.k === 'move') {
      if (flat(u.pos, o) > S.arrive) { u.state = BS.MOVING; steer(u, o.x, o.z); return; }
      u.order = null; u.post = { x: o.x, z: o.z };
    }
    // Everything else fights what comes near.
    if (t >= u.foeAt || !resolve(u.foe)) { u.foeAt = t + S.retarget; u.foe = pickFoe(u, rangeOf(u) * S.aggro); }
    const ward = o?.k === 'escort' ? resolve(o.id) : null;
    if (o?.k === 'escort' && !ward) { u.order = null; u.post = { x: u.pos.x, z: u.pos.z }; }
    const post = ward ? ward.pos : u.post;
    const free = o?.k === 'advance' || flat(u.pos, post) < S.leash;
    if (u.foe && free && fight(u, u.foe, !u.def.structuresOnly && o?.k !== 'hold')) return;
    if (o?.k === 'advance') {
      if (flat(u.pos, o) > S.arrive) { u.state = BS.MOVING; steer(u, o.x, o.z); return; }
      u.order = null; u.post = { x: o.x, z: o.z };
    }
    const keep = ward ? S.escortDist + (ward.kind === 'structure' ? STRUCTURES[ward.obj.type].radius : 0) : S.arrive, d = flat(u.pos, post);
    if (d > keep + 1.5) {
      u.state = BS.MOVING;
      if (ward && d > S.escortCatchUpDist) u.pace = S.escortCatchUp;
      steer(u, post.x, post.z);
    } else halt(u, BS.IDLE);
  }

  function move(u, dt) {
    const { pos, vel, def } = u;
    let wx = 0, wz = 0;
    if (u.moving) {
      let dx = u.wx - pos.x, dz = u.wz - pos.z;
      const d0 = Math.hypot(dx, dz);
      if (u.slide && match.time < Math.abs(u.slide) && d0 > 0.1) { const s = Math.sign(u.slide) * 6 / d0; [dx, dz] = [dx - dz * s, dz + dx * s]; }
      const d = Math.hypot(dx, dz);
      if (d > 0.6) { wx = dx / d; wz = dz / d; }
    }
    for (const o of units.values()) { // units keep off each other
      if (o === u || o.team !== u.team) continue;
      const dx = pos.x - o.pos.x, dz = pos.z - o.pos.z, d = Math.hypot(dx, dz), gap = u.radius + o.radius + S.worldGap;
      if (d >= gap) continue;
      const k = S.separate * (1 - d / gap);
      if (d > 0.01) { wx += dx / d * k; wz += dz / d * k; } else wx += u.num > o.num ? k : -k;
    }
    const k = 1 - Math.exp(-S.accel * dt), sp = def.speed * u.pace;
    vel.x += (wx * sp - vel.x) * k; vel.z += (wz * sp - vel.z) * k;
    const v2 = vel.x * vel.x + vel.z * vel.z;
    if (v2 > 0.0025) {
      const px = pos.x, pz = pos.z;
      pos.x += vel.x * dt; pos.z += vel.z * dt;
      const max = match.map.radius - S.arenaMargin, l = Math.hypot(pos.x, pos.z);
      if (l > max) { pos.x *= max / l; pos.z *= max / l; }
      cliffStop(pos, vel, px, pz, match.terrain);
      pos.y = ground(pos.x, pos.z);
      match.colliders.resolve(pos, u.body, px, pz);
    }
    pos.y = ground(pos.x, pos.z);
    if (v2 > 1 && u.state !== BS.FIGHTING) u.yaw += angleDiff(u.yaw, Math.atan2(-vel.x, -vel.z)) * Math.min(1, S.turn * dt);
  }

  /** The Vey only know soldiers and structures, so a unit in reach of one is bitten here (like systems/workers.js). */
  function contact() {
    const A = S.alien, t = match.time;
    for (const a of match.aliens?.list?.() ?? []) {
      if (!a.alive || a.dormant || !a.ai || a.ai.state === 'return' || a.def.speed <= 0 || t < (bitten.get(a) ?? 0)) continue;
      for (const u of units.values()) {
        const d = flat(a.pos, u.pos) - a.radius - u.radius;
        if (d > A.spitRange) continue;
        const m = a.def.melee && d <= a.def.melee.range + A.reach ? a.def.melee : a.def.spit && !a.ai.tp && !a.ai.ts && !a.ai.te && d <= Math.min(a.def.spit.range, A.spitRange) ? a.def.spit : null;
        if (!m) continue;
        bitten.set(a, t + m.cooldown);
        a.attackUntil = t + 0.35;
        match.damageEntity(u, m.dmg * (a.scale ?? 1) * A.dmgMul, a, a);
        break;
      }
    }
  }

  // ---------------------------------------------------------------- orders

  function setOrder(u, o) {
    u.order = o;
    u.foe = null; u.foeAt = 0; u.thinkAt = match.time;
    if (o?.k === 'hold') { u.order = o; u.post = { x: u.pos.x, z: u.pos.z }; }
  }

  function order(team, ids, ord) {
    if (!ord || !WARBAND_ORDERS.includes(ord.k)) return { error: T.unknown };
    const pick = of(team).filter((u) => ids === null || ids === undefined || ids.includes(u.num) || ids.includes(u.id));
    if (!pick.length) return { error: T.none };
    if (ord.k === 'attack' || ord.k === 'escort') {
      const t = resolve(ord.id), own = t?.team === team;
      // A structure may be out of sight: then the team must at least remember it.
      if (!t || own !== (ord.k === 'escort') || (!own && !sees(team, t.obj) && !(t.kind === 'structure' && intelOf(match, team).structure(t.obj.id)))) return { error: T.noTarget };
      const fit = ord.k === 'escort' || t.kind === 'structure' ? pick : pick.filter((u) => !u.def.structuresOnly);
      if (!fit.length) return { error: T.structuresOnly };
      for (const u of fit) if (u.id !== ord.id) setOrder(u, { k: ord.k, id: ord.id });
      stats.byTeam[team].orders++;
      return { n: fit.length };
    }
    if (ord.k === 'hold') for (const u of pick) setOrder(u, { k: 'hold' });
    else {
      let x = Number(ord.x), z = Number(ord.z);
      if (!Number.isFinite(x) || !Number.isFinite(z)) return { error: T.unknown };
      const max = match.map.radius - S.arenaMargin, l = Math.hypot(x, z);
      if (l > max) { x *= max / l; z *= max / l; }
      pick.forEach((u, i) => { // rings around the point, so they do not fight for one spot
        const ring = i === 0 ? 0 : 1 + Math.floor((i - 1) / 6), a = (i - 1) * Math.PI / 3 + ring * 0.5;
        const px = x + Math.cos(a) * ring * S.spread, pz = z + Math.sin(a) * ring * S.spread;
        const ok = ring === 0 || (match.terrain.walkable(px, pz, 1) && !match.colliders.pointBlocked(px, ground(px, pz) + 1, pz));
        setOrder(u, { k: ord.k, x: ok ? px : x, z: ok ? pz : z });
      });
    }
    stats.byTeam[team].orders++;
    return { n: pick.length };
  }

  // ---------------------------------------------------------------- bots see enemy units the way they see decoys

  const ab = match.abilities;
  if (ab?.decoys && !ab.decoys.withWarband) {
    const orig = ab.decoys;
    ab.decoys = Object.assign(() => [...orig(), ...list().map((u) => ({ id: u.id, team: u.team, x: u.pos.x, y: u.pos.y, z: u.pos.z }))], orig, { withWarband: true });
  }

  match.warband = {
    spawn, order, list, of, kill, refit, mend, stats, byId: (id) => units.get(id) ?? null,
    supplyUsed: (team) => { let n = 0; for (const u of units.values()) if (u.team === team) n += u.def.supply; return n; },
  };

  // ---------------------------------------------------------------- wire

  function rows() {
    const key = match.tickCount ?? 0;
    if (rowsCache && rowsKey === key) return rowsCache;
    rowsKey = key; rowsCache = [[], []];
    for (const u of units.values()) rowsCache[u.team].push([u, [u.num, WARBAND_KINDS.indexOf(u.type), r1(u.pos.x), r1(u.pos.z), r2(u.yaw), u.state]]);
    return rowsCache;
  }
  function dataFor(p) {
    if (!units.size) return undefined;
    const all = rows(), soldier = p.role === 'soldier' && p.pos ? match.viewPos(p) : null;
    if (p.role === 'spectator') return { w: all[0].map(([, r]) => r), e: all[1].map(([, r]) => r) }; // a spectator: w is team 0, e team 1
    const e = all[1 - p.team].filter(([u]) => (!soldier || flat(u.pos, soldier) < S.snapshotRange) && sees(p.team, u)).map(([, r]) => r);
    const w = all[p.team].map(([, r]) => r);
    return w.length || e.length ? { w, e } : undefined;
  }
  const pct = (u) => Math.max(1, Math.round(u.hp / u.maxHp * 100));

  return {
    id: 'warband',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      landShells();
      if (!units.size) return;
      const t = match.time;
      for (const u of list()) {
        if (!u.alive) continue;
        if (t >= u.thinkAt) think(u);
        move(u, dt);
        const n = pct(u);
        if (n !== u.hpSent && t >= u.hpAt) { u.hpSent = n; u.hpAt = t + S.hpEvery; tell(u, { t: 'wb', k: 'hp', id: u.id, hp: n }); }
      }
      if (t >= contactAt) { contactAt = t + S.alien.contactEvery; contact(); }
    },

    visionSources(out, team) {
      for (const u of units.values()) if (u.team === team) out.push({ o: u.pos, r: u.def.sight });
      return out;
    },

    messages: {
      wbc(p, msg) {
        if (p.role !== 'commander') return;
        const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 40).map((i) => (typeof i === 'string' ? i : Number(i))) : null;
        const r = order(p.team, ids, { k: msg.k, x: msg.x, z: msg.z, id: msg.id });
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },

    welcome(p) { return { ...(dataFor(p) ?? { w: [], e: [] }), hp: list().filter((u) => u.team === p.team || sees(p.team, u)).map((u) => [u.num, pct(u)]) }; },
    snapshot(p) { return dataFor(p); },
  };
}
