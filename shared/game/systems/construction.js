// Construction sites (N.6c, DESIGN §17.7 proposal item 4): placing a structure creates a site that advances only while builders work on it.
//
//  * Mode: `settings.construction` 'sites' (default) or 'auto' (the old behaviour: structures build themselves from their `time`). Sites
//    need hired workers (systems/workers.js); without them the mode is 'auto'. The stronghold and the map's outposts are never sites.
//  * A site is an ordinary structure with progress < 1 and `s.site = true` (match.updateStructures skips it). The flux was spent when
//    it was placed (`s.paid`); cancelling it (the commander's demolish) pays back CONSTRUCTION.refund of that.
//  * Builders: a hired worker in the build state within reach of the site (rate WORKERS[kind].buildRate), a soldier casting the Build
//    action (`item.build`, listed within reach of an own site) at CONSTRUCTION.rate.soldier. The site's speed is builderRate(rates) /
//    s.buildTime progress per second (diminishing returns past 3 builders, construction.js). N6d: a Nano Mender beam on a site makes
//    its holder a builder at CONSTRUCTION.rate.mender for CONSTRUCTION.mender.window s (assist), under the same rules.
//  * Repair: workers in the repair state restore hp of a damaged finished structure (CONSTRUCTION.repair); N6d: it costs the team
//    CONSTRUCTION.repair.fluxPerHp flux per hp (no flux, no repair).
//  * Territory (N6d): an open site claims no ground (rules.js inTerritory skips `s.site`) until it is finished.
//  * Stalled: no builder for CONSTRUCTION.stallAfter s. The client shows a progress bar and "Needs a builder".
//  * The opening base is pre-built: CONSTRUCTION.opening types are placed complete (and paid for) at the start; the AI commander's build
//    order skips those steps.
//
// Messages (match -> client, own team only): site { k: 'st', id, n, stall }  a site's builder count and stalled flag changed (stall 1 =
// needs a builder); site { k: 'done', id }  it was finished. Client -> match: none new (`demolish` cancels, `wcmd` k build/repair orders
// workers, `action` item.build is the soldier's Build). welcome.sys.construction = { on, mode, sites: [[id, n, stall]] } for the team.
// API (match.construction): { on, mode, sites(), openSites(team), site(id), cancel(team, id) -> { refund } | { error }, siteFor(p), builders(id),
//   stalled(id), stats }.

import { STRUCTURES, structureName } from '../data.js';
import { WS } from '../workers-data.js';
import {
  CONSTRUCTION as C, CONSTRUCTION_DEFAULT, CONSTRUCTION_TEXT as T, BUILD_ID, ACTION_LIST,
} from '../construction-data.js';
import { builderRate, inReach } from '../construction.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function construction(match) {
  const mode = match.settings?.construction ?? CONSTRUCTION_DEFAULT;
  const on = mode === 'sites' && !!match.workers?.on;
  const sites = new Map();      // structure id -> { s, n, since (last time it had a builder), sent: { n, stall }, sentAt, work: { worker, soldier } }
  const stats = {
    on, mode: on ? 'sites' : 'auto', placed: 0, finished: 0, finishedByWorkers: 0, finishedBySoldiers: 0, finishedOther: 0, cancelled: 0, refunded: 0,
    stallSeconds: 0, workerSeconds: 0, soldierSeconds: 0, menderSeconds: 0, repaired: 0, repairFlux: 0, openMax: 0, opening: 0,
    byTeam: [0, 1].map(() => ({ placed: 0, finished: 0, cancelled: 0 })),
  };

  const open = (s) => !!s && s.site === true && s.progress < 1 && s.hp > 0 && match.structures.get(s.id) === s;
  const openSites = (team) => [...sites.values()].filter((r) => open(r.s) && (team === undefined || r.s.team === team)).map((r) => r.s);

  /** The nearest open site of soldier p's team within the Build action's reach, or null. */
  function siteFor(p) {
    if (!on || !p?.pos || p.role !== 'soldier') return null;
    let best = null, bd = Infinity;
    for (const r of sites.values()) {
      const s = r.s;
      if (s.team !== p.team || !open(s) || !inReach(s, p.pos.x, p.pos.z, C.action.range - C.range)) continue;
      const d = flat(s, p.pos);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  const sendSite = (team, msg) => match.toTeam(team, { t: 'site', ...msg });

  /** A new site: flag it, remember what was paid, tell the team. Called by match.build through the onPlaced hook. */
  function register(s, cost) {
    s.site = true;
    s.paid = cost ?? STRUCTURES[s.type].cost;
    s.hp = Math.max(s.hp, s.maxHp * C.startHp);
    const rec = { s, n: 0, since: match.time, sent: { n: 0, stall: 0 }, sentAt: match.time, work: { worker: 0, soldier: 0 }, assist: new Map() };
    sites.set(s.id, rec);
    stats.placed++; stats.byTeam[s.team].placed++;
    sendSite(s.team, { k: 'st', id: s.id, n: 0, stall: 0 });
    const cid = match.teams[s.team].commander; // a person in the chair with nobody to build gets a hint
    if (cid !== null && cid !== undefined && !match.workers.count(s.team)) match.players.get(cid)?.client?.send({ t: 'note', m: T.noWorkers });
  }

  /** Cancels an open site of `team` (the commander's demolish, or the AI): { refund } or { error }. */
  function cancel(team, id) {
    const s = match.structures.get(Number(id));
    if (!s || s.team !== team || !open(s)) return { error: T.noSite };
    const refund = Math.round((s.paid ?? STRUCTURES[s.type].cost) * C.refund);
    match.teams[team].flux += refund;
    stats.cancelled++; stats.refunded += refund; stats.byTeam[team].cancelled++;
    sites.delete(s.id);
    match.destroyStructure(s, null);
    match.toTeam(team, { t: 'note', m: T.cancelled(structureName(s.type, team), refund) });
    return { refund };
  }

  // ---------------------------------------------------------------- the opening base

  function prebuild() {
    if (!on || !C.opening.length || match.settings?.opening === false) return;
    for (const t of match.teams) {
      const ai = t.ai;
      if (!ai || !t.stronghold) continue;
      let done = 0;
      for (const type of C.opening) {
        const cost = match.structureCost(t.id, type);
        if (t.flux < cost) break;
        const spot = ai.place(type);
        if (!spot) break;
        t.flux -= cost;
        t.built++;
        match.addStructure(t.id, type, spot.x, spot.z, spot.rot, 1, STRUCTURES[type].onWell ? match.map.wells.find((w) => Math.hypot(w.x - spot.x, w.z - spot.z) < 1)?.id ?? null : null);
        done++;
      }
      if (done) { ai.step = Math.max(ai.step, done); match.refreshTech(t.id); stats.opening += done; }
    }
  }

  // ---------------------------------------------------------------- the Build action

  if (on && match.actions?.register) {
    match.actions.register(ACTION_LIST[0], () => undefined); // the work happens in tick() while the cast runs
    match.actions.provide((p) => (siteFor(p) ? [BUILD_ID] : null));
  }

  match.construction = {
    on, mode: stats.mode, stats,
    sites: () => openSites(),
    openSites,
    site: (id) => { const s = match.structures.get(Number(id)); return open(s) ? s : null; },
    cancel, siteFor,
    /** N6d: soldier p's mender hit structure s. On an own open site p counts as a builder for a moment; true when it was a site. */
    assist(s, p) {
      if (!on || !p || s.team !== p.team) return false;
      const rec = sites.get(s.id);
      if (!rec || !open(s)) return false;
      rec.assist.set(p.id, match.time + C.mender.window);
      return true;
    },
    builders: (id) => sites.get(Number(id))?.n ?? 0,
    /** Seconds the site has had no builder (0 while it has one). */
    idleFor: (id) => { const r = sites.get(Number(id)); return r && r.n === 0 ? Math.max(0, match.time - r.since) : 0; },
    stalled: (id) => { const r = sites.get(Number(id)); return !!r && r.n === 0 && match.time - r.since >= C.stallAfter; },
    builderRate,
  };

  prebuild();

  // ---------------------------------------------------------------- work

  /** Builders of this tick: Map(structure id -> [{ rate, who }]) for sites, and the repairers of damaged structures. */
  function collect() {
    const build = new Map(), repair = new Map();
    const push = (map, id, rate, who) => { let l = map.get(id); if (!l) map.set(id, l = []); l.push({ rate, who }); };
    for (const w of match.workers?.list?.() ?? []) {
      if (!w.alive || !w.siteId || (w.state !== WS.BUILD && w.state !== WS.REPAIR)) continue;
      const s = match.structures.get(w.siteId);
      if (!s || s.team !== w.team || !inReach(s, w.pos.x, w.pos.z, 1.5)) continue;
      if (w.state === WS.BUILD) { if (open(s)) push(build, s.id, w.def.buildRate, 'worker'); }
      else if (s.progress >= 1 && s.hp < s.maxHp) push(repair, s.id, w.def.repairRate, 'worker');
    }
    for (const p of match.players.values()) {
      if (!p.alive || p.role !== 'soldier' || match.actions?.casting(p)?.id !== BUILD_ID) continue;
      const s = siteFor(p);
      if (s) push(build, s.id, C.rate.soldier, 'soldier');
    }
    for (const rec of sites.values()) { // N6d: mender beams on sites (assist), not on top of the same soldier's Build cast
      for (const [pid, until] of rec.assist) {
        const q = match.players.get(pid);
        if (until < match.time || !q?.alive) { rec.assist.delete(pid); continue; }
        if (match.actions?.casting(q)?.id === BUILD_ID) continue;
        push(build, rec.s.id, C.rate.mender, 'mender');
      }
    }
    return { build, repair };
  }

  return {
    id: 'construction',

    onPlaced(s, cost) { if (on) register(s, cost); },

    onStructureDestroyed(s) { sites.delete(s.id); },

    demolishRefund(refund, s) {
      if (!on || !s.site || s.progress >= 1) return refund;
      const back = (s.paid ?? STRUCTURES[s.type].cost) * C.refund; // cancelling a site pays back half the price (not the hp-scaled demolish rule)
      stats.cancelled++; stats.refunded += Math.round(back); stats.byTeam[s.team].cancelled++; // the commander's demolish message (the AI uses cancel())
      return back;
    },

    tick(dt) {
      if (!on || match.over) return;
      const now = match.time;
      const { build, repair } = collect();
      for (const [id, rec] of [...sites]) {
        const s = rec.s;
        if (s.progress >= 1) { // finished (by a Nano Mender, or just now)
          finish(rec, id);
          continue;
        }
        if (!open(s)) { sites.delete(id); continue; }
        const list = build.get(id) ?? [];
        rec.n = list.length;
        if (rec.n) {
          rec.since = now;
          const rate = builderRate(list.map((b) => b.rate));
          const add = Math.min(1 - s.progress, dt * rate / s.buildTime);
          if (add > 0) {
            s.progress += add;
            s.hp = Math.min(s.maxHp, s.hp + s.maxHp * (1 - C.startHp) * add);
            match.dirty.add(s.id);
            const raw = list.reduce((a, b) => a + b.rate, 0) || 1;
            for (const b of list) rec.work[b.who === 'worker' ? 'worker' : 'soldier'] += add * b.rate / raw;
            for (const b of list) stats[`${b.who}Seconds`] += dt;
            if (s.progress >= 1 - 1e-9) { s.progress = 1; match.completeStructure(s); finish(rec, id); continue; }
          }
        } else if (now - rec.since >= C.stallAfter) stats.stallSeconds += dt;
        const stall = rec.n === 0 && now - rec.since >= C.stallAfter ? 1 : 0;
        if ((rec.n !== rec.sent.n || stall !== rec.sent.stall) && now - rec.sentAt >= C.sync.every) {
          rec.sent = { n: rec.n, stall }; rec.sentAt = now;
          sendSite(s.team, { k: 'st', id, n: rec.n, stall });
        }
      }
      stats.openMax = Math.max(stats.openMax, sites.size);
      for (const [id, list] of repair) {
        const s = match.structures.get(id);
        if (!s || s.hp >= s.maxHp) continue;
        let hp = Math.min(s.maxHp - s.hp, s.maxHp * C.repair.frac * builderRate(list.map((b) => b.rate)) * dt);
        const t = match.teams[s.team]; // N6d: repairs cost flux (a broke team's workers stand idle at the structure)
        if (C.repair.fluxPerHp > 0) hp = Math.max(0, Math.min(hp, t.flux / C.repair.fluxPerHp));
        if (hp <= 0) continue;
        t.flux -= hp * C.repair.fluxPerHp;
        stats.repairFlux += hp * C.repair.fluxPerHp;
        s.hp += hp;
        stats.repaired += hp;
        match.dirty.add(s.id);
      }
    },

    welcome(p) {
      if (!on) return { on: false, mode: 'auto' };
      const rows = [];
      for (const r of sites.values()) {
        if (r.s.team === p.team && open(r.s)) rows.push([r.s.id, r.n, r.n === 0 && match.time - r.since >= C.stallAfter ? 1 : 0]);
      }
      return { on, mode: 'sites', sites: rows };
    },
  };

  function finish(rec, id) {
    const s = rec.s, w = rec.work.worker, o = rec.work.soldier;
    sites.delete(id);
    stats.finished++; stats.byTeam[s.team].finished++;
    if (w > 0 && w >= o) stats.finishedByWorkers++;
    else if (o > 0) stats.finishedBySoldiers++;
    else stats.finishedOther++;
    sendSite(s.team, { k: 'done', id });
    match.hook('onSiteFinished', s, rec.work);
  }
}
