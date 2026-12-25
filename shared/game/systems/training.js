// Training (DESIGN §17.22): a scripted match for one new player that teaches both seats, one step at a time. Not part of a
// normal match: the page (or a test) builds one with `new Match(trainingOptions({ seed }))`. Numbers and the list of steps:
// training-data.js. The partner: bot-training.js. The words: client/src/systems/training.js.
//
// Every step is done with the game's own controls: a step only watches (a hit, a guard, a building), so what the player
// learns is what they use in a battle. Both AI commanders are switched off, blows to the player are softened and never kill.
//
// match.training = { step (index), id, have, need, done (a finished step's pause), course: { start, marks: [2], post }, over }
// Messages in: trainskip {} (finish the current step for me). Out: train { i, have, need, done, x, z }: the step, how far it
// is, 1 while a finished one is still shown, and where its marker stands (absent = none). welcome.sys.training = the same.

import { STRUCTURES, otherTeam } from '../data.js';
import { TRAINING as T, TRAINING_STEPS as STEPS } from '../training-data.js';
import { TrainingBot } from '../bot-training.js';
import { SEA_LEVEL } from '../../constants.js';
import inventory from './inventory.js';
import abilities from './abilities.js';
import weaponMods from './weapon-mods.js';
import aim from './aim.js';
import actions from './actions.js';
import modules from './modules.js';
import professions from './professions.js';
import melee from './melee.js';
import pets from './pets.js';
import services from './services.js';
import gathering from './gathering.js';
import workers from './workers.js';
import production from './production.js';
import warband from './warband.js';
import construction from './construction.js';
import stamina from './stamina.js';
import units from './units.js';
import extras from './extras.js';
import guard from './guard.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const r2 = (v) => Math.round(v * 100) / 100;

/** Flat, open ground for the course near `team`'s base; the same for the same seed. */
function layCourse(m, team) {
  const C = T.course, b = m.map.bases[team], home = Math.atan2(-b.x, -b.z);
  const ok = (x, z) => m.terrain.walkable(x, z, 0.5) && !m.colliders.pointBlocked(x, m.terrain.heightAt(x, z) + 0.8, z) && m.terrain.heightAt(x, z) > SEA_LEVEL + 0.5;
  let best = null, bs = Infinity;
  for (let r = C.from[0]; r <= C.from[1]; r += C.step) for (let k = 0; k < C.angles; k++) for (const turn of C.turns) {
    const a = home + k / C.angles * Math.PI * 2, dir = home + turn;
    const start = { x: b.x + Math.sin(a) * r, z: b.z + Math.cos(a) * r };
    const go = (p, d, l) => ({ x: p.x + Math.sin(d) * l, z: p.z + Math.cos(d) * l });
    const m1 = go(start, dir, C.walk), m2 = go(m1, dir + C.bend, C.sprint), post = go(m2, dir + C.bend, C.post);
    let bad = 0, lo = Infinity, hi = -Infinity;
    const see = (x, z, w) => { const y = m.terrain.heightAt(x, z); if (!ok(x, z)) bad += w; lo = Math.min(lo, y); hi = Math.max(hi, y); };
    for (const [p, q] of [[start, m1], [m1, m2]]) for (let i = 0; i <= 6; i++) see(p.x + (q.x - p.x) * i / 6, p.z + (q.z - p.z) * i / 6, 10);
    for (const w of [C.clear / 2, C.clear]) for (let i = 0; i < 10; i++) see(post.x + Math.sin(i / 5 * Math.PI) * w, post.z + Math.cos(i / 5 * Math.PI) * w, 6);
    if (Math.min(flat(m1, b), flat(m2, b), flat(post, b)) < STRUCTURES.stronghold.radius + 8) bad += 50;
    if (m.map.wells.some((w) => [start, m1, m2, post].some((p) => flat(p, w) < 8))) bad += 20;
    const score = bad + (hi - lo);
    if (score < bs) { bs = score; best = { start, marks: [m1, m2], post }; }
    if (bs < C.slope) return best;
  }
  return best;
}

export default function training(match) {
  for (const t of match.teams) { t.ai.update = () => {}; t.order = null; }     // nobody plays the chairs but the player
  let me = null, foe = null, until = 0, struck = -9, crate = null, item = null, told = '', relay = null;
  const api = match.training = { step: 0, get id() { return STEPS[api.step].id; }, have: 0, need: 1, done: false, over: false, course: null, state: () => state() };
  const mark = () => {
    const c = api.course;
    if (!c || api.done) return null;
    switch (api.id) {
      case 'move': return c.marks[0];
      case 'sprint': return c.marks[1];
      case 'loot': { const k = crate !== null && match.inventory.crates.get(crate); return k || null; }
      case 'siege': return match.teams[otherTeam(me.team)].stronghold;
      default: return null;
    }
  };
  const state = () => { const p = mark(); return { i: api.step, have: api.have, need: api.need, done: api.done ? 1 : 0, ...(p ? { x: r2(p.x), z: r2(p.z) } : null) }; };
  function tell() {
    const s = state(), key = JSON.stringify(s);
    if (key === told || !me?.client) return;
    told = key;
    me.client.send({ t: 'train', ...s });
  }
  const bot = () => (foe?.bot instanceof TrainingBot ? foe.bot : null);

  function dropCrate() {
    const at = foe && flat(foe.pos, api.course.post) < T.far ? foe.pos : api.course.post;
    item ??= match.inventory.newItem({ base: T.crate.base[me.team], tier: T.crate.tier });
    crate = match.inventory.spawnCrate({ x: at.x, z: at.z, items: [item] });
  }
  const holds = (p, uid) => { const inv = match.inventory.invOf(p); return [...inv.pack, ...Object.values(inv.eq).flat()].some((it) => it?.uid === uid); };

  /** Your relay in front of the enemy base, and the enemy stronghold made weak enough for one soldier. */
  function openFront() {
    const S = T.siege, hold = match.teams[otherTeam(me.team)].stronghold, home = Math.atan2(-hold.x, -hold.z);
    hold.maxHp = hold.hp = S.hp;
    match.dirty.add(hold.id);
    for (let k = 0; k < 24 && !relay; k++) {
      const a = home + Math.ceil(k / 2) * (k % 2 ? 0.16 : -0.16), x = hold.x + Math.sin(a) * S.relay, z = hold.z + Math.cos(a) * S.relay;
      if (match.terrain.walkable(x, z, 0.5) && !match.colliders.pointBlocked(x, match.terrain.heightAt(x, z) + 1, z)) relay = match.addStructure(me.team, 'beacon', x, z, 0, 1);
    }
  }

  const enter = {
    loot: dropCrate,
    chair() { if (me.alive) match.kill(me, null, null, true); },       // back to the deploy screen, where the chair is offered
    hire() { const t = match.teams[me.team]; t.flux = Math.max(t.flux, T.base.flux); },
    order() { match.setOrder(me.team, null); },
    deploy: openFront,
  };

  function begin(i) {
    api.step = i; api.have = 0; api.done = false; struck = match.time;
    api.need = T.need[STEPS[i].id] ?? 1;
    enter[STEPS[i].id]?.();
    const mode = STEPS[i].bot;
    if (foe?.alive && !mode) match.kill(foe, null, null, true);
    else if (mode) { bot()?.setMode(mode); if (mode === 'spar' && foe.alive) weaken(); }
  }
  function weaken() { foe.hp = foe.maxHp * T.bot.spar.hp; }
  function score(id) {
    if (api.id !== id || api.done || !me) return;
    if (++api.have >= api.need) { api.have = api.need; api.done = true; until = match.time + T.pause; }
    tell();
  }

  /** What the current step watches for, once a tick. */
  const watch = {
    move: () => me.alive && flat(me.pos, api.course.marks[0]) < T.reach,
    sprint: () => me.alive && flat(me.pos, api.course.marks[1]) < T.reach,
    loot() {
      if (holds(me, item.uid)) return true;
      if (!match.inventory.crates.has(crate)) dropCrate();
      return false;
    },
    chair: () => me.role === 'commander',
    hire: () => match.workers.count(me.team) > 0,
    build: () => match.teams[me.team].tech.has('armory'),
    order: () => !!match.teams[me.team].order,
    leave: () => me.role === 'soldier',
    deploy: () => me.alive,
  };

  /** Finishes the current step for a player who asks to go on. */
  const skip = {
    chair: () => match.onRole(me, { role: 'commander' }),
    leave: () => match.onRole(me, { role: 'soldier' }),
    deploy() { me.deployReady = true; },
    siege: () => match.finish(me.team),
    loot() { if (match.inventory.crates.has(crate)) match.inventory.removeCrate(crate); score('loot'); },
  };

  return {
    id: 'training',

    onJoin(p) {
      if (me || p.bot) return;
      me = p;
      foe = [...match.players.values()].find((q) => q.bot && q.team !== p.team) ?? null;
      api.course = layCourse(match, p.team);
      if (foe) { foe.name = T.partner.name; foe.bot = new TrainingBot(match, foe, api.course.post); match.broadcast({ t: 'pj', p: { id: foe.id, name: foe.name, race: foe.race, team: foe.team, bot: true, role: foe.role, color: foe.color, alive: false, prof: foe.prof, pos: [0, 0, 0], yaw: 0, items: [] } }); }
      begin(0); tell();
    },
    onLeave(p) { if (p === me) me = null; },

    tick(dt) {
      if (!me) return;
      const step = STEPS[api.step];
      if (foe && !foe.alive && !(step.bot && !api.done)) foe.respawnAt = match.time + T.bot.respawn;    // away until a step needs it
      if (!me.alive && step.seat === 'soldier') me.deployReady = true;             // only the lesson about deploying asks for it
      if (!me.alive && step.id === 'chair') me.deployReady = false;
      if (me.alive) me.hp = Math.min(me.maxHp, me.hp + T.you.heal * dt);
      if (foe?.alive && step.bot !== 'spar') foe.hp = Math.min(foe.maxHp, foe.hp + T.partner.heal * dt);
      if (api.done) { if (match.time >= until && api.step + 1 < STEPS.length) begin(api.step + 1); }
      else if (watch[step.id]?.()) score(step.id);
      tell();
    },

    onSpawn(p) {
      const c = api.course;
      if (!me || !c) return;
      const put = (at, face) => {
        p.pos = { x: at.x, y: match.terrain.heightAt(at.x, at.z) + 0.2, z: at.z };
        p.yaw = Math.atan2(-(face.x - at.x), -(face.z - at.z));
        match.unstick(p);
      };
      const siege = api.step >= STEPS.length - 2, hold = match.teams[otherTeam(me.team)].stronghold;
      const near = (from, to, d) => { const l = flat(from, to) || 1; return { x: from.x + (to.x - from.x) / l * d, z: from.z + (to.z - from.z) / l * d }; };
      if (p === me) {
        if (siege && relay) put(near(relay, hold, T.siege.spread), hold);
        else if (api.step === 0) put(c.start, c.marks[0]);
        else put(c.marks[1], c.post);
      } else if (p === foe) {
        const mode = STEPS[api.step].bot;
        const post = siege && relay ? near(hold, relay, STRUCTURES.stronghold.radius + 6) : c.post;
        bot().post = post;
        bot().setMode(mode ?? 'stand');
        put(post, me.pos);
        if (mode === 'spar') weaken();
      }
    },

    modifyPlayerDamage(dmg, v, attacker) {
      if (!me) return dmg;
      if (v === me) return Math.max(0, Math.min(dmg * T.you.dmg, v.hp - v.maxHp * T.you.floor));
      if (v !== foe || attacker !== me) return dmg;
      if (dmg > 0 && match.time - struck > T.sameBlow) { struck = match.time; score('strike'); }
      return STEPS[api.step].bot === 'spar' ? dmg : Math.max(0, Math.min(dmg, v.hp - v.maxHp * T.partner.floor));
    },

    onBlow(p, id, r) {
      if (p === foe && me && id === `p${me.id}` && (r === 'guard' || r === 'held')) score('guard');
      if (p === me && foe && id === `p${foe.id}` && r === 'break') score('break');
    },
    onKill(v) { if (v === foe) score('duel'); },
    respawnDelay: (sec, p) => (p === foe ? T.bot.respawn * (api.id === 'siege' ? 6 : 1) : 1),
    buildTime: (sec, team) => (me && team === me.team ? Math.min(sec, T.base.buildTime) : sec),
    onFinish() { api.over = true; api.done = true; tell(); },

    messages: {
      trainskip(p) {
        if (p !== me || api.done || match.over) return;
        if (skip[api.id]) skip[api.id]();
        else { api.have = api.need - 1; score(api.id); }
      },
    },
    welcome: () => state(),
  };
}

// The order follows systems/index.js. Left out: whatever happens by itself (creatures, camps, starfalls, escalation), team
// research and perks, fog and everything about other players.
export const TRAINING_SYSTEMS = [inventory, abilities, weaponMods, aim, actions, modules, professions, melee, pets, services, gathering, workers, production, warband, construction, stamina, units, extras, guard, training];

/** Options for `new Match(...)`: the training match. */
export const trainingOptions = ({ seed, log }) => ({ seed, soldiers: T.soldiers, skill: 0.2, systems: TRAINING_SYSTEMS, log, settings: { ...T.settings } });
