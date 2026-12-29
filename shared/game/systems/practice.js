// The practice yard's dummy mode (DESIGN §17.19): one person and one training dummy in the Duel Yard's ring. The person fights
// with their own profession, its extra moves and any gear; the dummy stands, can hold a guard up and mends itself. Not part of
// a normal match: the page (or a test) builds one with `new Match(practiceOptions({ seed }))`. Numbers: practice-data.js.
//
// match.practice = { ring, setup, set(person, changes), dealt() }
// Messages in: practice { unit?, primary?, mender?, grenades?, rank?, guard?, gap?, gear? } (what changed; the person deploys
// afresh, except for guard and gap). welcome.sys.practice = { ring, ...setup }. snap.sys.practice = [dummy id, hp, max hp,
// last hit, damage in the last PRACTICE.window seconds].

import { getRace } from '../../races.js';
import { combineStats } from '../stats.js';
import { cleanTier } from '../units-data.js';
import { outfit } from '../arms-data.js';
import { PRIMARIES } from '../data.js';
import { DEFAULT_PROFESSION } from '../professions-data.js';
import { EXTRAS, CHARGE } from '../extras-data.js';
import { YARD } from '../duel-data.js';
import { ringWalls } from '../duel-ring.js';
import { PRACTICE } from '../practice-data.js';
import { findSpot } from './duel.js';
import inventory from './inventory.js';
import abilities from './abilities.js';
import weaponMods from './weapon-mods.js';
import aim from './aim.js';
import actions from './actions.js';
import professions from './professions.js';
import melee from './melee.js';
import stamina from './stamina.js';
import units from './units.js';
import pets from './pets.js';
import extras from './extras.js';
import guard from './guard.js';

/** The dummy's brain: it does nothing. */
class Dummy {
  constructor() { this.style = 'rifleman'; this.target = null; this.wish = { x: 0, z: 0 }; this.sprint = false; this.jump = false; }
  update() {}
  reset() {}
  onSpawn() {}
  onHurt() {}
  pickSpawn() { return null; }
  chooseLoadout() { return { unit: 1, primary: null, mender: false, grenades: false }; }
}

const whole = (n, lo, hi, d) => (Number.isFinite(Number(n)) ? Math.max(lo, Math.min(hi, Math.round(Number(n)))) : d);

export default function practice(match) {
  match.botNames.push(PRACTICE.dummy.name, PRACTICE.dummy.name);             // the soldiers added after the systems take these names
  for (const t of match.teams) { t.ai.update = () => {}; t.order = null; }     // no base building here
  const opt = match.settings.practice ?? {};
  const setup = { unit: 1, primary: null, mender: false, grenades: false, rank: PRACTICE.rank, guard: false, gap: PRACTICE.gap, gear: null };
  function clean(c) {
    if (!c || typeof c !== 'object') return;
    if ('unit' in c) setup.unit = cleanTier(c.unit);
    if ('primary' in c) setup.primary = PRIMARIES.includes(c.primary) ? c.primary : null;
    if ('mender' in c) setup.mender = !!c.mender;
    if ('grenades' in c) setup.grenades = !!c.grenades;
    if ('rank' in c) setup.rank = whole(c.rank, 0, 3, PRACTICE.rank);
    if ('guard' in c) setup.guard = !!c.guard;
    if ('gap' in c) setup.gap = YARD.gaps.includes(Number(c.gap)) || Number(c.gap) === PRACTICE.gap ? Number(c.gap) : PRACTICE.gap;
    if ('gear' in c) setup.gear = c.gear ?? null;
  }
  clean(opt);
  const ring = { ...findSpot(match), r: Math.max(YARD.radius, Math.max(...YARD.gaps) / 2 + YARD.room) };
  for (const w of ringWalls(ring, (x, z) => match.terrain.heightAt(x, z))) match.colliders.add(w);

  const hits = [];                 // [time, damage] in the meter's window
  let lastHp = null, lastHurt = -1e9, last = 0;
  const soldiers = () => [...match.players.values()].filter((p) => p.role === 'soldier');
  const person = () => soldiers().find((p) => p.client);
  const dummy = () => soldiers().find((p) => p.bot);

  /** The player's mark is west of the middle, the dummy's east of it, facing each other. */
  function place(p) {
    const s = p.bot ? 1 : -1, x = ring.x + s * setup.gap / 2, z = ring.z;
    p.pos = { x, y: match.terrain.heightAt(x, z) + 0.2, z }; p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true;
    p.yaw = Math.atan2(s, 0); p.pitch = 0;
  }

  function dress(p) {
    if (setup.gear) match.inventory.setGear(p, setup.gear);
  }

  function set(p, changes) {
    clean(changes);
    const d = dummy();
    if (changes && 'gap' in changes && d?.alive) place(d);
    if (Object.keys(changes ?? {}).every((k) => k === 'guard' || k === 'gap' || k === 't')) { if (!setup.guard && d) match.guard.lower(d); return; }
    if ('gear' in changes) dress(p);
    match.extras.set(p, p.prof, setup.rank);
    if (!p.alive) return;
    match.spawn(p);
    if (match.pets?.of(p)) match.pets.renew(p);                              // a beast or drone of the new rank
  }

  const api = match.practice = {
    ring, setup, set,
    dealt: () => Math.round(hits.reduce((n, h) => n + h[1], 0)),
  };

  return {
    id: 'practice',

    onJoin(p) { dress(p); },

    tick() {
      for (const p of soldiers()) {
        if (p.bot && !(p.bot instanceof Dummy)) { p.bot = new Dummy(); p.prof = DEFAULT_PROFESSION; }   // no passives: the meter reads true
        if (!p.alive) p.deployReady = true;                                     // no deploy screen here
      }
      const me = person(), d = dummy();
      if (me?.alive) {
        match.extras.charge(me, CHARGE.max);                                    // nothing to earn here
        const st = match.stamina?.of(me);
        if (st) st.v = 100;
        if (setup.gear?.eq?.utility?.[0] && !match.inventory.invOf(me).eq.utility[0]) dress(me);   // a used-up utility comes back
      }
      while (hits.length && hits[0][0] < match.time - PRACTICE.window) hits.shift();
      if (!d?.alive) { lastHp = null; return; }
      if (lastHp !== null && d.hp < lastHp - 0.01) { last = lastHp - d.hp; lastHurt = match.time; hits.push([match.time, last]); }
      if (match.time - lastHurt > PRACTICE.dummy.mend) {
        d.hp = d.maxHp;
        place(d);
      } else if (me?.alive) d.yaw = Math.atan2(d.pos.x - me.pos.x, d.pos.z - me.pos.z);
      lastHp = d.hp;
      const st = match.stamina?.of(d);
      if (st) st.v = 100;
      if (setup.guard) match.guard.raise(d);
    },

    onSpawn(p) {
      place(p);
      if (p.bot) { p.hp = p.maxHp; return; }
      match.extras.set(p, p.prof, setup.rank);
    },
    onKill(v) { if (v.bot) { hits.push([match.time, lastHp ?? 0]); last = lastHp ?? 0; lastHp = null; } },
    respawnDelay: () => PRACTICE.dummy.respawn,

    /** The person carries what they chose (within what their profession may carry); the dummy a plain blade. */
    loadout(want, p) {
      if (p.bot) return { unit: 1, primary: null, mender: false, grenades: false };
      p.credits = 1e6;                                                          // everything is free here
      return outfit({ unit: setup.unit, primary: setup.primary, mender: setup.mender, grenades: setup.grenades }, { prof: p.prof, rank: setup.rank });
    },

    playerStats(s, p) {
      if (!p.bot) return s;
      const race = getRace(p.race);
      return combineStats(s, { maxHp: PRACTICE.dummy.hp - race.hp, regen: 0 });
    },

    messages: { practice(p, msg) { if (p.client) set(p, msg); } },

    welcome: () => ({ ring: { ...ring }, ...setup }),
    snapshot() {
      const d = dummy();
      return d ? [d.id, Math.round(d.alive ? d.hp : 0), Math.round(d.maxHp), Math.round(last), api.dealt()] : undefined;
    },
  };
}

export const PRACTICE_SYSTEMS = [inventory, abilities, weaponMods, aim, actions, professions, melee, stamina, units, pets, extras, guard, practice];

/** Options for `new Match(...)`. `setup`: what the player last chose (unit, primary, mender, grenades, rank, guard, gap, gear). */
export const practiceOptions = ({ seed, setup, log }) => ({
  seed, soldiers: 1, systems: PRACTICE_SYSTEMS, log, settings: { ...YARD.settings, sandbox: true, gearBudget: Infinity, practice: setup ?? {} },
});
