// AI commander: runs a team that has no human in the command chair.
//
// It follows a build order (economy, defences, tech), places each structure with simple
// base-building sense (labs behind the stronghold, turrets and walls facing the enemy,
// turrets guarding extractors, pylons covering clusters, relays pushed forward) and sends
// its soldiers on attacks: outposts first, then the stronghold, falling back to defend
// when its own base is hit.
//
// Aliens (P2.8): it calls its soldiers home when a raid marches at the base (a defend order where the raiders
// are), and while its team's alien level lags it sends a hunting party of the soldiers nearest a nest to clear it
// (home nests first, then the flank, the Tyrant's lair only with a big enough team after it wakes). The party is
// `ai.party` ({ nest, kind, x, z, members: Set(player ids), since }); its members hunt instead of following the
// attack orders (bots.js reads it). Team perk cards need nothing here: the perks system picks the best-scoring
// card (match.perks.score) at once for a team without a human commander. With no nest party out it may send a Brood
// camp party (N.5b, bot-camps.js commanderCamps: data in bots-camps-data.js); its members are busy like hunters.
//
// Its seat brings commander modules like a person would: generated up to the match's gear
// budget (bot-gear.js) and held by `seat`, a pseudo-player that only the inventory system
// knows about (match.inventory.modulesOf(ai.seat)). Costs and hp come from the match
// (structureCost, powerCost, s.maxHp), so modules change what it can afford.
//
// Under the fog (B.3, DESIGN §17.13) it plans only from what its team sees and remembers (ai-vision.js intelOf: enemy
// structures as last seen, soldiers seen lately, never the full state): wave targets and strikes go at remembered
// positions (strikes only on fresh information), raiders count only when seen, and a wave target not seen for a while
// gets a scout sent ahead (`ai.scoutTrip` = { id, x, z, sid, since }: that bot walks to a point short of the target,
// systems/ai-vision.js goal()). Its flank scouts (`ai.flankScouts`) carry Scout Beacons to the flanks (systems/ai-vision.js).
//
// The Vault (P4.3): one per team beside the stronghold once the core economy stands, saved up for and rebuilt after a loss
// (commander-vault.js; numbers in vault-data.js AI_VAULT).

import { gatherWeight } from './bot-gather.js';
import { LANES, BRAID } from './lanes-data.js';
import { onLanes, backRoadPoint } from './lanes.js';
import { STRUCTURES, POWERS, TEAMS, STRONGHOLD_TIERS } from './data.js';
import { canPlace } from './rules.js';
import { commanderGearRng, generateModules } from './bot-gear.js';
import { BOT_HUNT as BH, COMMANDER_BANK, ASSAULT, HOME_ALARM, WAVE } from './bots-data.js';
import { BOT_SCENT } from './scent-data.js';
import { nestSites, raidOn, teamLags } from './bots.js';
import { commanderReserve } from './bot-locker.js';
import { BOT_LOCKER } from './locker-data.js';
import { FOCUS } from './focus-data.js';
import { commanderCamps, campBusy, endParty as endCampParty, partyOf as campParty } from './bot-camps.js';
import { intelOf, knows } from './ai-vision.js';
import { AI_VISION } from './ai-vision-data.js';
import { BOT_WORKERS as BW, WS } from './workers-data.js';
import { BOT_SITES as BS } from './construction-data.js';
import { BOT_ORE as BO } from './economy-data.js';
import { OUTPOSTS as OUT, FIELD_PLAN } from './fields-data.js';
import { fieldThink, fieldOrders, fieldBusy, fieldWaveDue, padBuildBlocked, padBuilt } from './commander-fields.js';
import { commanderVault, vaultSaving } from './commander-vault.js';
import { AI_VAULT } from './vault-data.js';
import { warThink, warSaving, musterRally, musterGo } from './commander-war.js';
import { WAR } from './commander-war-data.js';
import { COMMANDER_CAPS, COMMANDER_OPENING, COMMANDER_CYCLE } from './commander-data.js';

const CAPS = COMMANDER_CAPS, OPENING = COMMANDER_OPENING;

export class CommanderAI {
  constructor(match, team) {
    this.m = match;
    this.team = team;
    this.step = 0;
    this.think = 1 + team * 0.5;
    this.orderThink = 4;
    this.lockerThink = 6;  // Team Locker reservations (bot-locker.js commanderReserve)
    this.workerThink = 5;  // N.6b: hiring workers (workers-data.js BOT_WORKERS)
    this.outpostAt = {};   // field n → when the AI last built on it
    this.outpostThink = 8; // P3.3: building on the pads of held fields (fields-data.js OUTPOSTS.ai)
    this.siteThink = 6;    // N.6c: assigning builders (construction-data.js BOT_SITES)
    this.oreThink = 7;     // N.6d: the ore plan (economy-data.js BOT_ORE): depots, gatherers off contested seams
    this.depotAt = -1e9;   // N.6d: when it last placed a depot
    this.sites = new Map(); // N.6c: open sites it has seen (id -> { type, x, z }), to notice one lost before it was finished
    this.avoid = [];       // N.6c: spots where a site was lost ({ x, z, until }): it does not build there for a while
    this.fieldPlanAt = 3;  // P3.6: planning around Control Field windows (commander-fields.js); fieldOp / fieldGuard / padLog live there
    this.fieldOp = null;
    this.fieldGuard = null;
    this.vaultThink = 4;   // P4.3: the team's Vault (commander-vault.js; vaultId / vaultDone / vaultLostAt live there)
    this.warThinkIn = 3;   // §17.21: production, the Warband, assaults (commander-war.js; its state fields live there)
    this.wallSlot = 0;
    this.target = null;
    this.wave = null; // { phase: 'gather' | 'push', rally, since }
    // The AI seat's own gear holder: never in match.players, never spawns.
    this.seat = { id: `ai${team}`, name: 'AI commander', team, role: 'commander', bot: true, ai: true, alive: false, arsenal: null };
    this.geared = false;
    this.party = null;     // the hunting party out now
    this.partyAt = -99;    // when the last one ended
    this.raid = null;      // the raid marching on or in the base ({ x, z, aliens, near, ids })
    this.defence = null;   // the soldiers sent at it ({ x, z, members: Set(player ids) })
    this.markAt = -1e9;    // when it last marked an enemy (focus.js, FOCUS.ai)
    this.scoutTrip = null; // B.3: the bot sent to look at the wave target ({ id, x, z, sid, since })
    this.scoutAt = -1e9;   // when the last scouting trip ended
    this.stats = { parties: {}, raids: 0, marks: 0, assaults: 0 }; // for tools/sim.mjs
    this.assault = null;  // { members: Set(ids), size, since } while the team goes for the enemy stronghold (assaultThink)
    this.assaultAt = ASSAULT.from - ASSAULT.every;
  }

  /** Hands the seat its generated modules once (the inventory system exists after the AI is built). */
  equipModules() {
    const m = this.m, inv = m.inventory;
    if (this.geared || typeof inv?.give !== 'function' || typeof inv.newItem !== 'function') return;
    this.geared = true;
    const rng = commanderGearRng(m.seed, this.team);
    for (const it of generateModules(rng, { budget: m.settings?.gearBudget, faction: TEAMS[this.team].faction })) {
      inv.give(this.seat, inv.newItem(it, { found: false }), { equip: true });
    }
  }

  /** The seat's equipped modules (empty without the inventory system or a budget). */
  modules() { return this.m.inventory?.modulesOf(this.seat) ?? []; }

  get base() { return this.m.teams[this.team].stronghold; }
  get facing() { return this.m.map.bases[this.team].facing; }
  own(type) { return [...this.m.structures.values()].filter((s) => s.team === this.team && (!type || s.type === type)); }

  update(dt) {
    this.equipModules();
    this.think -= dt;
    this.orderThink -= dt;
    this.lockerThink -= dt;
    this.workerThink -= dt;
    this.siteThink -= dt;
    this.oreThink -= dt;
    if (this.oreThink <= 0) {
      this.oreThink = BO.think;
      this.orePlan();
    }
    if (this.siteThink <= 0) {
      this.siteThink = BS.think;
      this.assignBuilders();
    }
    if (this.workerThink <= 0) {
      this.workerThink = BW.think;
      this.hireWorkers();
    }
    this.outpostThink -= dt;
    if (this.outpostThink <= 0) {
      this.outpostThink = OUT.ai.think;
      this.buildOutpost();
    }
    this.vaultThink -= dt;
    if (this.vaultThink <= 0) {
      this.vaultThink = AI_VAULT.think;
      commanderVault(this);
    }
    this.warThinkIn -= dt;
    if (this.warThinkIn <= 0) {
      this.warThinkIn = WAR.think;
      warThink(this);
    }
    this.fieldPlanAt -= dt;
    if (this.fieldPlanAt <= 0) {
      this.fieldPlanAt = FIELD_PLAN.think;
      fieldThink(this);
    }
    if (this.lockerThink <= 0) {
      this.lockerThink = BOT_LOCKER.commanderThink;
      commanderReserve(this.m, this.team);
    }
    if (this.think <= 0) {
      this.think = 1.2;
      this.buildSomething();
    }
    if (this.orderThink <= 0) {
      this.orderThink = 6;
      this.giveOrders();
    }
  }

  // ---------------------------------------------------------------- workers (N.6b)

  /**
   * Keeps BOT_WORKERS.targetSites haulers alive (and re-hires lost ones after a pause) once the opening is under way, the team has a
   * seam of its own with stock and the flux for a hire. They gather by themselves (auto); the flee reflex keeps them out of fights.
   * N6c puts them on construction sites.
   */
  hireWorkers() {
    if (this.wantsWorker() && this.m.teams[this.team].flux >= this.m.workers.cost(this.team) + BW.reserve) {
      if (this.m.workers.hire(this.team).worker) this.stats.hires = (this.stats.hires ?? 0) + 1;
    }
  }

  /** Is a hire due: the opening under way, fewer than the target alive (a loss waits), an own seam with stock to work? */
  wantsWorker() {
    const w = this.m.workers;
    if (!w?.on || !this.base || (this.step < BW.afterStep && w.count(this.team) > 0)) return false;
    if (w.count(this.team) >= this.workerTarget() || this.m.time - w.lastLoss(this.team) < BW.rehireDelay) return false;
    return true; // builders are needed even without a seam
  }

  /** N.6d: how many workers it wants: the base target, one more while poor, one per finished depot (BOT_ORE), within the cap. */
  workerTarget() {
    const m = this.m, base = BW.targetSites;
    const poor = m.teams[this.team].flux < BO.poorFlux ? BO.extraPoor : 0;
    const depots = this.own('depot').filter((s) => s.progress >= 1).length;
    return Math.min(m.workers?.capOf(this.team) ?? base, BO.maxWorkers, base + poor + depots * BO.perDepot);
  }

  // ---------------------------------------------------------------- the ore plan (N.6d)

  /** Depots near its far seams, and gatherers moved off seams the enemy contests. */
  orePlan() {
    const m = this.m, gs = m.gathering;
    if (!gs || !this.base || m.over) return;
    this.moveGatherers();
    this.placeDepot();
    this.orderGatherer();
  }

  /** A poor team: one bot soldier at a time is told to gather (BOT_ORE.order), the likeliest gatherer among the free ones. */
  orderGatherer() {
    const m = this.m, team = this.team, O = BO.order;
    if (!m.comms || m.time < O.minTime || m.teams[team].flux >= O.belowFlux || m.time - (this.orderedAt ?? -1e9) < O.every) return;
    const bots = [...m.players.values()].filter((p) => p.team === team && p.role === 'soldier' && p.bot);
    if (bots.length < O.minBots || bots.some((p) => p.bot.gatherOrder && p.bot.gatherOrder.until > m.time)) return;
    const free = bots.filter(({ bot, id, alive }) => alive && !bot.gather && !bot.cmd && !bot.camp && !bot.hunt && !bot.guard && !bot.trip && !bot.build && !bot.errand && !bot.inFight() && !this.assault?.members.has(id))
      .sort((a, b) => gatherWeight(b.bot) - gatherWeight(a.bot) || a.id - b.id)[0];
    if (!free || !m.comms.issue(this.seat, { k: 'gather', to: free.id })?.ok) return;
    this.orderedAt = m.time;
    this.stats.gatherOrders = (this.stats.gatherOrders ?? 0) + 1;
  }

  /** A worker on a gather order whose seam has an enemy soldier near goes to the safest own seam (or back to auto). */
  moveGatherers() {
    const m = this.m, wk = m.workers, team = this.team;
    if (!wk?.on) return;
    const enemyNear = (x, z, r) => [...m.players.values()].some((q) => q.alive && q.team !== team && q.role === 'soldier' && q.pos && Math.hypot(q.pos.x - x, q.pos.z - z) < r);
    for (const w of wk.of(team)) {
      if (w.order?.k !== 'gather' || this.starCrew?.has(w.id)) continue;
      const seam = m.gathering.seams.find((q) => q.id === w.order.seam);
      if (!seam || !enemyNear(seam.x, seam.z, BO.contested.threat)) continue;
      const alt = m.gathering.seams.filter((q) => knows(m, team, 'seam', q.id) && q.side === team && q.kind !== 'camp' && q.id !== seam.id && q.stock >= 100 && !enemyNear(q.x, q.z, BO.contested.threat))
        .sort((a, b) => Math.hypot(a.x - this.base.x, a.z - this.base.z) - Math.hypot(b.x - this.base.x, b.z - this.base.z))[0];
      wk.order(team, [w.num], alt ? { k: 'gather', seam: alt.id } : { k: 'auto' });
      this.stats.oreMoves = (this.stats.oreMoves ?? 0) + 1;
    }
  }

  /** A seam fit for a depot: no live camp beside it, no awake Vey or enemy soldier near (true positions: the AI's own ground). */
  depotSafe(q) {
    const m = this.m, D = BO.depot, near = (o, r) => Math.hypot(o.x - q.x, o.z - q.z) < r;
    if ((m.camps?.sites ?? []).some((c) => c.state === 'alive' && near(c, D.campClear))) return false;
    if ((m.aliens?.list?.() ?? []).some((a) => a.alive && !a.dormant && a.pos && near(a.pos, D.hostileSafe))) return false;
    return ![...m.players.values()].some((p) => p.alive && p.team !== this.team && p.role === 'soldier' && p.pos && near(p.pos, D.hostileSafe));
  }

  /** One depot at a time beside the nearest own far seam that no drop-off covers (BOT_ORE.depot). */
  placeDepot() {
    const m = this.m, D = BO.depot, team = this.team, t = m.teams[team];
    if (this.step < D.afterStep || m.time - this.depotAt < D.every || !STRUCTURES.depot) return;
    if (this.own('depot').length >= (STRUCTURES.depot.max ?? 99)) return;
    const cs = m.construction;
    if (cs && cs.openSites(team).length >= this.openAllowed()) return;
    if (t.flux < m.structureCost(team, 'depot') + D.reserve) return;
    const drops = [this.base, ...this.own('depot')];
    const seams = m.gathering.seams
      .filter((q) => knows(m, team, 'seam', q.id) && q.side === team && D.kinds.includes(q.kind) && q.stock > 0 && Math.hypot(q.x - this.base.x, q.z - this.base.z) > D.minHomeDist
        && !drops.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < D.coverDist) && !this.avoided(q.x, q.z) && this.depotSafe(q))
      .sort((a, b) => Math.hypot(a.x - this.base.x, a.z - this.base.z) - Math.hypot(b.x - this.base.x, b.z - this.base.z));
    const ctx = { ...m.placementContext(team), flux: 1e9 };
    for (const q of seams) {
      // A fixed sweep of spots around the seam (no dice): the one nearest the stronghold that is valid, off the gathering spot.
      const toBase = Math.atan2(this.base.x - q.x, this.base.z - q.z);
      let spot = null;
      for (let i = 0; i < D.tries && !spot; i++) {
        const a = toBase + (i % 2 ? 1 : -1) * Math.floor((i + 1) / 2) * 0.5, r = 10 + (Math.floor(i / 8) % 3) * 5;
        const res = canPlace(ctx, team, 'depot', q.x + Math.sin(a) * r, q.z + Math.cos(a) * r, a);
        if (res.ok && !this.avoided(res.x, res.z)) spot = res;
      }
      if (!spot) continue;
      const r = m.build(team, 'depot', spot.x, spot.z, spot.rot ?? 0);
      if (typeof r !== 'string') { this.depotAt = m.time; this.stats.depots = (this.stats.depots ?? 0) + 1; }
      return;
    }
  }

  // ---------------------------------------------------------------- construction sites (N.6c)

  /** How many open sites it lets itself have: it waits on its builders (none alive: nothing new until a hire). */
  openAllowed() {
    const n = this.m.workers.count(this.team);
    return n ? Math.max(BS.openMin, Math.min(BS.openMax, Math.round(n * BS.perWorker))) : 0;
  }

  /** A site that vanished before it was finished (and was not cancelled by the AI) was destroyed: keep away from that spot for a while. */
  noteLostSites(open) {
    const now = this.m.time, ids = new Set(open.map((s) => s.id));
    for (const [id, rec] of this.sites) {
      if (ids.has(id)) continue;
      this.sites.delete(id);
      if (!this.m.structures.has(id) && !rec.cancelled) this.avoid.push({ x: rec.x, z: rec.z, until: now + BS.avoidFor });
    }
    for (const s of open) if (!this.sites.has(s.id)) this.sites.set(s.id, { x: s.x, z: s.z });
    this.avoid = this.avoid.filter((a) => a.until > now);
  }

  /** Is (x, z) near a spot where one of its sites was lost lately? */
  avoided(x, z) {
    return this.avoid.some((a) => this.m.time < a.until && Math.hypot(a.x - x, a.z - z) < BS.avoidRadius);
  }

  /**
   * Sends free workers (no order: gathering or idle) to the open sites, BS.buildersPerSite each, oldest site first, then to badly
   * damaged finished structures; a worker already ordered to a site counts. Cancels a site nobody can build when it has no worker and
   * no flux to hire one (the refund pays for the hire).
   */
  assignBuilders() {
    const m = this.m, cs = m.construction, wk = m.workers, team = this.team;
    if (!cs || !wk?.on || !this.base) return;
    const sites = cs.openSites(team).sort((a, b) => a.id - b.id);
    this.noteLostSites(sites);
    const mine = wk.of(team).filter((w) => !this.starCrew?.has(w.id)); // §17.21: the ones at a starfall stay there
    if (!wk.count(team)) {
      const poor = m.teams[team].flux < wk.cost(team) + BW.reserve;
      const old = sites.find((s) => cs.idleFor(s.id) > BS.cancelAfter);
      if (old && poor) {
        const rec = this.sites.get(old.id);
        if (rec) rec.cancelled = true;
        if (cs.cancel(team, old.id).refund !== undefined) this.stats.cancels = (this.stats.cancels ?? 0) + 1;
      }
      return;
    }
    const has = new Map();
    for (const w of mine) if (w.order?.k === 'build') has.set(w.order.sid, (has.get(w.order.sid) ?? 0) + 1);
    // A standing gatherer: with enough workers and a poor team, the lowest-numbered worker works a seam on a gather order (so it does
    // not auto-help); it goes back to auto when the team is rich, short of workers, or a site has stood unstaffed for long.
    const gatherer = mine.length >= BS.gatherMinWorkers && m.teams[team].flux < BS.gatherBelowFlux && m.gathering
      && !sites.some((s) => cs.idleFor(s.id) > BS.stallBoost) ? [...mine].sort((a, b) => a.num - b.num).slice(0, BS.keepGather) : [];
    for (const w of mine) {
      const g = gatherer.includes(w);
      if (g && !w.order) {
        const seam = m.gathering.seams.filter((q) => knows(m, team, 'seam', q.id) && q.side === team && q.kind === 'safe' && q.stock >= 100)
          .sort((a, b) => Math.hypot(a.x - this.base.x, a.z - this.base.z) - Math.hypot(b.x - this.base.x, b.z - this.base.z))[0];
        if (seam) wk.order(team, [w.num], { k: 'gather', seam: seam.id });
      } else if (!g && w.order?.k === 'gather') wk.order(team, [w.num], { k: 'auto' });
    }
    const free = mine.filter((w) => !w.order && w.state !== WS.FLEE);
    const send = (s, want) => {
      let n = has.get(s.id) ?? 0;
      while (n < want && free.length) {
        let bi = 0, bd = Infinity;
        free.forEach((w, i) => { const d = Math.hypot(w.pos.x - s.x, w.pos.z - s.z) + w.ore * 0.5; if (d < bd) { bd = d; bi = i; } });
        const [w] = free.splice(bi, 1);
        if (wk.order(team, [w.num], { k: 'build', sid: s.id }).n) { n++; this.stats.assigned = (this.stats.assigned ?? 0) + 1; }
      }
      has.set(s.id, n);
    };
    for (const s of sites) send(s, BS.buildersPerSite);
    for (const s of this.own()) {
      if (!free.length) break;
      if (s.progress >= 1 && s.hp > 0 && s.hp < s.maxHp * BS.repairBelow) send(s, BS.repairWorkers);
    }
  }

  // ---------------------------------------------------------------- building

  nextType() {
    let type;
    if (this.step < OPENING.length) type = OPENING[this.step];
    else {
      // Keep claiming wells once the opening is done, then keep the defences topped up.
      if (this.freeWells().length && this.own('extractor').length < 6) return 'extractor';
      const cycle = COMMANDER_CYCLE;
      type = cycle[(this.step - OPENING.length) % cycle.length];
    }
    // A lost prerequisite comes first.
    for (let k = 0; k < 3; k++) {
      const missing = (STRUCTURES[type].req || []).find((r) => STRUCTURES[r] && !this.own(r).length); // a stronghold tier cannot be built
      if (!missing) break;
      type = missing;
    }
    return type;
  }

  buildSomething() {
    const team = this.m.teams[this.team];
    if (!this.base) return;
    if (vaultSaving(this)) return; // P4.3: saving up for the team's Vault (commander-vault.js)
    if (warSaving(this)) return; // §17.21: saving up for a due unit, research or upgrade
    const type = this.nextType();
    const def = STRUCTURES[type];
    const banked = team.flux >= COMMANDER_BANK.flux ? COMMANDER_BANK.extraCaps[type] ?? 0 : 0; // spend a late hoard
    if (this.own(type).length >= (CAPS[type] ?? 99) + banked) { this.step++; return; }
    // A stronghold tier still to come (systems/production.js): this step is skipped, the cycle brings it round again.
    if ((def.req || []).some((r) => STRONGHOLD_TIERS[r] && !team.tech.has(r))) { this.step++; return; }
    if ((def.req || []).some((r) => !team.tech.has(r)) && (def.req || []).every((r) => this.own(r).length)) return; // wait for tech
    // Sites on: it waits on its builders (open sites within what its workers can staff), and on a site that has stood stalled for long.
    const cs = this.m.construction;
    if (cs) this.noteLostSites(cs.openSites(this.team));
    if (cs && (cs.openSites(this.team).length >= this.openAllowed() || cs.openSites(this.team).some((s) => cs.idleFor(s.id) > BS.stallBoost))) return;
    // A due hire comes first: the build order waits until the flux covers the hire as well (the saving is a few seconds of income).
    if (team.flux < this.m.structureCost(this.team, type) + (this.wantsWorker() ? this.m.workers.cost(this.team) + BW.reserve : 0)) return;
    const spot = this.place(type);
    if (spot) {
      this.m.build(this.team, type, spot.x, spot.z, spot.rot);
    }
    this.step++; // move on even if this one had nowhere to go
  }

  /**
   * P3.3: puts the next structure of OUTPOSTS.ai.order on a free pad of a Control Field the team holds (the field nearest its base first), once the
   * opening is under way and the flux covers it with a reserve. The pad rules are the match's (canPlace through ctx.pads), so a refusal just waits.
   */
  buildOutpost() {
    const fo = this.m.fieldOutposts, A = OUT.ai;
    if (!fo?.rules || !this.base || this.step < A.minStep || this.m.over) return;
    const team = this.m.teams[this.team];
    const held = this.m.fields.list().filter((f) => f.owner === this.team).sort((a, b) => Math.hypot(a.x - this.base.x, a.z - this.base.z) - Math.hypot(b.x - this.base.x, b.z - this.base.z));
    for (const f of held) {
      const free = fo.free(f.n);
      const have = fo.onPads(this.team).filter((o) => o.field.n === f.n).map((o) => o.s.type);
      if (!free.length || have.length >= A.perField || this.m.time - (this.outpostAt[f.n] ?? -1e9) < A.every) continue;
      if (padBuildBlocked(this, f, have)) continue; // P3.6: live cap, per-hold budget, pause after a loss, not under attack
      // The first type of the order the field still lacks (a lost cannon is rebuilt as a cannon, not as whatever comes next).
      const left = [...have];
      const type = A.order.find((t) => { const i = left.indexOf(t); if (i >= 0) { left.splice(i, 1); return false; } return true; });
      if (!type) continue;
      const def = STRUCTURES[type];
      if ((def.req || []).some((r) => !team.tech.has(r))) continue;
      if (team.flux < this.m.structureCost(this.team, type) + A.reserve) return;
      const pad = free[0];
      const r = this.m.build(this.team, type, pad.x, pad.z, this.facing);
      if (typeof r !== 'string') { this.stats.outposts = (this.stats.outposts ?? 0) + 1; this.outpostAt[f.n] = this.m.time; padBuilt(this, f); }
      return;
    }
  }

  freeWells() {
    const taken = new Set([...this.m.structures.values()].filter((s) => s.type === 'extractor').map((s) => s.well));
    const b = this.base, e = intelOf(this.m, this.team).enemyBase(); // U.4: only a discovered stronghold weighs in
    const ctx = { ...this.m.placementContext(this.team), flux: 1e9 };
    return this.m.map.wells
      .filter((w) => !taken.has(w.id) && knows(this.m, this.team, 'well', w.id))
      .map((w) => {
        const dOwn = Math.hypot(w.x - b.x, w.z - b.z), dEnemy = e ? Math.hypot(w.x - e.x, w.z - e.z) : 999;
        return { w, score: dOwn - dEnemy * 0.45 };
      })
      .filter((c) => c.score < 120 && !this.avoided(c.w.x, c.w.z) && canPlace(ctx, this.team, 'extractor', c.w.x, c.w.z, 0).ok)
      .sort((a, b) => a.score - b.score)
      .map((c) => c.w);
  }

  /** Finds a valid spot for a structure type, or null. */
  place(type) {
    const m = this.m, b = this.base, f = this.facing, rnd = m.rnd;
    const ctx = m.placementContext(this.team);
    const tryAt = (x, z, rot = 0) => {
      const r = canPlace(ctx, this.team, type, x, z, rot);
      return r.ok && !this.avoided(r.x, r.z) ? { x: r.x, z: r.z, rot: r.rot } : null; // N.6c: not where a site was just lost
    };
    const polar = (angle, dist) => [b.x + Math.sin(f + angle) * dist, b.z + Math.cos(f + angle) * dist];

    if (type === 'extractor') {
      for (const w of this.freeWells()) { const s = tryAt(w.x, w.z); if (s) return s; }
      return null;
    }

    const cands = [];
    // Lane maps (DESIGN §8.7): the base is reached only through its gates, so the walls go across the access lanes (a gap in
    // the middle for the team's own soldiers) and turrets stand just behind them. Numbers: lanes-data.js LANES.defence.
    const gates = m.lanes?.gates(this.team) ?? [];
    if (type === 'wall' && gates.length) {
      const D = LANES.defence;
      const off = D.gap / 2 + 3.75 + STRUCTURES.wall.radius; // a wall's centre off the gate's axis
      for (const r of D.wallAt) {
        for (let k = 0; k < gates.length * 2; k++) {
          const g = gates[(this.wallSlot + k) % gates.length], side = k < gates.length ? 1 : -1;
          const ax = b.x + g.dx * r, az = b.z + g.dz * r, lat = Math.min(off, g.w - 2); // a narrow gate's walls close in
          const s = tryAt(ax - g.dz * lat * side, az + g.dx * lat * side, Math.atan2(g.dx, g.dz));
          if (s) { this.wallSlot = (this.wallSlot + 1) % gates.length; return s; }
        }
      }
    }
    if (type === 'wall') {
      // An arc of walls across the front of the base with gaps to funnel attackers, then
      // short screens in front of exposed extractors.
      const slots = [-0.62, -0.42, 0.42, 0.62, -0.22, 0.22, -0.82, 0.82, -1.05, 1.05];
      for (let k = 0; k < slots.length; k++) {
        const a = slots[(this.wallSlot + k) % slots.length];
        const [x, z] = polar(a, 58);
        const s = tryAt(x, z, f + a);
        if (s) { this.wallSlot = (this.wallSlot + k + 1) % slots.length; return s; }
      }
      for (const ex of this.own('extractor')) {
        const ang = Math.atan2(this.enemyPos().x - ex.x, this.enemyPos().z - ex.z);
        const s = tryAt(ex.x + Math.sin(ang) * 12, ex.z + Math.cos(ang) * 12, ang);
        if (s) return s;
      }
      return null;
    }
    for (let i = 0; i < 40; i++) {
      let x, z;
      if (type === 'armory' || type === 'nanolab' || type === 'siege' || type === 'works') {
        [x, z] = polar(Math.PI + (rnd() - 0.5) * 2.4, 24 + rnd() * 22); // behind the stronghold
      } else if ((type === 'sentry' || type === 'cannon') && gates.length && rnd() < 0.6) {
        const g = gates[Math.floor(rnd() * gates.length)], D = LANES.defence, o = (rnd() - 0.5) * 2 * D.turretSpread;
        x = b.x + g.dx * D.turretAt - g.dz * o; z = b.z + g.dz * D.turretAt + g.dx * o; // just behind the gate's walls
      } else if (type === 'sentry' || type === 'cannon') {
        const exts = this.own('extractor').filter((e) => !this.covered(e));
        if (exts.length && rnd() < 0.5) {
          const e = exts[Math.floor(rnd() * exts.length)];
          const a = rnd() * Math.PI * 2;
          x = e.x + Math.sin(a) * (8 + rnd() * 6); z = e.z + Math.cos(a) * (8 + rnd() * 6);
        } else {
          [x, z] = polar((rnd() - 0.5) * 2.2, 30 + rnd() * 24); // the side facing the enemy
        }
      } else if (type === 'pylon') {
        [x, z] = polar((rnd() - 0.5) * 1.6, 25 + rnd() * 20);
      } else if (type === 'beacon') {
        const fronts = [this.base, ...this.own('extractor'), ...this.own('beacon')];
        const src = fronts[Math.floor(rnd() * fronts.length)];
        const e = this.enemyPos();
        const ang = Math.atan2(e.x - src.x, e.z - src.z) + (rnd() - 0.5) * 1.2;
        const r = (STRUCTURES[src.type].territory || 24) - 4;
        x = src.x + Math.sin(ang) * r * (0.6 + rnd() * 0.4); z = src.z + Math.cos(ang) * r * (0.6 + rnd() * 0.4);
      } else {
        [x, z] = polar(rnd() * Math.PI * 2, 20 + rnd() * 40);
      }
      const s = tryAt(x, z, rnd() * Math.PI * 2);
      if (s) cands.push({ ...s, score: this.score(type, s) });
    }
    cands.sort((a, b) => b.score - a.score);
    return cands[0] || null;
  }

  enemyPos() {
    return intelOf(this.m, this.team).enemyBase() ?? this.searchPoint() ?? { x: -this.base.x, z: -this.base.z }; // U.4: where the enemy is known to be, else where the team searches
  }

  covered(ex) {
    return this.own().some((s) => STRUCTURES[s.type].turret && Math.hypot(s.x - ex.x, s.z - ex.z) < 22);
  }

  /** Placement score: spread out, face the enemy, cover things that need covering. */
  score(type, s) {
    const e = this.enemyPos();
    let score = 0;
    const own = this.own();
    let nearest = Infinity;
    for (const o of own) {
      if (o.type === 'wall') continue;
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      nearest = Math.min(nearest, d);
      if (type === 'pylon' && d < STRUCTURES.pylon.shield && o.type !== 'pylon') score += 6;
      if (type === 'pylon' && o.type === 'pylon' && d < 30) score -= 30;
      if ((type === 'sentry' || type === 'cannon') && o.type === 'extractor' && d < 22 && !this.covered(o)) score += 25;
    }
    if (STRUCTURES[type].turret) {
      score -= Math.hypot(e.x - s.x, e.z - s.z) * 0.08;  // towards the enemy
      score += Math.min(nearest, 18);                     // but not stacked on each other
    }
    return score + this.m.rnd() * 4;
  }

  // ---------------------------------------------------------------- orders

  order(o) {
    const cur = this.m.teams[this.team].order;
    if (cur && cur.kind === o.kind && cur.sid === (o.sid ?? null) && Math.hypot(cur.x - o.x, cur.z - o.z) < 1) return;
    this.m.setOrder(this.team, { sid: null, ...o });
  }

  /** Enemy soldiers are at the base (HOME_ALARM): every soldier is wanted there. */
  get homeAlarm() { return this.m.time < (this.alarmUntil ?? -1); }

  giveOrders() {
    const m = this.m, team = this.team;
    const base = this.base;
    if (!base) return;
    // Base under real attack: everyone home until it's over.
    const intel = intelOf(m, team);
    const raiders = [...m.players.values()].filter((p) => p.alive && p.team !== team && Math.hypot(p.pos.x - base.x, p.pos.z - base.z) < HOME_ALARM.range && intel.sees(p));
    if (raiders.length >= HOME_ALARM.count || (raiders.length && m.time - (base.lastHit ?? -99) < HOME_ALARM.hit)) this.alarmUntil = m.time + HOME_ALARM.hold;
    if (!m.lateGame && m.laststand?.shielded(team)) this.alarmUntil = Math.max(this.alarmUntil ?? 0, m.time + HOME_ALARM.stand); // §17.29: the shield buys time to come home, so they do
    if (this.homeAlarm) {
      this.endAssault();
      this.order({ kind: 'defend', x: base.x, z: base.z });
      this.markThink(null);
      this.trySurge();
      this.party = null;
      endCampParty(m, team);
      return;
    }
    // War horns or an overheard order (systems/feint.js, wiretap.js): a few soldiers wait where the attack should come.
    const heed = this.heedNow();
    if (heed || this.defence?.heed) this.defence = heed;
    if (this.assaultThink(intel)) return;
    // A Vey raid marching at (or into) the base: defenders meet it where the raiders are; everyone when it is in.
    const raid = m.aliens ? raidOn(m, team) : null;
    if (raid && raid.aliens.length >= BH.raidMin && (raid.near || !m.lateGame)) { // late: only a raid that has arrived pulls anyone off the assault
      if (!this.raid) this.stats.raids++;
      this.raid = { ...raid, ids: new Set(raid.aliens.map((a) => a.id)) };
      if (raid.near >= BH.raidAllIn && !m.lateGame) {
        this.defence = null;
        this.party = null;
        endCampParty(m, team);
        this.order({ kind: 'defend', x: raid.x, z: raid.z });
        this.trySurge();
        return;
      }
      this.sendDefence(raid);
    } else {
      this.raid = null;
      this.defence = heed;
    }
    if (!fieldWaveDue(this)) { // P3.6: no new party while the wave heads for a Control Field window
      this.updateParty();
      commanderCamps(this); // N.5b: a camp party when its soldiers are free (bot-camps.js)
    }
    if (m.rnd() < 0.3) this.trySurge();
    // Build up for a while before the first push.
    if (m.time < 75) {
      const w = this.freeWells()[0] || this.own('extractor').slice(-1)[0];
      if (w) this.order({ kind: 'defend', x: w.x, z: w.z });
      return;
    }
    if (fieldOrders(this, intel)) return; // P3.6: the wave is committed to a Control Field window (commander-fields.js)
    // Attacks go in waves: gather at a rally point short of the target, then push together. The target is a remembered
    // enemy structure (B.3): it stays one until the team sees its spot empty.
    let target = this.target !== null ? intel.structure(this.target) : null;
    if (!target) {
      target = this.pickTarget(intel);
      if (!target) { // U.4: nothing discovered to attack: the wave searches for the enemy stronghold, together (M.4)
        const sp = intel.searchPoint();
        if (!sp) { this.wave = null; return; }
        if (this.wave && (!this.wave.search || this.wave.search.x !== sp.x || this.wave.search.z !== sp.z || m.time - this.wave.since > WAVE.push)) this.wave = null;
        if (this.gatherWave(sp, sp)) return;
        this.order({ kind: 'move', x: sp.x, z: sp.z });
        const st = m.aiVision?.stats.scouting;
        if (st) st.searches = (st.searches ?? 0) + 1;
        return;
      }
      this.wave = null;
      this.target = target.id;
    }
    this.scoutThink(intel, target);
    if (this.gatherWave(target)) return;
    const w = this.wave;
    this.order({ kind: 'attack', x: target.x, z: target.z, sid: target.id });
    this.markThink(target);
    // Soften the target from orbit as the wave goes in.
    if (m.time - w.since > 4) this.tryStrike(target, intel);
    if (m.time - w.since > WAVE.push) { this.wave = null; this.target = null; } // regroup and rethink
  }

  /** Starts, leads and ends an assault on the enemy stronghold (ASSAULT); true while one runs. */
  assaultThink(intel) {
    const m = this.m, team = this.team;
    const soldiers = [...m.players.values()].filter((p) => p.team === team && p.bot && p.role === 'soldier');
    // Everybody reads the kill feed: how many enemies are left standing.
    let foes = 0;
    for (const p of m.players.values()) if (p.team !== team && p.role === 'soldier' && p.alive) foes++;
    // Late in the match the fallen are gone for long (§7.4): with enough more people standing, everybody goes in at once and nobody waits for the others.
    const opening = m.lateGame && soldiers.filter((p) => p.alive).length - foes >= ASSAULT.opening;
    if (!this.assault) {
      const ride = m.scent?.due(team) <= BOT_SCENT.ride; // §17.30: go in with the raid our scent draws
      if (m.time < ASSAULT.from || (!ride && !opening && m.time - this.assaultAt < (m.lateGame ? ASSAULT.lateEvery : ASSAULT.every))) return false;
      const fit = soldiers.filter((p) => p.alive && !p.bot.cmd);
      if (!fit.length || (!opening && fit.length < soldiers.length * ASSAULT.minAlive)) return false;
      fit.sort((a, b) => (b.bot.role === 'defend') - (a.bot.role === 'defend') || a.id - b.id); // a base defender stays, if there is one
      if (ride) this.stats.rides = (this.stats.rides ?? 0) + 1;
      const wire = (p) => ['gland', 'smear', 'scrub'].includes(p.bot.errand?.k) || (!m.lateGame && ['tap', 'cut'].includes(p.bot.errand?.k)); // §17.28: whoever is at a relay finishes the job and follows later
      const go = fit.slice(!opening && soldiers.length >= ASSAULT.guardFrom ? ASSAULT.homeGuard : 0).filter((p) => !wire(p));
      this.assault = { members: new Set(go.map((p) => p.id)), size: go.length, since: m.time };
      for (const p of go) { const b = p.bot; b.role = b.role === 'defend' ? 'attack' : b.role; b.hunt = null; b.camp = null; b.guard = null; b.gather = null; b.build = null; b.errand = null; }
      this.party = null;
      this.defence = null;
      endCampParty(m, team);
      this.wave = null;
      this.target = null;
      this.stats.assaults++;
    }
    const A = this.assault;
    for (const id of A.members) { const p = m.players.get(id); if (!p?.alive || p.team !== team || p.bot?.cmd) A.members.delete(id); } // the fallen do not trickle after it
    const goal = intel.farBase(), known = intel.enemyBase();
    if (opening) {
      for (const p of soldiers) if (p.alive && !p.bot.cmd && !A.members.has(p.id) && !p.bot.errand) { A.members.add(p.id); p.bot.guard = null; A.size = Math.max(A.size, A.members.size); }
      if (!A.rushed) { A.rushed = true; this.stats.rushes = (this.stats.rushes ?? 0) + 1; }
      if (this.wave?.phase !== 'push') { this.wave = { phase: 'push', rally: null, since: m.time, search: null }; musterGo(this); }
    }
    // A push that has more people left than the enemy has standing goes on.
    const ahead = A.members.size > foes, late = this.wave?.phase === 'push' ? m.time - this.wave.since : 0;
    if (!A.members.size || (A.members.size <= A.size * ASSAULT.giveUp && !ahead) || late > (ahead ? ASSAULT.pushAhead : ASSAULT.push)) { this.endAssault(); return false; }
    if (this.gatherWave(goal, null, A.members)) return true;
    this.order({ kind: 'attack', x: goal.x, z: goal.z, sid: known?.id ?? null });
    this.trySurge();
    if (known) { this.markThink(known); this.tryStrike(known, intel); }
    return true;
  }

  endAssault() {
    if (!this.assault) return;
    this.assault = null;
    this.assaultAt = this.m.time;
    this.wave = null;
    this.target = null;
  }

  /** Gathers the wave at a rally point short of `to` (search: the point searched, or null): true while it still waits there for the others. */
  gatherWave(to, search = null, members = null) {
    const m = this.m, base = this.base;
    if (!this.wave) {
      const ang = Math.atan2(base.x - to.x, base.z - to.z), short = Math.max(WAVE.short, Math.hypot(base.x - to.x, base.z - to.z) * (members ? ASSAULT.shortShare : WAVE.shortShare));
      const behind = members ? this.assaultRoad(to) : null;
      const rally = behind || (members && musterRally(this, to)) || onLanes(m.map, { x: to.x + Math.sin(ang) * short, z: to.z + Math.cos(ang) * short }, LANES.goalMargin);
      this.wave = { phase: 'gather', rally, since: m.time, search };
      // The long way round starts on the own end of that road: from there the march stays on it.
      if (behind) Object.assign(this.wave, { back: true, rally: this.assault.road.start, via: behind });
    }
    const w = this.wave;
    if (w.phase === 'push') return false;
    const mine = [...m.players.values()].filter((p) => p.team === this.team && p.alive && p.role === 'soldier' && (members ? members.has(p.id) : !this.busy(p.id)));
    const there = mine.filter((p) => Math.hypot(p.pos.x - w.rally.x, p.pos.z - w.rally.z) < WAVE.near).length;
    const share = w.back ? BRAID.backAttack.share : members ? 1 : WAVE.share;
    const limit = w.back ? BRAID.backAttack[w.phase === 'march' ? 'march' : 'wait'] : members ? ASSAULT.wait : WAVE.wait;
    if (there >= Math.max(2, Math.ceil(mine.length * share)) || m.time - w.since > limit) {
      w.since = m.time;
      if (w.phase === 'gather' && w.via) { // together along the road to the enemy's end of it, then in
        w.phase = 'march';
        w.rally = w.via;
      } else {
        w.phase = 'push';
        if (members) musterGo(this);
        return false;
      }
    }
    this.order({ kind: 'move', x: w.rally.x, z: w.rally.z });
    return true;
  }

  /** The Braid: the point an assault marches to on a back road, or null for the ordinary way. Decided once per assault. */
  assaultRoad(to) {
    const A = this.assault;
    if (A.road === undefined) {
      const via = this.backRoad(to);
      A.road = via && { via, start: backRoadPoint(this.m.map, this.team, this.stats.backRoads % 2 ? -1 : 1, BRAID.backAttack.start) };
    }
    return A.road?.via ?? null;
  }

  /**
   * The Braid (BRAID.backAttack): every few assaults on the enemy stronghold go the long way. This is the point past the middle
   * of a back road they march to before going in through the postern; the two roads take turns. Null when not this time.
   */
  backRoad(to) {
    const A = BRAID.backAttack, foe = this.m.map.bases.find((b) => b.team !== this.team);
    if (this.m.map.lanes?.layout !== 'braid' || this.m.time < A.after || this.m.lateGame || Math.hypot(to.x - foe.x, to.z - foe.z) > LANES.bowl.radius * 2) return null;
    this.waves = (this.waves ?? this.m.seed % A.every) + 1;
    if (this.waves % A.every) return null;
    this.stats.backRoads = (this.stats.backRoads ?? 0) + 1;
    return backRoadPoint(this.m.map, 1 - this.team, this.stats.backRoads % 2 ? 1 : -1, A.t);
  }

  /**
   * Marks the most dangerous enemy near the front for the team's focus (match.focus, the API a person's `mark` uses; DESIGN
   * §17.10): the base's raiders when it is under attack (goal null), else the wave's goal, a turret guarding it or a
   * soldier near it. Spaced by FOCUS.ai.cooldown, never over FOCUS.ai.teamMax marks; never with a human in the chair.
   */
  markThink(goal) {
    const m = this.m, F = FOCUS.ai, T = m.teams[this.team];
    if (!m.focus || T.commander !== null || m.time - this.markAt < F.cooldown) return;
    const marks = m.focus.marksOf(this.team).filter((k) => (k.sq ?? null) === null); // the team's, not a squad's
    if (marks.length >= F.teamMax) return;
    const at = goal ?? this.base;
    if (!at) return;
    const cands = [];
    const add = (id, kind, x, z, range) => {
      const d = Math.hypot(x - at.x, z - at.z);
      if (d <= range && !marks.some((k) => k.id === id)) cands.push([F.weight[kind] - d * F.dist, id]);
    };
    if (goal) {
      if (m.structures.has(goal.id)) add(`s${goal.id}`, 'goal', goal.x, goal.z, Infinity); // a remembered goal (B.3); not a ghost
      for (const s of m.structures.values()) if (s.team !== this.team && s.hp > 0 && STRUCTURES[s.type].turret && intelOf(m, this.team).sees(s)) add(`s${s.id}`, 'turret', s.x, s.z, F.front);
    }
    for (const p of m.players.values()) {
      if (p.team !== this.team && p.alive && p.role === 'soldier' && intelOf(m, this.team).sees(p)) add(`p${p.id}`, goal ? 'soldier' : 'raider', p.pos.x, p.pos.z, goal ? F.front : F.base);
    }
    cands.sort((a, b) => b[0] - a[0]);
    for (const [, id] of cands) {
      if (m.focus.mark(this.seat, { id }).ok) { this.markAt = m.time; this.stats.marks++; return; }
    }
  }

  // ---------------------------------------------------------------- raids and hunting parties (P2.8)

  /** Is soldier id away on a hunt or a raid defence? */
  busy(id) { return !!this.party?.members.has(id) || !!this.defence?.members.has(id) || campBusy(this.m, this.team, id) || this.scoutTrip?.id === id || fieldBusy(this, id); }

  // ---------------------------------------------------------------- scouting (B.3)

  /** Ends a scouting trip that saw its target (or failed), or sends one when the wave target has not been seen for long. */
  scoutThink(intel, target) {
    const m = this.m, C = AI_VISION.commander, st = m.aiVision?.stats.scouting;
    const trip = this.scoutTrip;
    if (trip) {
      const e = intel.structure(trip.sid), q = m.players.get(trip.id);
      if (!e || e.at > trip.since) { if (st) st.seen++; this.scoutTrip = null; this.scoutAt = m.time; }
      else if (!q?.alive || q.team !== this.team || m.time - trip.since > trip.time) { if (st) st.failed++; this.scoutTrip = null; this.scoutAt = m.time; }
      return;
    }
    if (!m.vision?.on || m.time - this.scoutAt < C.scoutCooldown || m.time - target.at < C.scoutAge) return;
    const scout = [...m.players.values()]
      .filter((p) => p.team === this.team && p.bot && p.alive && p.role === 'soldier' && !p.bot.cmd && !this.busy(p.id))
      .sort((a, b) => Math.hypot(a.pos.x - target.x, a.pos.z - target.z) - Math.hypot(b.pos.x - target.x, b.pos.z - target.z) || a.id - b.id)[0];
    if (!scout) return;
    const b = this.base, l = Math.hypot(b.x - target.x, b.z - target.z) || 1;
    const { x, z } = onLanes(m.map, { x: target.x + (b.x - target.x) / l * C.scoutStand, z: target.z + (b.z - target.z) / l * C.scoutStand }, LANES.goalMargin);
    this.scoutTrip = { id: scout.id, x, z, sid: target.id, since: m.time, time: C.scoutTime + Math.hypot(x - scout.pos.x, z - scout.pos.z) / C.scoutPace };
    if (st) st.trips++;
  }

  /** Sends the soldiers nearest the raid (one per BOT_HUNT.raidPer raiders) to meet it; keeps the ones already sent. */
  /** Something says an attack is coming at (x, z): `men` soldiers go and wait there for `seconds`. False when it is busy with an earlier warning. */
  heed(x, z, seconds, men) {
    const m = this.m;
    if (m.over || m.lateGame || this.homeAlarm || (this.heeded && m.time < this.heeded.until)) return false;
    this.heeded = { x, z, until: m.time + seconds, men, members: new Set() };
    this.stats.heeds = (this.stats.heeds ?? 0) + 1;
    return true;
  }
  /** The party that answers the warning, as a `defence` ({ x, z, members, heed }), or null. */
  heedNow() {
    const m = this.m, h = this.heeded;
    if (!h) return null;
    if (m.time >= h.until || m.lateGame) { this.heeded = null; return null; }
    const busy = (p) => this.assault?.members.has(p.id) || this.party?.members.has(p.id) || p.bot.errand || p.bot.cmd;
    for (const id of h.members) { const p = m.players.get(id); if (!p?.alive || busy(p)) h.members.delete(id); }
    const free = [...m.players.values()].filter((p) => p.team === this.team && p.role === 'soldier' && p.bot && p.alive && !h.members.has(p.id) && !busy(p))
      .sort((a, b) => Math.hypot(a.pos.x - h.x, a.pos.z - h.z) - Math.hypot(b.pos.x - h.x, b.pos.z - h.z) || a.id - b.id);
    for (const p of free) { if (h.members.size >= h.men) break; h.members.add(p.id); }
    return { x: h.x, z: h.z, members: h.members, heed: true };
  }

  sendDefence(raid) {
    const m = this.m, team = this.team;
    const soldiers = [...m.players.values()].filter((p) => p.team === team && p.role === 'soldier' && p.bot);
    const size = Math.min(Math.max(BH.raidParty[0], Math.ceil(raid.aliens.length / BH.raidPer)), BH.raidParty[1], Math.max(1, soldiers.length - 1));
    const members = new Set([...(this.defence?.members ?? [])].filter((id) => m.players.get(id)?.alive));
    const free = soldiers.filter((p) => p.alive && !members.has(p.id))
      .map((p) => ({ p, d: Math.hypot(p.pos.x - raid.x, p.pos.z - raid.z) + (this.party?.members.has(p.id) ? 1e4 : 0) }))
      .sort((a, b) => a.d - b.d);
    for (const { p } of free) { if (members.size >= size) break; members.add(p.id); }
    this.defence = { x: raid.x, z: raid.z, members };
    if (this.party) for (const id of members) this.party.members.delete(id);
    const cp = campParty(m, team);
    if (cp) for (const id of members) cp.members.delete(id);
    for (const id of members) { const b = m.players.get(id)?.bot; if (b) b.huntT = 0; }
  }

  /** Ends a finished or stale party, or sends a new one when the team's alien level lags. */
  updateParty() {
    const m = this.m, team = this.team;
    if (!m.aliens || !m.perks) return;
    const sites = nestSites(m, team);
    const tyrant = (m.aliens.list() ?? []).find((a) => a.type === 'tyrant' && a.alive);
    if (this.party) {
      const P = this.party, n = sites.find((x) => x.id === P.nest);
      const lairLive = P.kind === 'lair' && tyrant && !tyrant.dormant;
      const members = [...P.members].filter((id) => m.players.get(id)?.team === team);
      if (!n || (!n.alive && !lairLive) || m.time - P.since > BH.partyTime || !members.length) {
        this.party = null;
        this.partyAt = m.time;
      }
      return;
    }
    if (m.time < BH.minTime || m.time - this.partyAt < BH.partyCooldown || !teamLags(m, team)) return;
    const soldiers = [...m.players.values()].filter((p) => p.team === team && p.role === 'soldier' && p.bot);
    const alive = soldiers.filter((p) => p.alive && p.bot.armed() && !p.bot.cmd && !this.defence?.members.has(p.id) && !campBusy(m, team, p.id)); // N.10b: not one following a command
    const nest = this.pickNest(sites, alive.length, tyrant);
    if (!nest) return;
    const size = BH.party[nest.kind];
    const pick = alive
      .map((p) => ({ p, d: Math.hypot(p.pos.x - nest.x, p.pos.z - nest.z) }))
      .sort((a, b) => a.d - b.d).slice(0, size).map((e) => e.p.id);
    if (pick.length < Math.min(size, 2)) return;
    this.party = { nest: nest.id, kind: nest.kind, x: nest.x, z: nest.z, members: new Set(pick), since: m.time };
    this.stats.parties[nest.kind] = (this.stats.parties[nest.kind] || 0) + 1;
    for (const id of pick) m.players.get(id).bot.huntT = 0; // they hear about it at once
  }

  /** The nest to hunt: our home nests, then our flank, then the lair (awake Tyrant, big team, high enough level). */
  pickNest(sites, alive, tyrant) {
    const m = this.m, team = this.team, b = this.base;
    const near = (list) => list.sort((x, y) => Math.hypot(x.x - b.x, x.z - b.z) - Math.hypot(y.x - b.x, y.z - b.z))[0];
    const live = sites.filter((n) => n.alive);
    const home = near(live.filter((n) => n.kind === 'home' && n.side === team));
    if (home) return home;
    const flank = near(live.filter((n) => n.kind === 'flank' && n.side === team));
    if (flank && alive >= BH.party.flank) return flank;
    const lair = sites.find((n) => n.kind === 'lair');
    if (lair && tyrant && !tyrant.dormant && (m.threat ?? 1) >= BH.tyrantThreat && alive >= BH.tyrantGroup
      && m.perks.level(team) >= BH.tyrantLevel) return lair;
    return null;
  }

  /** Where the team searches for the undiscovered enemy stronghold ({ x, z }), or null once it is known (U.4). */
  searchPoint() { return intelOf(this.m, this.team).searchPoint(); }

  /** The next wave target among the enemy structures the team remembers (B.3): an outpost, else the stronghold. */
  pickTarget(intel = intelOf(this.m, this.team)) {
    const m = this.m, team = this.team, base = this.base, C = AI_VISION.commander;
    const enemyBase = intel.enemyBase();
    const enemy = intel.structures().filter((s) => s.type !== 'wall');
    const outposts = enemy.filter((s) => ['extractor', 'beacon', 'sentry', 'cannon'].includes(s.type)
      && (!enemyBase || Math.hypot(s.x - enemyBase.x, s.z - enemyBase.z) > 70) && intel.conf(s) >= C.targetConf);
    const pool = outposts.length && !m.lateGame && m.rnd() < (m.time < 600 ? 0.7 : 0.35) ? outposts : enemy.filter((s) => s.type === 'stronghold');
    let pick = null, best = Infinity;
    for (const s of pool) {
      const d = Math.hypot(s.x - base.x, s.z - base.z);
      if (d < best) { best = d; pick = s; }
    }
    const st = m.aiVision?.stats.memory;
    if (pick && st) { st.picks++; if (pick.at < m.time) st.hits++; } // a hit: a target from memory, not in sight now
    return pick;
  }

  /** Orbital strike on the remembered enemy turrets around a target (or the target itself); only on fresh information (B.3). */
  tryStrike(target, intel = intelOf(this.m, this.team)) {
    const m = this.m, t = m.teams[this.team], fresh = AI_VISION.commander.strikeConf;
    if ((t.cooldowns.strike || 0) > m.time || t.flux < m.powerCost(this.team, 'strike') + 100) return;
    const last = m.lateGame && target.type === 'stronghold';
    if (!last && intel.conf(target) < fresh) return; // no strike into the blue
    let best = target, bestScore = 0;
    // A strike cannot finish a stronghold (§7.4), so late in the match it still opens the way: the surge makes it wreck what guards the place. The
    // stronghold's own turrets are worth a try from memory by then; with none left it goes into the stronghold itself.
    const known = intel.structures().filter((s) => last || intel.conf(s) >= fresh);
    for (const s of known) {
      if (!STRUCTURES[s.type].turret || Math.hypot(s.x - target.x, s.z - target.z) > 50) continue;
      let score = 0;
      for (const o of known) if (Math.hypot(o.x - s.x, o.z - s.z) < 12) score += STRUCTURES[o.type].turret ? 2 : 1;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    m.usePower(this.team, 'strike', best.x, best.z);
  }

  /** Nano surge over the most damaged part of the base. */
  trySurge() {
    const m = this.m, t = m.teams[this.team];
    if ((t.cooldowns.surge || 0) > m.time || t.flux < m.powerCost(this.team, 'surge') + 50) return;
    let best = null, bestScore = 600;
    for (const s of this.own()) {
      let score = 0;
      for (const o of this.own()) if (Math.hypot(o.x - s.x, o.z - s.z) < POWERS.surge.radius) score += o.maxHp - o.hp;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    if (best) m.usePower(this.team, 'surge', best.x, best.z);
  }
}
