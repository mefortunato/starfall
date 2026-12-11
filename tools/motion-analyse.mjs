// M.2 step 1 (second diagnosis), browser-free half: runs the pure client code (client/src/locomotion.js,
// client/src/interp.js) in Node to measure what the browser capture cannot sweep cheaply.
//   1. frame rate: the same jog / sprint at fixed 144, 60, 30, 20 fps and at a hitching 60 fps (gait phase, rhythm, slide)
//   2. others' view: a steady jog sent as 20 Hz snapshots under three arrival models (ideal = stamped with server time,
//      online = latency jitter, solo = the in-page Match on setInterval), stamped with the server time as game.js does since M.3a (--arrival-stamp: the old way, on arrival), played
//      back through SnapshotBuffer at 60 Hz into Locomotion: speed-estimate noise, cadence, phase, foot slide
//   3. bots: a real headless AI match (shared Match, seed 7), every bot's 20 Hz stream for minutes 3-8, played back the
//      same way: how often bodies change direction, run backwards or sideways, jump, start and stop.
// Leg dimensions come from artifacts/stepM2/v2/proportions.json (written by tools/motion-capture.mjs).
// Usage: node tools/motion-analyse.mjs [--out artifacts/stepM2/v2] [--seed 7] [--minutes 8]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Locomotion } from '../client/src/locomotion.js';
import { SnapshotBuffer, ServerClock } from '../client/src/interp.js';
import { moveBody } from '../shared/game/physics.js';
import { RACES } from '../shared/races.js';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ARRIVAL_STAMP = args.includes('--arrival-stamp');   // the pre-M.3a behaviour, for comparison
const out = path.resolve(root, opt('out', 'artifacts/stepM2/v2'));
const seed = Number(opt('seed', 7)), minutes = Number(opt('minutes', 8));
const props = JSON.parse(fs.readFileSync(path.join(out, 'proportions.json'), 'utf8'));
const DIMS = Object.fromEntries(props.map((p) => [p.race, p.dims]));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const r = (x, n = 2) => (Number.isFinite(x) ? +x.toFixed(n) : null);
function rng(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lines = [];
const log = (s = '') => { lines.push(s); console.log(s); };

/** Gait events of a Locomotion run: lift-offs per leg (time), planted-foot slide (m) and distance. */
function tracker(L) {
  const st = { prev: [true, true], lifts: [[], []], lands: [[], []], anchors: [null, null], slide: 0 };
  return {
    step(t) {
      for (let i = 0; i < 2; i++) {
        const g = L.legs[i];
        if (st.prev[i] && !g.planted) st.lifts[i].push(t);
        if (!st.prev[i] && g.planted) st.lands[i].push(t);
        st.prev[i] = g.planted;
      }
    },
    result(from) {
      const a = st.lifts[0].filter((t) => t >= from), b = st.lifts[1].filter((t) => t >= from);
      const cyc = (a[a.length - 1] - a[0]) / (a.length - 1);
      const ph = b.map((tb) => { const ta = a.filter((t) => t <= tb).pop(); return ta === undefined ? null : ((tb - ta) / cyc) * 360; }).filter((x) => x != null);
      const tds = [...st.lands[0].filter((t) => t >= from).map((t) => ({ t, s: 0 })), ...st.lands[1].filter((t) => t >= from).map((t) => ({ t, s: 1 }))].sort((p, q) => p.t - q.t);
      const iv = [[], []];
      for (let i = 1; i < tds.length; i++) if (tds[i].s !== tds[i - 1].s) iv[tds[i - 1].s].push(tds[i].t - tds[i - 1].t);
      const all = [...iv[0], ...iv[1]], run = all.filter((x) => x <= 0.8);   // runCV: only the steps of continuous running (a pause is not an irregular step)
      return { cycleS: r(cyc, 3), liftPhaseDeg: Math.round(mean(ph)), phaseStd: Math.round(std(ph)), rhythm: r(Math.min(mean(iv[0]), mean(iv[1])) / Math.max(mean(iv[0]), mean(iv[1]))), stepIntervalCV: r(std(all) / mean(all)), runCV: r(std(run) / mean(run)), runSteps: run.length };
    },
  };
}

// ------------------------------------------------------------------ 1. frame rate
log('1. FRAME RATE (my own body, real positions; jog then sprint, Terran and Kestrel)');
log('race     gear    fps        cycle  liftPhase(+-sd) rhythm stepCV');
for (const race of ['terran', 'kestrel']) {
  for (const sprint of [false, true]) {
    for (const mode of ['144', '60', '30', '20', '60-hitch']) {
      const L = new Locomotion(DIMS[race], race), T = tracker(L), R = RACES[race];
      const rand = rng(11);
      const b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
      let t = 0;
      while (t < 8) {
        let dt = mode === '60-hitch' ? (rand() < 1 / 30 ? 0.05 + rand() * 0.05 : 1 / 60 + (rand() - 0.5) * 0.004) : 1 / Number(mode);
        t += dt;
        moveBody(b, 0, 1, sprint, false, dt, R, { heightAt: () => 0 }, null);
        L.update(dt, { x: b.pos.x, y: 0, z: b.pos.z, aim: 0, airborne: false, vy: 0 });
        T.step(t);
      }
      const m = T.result(3);
      log(`${race.padEnd(8)} ${(sprint ? 'sprint' : 'jog').padEnd(7)} ${mode.padEnd(10)} ${m.cycleS}  ${m.liftPhaseDeg} (+-${m.phaseStd})       ${m.rhythm}   ${m.stepIntervalCV}`);
    }
  }
}

// ------------------------------------------------------------------ 2. arrival models
function arrivals(ts, model, s) {
  const rand = rng(s);
  if (model === 'ideal') return ts.map((t) => t + 40);
  if (model === 'online') {
    const a = ts.map((t) => { const g = (rand() + rand() + rand() - 1.5) * 10; return t + 40 + Math.abs(g) + (rand() < 1 / 12 ? 40 + rand() * 50 : 0); });
    for (let i = 1; i < a.length; i++) a[i] = Math.max(a[i], a[i - 1] + 1);
    return a;
  }
  // solo: see tools/motion-capture-page.js arrivalTimes (frames busy 9-14 ms of every 16.7, 1 in 40 hitches 45-90 ms)
  const busy = [];
  for (let ft = ts[0] - 100; ft < ts[ts.length - 1] + 1000; ft += 1000 / 60) busy.push([ft, ft + 9 + rand() * 5 + (rand() < 1 / 40 ? 45 + rand() * 45 : 0)]);
  let bi = 0;
  const free = (t) => { while (bi < busy.length && busy[bi][1] <= t) bi++; return bi < busy.length && t >= busy[bi][0] ? busy[bi][1] : t; };
  const o = [];
  let sched = ts[0], last = ts[0], acc = 0;
  while (o.length < ts.length) {
    sched += 25;
    const fire = Math.max(free(sched), last);
    acc = Math.min(acc + (fire - last), 500); last = fire;
    for (let n = 0; acc >= 50 && (n < 2 || acc >= 150) && o.length < ts.length; n++) { acc -= 50; o.push(fire); }
    if (fire > sched) sched = fire - ((fire - sched) % 25);
  }
  return o;
}

/** Play a list of 20 Hz states {t (ms), x, y, z, r, a} through SnapshotBuffer (stamped on arrival) into Locomotion. */
function playback(race, snaps, model, s, from = 2000) {
  const arr = arrivals(snaps.map((q) => q.t), model, s);
  const buf = new SnapshotBuffer(), clock = new ServerClock(), L = new Locomotion(DIMS[race], race), T = tracker(L);
  let k = 0;
  const sp = [], gap = [];
  let pulls = 0, prevStep = 0, xPrev = null;
  const end = snaps[snaps.length - 1].t;
  for (let now = snaps[0].t; now < end; now += 1000 / 60) {
    while (k < snaps.length && arr[k] <= now) { if (k) gap.push(arr[k] - arr[k - 1]); buf.push(ARRIVAL_STAMP ? arr[k] : clock.stamp(snaps[k].t, arr[k]), snaps[k], arr[k]); k++; }
    const q = buf.sample(now);
    if (!q) continue;
    L.update(1 / 60, { x: q.x, y: q.y, z: q.z, aim: q.r, airborne: q.a === 3 });
    T.step(now / 1000);
    if (now >= from) { sp.push(L.speed); if (xPrev) { const v = Math.hypot(q.x - xPrev[0], q.z - xPrev[1]) * 60; if (v < 0.5 && L.speed > 3) pulls++; } }
    xPrev = [q.x, q.z];
  }
  void prevStep;
  return { ...T.result(from / 1000), speedMean: r(mean(sp)), speedStd: r(std(sp)), speedMin: r(Math.min(...sp)), speedMax: r(Math.max(...sp)), gapStd: r(std(gap), 1), gapMax: Math.round(Math.max(...gap)), stalls: pulls };
}

log('');
log('2. OTHERS\' VIEW: a steady jog sent as 20 Hz snapshots, stamped with arrival time (game.js), played at 60 Hz');
log('race     model   arrival-gap sd/max(ms)  locoSpeed mean sd [min,max]   cycle  liftPhase(+-sd) rhythm stepCV  frames drawn standing still while running');
for (const race of ['terran', 'graven', 'lumen', 'kestrel']) {
  const R = RACES[race];
  const b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
  const snaps = [];
  for (let k = 0; k < 200; k++) { moveBody(b, 0, 1, false, false, 0.05, R, { heightAt: () => 0 }, null); snaps.push({ t: k * 50, x: Math.round(b.pos.x * 100) / 100, y: 0, z: Math.round(b.pos.z * 100) / 100, r: 0, a: 2 }); }
  for (const model of ['ideal', 'online', 'solo']) {
    const m = playback(race, snaps, model, 5);
    log(`${race.padEnd(8)} ${model.padEnd(7)} ${String(m.gapStd).padStart(5)} / ${String(m.gapMax).padEnd(4)}             ${m.speedMean} ${m.speedStd} [${m.speedMin}, ${m.speedMax}]   ${m.cycleS}  ${m.liftPhaseDeg} (+-${m.phaseStd})     ${m.rhythm}   ${m.stepIntervalCV}   ${m.stalls}`);
  }
}

// ------------------------------------------------------------------ 3. bots in a real match
log('');
log(`3. BOTS (headless Match seed ${seed}, 5v5, minutes 3-${minutes}; 20 Hz streams as a client sees them)`);
const match = new Match({ seed, soldiers: 5, skill: 0.5, settings: { gearBudget: 0, workers: true }, systems: [...SYSTEMS], log: () => {} });
const streams = new Map();
const total = minutes * 60 * 20;
for (let i = 0; i < total; i++) {
  match.tick(0.05);
  if (i < 3 * 60 * 20) continue;
  for (const p of match.players.values()) {
    if (!p.bot || p.role !== 'soldier') continue;
    if (!streams.has(p.id)) streams.set(p.id, { race: p.race, s: [] });
    const S = streams.get(p.id).s;
    if (!p.alive) { if (S.length && !S[S.length - 1].dead) S.push({ dead: true }); continue; }
    S.push({ t: i * 50, x: Math.round(p.pos.x * 100) / 100, y: Math.round(p.pos.y * 100) / 100, z: Math.round(p.pos.z * 100) / 100, r: Math.round(p.yaw * 100) / 100 + Math.PI, a: p.anim });
  }
}
// motion statistics from the raw server stream (no client)
const agg = { sec: 0, moving: 0, fwd: 0, side: 0, back: 0, air: 0, jumps: 0, flips: 0, starts: 0, aimSwing: 0 };
for (const { s } of streams.values()) {
  let prevDir = null, wasMoving = false, wasAir = false, dirT = 0;
  for (let i = 1; i < s.length; i++) {
    const A = s[i - 1], B = s[i];
    if (A.dead || B.dead) { prevDir = null; continue; }
    agg.sec += 0.05;
    const vx = (B.x - A.x) / 0.05, vz = (B.z - A.z) / 0.05, v = Math.hypot(vx, vz);
    if (B.a === 3) { agg.air += 0.05; if (!wasAir) agg.jumps++; }
    wasAir = B.a === 3;
    agg.aimSwing += Math.abs(Math.atan2(Math.sin(B.r - A.r), Math.cos(B.r - A.r)));
    if (v > 2) {
      agg.moving += 0.05;
      if (!wasMoving) agg.starts++;
      const dir = Math.atan2(vx, vz), rel = Math.abs(Math.atan2(Math.sin(dir - B.r), Math.cos(dir - B.r)));
      if (rel < Math.PI / 4) agg.fwd += 0.05; else if (rel > Math.PI * 3 / 4) agg.back += 0.05; else agg.side += 0.05;
      if (prevDir !== null && dirT < 0.6 && Math.abs(Math.atan2(Math.sin(dir - prevDir), Math.cos(dir - prevDir))) > Math.PI * 0.6) agg.flips++;
      if (prevDir === null || Math.abs(Math.atan2(Math.sin(dir - prevDir), Math.cos(dir - prevDir))) > 0.3) { prevDir = dir; dirT = 0; } else dirT += 0.05;
      wasMoving = true;
    } else wasMoving = false;
  }
}
const mins = agg.sec / 60;
log(`bot-seconds alive ${Math.round(agg.sec)}; moving >2 m/s ${r(agg.moving / agg.sec)} of the time: forward ${r(agg.fwd / agg.moving)}, sideways ${r(agg.side / agg.moving)}, backwards ${r(agg.back / agg.moving)} (of moving time)`);
log(`per bot-minute: ${r(agg.jumps / mins, 1)} jumps (airborne ${r(agg.air / agg.sec)} of the time), ${r(agg.starts / mins, 1)} starts from standing, ${r(agg.flips / mins, 1)} direction reversals (>108 deg within 0.6 s of the last change), aim turns ${Math.round(agg.aimSwing / mins * 57.3)} deg`);
// client playback of three bot streams: gait quality as seen through interp under each arrival model
log('playback of the longest 3 bot streams (60 s each): loco speed noise and gait regularity while running');
const longest = [...streams.values()].map((x) => ({ race: x.race, s: x.s.slice(0, 1200).filter((q) => !q.dead) })).sort((a, b) => b.s.length - a.s.length).slice(0, 3);
for (const st of longest) {
  for (const model of ['ideal', 'solo']) {
    const m = playback(st.race, st.s, model, 9, st.s[0].t + 1000);
    log(`  ${st.race.padEnd(8)} ${model.padEnd(6)} loco speed sd ${m.speedStd} max ${m.speedMax}; cycle ${m.cycleS}; liftPhase ${m.liftPhaseDeg} +-${m.phaseStd}; stepCV ${m.stepIntervalCV}; runCV ${m.runCV} over ${m.runSteps} steps`);
  }
}
fs.writeFileSync(path.join(out, 'analyse.txt'), lines.join('\n') + '\n');
