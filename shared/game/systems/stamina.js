// Stamina and sprint (N.7). Two gears: the free jog and the stamina-limited sprint (hold the sprint key). The match decides
// whether a sprint is honoured and which speed a person may move at; the client predicts with the very same pure step
// (shared/game/stamina.js, numbers in stamina-data.js). Bots obey the same meter through the canSprint hook. Pets and aliens
// never use it.
//
// - People report `sp: 1` in their `s` movement message while they sprint. Each tick the meter steps with that request and the
//   speed they actually moved; the moveCheck hook limits the horizontal speed to the honoured gear (a leaky bucket, CLAMP in
//   the data), and asks the client to `correct` when somebody moves faster than their gear allows for too long.
// - Bots: canSprint steps their meter once per tick with their sprint intent, and tells bots.js (match.stamina.botMay) when
//   they may begin a sprint or must stop.
// API: match.stamina = { stats, of(p) -> { v, sprinting, idle } | null, fraction(p), botMay(p) }.
// Wire: welcome.sys.stamina = { mods, max } (this soldier's modifiers); snap.sys.stamina = own meter, a whole number of points.

import { STAMINA, CLAMP, BOT_STAMINA } from '../stamina-data.js';
import { modsFor, newStamina, stepStamina, canSprint as canStart, fraction, maxOf } from '../stamina.js';
import { JOG_SPEED, SPRINT_SPEED } from '../../constants.js';
import { getRace } from '../../races.js';

export default function staminaSystem(match) {
  const stats = { sprints: 0, exhausted: 0, sprintSeconds: 0, rejected: 0, botSprints: 0, botExhausted: 0, botTired: 0 };
  const live = (p) => !!p && p.alive && p.role === 'soldier' && !!p.sta;
  const flatSpeed = (p) => Math.hypot(p.vel.x, p.vel.z);
  let lastTick = null;

  function make(p) {
    const mods = modsFor(p.prof, p.race);
    p.sta = { st: newStamina(mods), mods, req: false, usedSprint: false, moved: false, debt: 0, was: false, at: null };
  }

  /** Steps p's meter and keeps the counters. Returns whether the step ran in the sprint gear. */
  function step(p, want, moving, dt) {
    const s = p.sta, before = s.st.v;
    const sprint = stepStamina(s.st, want, moving, dt, s.mods);
    if (sprint) {
      stats.sprintSeconds += dt;
      if (!s.was) { stats.sprints++; if (p.bot) stats.botSprints++; }
      if (s.st.v <= 0 && before > 0) { stats.exhausted++; if (p.bot) stats.botExhausted++; }
    }
    s.was = sprint;
    return sprint;
  }

  match.stamina = {
    stats,
    of: (p) => p.sta?.st ?? null,
    fraction: (p) => (p.sta ? fraction(p.sta.st, p.sta.mods) : 1),
    /** May the bot sprint now? It starts only with a good part of the meter (it saves it) and stops when it runs low. */
    botMay(p) {
      if (!p.sta) return true;
      const f = fraction(p.sta.st, p.sta.mods);
      if (!p.sta.st.sprinting) return f >= BOT_STAMINA.startAt;
      if (f > BOT_STAMINA.stopAt) return true;
      stats.botTired++; // a running sprint ends here, the bot drops to a jog
      return false;
    },
  };

  return {
    id: 'stamina',

    onSpawn(p) { make(p); },

    tick() {
      const dt = lastTick === null ? 0 : match.time - lastTick;
      lastTick = match.time;
      for (const p of match.players.values()) {
        if (p.bot || !live(p)) continue;
        const s = p.sta, fresh = match.time - p.lastUpdate < CLAMP.staleReport;
        const want = (s.req || s.usedSprint) && fresh && match.reduce('canSprint', true, p);
        const moving = fresh && (s.moved || flatSpeed(p) > STAMINA.movingSpeed);
        s.usedSprint = false;
        s.moved = false;
        step(p, want, moving, dt);
      }
    },

    /** Bots: called every tick for each living bot. Returns whether it sprints this tick. */
    canSprint(ok, p) {
      if (!p.bot || !live(p)) return ok;
      const s = p.sta, dt = s.at === null ? 0 : match.time - s.at;
      s.at = match.time;
      const moving = Math.hypot(p.bot.wish.x, p.bot.wish.z) > 0.1;
      return step(p, ok && p.bot.sprint, moving, dt);
    },

    /** People: take the sprint request, and limit the speed to the gear the match honours (leaky bucket of excess metres). */
    moveCheck(ok, p, msg, dist, dt) {
      if (!ok || p.bot || !live(p)) return ok;
      const s = p.sta;
      const req = msg.sp === 1;
      const honoured = canStart(s.st, req && match.reduce('canSprint', true, p), s.mods);
      const limit = (honoured ? SPRINT_SPEED : JOG_SPEED) * getRace(p.race).speed * match.statsOf(p).speed * CLAMP.tolerance;
      const debt = Math.max(0, s.debt + dist - limit * dt);
      if (debt > CLAMP.slack) { stats.rejected++; return false; } // the debt stays: a cheater keeps being held to the limit
      s.req = req;
      if (honoured) s.usedSprint = true;
      if (dist > STAMINA.movingSpeed * Math.max(dt, 0.02)) s.moved = true;
      s.debt = debt;
      return true;
    },

    welcome(p) {
      const mods = modsFor(p.prof, p.race);
      return { mods, max: maxOf(mods) };
    },

    snapshot: (p) => (p.sta && p.alive ? Math.round(p.sta.st.v) : undefined),
  };
}
