// The match: the authoritative simulation of one game of Starfall.
//
// Two teams, each with a commander (a person or the AI) who spends flux on structures,
// and soldiers (people or bots) who fight by aiming (combat.js, systems/aim.js) with the weapons those
// structures unlock. A team wins when its soldiers destroy the enemy stronghold.
//
// The same class runs on the server for multiplayer and inside the browser for solo play.
// It talks to clients only through send(msg) callbacks with plain objects, so the
// transport (WebSocket or a direct function call) is someone else's business.

import { chooseDefaultLoadout } from './default-loadout.js';
import { cleanTier } from './units-data.js';
import { Colliders } from '../collision.js';
import { ANIM, MAX_SPEED, RUN_ANIM_SPEED, MAX_NAME_LENGTH, MAX_CHAT_LENGTH, SPECTATOR_COLOR, SEA_LEVEL } from '../constants.js';
import { RACES, DEFAULT_RACE, getRace } from '../races.js';
import { cleanProfession } from './professions-data.js';
import { pickRoleProfession, pickBotRace } from './bot-roles.js';
import { mulberry32 } from '../terrain.js';
import {
  MATCH, TEAMS, TEAM_SHADES, STRUCTURES, WEAPONS, WEAPON_IDS, PROJECTILES, PRIMARIES, POWERS, powerName,
  structureSolids, structureName, loadoutCost, weaponUnlocked, otherTeam, STUCK,
} from './data.js';
import { generateMap, mapTerrain } from './map.js';
import { canPlace, teamTech, structureGround, shielded } from './rules.js';
import { NavGrid } from './nav.js';
import {
  makeArsenal, startReload, selectWeapon, stepProjectile, update as updateArsenal, setArsenalStats,
} from './arsenal.js';
import { createCombat } from './combat.js';
import { COMBAT } from './combat-data.js';
import { baseStats, sameStats } from './stats.js';
import { moveBody, raceBody } from './physics.js';
import { Bot, BOT_NAMES } from './bots.js';
import { terrainHit, rayCylinder } from './ray.js';
import { CommanderAI } from './commander.js';
import { SYSTEMS } from './systems/index.js';
import { cleanLook } from './look-data.js';
import { cleanCosmetics } from './cosmetics.js';

const ASSIST_WINDOW = 10;

export class Match {
  /**
   * seed: map seed. soldiers: soldiers per team (bots fill empty slots).
   * skill: bot skill 0..1. log: optional logger. systems: mechanics to plug in (default: all,
   * see systems/index.js). onEnd(over): called once when the match ends (the server uses it
   * to persist results; solo play passes nothing). settings: match options systems read
   * (sandbox: solo gear sandbox; gearBudget: gear budget for loot, 0 = none; outposts: false = a map without outposts; fields: false = no Control Fields, 3 or 5 = that many).
   */
  constructor({ seed, soldiers = MATCH.soldiers, skill = 0.5, log = () => {}, systems = SYSTEMS, onEnd = null, settings = {} } = {}) {
    this.seed = seed >>> 0;
    this.settings = { sandbox: false, gearBudget: 0, ...settings };
    this.soldiers = soldiers;
    this.skill = skill;
    this.log = log;
    this.onEnd = onEnd;
    this.systems = [];
    this.combat = createCombat(this);
    this.rnd = mulberry32(this.seed ^ 0xbadc0de);
    this.mapOpts = { layout: this.settings.map === 'braid' ? 'braid' : 'passes', outposts: this.settings.outposts !== false, lanes: this.settings.lanes !== false, fields: this.settings.fields === false ? false : (this.settings.fields === 3 || this.settings.fields === 5 ? this.settings.fields : true) };
    this.map = generateMap(this.seed, this.mapOpts);
    this.terrain = mapTerrain(this.map);
    this.colliders = new Colliders();
    this.nav = new NavGrid(this.terrain, this.map.radius);
    this.time = 0;
    this.over = null;
    this.lateGame = false;        // set by a system (escalation's Hive Surge) when the match must end soon: AI commanders all-in on strongholds

    this.players = new Map();
    this.structures = new Map();
    this.projectiles = new Map();
    this.entities = new Map();    // id (a string) → non-player entity a system owns (see addEntity)
    this.clients = new Set();
    this.nextPid = 1;
    this.nextSid = 1;
    this.nextProj = 1;
    this.dirty = new Set();       // structures whose hp/progress changed since the last snapshot
    this.navDirty = false;
    this.botNames = [...BOT_NAMES].sort(() => this.rnd() - 0.5);

    this.teams = TEAMS.map((t) => ({
      id: t.id, flux: MATCH.startFlux, commander: null, order: null, tech: new Set(), ai: null,
      stronghold: null, kills: 0, built: 0, lost: 0, cooldowns: {},
    }));
    this.strikes = [];
    for (const b of this.map.bases) {
      const s = this.addStructure(b.team, 'stronghold', b.x, b.z, b.facing, 1);
      this.teams[b.team].stronghold = s;
    }
    for (const t of this.teams) {
      t.ai = new CommanderAI(this, t.id);
      this.refreshTech(t.id);
    }
    this.systems = systems.map((make) => make(this));
    for (const t of this.teams) for (let i = 0; i < soldiers; i++) this.addBot(t.id); // after the systems: bots pick professions knowing match.pets
    this.flushNav();
  }

  // ================================================================ systems

  /** Calls hook `name` on every system that has it. */
  hook(name, ...args) {
    for (const s of this.systems) s[name]?.(...args);
  }

  /** Passes `value` through hook `name` of every system that has it (damage modifiers etc.). */
  reduce(name, value, ...args) {
    for (const s of this.systems) if (s[name]) value = s[name](value, ...args);
    return value;
  }

  /** { [system id]: data } from hook `name`, or undefined when no system has anything. */
  systemData(name, p) {
    let out;
    for (const s of this.systems) {
      if (p.role === 'spectator' && !s.observe) continue;
      const d = s[name]?.(p);
      if (d !== undefined) (out ??= {})[s.id] = d;
    }
    return out;
  }

  /** p's combined stats (see stats.js), as last computed by refreshStats; neutral until then. */
  statsOf(p) {
    return p.stats ??= baseStats();
  }

  /**
   * Recomputes p's stats through the systems' playerStats hooks. Called on spawn; systems call
   * it after changing what modifies a soldier (equipping an item...). Tells p's client when they change.
   */
  refreshStats(p) {
    const stats = this.reduce('playerStats', baseStats(), p);
    const changed = !sameStats(stats, p.stats);
    p.stats = stats;
    if (p.arsenal) setArsenalStats(p.arsenal, stats);
    if (changed) p.client?.send({ t: 'stats', s: { ...stats } });
    return stats;
  }

  /** Flux cost of a structure type for a team, after the structureCost hooks. */
  structureCost(team, type) { return this.reduce('structureCost', STRUCTURES[type].cost, team, type); }

  /** Flux cost of a commander power for a team, after the powerCost hooks. */
  powerCost(team, kind) { return this.reduce('powerCost', POWERS[kind].cost, team, kind); }

  /** A turret's range, after the turretRange hooks. */
  turretRange(s) { return this.reduce('turretRange', STRUCTURES[s.type].turret.range, s); }

  // ================================================================ clients

  /** Registers a connection. send(msg) delivers a message to it. Returns its handle. */
  addClient(send) {
    const client = { send, player: null };
    this.clients.add(client);
    return client;
  }

  /**
   * Registers a spectator: a viewer without a seat. Its stand-in player has no team and no position and is not in
   * `players`, so it changes nothing in the simulation. It gets what everyone gets (both teams, no fog of war), nothing
   * sent to one team (team chat, notes, alerts), and the data of the systems marked `observe` (systems/index.js).
   * Who may watch, and how far behind the live match, is the caller's business (server/spectate.js).
   */
  addObserver(send) {
    const client = { send, observer: true, player: { id: 0, team: null, role: 'spectator', name: '', bot: null, alive: false, client: null } };
    this.clients.add(client);
    return client;
  }

  /** The whole match as a spectator sees it now: what a stream of an observer's messages can start from. */
  observerWelcome(client) {
    const w = this.welcome(client.player);
    return { ...w, players: w.players.map((e) => { const p = this.players.get(e.id); return { ...e, kills: p.kills, deaths: p.deaths, hp: Math.ceil(p.hp) }; }) };
  }

  /**
   * A spectator speaks to everyone who holds a seat. The message says so itself (`spec`), so no name can hide it. Other
   * spectators are the caller's business (server/spectate.js): what the match sends them comes late. Returns the message, or null.
   */
  spectatorChat(name, text) {
    const m = cleanText(text, MAX_CHAT_LENGTH);
    if (!m) return null;
    const out = { t: 'chat', id: null, spec: true, name: cleanText(name, MAX_NAME_LENGTH) || 'Spectator', color: SPECTATOR_COLOR, m, team: null };
    this.broadcast(out, (p) => p.role !== 'spectator');
    return out;
  }

  /** Where p looks at the world from: their own place, or while they wait to respawn that of the team mate they watch (`view`). Snapshots are cut to what is near it. */
  viewPos(p) {
    if (p.alive || p.viewing == null) return p.pos;
    const q = this.players.get(p.viewing);
    return q?.alive && q.team === p.team && q.role === 'soldier' ? q.pos : p.pos;
  }

  removeClient(client) {
    this.clients.delete(client);
    const p = client.player;
    if (!p || client.observer) return;
    this.removePlayer(p);
    this.broadcast({ t: 'sys', m: `${p.name} left the battle.` });
    this.balance(p.team);
  }

  broadcast(msg, filter) {
    const byTeam = new Map();
    for (const c of this.clients) {
      if (!c.player || (filter && !filter(c.player))) continue;
      const team = c.player.team;
      let out;
      if (byTeam.has(team)) out = byTeam.get(team);
      else { out = this.outgoing(msg, c.player); byTeam.set(team, out); }
      if (out) c.send(out);
    }
  }

  /**
   * A message (broadcast, welcome or snapshot) about to go to p's client, after the systems' filterMessage hooks: the
   * message to send (the same object or a trimmed copy; never change the original), or null to send nothing to p.
   */
  outgoing(msg, p) {
    for (const s of this.systems) {
      if (!s.filterMessage) continue;
      msg = s.filterMessage(msg, p);
      if (!msg) return null;
    }
    return msg;
  }
  toTeam(team, msg) { this.broadcast(msg, (p) => p.team === team); }

  message(client, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (client.observer) { if (msg.t === 'ping') client.send({ t: 'pong', c: msg.c }); return; } // a spectator only watches
    const p = client.player;
    if (!p) { if (msg.t === 'join') this.join(client, msg); return; }
    switch (msg.t) {
      case 's': this.onState(p, msg); break;
      case 'target': this.combat.setTarget(p, msg.id ?? null); break; // the target chosen with Tab (DESIGN §16.9)
      case 'reload': if (p.alive) startReload(p.arsenal, this.time); break;
      case 'sel': if (p.alive && WEAPONS[msg.w]) selectWeapon(p.arsenal, msg.w, this.time); break;
      case 'loadout': this.onLoadout(p, msg); break;
      case 'deploy': if (!p.alive && p.role === 'soldier') p.deployReady = msg.on !== false; break;
      case 'view': p.viewing = !p.alive && this.players.get(msg.id)?.team === p.team ? msg.id : null; break; // watching a team mate while down (viewPos)
      case 'build': this.onBuild(p, msg); break;
      case 'order': this.onOrder(p, msg); break;
      case 'demolish': this.onDemolish(p, msg); break;
      case 'power': if (p.role === 'commander') { const r = this.usePower(p.team, msg.kind, Number(msg.x), Number(msg.z)); if (typeof r === 'string') p.client?.send({ t: 'err', m: r }); } break;
      case 'role': this.onRole(p, msg); break;
      case 'chat': {
        const m = cleanText(msg.m, MAX_CHAT_LENGTH);
        if (!m) break;
        const out = { t: 'chat', id: p.id, name: p.name, color: p.color, m, team: msg.team ? p.team : null };
        if (msg.team) this.toTeam(p.team, out); else this.broadcast(out);
        break;
      }
      case 'ping': client.send({ t: 'pong', c: msg.c }); break;
      default:
        for (const s of this.systems) {
          const h = s.messages && Object.hasOwn(s.messages, msg.t) ? s.messages[msg.t] : null;
          if (h) { h(p, msg, client); break; }
        }
    }
  }

  join(client, msg) {
    const name = cleanText(msg.name, MAX_NAME_LENGTH) || `Merc-${this.nextPid}`;
    const race = Object.hasOwn(RACES, msg.race) ? msg.race : DEFAULT_RACE;
    let team = msg.team === 0 || msg.team === 1 ? msg.team : null;
    if (team === null) {
      const humans = [0, 1].map((t) => [...this.players.values()].filter((q) => !q.bot && q.team === t).length);
      team = humans[0] < humans[1] ? 0 : humans[1] < humans[0] ? 1 : (this.rnd() < 0.5 ? 0 : 1);
    }
    const wantsCommand = msg.role === 'commander' && this.teams[team].commander === null;
    const p = this.addPlayer({ name, race, team, bot: null, role: wantsCommand ? 'commander' : 'soldier', prof: cleanProfession(msg.profession), look: cleanLook(race, msg.look), cosmetics: cleanCosmetics(msg.cosmetics) });
    p.client = client;
    client.player = p;
    if (wantsCommand) this.teams[team].commander = p.id;
    if (msg.loadout) this.onLoadout(p, msg.loadout);
    this.balance(team);
    client.send(this.welcome(p));
    this.broadcast({ t: 'sys', m: `${name} joined ${TEAMS[team].name}${wantsCommand ? ' as commander' : ''}.` });
    this.sendTeam(team);
    if (msg.deploy === true) p.deployReady = true; // deploy as soon as allowed (tests, tools)
    this.hook('onJoin', p, msg);
    this.log(`+ ${name} (${race}) → ${TEAMS[team].short} ${p.role}`);
    return p;
  }

  welcome(p) {
    return this.outgoing({
      t: 'welcome', you: p.id, seed: this.seed, mapOpts: this.mapOpts, time: this.time, soldiers: this.soldiers,
      players: [...this.players.values()].map(rosterEntry),
      structures: [...this.structures.values()].map(structureEntry),
      teams: this.teams.map((t) => this.teamEntry(t)),
      projectiles: [...this.projectiles.values()].map(projEntry),
      over: this.over,
      sys: this.systemData('welcome', p),
    }, p);
  }

  teamEntry(t) {
    return { team: t.id, commander: t.commander, order: t.order, tech: [...t.tech], flux: Math.floor(t.flux), cooldowns: t.cooldowns };
  }
  sendTeam(team) { this.broadcast({ t: 'team', ...this.teamEntry(this.teams[team]) }); }

  // ================================================================ players

  addPlayer({ name, race, team, bot, role, prof, look = null, cosmetics = null }) {
    const id = this.nextPid++;
    const shades = TEAM_SHADES[team];
    const p = {
      id, name, race, team, bot, role, client: null, prof: cleanProfession(prof), // profession: chosen at join, locked for the match
      color: shades[(id * 3) % shades.length], look, // Q.4b: the chosen { body, helm } (validated) or null = the seeded pick; bots always null
      cosmetics, // earned paint (DESIGN §11.4): no rule reads it; bots always null
      alive: false, hp: 0, maxHp: getRace(race).hp,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true, yaw: 0, pitch: 0, anim: ANIM.IDLE,
      arsenal: null, unit: 1, loadout: { unit: 1, primary: null, mender: false, grenades: false }, loadoutChosen: false, spawnAt: null,
      credits: MATCH.startCredits, respawnAt: this.time + MATCH.firstSpawnTime,
      kills: 0, deaths: 0, assists: 0, damage: 0, damagers: new Map(), lastUpdate: 0, lastMend: 0,
    };
    this.players.set(id, p);
    if (!bot) this.broadcast({ t: 'pj', p: rosterEntry(p) }); // a bot is announced by addBot once its style has chosen its profession
    return p;
  }

  addBot(team) {
    const name = this.botNames.length ? this.botNames.pop() : `Unit-${this.nextPid}`;
    const raceRoll = this.rnd(); // drawn where the old random race was, so the seeded stream is unchanged
    const p = this.addPlayer({ name, race: DEFAULT_RACE, team, bot: true, role: 'soldier' });
    p.bot = new Bot(this, p);
    const counts = {};
    for (const q of this.players.values()) if (q.team === team && q !== p && q.bot) counts[q.prof] = (counts[q.prof] ?? 0) + 1;
    p.prof = pickRoleProfession(p.bot.style, counts, p.id, { pets: !!this.pets }); // N.1d: a healer per squad, a pet bot
    p.race = pickBotRace(p.prof, raceRoll); // N.8c: a race that suits the profession (bots-roles-data.js BOT_RACE)
    p.maxHp = getRace(p.race).hp;
    this.broadcast({ t: 'pj', p: rosterEntry(p) });
    p.respawnAt = this.time + MATCH.firstSpawnTime + this.rnd() * 2;
    return p;
  }

  removePlayer(p) {
    this.players.delete(p.id);
    this.hook('onLeave', p); // systems drop whatever they keyed by this player
    if (this.teams[p.team].commander === p.id) {
      this.teams[p.team].commander = null;
      this.sendTeam(p.team);
    }
    this.broadcast({ t: 'pl', id: p.id });
  }

  /** Keeps a team at its soldier count: bots step aside for people and fill in when they leave. */
  balance(team) {
    const soldiers = [...this.players.values()].filter((p) => p.team === team && p.role === 'soldier');
    let excess = soldiers.length - this.soldiers;
    if (excess > 0) {
      const bots = soldiers.filter((p) => p.bot).sort((a, b) => Number(a.alive) - Number(b.alive));
      for (const b of bots) { if (excess-- <= 0) break; this.removePlayer(b); }
    } else {
      for (let i = excess; i < 0; i++) this.addBot(team);
    }
  }

  onRole(p, msg) {
    const team = this.teams[p.team];
    if (msg.role === 'commander' && p.role !== 'commander') {
      if (team.commander !== null) return p.client?.send({ t: 'err', m: 'Your team already has a commander.' });
      if (p.alive) this.kill(p, null, null, true);
      p.role = 'commander';
      team.commander = p.id;
    } else if (msg.role === 'soldier' && p.role === 'commander') {
      const humans = [...this.players.values()].filter((q) => !q.bot && q.team === p.team && q.role === 'soldier').length;
      if (humans >= this.soldiers) return p.client?.send({ t: 'err', m: 'Your team has no free soldier seats.' });
      p.role = 'soldier';
      team.commander = null;
      p.respawnAt = this.time + 1;
    } else return;
    this.broadcast({ t: 'role', id: p.id, role: p.role });
    this.broadcast({ t: 'sys', m: `${p.name} ${p.role === 'commander' ? 'took command of' : 'handed command of'} ${TEAMS[p.team].short}${p.role === 'commander' ? '' : ' back to the AI'}.` });
    this.balance(p.team);
    this.sendTeam(p.team);
  }

  onLoadout(p, msg) {
    // `auto: true` (or no weapon fields at all): the player has not picked, so each spawn uses the smart default (default-loadout.js).
    if (msg.auto === true || !('unit' in msg || 'primary' in msg || 'mender' in msg || 'grenades' in msg)) p.loadoutChosen = false;
    else {
      const primary = PRIMARIES.includes(msg.primary) ? msg.primary : null;
      p.loadout = { unit: cleanTier(msg.unit), primary, mender: !!msg.mender, grenades: !!msg.grenades };
      p.loadoutChosen = true;
    }
    const s = this.structures.get(Number(msg.spawn));
    p.spawnAt = s && s.team === p.team && STRUCTURES[s.type].spawn ? s.id : null;
  }

  /** Where a soldier of `team` can respawn: complete spawn structures, stronghold first. */
  spawnPoints(team) {
    return this.reduce('spawnPoints', [...this.structures.values()].filter((s) => s.team === team && STRUCTURES[s.type].spawn && s.progress >= 1), team);
  }

  spawn(p) {
    const points = this.spawnPoints(p.team);
    if (!points.length) return;
    p.deployReady = false;
    let at = points.find((s) => s.id === p.spawnAt) || this.teams[p.team].stronghold;
    if (p.bot) at = p.bot.pickSpawn(points) || at;
    if (!at || at.hp <= 0) at = points[0];

    // Buy what the team has unlocked and the soldier can afford, best first.
    const tech = this.teams[p.team].tech;
    // People: their last pick if still possible, else the smart default for their profession (never the pistol for a melee one).
    const want = this.reduce('loadout', p.bot ? p.bot.chooseLoadout(tech, p.credits)
      : chooseDefaultLoadout({ profession: p.prof, tech, credits: p.credits, last: p.loadoutChosen ? p.loadout : null, who: this.extras?.who(p) }), p);
    p.credits -= loadoutCost(want);
    p.unit = want.unit;

    const r = STRUCTURES[at.type].radius + 3;
    let x = at.x, z = at.z;
    for (let k = 0; k < 12; k++) {
      const a = this.rnd() * Math.PI * 2, d = r + this.rnd() * 6;
      x = at.x + Math.sin(a) * d; z = at.z + Math.cos(a) * d;
      const y = this.terrain.heightAt(x, z);
      if (!this.colliders.pointBlocked(x, y + 1, z) && !this.colliders.pointBlocked(x, y + 0.2, z) && this.terrain.walkable(x, z, 0.5)) break; // lane maps: not up the cliffs
    }
    const race = getRace(p.race);
    const stats = this.refreshStats(p);
    p.alive = true;
    p.hp = p.maxHp = race.hp + stats.maxHp;
    p.pos = { x, y: this.terrain.heightAt(x, z) + 0.2, z };
    p.vel = { x: 0, y: 0, z: 0 };
    p.onGround = true;
    p.yaw = this.map.bases[p.team].facing + Math.PI; // the camera's yaw: forward is (-sin, -cos)
    p.pitch = 0;
    p.arsenal = makeArsenal(want, stats);
    p.damagers.clear();
    p.lastUpdate = this.time;
    p.spawnedAt = this.time;
    if (p.bot) p.bot.onSpawn();
    this.hook('onSpawn', p);
    this.broadcast({ t: 'spawn', id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z], yaw: p.yaw, items: p.arsenal.items, hp: p.hp, credits: p.credits });
  }

  onState(p, msg) {
    if (!p.alive || p.bot) return;
    if (!Array.isArray(msg.p) || msg.p.length !== 3) return;
    let [x, y, z] = msg.p.map(Number);
    if (![x, y, z].every(Number.isFinite)) return;
    const now = this.time;
    const sameTick = p._moveTickAt === now;
    const dt = sameTick ? 0 : Math.min(Math.max(now - p.lastUpdate, 0.02), 1);
    const tickDt = sameTick ? p._moveTickDt : dt;
    const dx = x - p.pos.x, dz = z - p.pos.z, dist = Math.hypot(dx, dz);
    const tickDist = (sameTick ? p._moveTickDist : 0) + dist;
    const allowed = MAX_SPEED * getRace(p.race).speed * this.statsOf(p).speed * tickDt * 1.6 + 2;
    const ground = this.terrain.heightAt(x, z);
    if (tickDist > allowed || y > ground + 60 || Math.hypot(x, z) > this.map.radius - 30) {
      p.client?.send({ t: 'correct', p: [p.pos.x, p.pos.y, p.pos.z] });
      return;
    }
    if (!this.reduce('moveCheck', true, p, msg, dist, dt)) { // N.7: a system's own limit (stamina: the sprint gear)
      p.client?.send({ t: 'correct', p: [p.pos.x, p.pos.y, p.pos.z] });
      return;
    }
    p.lastUpdate = now;
    p._moveTickAt = now;
    p._moveTickDt = tickDt;
    p._moveTickDist = tickDist;
    if (y < ground - 1) y = ground;
    const vdt = dt > 0 ? dt : Math.max(tickDt, 0.02);
    p.vel.x = dx / vdt; p.vel.z = dz / vdt; // people's velocity, for the movement bonus against turrets
    p.pos.x = x; p.pos.y = y; p.pos.z = z;
    if (Number.isFinite(msg.r)) p.yaw = msg.r;
    if (Number.isFinite(msg.pi)) p.pitch = Math.max(-1.6, Math.min(1.6, msg.pi));
    p.anim = Number.isInteger(msg.a) && msg.a >= 0 && msg.a <= 3 ? msg.a : ANIM.IDLE;
  }

  // ================================================================ entities

  /**
   * Registers a non-player entity a system owns (a decoy, a deployed wall...). Fields:
   *   id (string, unique; also the owner of its colliders), team, pos {x,y,z}, vel {x,y,z},
   *   radius?, height? (an upright cylinder that enemy shots hit, like a soldier),
   *   targetable? (turrets consider it like an enemy soldier), structure? (takes structure damage:
   *   weapon structMul applies), damage(dmg, attacker, weapon)? (called by damageEntity).
   * Colliders the system adds with owner = id make it block movement and shots: any team's shots
   * stop there, enemies' damage it. Sets e.alive; removeEntity clears it.
   */
  addEntity(e) {
    e.alive = true;
    this.entities.set(e.id, e);
    return e;
  }

  removeEntity(e) {
    e.alive = false;
    this.entities.delete(e.id);
  }

  /** Damages entity e (attacker may be null): its damage callback decides what that means. */
  damageEntity(e, dmg, attacker, weapon = null) {
    if (!e.alive || this.over || dmg <= 0) return 0;
    if (attacker && attacker.team === e.team) return;
    dmg = this.reduce('modifyEntityDamage', dmg, e, attacker, weapon);
    if (dmg <= 0) return 0;
    e.damage?.(dmg, attacker, weapon);
    return dmg;
  }

  /** A turret target by id: a soldier (number) or an entity (string). */
  targetById(id) {
    return id === null || id === undefined ? null : this.players.get(id) ?? this.entities.get(id) ?? null;
  }

  // ================================================================ combat

  /**
   * First thing a ray from o along unit d hits within range: terrain, a structure, an entity
   * (see addEntity) or a soldier (not of team `skipTeam`, not `skipId`).
   * Returns { end, t, player?, structure?, entity?, head? }.
   */
  trace(o, d, range, skipTeam, skipId, friendlyToo = false) {
    let best = range, player = null, structure = null, entity = null, head = false;
    const ground = this.terrainHit(o, d, range);
    if (ground !== null) best = ground;
    const c = this.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], best);
    if (c) {
      best = c.t;
      structure = this.structures.get(c.c.owner) || null;
      if (!structure) entity = this.entities.get(c.c.owner) || null;
    }
    for (const e of this.entities.values()) {
      if (!e.alive || !e.radius || !e.height || (!friendlyToo && e.team === skipTeam)) continue;
      const t = rayCylinder(o, d, e.pos, e.radius, e.height, best);
      if (t !== null && t < best) { best = t; entity = e; structure = null; }
    }
    for (const q of this.players.values()) {
      if (!q.alive || q.id === skipId || (!friendlyToo && q.team === skipTeam)) continue;
      const race = getRace(q.race);
      const t = rayCylinder(o, d, q.pos, race.radius + 0.1, race.height, best);
      if (t !== null && t < best) {
        best = t; player = q; structure = null; entity = null;
        head = o[1] + d[1] * t > q.pos.y + race.height * 0.8;
      }
    }
    return { t: best, end: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], player, structure, entity, head };
  }

  /** Distance along a ray to the terrain, or null. */
  terrainHit(o, d, range) { return terrainHit(this.terrain, o, d, range); }

  /** Line of sight from a to b (arrays), ignoring solids owned by structure `ignore`. */
  los(a, b, ignore = null) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return true;
    const d = [dx / len, dy / len, dz / len];
    const g = this.terrainHit(a, d, len - 0.3);
    if (g !== null) return false;
    const c = this.colliders.raycast(a[0], a[1], a[2], d[0], d[1], d[2], len - 0.3, ignore);
    return !c;
  }

  /** Hurts soldier v; returns the damage after multipliers (what the attack's `hit` event reports). */
  damagePlayer(v, dmg, attacker, weapon, structure = null) {
    if (!v.alive || this.over) return 0;
    if (this.time - (v.spawnedAt || 0) < 1.5) dmg *= 0.25; // brief spawn protection
    if (attacker && attacker !== v) dmg *= this.statsOf(attacker).dmgPlayers * (attacker.arsenal ? COMBAT.pvpDamage : 1);
    if (structure?.type && STRUCTURES[structure.type]?.turret) dmg *= COMBAT.turretPlayerDamage;
    dmg *= this.statsOf(v).dmgTaken;
    dmg = this.reduce('modifyPlayerDamage', dmg, v, attacker, weapon, structure);
    v.hp -= dmg;
    v.lastHurt = this.time;
    if (attacker) {
      attacker.damage += dmg;
      if (attacker.id !== v.id) v.damagers.set(attacker.id, this.time);
    }
    const from = attacker?.alive ? attacker.pos : structure;
    v.client?.send({ t: 'hurt', dmg: Math.round(dmg), from: from ? [r2(from.x), r2(from.z)] : null });
    v.bot?.onHurt(attacker, structure);
    if (v.hp <= 0) this.kill(v, attacker, weapon, false, structure);
    return dmg;
  }

  kill(v, killer, weapon, silent = false, structure = null) {
    v.alive = false;
    v.viewing = null;
    v.hp = 0;
    v.deaths++;
    const respawn = Math.max(1, this.reduce('respawnDelay', MATCH.respawnTime, v));
    v.respawnAt = this.time + respawn;
    if (!silent) {
      if (killer && killer.id !== v.id && killer.team !== v.team) {
        killer.kills++;
        killer.credits = Math.min(MATCH.maxCredits, killer.credits + MATCH.killCredits);
        this.teams[killer.team].flux += MATCH.killFlux;
        this.teams[killer.team].kills++;
      }
      if (structure) this.teams[structure.team].kills++;
      for (const [id, t] of v.damagers) {
        const q = this.players.get(id);
        if (!q || q === killer || q.team === v.team || this.time - t > ASSIST_WINDOW) continue;
        q.assists++;
        q.credits = Math.min(MATCH.maxCredits, q.credits + MATCH.assistCredits);
      }
      this.hook('onKill', v, killer, weapon, structure);
    }
    this.broadcast({
      t: 'die', id: v.id, by: killer?.id ?? null, w: weapon, s: structure ? structure.type : null,
      st: structure ? structure.team : null, silent, respawn,
    });
  }

  /** `source`: what hit it when that matters to a system ('strike' the Orbital Lance, 'star' a lodestone's star, 'vey' a creature). */
  damageStructure(s, dmg, attacker, source = null) {
    if (s.hp <= 0 || this.over) return 0;
    if (shielded(this.structures.values(), s)) dmg *= 0.5;
    if (attacker) dmg *= this.statsOf(attacker).dmgStructures;
    dmg = this.reduce('modifyStructureDamage', dmg, s, attacker, source);
    s.hp -= dmg;
    s.lastHit = this.time;
    this.dirty.add(s.id);
    if (attacker) {
      attacker.damage += dmg;
      attacker.credits = Math.min(MATCH.maxCredits, attacker.credits + dmg / MATCH.structureDamagePerCredit);
    }
    if (s.type === 'stronghold' && this.time - (s.lastAlarm || -99) > 12) {
      s.lastAlarm = this.time;
      this.toTeam(s.team, { t: 'alert', m: `Your ${structureName(s.type, s.team)} is under attack!`, x: s.x, z: s.z });
    }
    if (s.hp <= 0) this.destroyStructure(s, attacker);
    return dmg;
  }

  // ================================================================ projectiles

  launch(kind, pos, vel, team, owner, source) {
    const def = PROJECTILES[kind];
    const pr = { id: this.nextProj++, kind, pos, vel, team, owner, source, born: this.time, fuse: def.fuse ?? def.life };
    this.projectiles.set(pr.id, pr);
    this.broadcast({ t: 'proj', ...projEntry(pr) });
    return pr;
  }

  updateProjectiles(dt) {
    for (const pr of this.projectiles.values()) {
      if (pr.stuck) {
        // A system froze it (sticky grenade): it only waits for its fuse; the system may move pr.pos.
        if (this.time - pr.born >= pr.fuse) this.explode(pr, [...pr.pos]);
        continue;
      }
      const a = [...pr.pos];
      const ground = stepProjectile(pr, dt, (x, z) => this.terrain.heightAt(x, z));
      const b = pr.pos;
      const seg = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const len = Math.hypot(...seg);
      let hitAt = null, hit = null;
      if (len > 1e-6) {
        const d = seg.map((v) => v / len);
        hit = this.trace(a, d, len, pr.team, pr.owner);
        if (hit.player || hit.structure || hit.entity) hitAt = hit.end; else hit = null;
      }
      // Impact (soldier, structure, entity or ground, also where a grenade would bounce): a system may absorb it.
      const point = hitAt ?? (ground ? [b[0], this.terrain.heightAt(b[0], b[2]) + 0.1, b[2]] : null);
      if (point && this.reduce('projectileImpact', false, pr, point, hit)) continue;
      if (!hitAt && ground && pr.kind !== 'grenade') hitAt = point;
      if (!hitAt && this.time - pr.born >= pr.fuse) hitAt = [...b];
      if (hitAt) this.explode(pr, hitAt);
    }
  }

  explode(pr, at) {
    this.projectiles.delete(pr.id);
    this.broadcast({ t: 'boom', id: pr.id, kind: pr.kind, pos: at.map(r2) });
    const owner = this.players.get(pr.owner) || null;
    this.blast(at, pr.def ?? PROJECTILES[pr.kind], {
      team: pr.team,
      owner,
      source: pr.source ? this.structures.get(pr.source) || null : null,
      weapon: pr.kind === 'shell' ? null : pr.kind === 'grenade' ? 'grenade' : 'launcher',
    });
    this.hook('onExplode', pr, at, owner);
  }

  /**
   * Splash damage at `at` (sends no 'boom': the caller does). def = { dmg, splash, structMul,
   * selfMul? } like a PROJECTILES entry. Hurts enemies of `team`, and `owner` itself × selfMul,
   * with knockback; kills credit `owner` (a player or null) with `weapon`, or the structure
   * `source`. Also damages enemy structures and entities.
   */
  blast(at, def, { team, owner = null, source = null, weapon = null }) {
    for (const q of [...this.players.values()]) {
      if (!q.alive) continue;
      const self = owner !== null && q === owner;
      if (q.team === team && !self) continue;
      const race = getRace(q.race);
      const cy = Math.max(q.pos.y, Math.min(q.pos.y + race.height, at[1]));
      const dist = Math.max(0, Math.hypot(q.pos.x - at[0], cy - at[1], q.pos.z - at[2]) - race.radius);
      if (dist >= def.splash) continue;
      let dmg = def.dmg * (1 - 0.6 * dist / def.splash);
      if (self) dmg *= def.selfMul ?? 0;
      if (dmg <= 0) continue;
      // Knock back (rocket jumps!).
      const k = (1 - dist / def.splash) * 9;
      const kx = q.pos.x - at[0], kz = q.pos.z - at[2], kl = Math.hypot(kx, kz) || 1;
      if (q.bot) { q.vel.x += kx / kl * k; q.vel.z += kz / kl * k; q.vel.y += k * 0.6; q.onGround = false; }
      else q.client?.send({ t: 'push', v: [r2(kx / kl * k), r2(k * 0.6), r2(kz / kl * k)] });
      this.damagePlayer(q, dmg, owner, weapon, source);
    }
    for (const s of [...this.structures.values()]) {
      if (s.team === team || s.hp <= 0) continue;
      const def2 = STRUCTURES[s.type];
      let best = Infinity;
      for (const sol of def2.solids) {
        const r = sol.kind === 'cyl' ? sol.r : Math.max(sol.hx, sol.hz) * 0.8;
        const dxz = Math.max(0, Math.hypot(s.x - at[0], s.z - at[2]) - r);
        const dy = at[1] < s.y ? s.y - at[1] : at[1] > s.y + sol.h ? at[1] - s.y - sol.h : 0;
        best = Math.min(best, Math.hypot(dxz, dy));
      }
      if (best >= def.splash) continue;
      this.damageStructure(s, def.dmg * def.structMul * (1 - 0.5 * best / def.splash), owner);
    }
    for (const e of [...this.entities.values()]) {
      if (!e.alive || e.team === team) continue;
      const dist = Math.max(0, Math.hypot(e.pos.x - at[0], e.pos.y - at[1], e.pos.z - at[2]) - (e.radius || 0));
      if (dist >= def.splash) continue;
      // weapon ?? source: a turret shell's blast carries its structure, so systems know whose it was.
      this.damageEntity(e, def.dmg * (e.structure ? def.structMul : 1) * (1 - 0.5 * dist / def.splash), owner, weapon ?? source);
    }
  }

  // ================================================================ structures

  addStructure(team, type, x, z, rot, progress = 0, well = null) {
    const def = STRUCTURES[type];
    const y = structureGround(this.terrain, type, x, z, rot);
    // Max hp and build time are fixed at placement (systems may change them, e.g. commander modules).
    const maxHp = this.reduce('structureMaxHp', def.hp, team, type);
    const buildTime = this.reduce('buildTime', def.time, team, type);
    const s = {
      id: this.nextSid++, team, type, x, y, z, rot, well, maxHp, buildTime,
      hp: progress >= 1 ? maxHp : maxHp * 0.1, progress, solids: [], cool: 0, target: null, lastHit: -99,
    };
    for (const c of structureSolids(type, x, y, z, rot, s.id)) s.solids.push(this.colliders.add(c));
    this.structures.set(s.id, s);
    // Move anyone it went up on to the nearest free spot (their whole body, not just their centre).
    for (const q of this.players.values()) if (q.alive) this.unstick(q, x, z);
    this.navDirty = true;
    this.broadcast({ t: 'sadd', s: structureEntry(s) });
    return s;
  }

  /** True if a soldier's body (race radius, feet to chest) at (x, y, z) overlaps a solid. */
  bodyBlocked(q, x, y, z) {
    const r = raceBody(getRace(q.race)).radius + STUCK.margin;
    for (const h of STUCK.heights) {
      if (this.colliders.pointBlocked(x, y + h, z)) return true;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        if (this.colliders.pointBlocked(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r)) return true;
      }
    }
    return false;
  }

  /**
   * If soldier q is inside a solid (a structure went up on them...), moves them to the nearest free
   * spot, searching outward from (fromX, fromZ) (default: where they stand), and corrects their
   * client. Returns true if they were moved.
   */
  unstick(q, fromX = q.pos.x, fromZ = q.pos.z) {
    if (!this.bodyBlocked(q, q.pos.x, q.pos.y, q.pos.z)) return false;
    const a0 = Math.atan2(q.pos.x - fromX, q.pos.z - fromZ);
    const d0 = Math.hypot(q.pos.x - fromX, q.pos.z - fromZ);
    for (let d = Math.max(1, Math.floor(d0)); d <= STUCK.searchRadius; d += STUCK.searchStep) {
      for (let k = 0; k < STUCK.angles; k++) {
        const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI * 2 / STUCK.angles);
        const x = fromX + Math.sin(a) * d, z = fromZ + Math.cos(a) * d;
        const y = this.terrain.heightAt(x, z);
        if (y < SEA_LEVEL - 0.6 || Math.hypot(x, z) > this.map.radius - 45) continue;
        if (this.bodyBlocked(q, x, y, z)) continue;
        q.pos.x = x; q.pos.y = y + 0.05; q.pos.z = z;
        if (q.vel) { q.vel.x = 0; q.vel.y = 0; q.vel.z = 0; }
        q.onGround = true;
        if (!q.bot) q.client?.send({ t: 'correct', p: [q.pos.x, q.pos.y, q.pos.z] });
        return true;
      }
    }
    return false;
  }

  completeStructure(s) {
    s.progress = 1;
    s.hp = Math.max(s.hp, s.maxHp * 0.999);
    this.dirty.add(s.id);
    this.refreshTech(s.team);
    this.toTeam(s.team, { t: 'note', m: `${structureName(s.type, s.team)} complete.` });
  }

  destroyStructure(s, by) {
    this.structures.delete(s.id);
    for (const c of s.solids) this.colliders.remove(c);
    this.navDirty = true;
    this.teams[s.team].lost++;
    if (by && s.progress >= 1) by.credits = Math.min(MATCH.maxCredits, by.credits + MATCH.structureKillCredits);
    this.broadcast({ t: 'sdel', id: s.id, by: by?.id ?? null, boom: true });
    this.refreshTech(s.team);
    this.hook('onStructureDestroyed', s, by);
    if (s.type === 'stronghold') this.finish(otherTeam(s.team));
  }

  refreshTech(team) {
    const t = this.teams[team];
    let tech = teamTech(this.structures.values(), team);
    if (this.systems) tech = this.reduce('teamTech', tech, team);
    const changed = tech.size !== t.tech.size || [...tech].some((x) => !t.tech.has(x));
    t.tech = tech;
    if (changed) this.sendTeam(team);
  }

  /** What canPlace needs for a team. `structures` is an array (a snapshot), so one ctx serves many canPlace calls. */
  placementContext(team) {
    return {
      structures: [...this.structures.values()], wells: this.map.wells, terrain: this.terrain,
      radius: this.map.radius, flux: this.teams[team].flux, tech: this.teams[team].tech, pads: this.fieldPads ?? null,
      seams: this.map.seams ?? [], // N6d: a depot must stand near an ore seam (systems/gathering.js fills map.seams)
    };
  }

  /** Builds for a team (commander or AI). Returns the structure or an error string. */
  build(team, type, x, z, rot) {
    if (this.over) return 'The match is over';
    const ctx = this.placementContext(team), cost = STRUCTURES[type] ? this.structureCost(team, type) : 0;
    // canPlace checks flux against the base cost: shift the flux it sees when a system changed the cost.
    if (STRUCTURES[type] && cost !== STRUCTURES[type].cost) ctx.flux += STRUCTURES[type].cost - cost;
    const res = canPlace(ctx, team, type, x, z, rot);
    if (!res.ok) return res.reason;
    this.teams[team].flux -= cost;
    this.teams[team].built++;
    const placed = this.addStructure(team, type, res.x, res.z, res.rot, 0, res.well);
    this.hook('onPlaced', placed, cost); // a commander or the AI placed a structure (N.6c: the construction system turns it into a site)
    return placed;
  }

  onBuild(p, msg) {
    if (p.role !== 'commander' || !STRUCTURES[msg.type]) return;
    const r = this.build(p.team, msg.type, Number(msg.x), Number(msg.z), Number(msg.rot) || 0);
    if (typeof r === 'string') p.client?.send({ t: 'err', m: r });
  }

  onDemolish(p, msg) {
    const s = this.structures.get(Number(msg.id));
    if (p.role !== 'commander' || !s || s.team !== p.team || s.type === 'stronghold') return;
    const refund = STRUCTURES[s.type].cost * (s.progress >= 1 ? 0.5 : 0.8) * Math.max(0, s.hp / s.maxHp);
    this.teams[p.team].flux += this.reduce('demolishRefund', refund, s);
    this.destroyStructure(s, null);
  }

  /** Commander order for the team's soldiers: { kind: 'attack'|'defend'|'move', x, z, sid? }. */
  setOrder(team, order) {
    this.teams[team].order = order ? { ...order, time: this.time } : null;
    this.sendTeam(team);
    this.hook('onOrder', team, this.teams[team].order);
  }

  onOrder(p, msg) {
    if (p.role !== 'commander') return;
    if (msg.kind === 'clear') return this.setOrder(p.team, null);
    if (!['attack', 'defend', 'move'].includes(msg.kind)) return;
    const x = Number(msg.x), z = Number(msg.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = this.structures.get(Number(msg.sid));
    this.setOrder(p.team, { kind: msg.kind, x, z, sid: s ? s.id : null });
  }

  /** Commander power at (x, z). Returns true or an error string. */
  usePower(team, kind, x, z) {
    const def = POWERS[kind], t = this.teams[team];
    if (!def || !Number.isFinite(x) || !Number.isFinite(z) || this.over) return 'Cannot do that';
    if ((t.cooldowns[kind] || 0) > this.time) return `${powerName(kind, team)} is recharging`;
    const refused = this.reduce('powerCheck', null, team, kind); // §17.21: powers behind a structure or research
    if (refused) return refused;
    const cost = this.powerCost(team, kind);
    if (t.flux < cost) return 'Not enough flux';
    // The cast is a plain description of what the power does; systems may reshape it (powerCast hook).
    let cast = { kind, x, z, cooldown: def.cooldown };
    if (kind === 'strike') cast.strikes = [{ x, z, delay: def.delay, scale: 1, radius: def.radius }];
    if (kind === 'surge') Object.assign(cast, { radius: def.radius, heal: def.heal, repair: def.repair });
    cast = this.reduce('powerCast', cast, team);
    t.flux -= cost;
    t.cooldowns[kind] = this.time + cast.cooldown;
    const y = this.terrain.heightAt(x, z);
    const ev = { t: 'power', kind, team, x, y, z, delay: def.delay || 0 };
    if (cast.strikes && (cast.strikes.length !== 1 || cast.strikes[0].x !== x || cast.strikes[0].z !== z)) {
      ev.strikes = cast.strikes.map((k) => [r2(k.x), r2(k.z), k.delay, r2(k.radius)]);
    }
    this.broadcast(ev);
    for (const k of cast.strikes || []) {
      const sy = k.x === x && k.z === z ? y : this.terrain.heightAt(k.x, k.z);
      this.strikes.push({ team, x: k.x, y: sy, z: k.z, at: this.time + k.delay, scale: k.scale, radius: k.radius });
    }
    if (kind === 'surge') {
      for (const q of this.players.values()) {
        if (q.alive && q.team === team && Math.hypot(q.pos.x - x, q.pos.z - z) < cast.radius) q.hp = Math.min(q.maxHp, q.hp + cast.heal);
      }
      for (const s of this.structures.values()) {
        if (s.team !== team || Math.hypot(s.x - x, s.z - z) > cast.radius + STRUCTURES[s.type].radius) continue;
        s.hp = Math.min(s.maxHp, s.hp + cast.repair);
        this.dirty.add(s.id);
      }
    }
    this.hook('onPower', team, kind, x, z);
    this.sendTeam(team);
    return true;
  }

  updateStrikes() {
    const def = POWERS.strike;
    for (const st of this.strikes.filter((k) => k.at <= this.time)) {
      this.strikes.splice(this.strikes.indexOf(st), 1);
      this.broadcast({ t: 'boom', kind: 'strike', pos: [st.x, st.y, st.z] });
      for (const q of [...this.players.values()]) {
        if (!q.alive || q.team === st.team) continue;
        const d = Math.hypot(q.pos.x - st.x, q.pos.z - st.z);
        if (d < st.radius) this.damagePlayer(q, def.dmg * st.scale * (1 - 0.5 * d / st.radius), null, 'strike');
      }
      for (const s of [...this.structures.values()]) {
        if (s.team === st.team) continue;
        const d = Math.max(0, Math.hypot(s.x - st.x, s.z - st.z) - STRUCTURES[s.type].radius);
        if (d < st.radius) this.damageStructure(s, def.structDmg * st.scale * (1 - 0.5 * d / st.radius), null, 'strike');
      }
    }
  }

  updateStructures(dt) {
    for (const s of this.structures.values()) {
      const def = STRUCTURES[s.type];
      if (s.progress < 1) continue; // a construction site (systems/construction.js) advances only while builders work on it: nothing builds itself
      if (def.income) this.teams[s.team].flux += this.reduce('teamIncome', def.income * dt, s.team, s);
      if (def.turret) this.updateTurret(s, def.turret, dt);
    }
  }

  updateTurret(s, t, dt) {
    s.cool -= dt;
    s.think = (s.think || 0) - dt;
    if (!this.reduce('turretActive', true, s)) { s.target = null; return; }
    const muzzle = [s.x, s.y + t.muzzle, s.z];
    const range = this.turretRange(s);
    if (s.think <= 0) {
      s.think = 0.3;
      s.target = null;
      const max = range * range;
      let cands = [];
      for (const q of this.players.values()) {
        if (!q.alive || q.team === s.team) continue;
        const d2 = (q.pos.x - s.x) ** 2 + (q.pos.z - s.z) ** 2;
        if (d2 < max) cands.push({ q, d2, score: d2 });
      }
      for (const e of this.entities.values()) {
        if (!e.alive || !e.targetable || e.team === s.team) continue;
        const d2 = (e.pos.x - s.x) ** 2 + (e.pos.z - s.z) ** 2;
        if (d2 < max) cands.push({ q: e, d2, score: d2 });
      }
      cands = this.reduce('turretTargets', cands, s);
      cands.sort((a, b) => a.score - b.score);
      for (const { q } of cands.slice(0, 4)) {
        const h = targetHeight(q);
        if (this.los(muzzle, [q.pos.x, q.pos.y + h * 0.6, q.pos.z], s.id)) { s.target = q.id; break; }
      }
    }
    const q = this.targetById(s.target);
    if (!q || !q.alive) { s.target = null; return; }
    const h = targetHeight(q);
    const aim = [q.pos.x, q.pos.y + h * 0.55, q.pos.z];
    s.aim = Math.atan2(aim[0] - s.x, aim[2] - s.z);
    if (s.cool > 0) return;
    s.cool = 1 / t.rate;
    if (!this.los(muzzle, aim, s.id)) return;
    this.combat.turretFire(s, this.combat.idOf(q));
  }

  // ================================================================ loop

  flushNav() {
    if (!this.navDirty) return;
    this.navDirty = false;
    this.nav.setStructures(this.structures.values());
  }

  /** Advances the simulation by dt seconds (call at a fixed rate, e.g. 20 Hz). */
  tick(dt) {
    if (this.over) { this.hook('tickOver', dt); return; } // the end-of-match draft keeps its clock (P5.3)
    this.time += dt;
    this.tickCount = (this.tickCount || 0) + 1;
    this.flushNav();
    for (const t of this.teams) if (t.commander === null) t.ai.update(dt);
    this.updateStructures(dt);
    this.hook('tick', dt);
    for (const p of [...this.players.values()]) {
      if (p.role !== 'soldier') continue;
      if (!p.alive) {
        // Bots deploy as soon as they may; people when they say so (time to pick a loadout and spawn point).
        if (this.time >= p.respawnAt && (p.bot || p.deployReady)) this.spawn(p);
        continue;
      }
      p.credits = Math.min(MATCH.maxCredits, p.credits + MATCH.creditsPerSecond * dt);
      const race = getRace(p.race);
      const stats = this.statsOf(p);
      if (race.regen && this.time - (p.lastHurt || 0) > race.regenDelay) p.hp = Math.min(p.maxHp, p.hp + race.regen * stats.regen * dt);
      updateArsenal(p.arsenal, this.time);
      if (p.bot) {
        p.bot.update(dt);
        const sprintOk = this.reduce('canSprint', true, p); // every tick (the stamina system steps its meter here)
        const speed = moveBody(p, p.bot.wish.x, p.bot.wish.z, p.bot.sprint && sprintOk, p.bot.jump, dt, race, this.terrain, this.colliders, raceBody(race), this.map.radius, stats);
        p.anim = !p.onGround ? ANIM.AIR : speed > RUN_ANIM_SPEED ? ANIM.RUN : speed > 0.5 ? ANIM.WALK : ANIM.IDLE;
      }
      // Anyone who falls into a hole in the world (shouldn't happen) is put back on the ground.
      const g = this.terrain.heightAt(p.pos.x, p.pos.z);
      if (p.pos.y < g - 3) p.pos.y = g;
      // Safety net: anyone left inside a solid (a wall that went up on them...) is moved out.
      if ((this.tickCount + p.id) % STUCK.checkEvery === 0) this.unstick(p);
    }
    this.hook('afterMove', dt);   // everyone has moved this tick, combat has not run: position history (lag compensation of shots)
    this.combat.tick(dt);
    this.updateProjectiles(dt);
    this.updateStrikes();
    this.snapshot();
  }

  snapshot() {
    const ps = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      ps.push([p.id, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw), r2(p.pitch), p.anim,
        Math.ceil(p.hp), WEAPON_IDS.indexOf(p.arsenal.cur)]);
    }
    const st = [];
    for (const id of this.dirty) {
      const s = this.structures.get(id);
      if (s) st.push([s.id, Math.ceil(s.hp), Math.round(s.progress * 1000) / 1000]);
    }
    this.dirty.clear();
    const aims = [];
    for (const s of this.structures.values()) if (s.target && s.aim !== undefined) aims.push([s.id, r2(s.aim)]);
    const flux = this.teams.map((t) => Math.floor(t.flux));
    for (const c of this.clients) {
      const p = c.player;
      if (!p) continue;
      const snap = {
        t: 'snap', time: r2(this.time), ps, st, aims, flux: c.observer ? flux : flux[p.team], // a spectator: both teams, and no `me`
        me: c.observer ? null : [Math.ceil(p.hp), Math.floor(p.credits), p.alive ? -1 : Math.max(0, r2(p.respawnAt - this.time)), p.deployReady ? 1 : 0,
          this.combat.engagedOf(p), this.combat.inCombat(p) ? 1 : 0],
      };
      const sys = this.systemData('snapshot', p);
      if (sys) snap.sys = sys;
      const out = this.outgoing(snap, p);
      if (out) c.send(out);
    }
  }

  finish(winner) {
    if (this.over) return;
    const stats = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, team: p.team, bot: !!p.bot, role: p.role, kills: p.kills, deaths: p.deaths,
      assists: p.assists, damage: Math.round(p.damage),
    }));
    this.hook('onEnding', winner); // before `end`: what a system sends here is there when the end screen opens, and is recorded in replays
    this.over = { winner, time: this.time, stats };
    this.broadcast({ t: 'end', winner, time: r2(this.time), stats });
    this.log(`Match over: ${TEAMS[winner].name} wins after ${Math.round(this.time)} s`);
    this.hook('onFinish', this.over);
    this.onEnd?.(this.over);
  }
}

// ================================================================ helpers

/** Height of a turret target: a soldier's race height, or an entity's own height. */
const targetHeight = (q) => q.height ?? getRace(q.race).height;

function rosterEntry(p) {
  return { id: p.id, name: p.name, race: p.race, team: p.team, bot: !!p.bot, role: p.role, color: p.color, alive: p.alive, prof: p.prof,
    pos: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], yaw: p.yaw, items: p.arsenal?.items || [], ...(p.look ? { look: p.look } : {}), ...(p.cosmetics ? { cosmetics: p.cosmetics } : {}) };
}
function structureEntry(s) {
  return { id: s.id, team: s.team, type: s.type, x: s.x, y: s.y, z: s.z, rot: s.rot, hp: Math.ceil(s.hp), maxHp: Math.ceil(s.maxHp), progress: s.progress, well: s.well };
}
function projEntry(pr) {
  return { id: pr.id, kind: pr.kind, pos: pr.pos.map(r2), vel: pr.vel.map(r2), team: pr.team, age: 0 };
}

const r2 = (v) => Math.round(v * 100) / 100;
function cleanText(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}
