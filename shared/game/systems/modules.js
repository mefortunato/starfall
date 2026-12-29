// Commander modules (docs/DESIGN.md §3.4): the four modules the team's commander has
// equipped (Doctrine, Logistics, Ordnance, Uplink) change the team's economy and powers
// while that player holds the commander seat. Whoever takes the chair brings their own
// modules; an AI commander has none (yet).
//
// Module items come from the inventory system (match.inventory.modulesOf(p)); their combined
// effects from moduleEffects() in ../items.js; the values from ../items-data.js and this
// system's rules from ../modules-data.js. Modules are passive: effects are recomputed on
// demand (at most once per tick per team) and the team is told when they change.
//
// Implemented here: turret range, cost and damage; build time; structure hp; relay build
// time and hp; wall cost and build time; extractor income and cost; demolish refund; power
// cooldowns; Split Lance (strike splits); Lingering Surge (heal zone, less instant healing).
// Deep Scan module (nestReveal) is here too: the team discovers every nest (vision.discover, so its bots and AI commander
// hunt them) and is sent every nest and crate for its minimap.
// Read only, for other systems through match.teamModules(t): vaultSlots, uplinkCost,
// extraPerkCard, fieldIntel (systems/fields.js), teamAlienXp.
//
// Wire: welcome.sys.modules = { fx, costs, zones } for the joining player's team, and
// { t: 'modules', team, fx, costs } to a team when its effects change, { t: 'modules', zone }
// to everyone when a heal zone appears. fx holds only non-neutral keys; costs only changed ones.
// Deep Scan: { t: 'deepscan', team, n: [[x, z, alive]], c: [[x, z, supply]] } to the team when it changes (empty lists when
// the module goes), and welcome.sys.modules.scan.

import { STRUCTURES, BUILD_MENU, POWERS } from '../data.js';
import { MODULE_KEYS, moduleEffects, baseModuleEffects } from '../items.js';
import { MODULE_RULES } from '../modules-data.js';

const NEUTRAL = Object.freeze(baseModuleEffects());
const isTurret = (type) => !!STRUCTURES[type]?.turret;
const isWall = (type) => !!STRUCTURES[type]?.wall;
const isRelay = (type) => type === 'beacon';
const isExtractor = (type) => type === 'extractor';

/** The player whose modules apply to team t: its commander, else the AI commander's seat (or null). */
export function commanderOf(match, t) {
  const id = match.teams[t]?.commander;
  return id == null ? (match.teams[t]?.ai?.seat ?? null) : match.players.get(id) || null;
}

/** Module effects of team t right now (neutral when it has none). */
export function computeTeamModules(match, t) {
  const p = commanderOf(match, t);
  const items = p ? match.inventory?.modulesOf?.(p) : null;
  return items && items.length ? moduleEffects(items) : { ...NEUTRAL };
}

/** Only the keys that differ from neutral (for the wire). */
function changed(fx) {
  const out = {};
  for (const k of Object.keys(MODULE_KEYS)) if (fx[k] !== NEUTRAL[k]) out[k] = Math.round(fx[k] * 1000) / 1000;
  return out;
}

export default function modules(match) {
  const cache = match.teams.map(() => ({ time: -1, fx: NEUTRAL }));
  const zones = []; // Lingering Surge zones: { team, x, z, r, until }
  const sent = match.teams.map(() => JSON.stringify({ fx: {}, costs: {} })); // neutral: nothing to send
  let nextCheck = 0;
  const scans = match.teams.map(() => null); // Deep Scan: the last list sent to each team (JSON), null while it has none
  const stats = { scans: [0, 0], nests: [0, 0], crates: [0, 0] };
  match.moduleStats = stats;

  const fxOf = (t) => {
    const c = cache[t];
    if (!c) return NEUTRAL;
    const cmd = match.teams[t].commander;
    if (c.time !== match.time || c.cmd !== cmd) { c.time = match.time; c.cmd = cmd; c.fx = computeTeamModules(match, t); }
    return c.fx;
  };
  // Expose for other systems (vault, perks, fields...).
  match.teamModules = (t) => ({ ...fxOf(t) });

  const costs = (t) => {
    const out = {};
    for (const type of BUILD_MENU) {
      const c = match.structureCost(t, type);
      if (c !== STRUCTURES[type].cost) out[type] = c;
    }
    return out;
  };
  const teamInfo = (t) => ({ fx: changed(fxOf(t)), costs: costs(t) });
  const r2 = (v) => Math.round(v * 100) / 100;
  const scanOf = () => ({
    n: (match.map.nests ?? []).map((n) => [r2(n.x), r2(n.z), match.aliens?.nestById?.(n.id)?.alive === false ? 0 : 1]),
    c: [...(match.inventory?.crates?.values() ?? [])].map((c) => [r2(c.x), r2(c.z), c.kind === 'supply' ? 1 : 0]),
  });
  function scan(t) {
    const on = fxOf(t).nestReveal > 0;
    if (!on && scans[t] === null) return;
    const data = on ? scanOf() : { n: [], c: [] };
    const key = JSON.stringify(data);
    if (on) {
      match.vision?.discover?.(t, 'nest', (match.map.nests ?? []).map((n) => n.id));
      if (key === scans[t]) return;
      stats.scans[t]++;
      stats.nests[t] = data.n.length;
      stats.crates[t] = Math.max(stats.crates[t], data.c.length);
    }
    scans[t] = on ? key : null;
    match.toTeam(t, { t: 'deepscan', team: t, ...data });
  }
  const zoneEntry = (z) => ({ team: z.team, x: r2(z.x), z: r2(z.z), r: z.r, until: r2(z.until) });

  return {
    id: 'modules',

    tick(dt) {
      // Lingering Surge zones regenerate friendly soldiers.
      for (let i = zones.length - 1; i >= 0; i--) {
        const z = zones[i];
        if (match.time >= z.until) { zones.splice(i, 1); continue; }
        for (const q of match.players.values()) {
          if (!q.alive || q.team !== z.team || q.hp >= q.maxHp) continue;
          if (Math.hypot(q.pos.x - z.x, q.pos.z - z.z) < z.r) q.hp = Math.min(q.maxHp, q.hp + MODULE_RULES.healZone.regen * dt);
        }
      }
      // Tell each team when its effects change (seat change, re-equip...).
      if (match.time < nextCheck) return;
      nextCheck = match.time + MODULE_RULES.refresh;
      for (const t of match.teams) {
        scan(t.id);
        const info = teamInfo(t.id), key = JSON.stringify(info);
        if (key === sent[t.id]) continue;
        sent[t.id] = key;
        match.toTeam(t.id, { t: 'modules', team: t.id, ...info });
      }
    },

    structureCost(cost, team, type) {
      const fx = fxOf(team);
      let c = cost;
      if (isTurret(type)) c *= fx.turretCost;
      if (isWall(type)) c *= fx.wallCost;
      if (isExtractor(type)) c += fx.extractorCost;
      return c === cost ? cost : Math.max(0, Math.round(c));
    },

    buildTime(seconds, team, type) {
      const fx = fxOf(team);
      let s = seconds * fx.buildTime;
      if (isRelay(type)) s *= fx.relayBuildTime;
      if (isWall(type)) s *= fx.wallBuildTime;
      return s;
    },

    structureMaxHp(hp, team, type) {
      const fx = fxOf(team);
      let h = hp * fx.structHp;
      if (isRelay(type)) h *= fx.relayHp;
      return h;
    },

    demolishRefund(refund, s) {
      const fx = fxOf(s.team), base = STRUCTURES[s.type].cost;
      if (!base) return refund;
      const now = match.structureCost(s.team, s.type);
      if (fx.demolishRefund === 1 && now === base) return refund;
      // Refunds follow what the structure costs the team now, and never pay out more than it.
      return Math.min(refund * (now / base) * fx.demolishRefund, now * MODULE_RULES.maxRefund);
    },

    teamIncome(amount, team, s) {
      return isExtractor(s.type) ? amount * fxOf(team).extractorIncome : amount;
    },

    turretRange(range, s) {
      return range * fxOf(s.team).turretRange;
    },

    modifyPlayerDamage(dmg, victim, attacker, weapon, structure) {
      return structure && isTurret(structure.type) ? dmg * fxOf(structure.team).turretDmg : dmg;
    },

    powerCast(cast, team) {
      const fx = fxOf(team);
      cast.cooldown *= fx.powerCooldown;
      if (cast.kind === 'strike' && fx.strikeSplit > 1 && cast.strikes?.length) {
        // Split Lance: n smaller strikes on a ring around the aim point, one after another.
        const first = cast.strikes[0], n = Math.round(fx.strikeSplit), sp = MODULE_RULES.split;
        cast.strikes = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          cast.strikes.push({
            x: cast.x + Math.sin(a) * sp.ring, z: cast.z + Math.cos(a) * sp.ring,
            delay: first.delay + i * sp.stagger, scale: first.scale * sp.scale, radius: first.radius * sp.radius,
          });
        }
      }
      if (cast.kind === 'surge' && cast.heal !== undefined) cast.heal *= fx.healInstant;
      return cast;
    },

    onPower(team, kind, x, z) {
      const secs = fxOf(team).healZone;
      if (kind !== 'surge' || !(secs > 0)) return;
      const zone = { team, x, z, r: POWERS.surge.radius * MODULE_RULES.healZone.radius, until: match.time + secs };
      zones.push(zone);
      match.broadcast({ t: 'modules', zone: zoneEntry(zone) });
    },

    welcome(p) {
      return { ...teamInfo(p.team), zones: zones.map(zoneEntry), ...(fxOf(p.team).nestReveal > 0 ? { scan: scanOf() } : {}) };
    },
  };
}
