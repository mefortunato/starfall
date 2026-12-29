// Pure logic of the commander's war room (DESIGN §17.21), without DOM or three.js so it is tested in tests/war-room-ui.test.js:
// the job cards of a structure, control groups, what a right-click means for selected units, and the advisor's phase and suggestions.

import { STRUCTURES, structureName } from '../../shared/game/data.js';
import { RESEARCH, RESEARCH_IDS, UPGRADES, jobsAt, jobDef, jobName, missingStructures, PRODUCTION, PRODUCTION_TEXT as T } from '../../shared/game/production-data.js';
import { ADVISOR as A, GROUPS } from './war-room-data.js';

/** Is a research done or queued anywhere? st: the `prod` state { done, q, mk, sup }. */
export const isBusy = (st, id) => st.done.includes(id) || st.q.some(([, l]) => l.some((j) => j[0] === `tech.${id}`));

/**
 * The job cards of structure d ({ id, type, progress }): [{ job, name, cost, time, blurb, state, why }].
 * state: 'ok' | 'poor' | 'locked' | 'done' | 'busy'. The match has the last word (systems/production.js check); this mirrors it for display.
 */
export function jobCards(d, st, { team, flux, tech }) {
  const q = st.q.find(([sid]) => sid === d.id)?.[1] ?? [];
  // Of the stronghold's tiers only the next one is a card: a reached tier shows on the building, and III is not offered before II.
  const offered = (job) => { const def = jobDef(job, d.type); return !def.tier || (!st.done.includes(def.key) && (def.after ?? []).every((r) => st.done.includes(r))); };
  return jobsAt(d.type).filter(offered).map((job) => {
    const def = jobDef(job, d.type), card = { job, name: jobName(job, d.type, team), cost: def.cost, time: def.time, blurb: def.blurb, supply: def.supply ?? 0, state: 'ok', why: null };
    const lock = (state, why) => { card.state = state; card.why = why; return card; };
    if (def.kind === 'research' && st.done.includes(def.key)) return lock('done', null);
    if (def.kind === 'research' && isBusy(st, def.key)) return lock('busy', null);
    if (def.kind === 'upgrade' && st.mk.some(([sid]) => sid === d.id)) return lock('done', null);
    if (def.kind === 'upgrade' && q.some((j) => j[0] === 'mk2')) return lock('busy', null);
    if (d.progress < 1) return lock('locked', T.building);
    const need = missingStructures(def, tech, team);
    if (need) return lock('locked', T.needs(need));
    const after = (def.after ?? []).filter((r) => !st.done.includes(r));
    if (after.length) return lock('locked', T.needs(after.map((r) => RESEARCH[r].names[team]).join(', ')));
    if (def.group && RESEARCH_IDS.some((r) => r !== def.key && RESEARCH[r].group === def.group && isBusy(st, r))) return lock('locked', T.exclusive);
    if (q.length >= PRODUCTION.queue) return lock('locked', T.full);
    if (def.supply && st.sup[0] + def.supply > st.sup[1]) return lock('locked', T.supply(def.supply));
    return flux < def.cost ? lock('poor', T.poor(def.cost)) : card;
  });
}

/** Control groups 1..GROUPS of unit numbers. set replaces; get drops the dead (alive: a test on the number). */
export function makeGroups() {
  const g = new Map();
  return {
    set(i, nums) { if (i >= 1 && i <= GROUPS) g.set(i, [...nums]); },
    get(i, alive) { const l = (g.get(i) ?? []).filter(alive); g.set(i, l); return l; },
    of(num) { return [...g].filter(([, l]) => l.includes(num)).map(([i]) => i); },
  };
}

/** What a right-click orders the selected units: enemy id: attack; friend id: escort; ground: advance (Shift: move). null: nothing there. */
export function smartOrder({ enemy = null, friend = null, ground = null, shift = false }) {
  if (enemy) return { k: 'attack', id: enemy };
  if (friend) return { k: 'escort', id: friend };
  return ground ? { k: shift ? 'move' : 'advance', x: Math.round(ground.x * 10) / 10, z: Math.round(ground.z * 10) / 10 } : null;
}

/**
 * The advisor. s: { time, team, flux, tech (Set), own: [{ id, type, progress, far (m from home) }], prod (the `prod` state), haulers, haulerCap, wells (free, known),
 *   units, idle (unit count without an order), crawlers, star ({ in } | { rocks } | null), assault ({ ph, ready }), foeKnown }.
 * Returns { phase, tips: [{ id, text, act }] }, act one of { hire } | { place: type } | { select: sid } | { star } | { assault } | { units } | null.
 */
export function advise(s) {
  const tips = [], own = s.own, count = (t) => own.filter((x) => x.type === t).length, done = (t) => own.filter((x) => x.type === t && x.progress >= 1);
  const name = (t) => structureName(t, s.team), tip = (id, text, act = null) => tips.push({ id, text, act });
  const lacks = (t) => !count(t) && (STRUCTURES[t].req ?? []).every((r) => s.tech.has(r));
  const jobs = own.flatMap((d) => jobCards(d, s.prod, s).map((c) => ({ ...c, sid: d.id, type: d.type })));
  const queued = (sid) => s.prod.q.some(([id]) => id === sid);
  const offer = (test) => jobs.find((c) => c.state === 'ok' && !queued(c.sid) && test(c));

  const command = s.prod.done.includes('command');
  const phase = command && s.tech.has('siege') ? 'war' : count('extractor') >= A.extractors && (count('armory') || count('nanolab')) ? 'tech' : 'economy';

  if (s.star?.in !== undefined) tip('star', `Starfall in ${s.star.in} s: move Haulers and an escort there`, { star: true });
  else if (s.star?.rocks) tip('star', 'Starfall ore is on the ground: send Haulers', { star: true });
  if (s.assault.ph === 1) tip('go', 'The assault is gathering. Press M to send it in early', { assault: true });

  const outposts = done('beacon').filter((x) => x.far >= A.minHomeDist);
  if (phase === 'war' && s.assault.ph === 0 && s.assault.ready <= s.time && outposts.length) tip('assault', 'Your soldiers are ready: call an assault (M)', { assault: true });

  if (s.haulers < Math.min(A.haulers, s.haulerCap)) tip('haulers', `Hire Haulers (${s.haulers} working): they gather and build`, { hire: true });
  if (count('extractor') < (phase === 'economy' ? A.extractors : A.extractors + 3) && s.wells > 0) tip('extractor', `Free wells in reach: claim one with the ${name('extractor')}`, { place: 'extractor' });
  for (const t of ['armory', 'works', 'nanolab', 'siege']) if (lacks(t) && (t === 'armory' || phase !== 'economy' || count('armory'))) { tip(t, `Build the ${name(t)}: ${WHY[t]}`, { place: t }); break; }
  if (s.time > A.relayAt && !own.some((x) => x.type === 'beacon' && x.far >= A.minHomeDist)) tip('relay', `Build a ${name('beacon')} far forward: more territory, supply and a place to launch assaults`, { place: 'beacon' });

  const tech = offer((c) => c.job.startsWith('tech.'));
  if (tech) tip('research', `Research ${tech.name}: ${lower(tech.blurb)}`, { select: tech.sid });
  const train = offer((c) => c.job.startsWith('train.'));
  if (train) tip('train', `Supply is free (${s.prod.sup[0]}/${s.prod.sup[1]}): train a ${train.name}`, { select: train.sid });
  if (!s.foeKnown && s.units) tip('scout', 'The enemy base is not found yet: send a scout', { units: true });
  if (s.idle > 1 && phase === 'war') tip('idle', `${s.idle} units stand idle: escort, guard an outpost or hunt their Haulers`, { units: true });
  const mk = offer((c) => c.job === 'mk2' && (c.type === 'extractor' || c.type === 'beacon'));
  if (mk) tip('mk2', `Upgrade a ${name(mk.type)} to ${mk.name}: ${lower(UPGRADES[mk.type].blurb)}`, { select: mk.sid });
  if (s.flux > A.fluxIdle && !tips.length) tip('flux', `${Math.floor(s.flux)} flux unspent: add turrets at your outposts`, { place: 'sentry' });
  return { phase, tips: tips.slice(0, A.show) };
}
const WHY = { armory: 'better guns and unit plating', works: 'it trains units you command yourself', nanolab: 'Deep Scan and base upgrades', siege: 'Siege Crawlers and Blackout' };
const lower = (t) => t[0].toLowerCase() + t.slice(1).replace(/\.$/, '');
