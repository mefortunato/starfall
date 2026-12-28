// Works out how a real arm holds every pose of the blade moves, and writes the joints to client/src/blade-arms-data.js. Run it after changing a pose in
// client/src/blade-moves-data.js (tests/blade-arms.test.js says when that was forgotten).
//
// For each pose it looks for the elbow, the roll of the forearm, the bend of the wrist and the slant of the handle in the fist that bring grip and blade
// closest to where the pose wants them while every joint stays in the range of LIMITS, the arm stays out of the chest and the next pose is
// near. Where an arm cannot do what the pose asks, the grip gives way a few centimetres or the blade a few degrees. `--report` lists how far.
import fs from 'node:fs';
import * as THREE from 'three';
import { body } from '../tests/helpers/soldier-rig.js';
import { BLADE_SETS, OFF_HOLDS } from '../client/src/blade-moves-data.js';
import { bladeTurn, edgeUp, poseHash } from '../client/src/blade-pose.js';
import { hangOf, bendArm, handAngles, chestTurn, secondHand } from '../client/src/arm-pose.js';
import { gripTarget } from '../client/src/hands.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';
import { VIEW, VIEW_BLADE_ARMS, WEAPON_SIZE, KIND_OF } from '../client/src/arsenal-data.js';

const DEG = Math.PI / 180, V = (a = [0, 0, 0]) => new THREE.Vector3(...a), Q = () => new THREE.Quaternion(), report = process.argv.includes('--report');
/** Degrees: [least, easy from, easy to, most]. The outer pair is what an arm with a weapon in the fist can do, the inner one where it likes to be. */
const LIMITS = { flex: [-48, -32, 10, 28], radial: [-30, -20, 10, 18], roll: [-78, -55, 55, 74], slant: [-11, 0, 22, 32] };
/** The same at the moment of the blow: the wrist stands behind it. */
const AT_BLOW = { ...LIMITS, flex: [-48, -16, 10, 28], radial: [-30, -14, 10, 18] };
/** How the stance clip holds the chest, which the poses' own yaw and lean come on top of (measured on the rig). */
const REST = { yaw: -0.22, lean: 0.30 };
/** The trunk that arms keep out of, about the chest joint (m): half width, half depth, middle forward; the head's middle and radius. */
const TRUNK = { x: 0.235, z: 0.205, at: 0.04, low: -0.42, high: 0.22, head: [0, 0.47, 0.09], r: 0.20 };

const near = (v, [lo, a, b, hi]) => { const soft = Math.max(0, a - v, v - b) * DEG, hard = Math.max(0, lo - v, v - hi) * DEG; return 3 * soft * soft + 160 * hard * hard; };

/** First person: how far the elbow `e` stands inside the picture (0: out of it, below or to the side), for a 75 degree view of 16:9. The cut upper arm must not be seen. */
const seen = (e) => (e.z <= 0.02 ? 0 : Math.max(0, Math.min(e.y / e.z + 0.95, 1.46 - Math.abs(e.x) / e.z)));

/** First person: how nearly the forearm `f` lies along the line that its own roll is counted from (0: well off it), where a roll means nothing. */
const lost = (f, h) => Math.max(0, Math.abs(f.dot(hangOf(h))) - 0.86);

/** First person: how far (m) the elbow of the left (`side` 1) or right (-1) arm has come over to the other half of the picture. */
const across = (e, side) => Math.max(0, 0.04 - e.x * side);

/** How far (m) the wrist is beyond where the elbow of arm `h` still keeps its least bend: a straight elbow looks locked, and has nothing left to give at the blow. */
const BENT = 30 * DEG, locked = (h, S, w) => Math.max(0, w.distanceTo(S) - Math.sqrt(h.a ** 2 + h.b ** 2 + 2 * h.a * h.b * Math.cos(BENT)));

/** Downhill simplex. */
function minimise(f, x0, step, tries) {
  const n = x0.length; let S = [x0, ...x0.map((_, i) => x0.map((x, k) => x + (k === i ? step[k] : 0)))].map((x) => ({ x, f: f(x) }));
  for (let t = 0; t < tries; t++) {
    S.sort((a, b) => a.f - b.f); if (S[n].f - S[0].f < 1e-9) break;
    const c = x0.map((_, k) => S.slice(0, n).reduce((s, p) => s + p.x[k], 0) / n), to = (u) => { const x = c.map((v, k) => v + u * (S[n].x[k] - v)); return { x, f: f(x) }; };
    const r = to(-1); if (r.f < S[0].f) { const e = to(-2); S[n] = e.f < r.f ? e : r; } else if (r.f < S[n - 1].f) S[n] = r;
    else { const k = to(r.f < S[n].f ? -0.5 : 0.5); if (k.f < Math.min(r.f, S[n].f)) S[n] = k; else S = S.map((p, i) => { if (!i) return p; const x = p.x.map((v, j) => (v + S[0].x[j]) / 2); return { x, f: f(x) }; }); }
  }
  return S.sort((a, b) => a.f - b.f)[0];
}

const c = await body('blade');
const at = (o) => { const p = V(); for (let b = o; b?.isBone; b = b.parent) p.add(b.position); return p; };
const restOf = (() => { c.q.skeleton.bones.forEach((b) => b.quaternion.identity()); return at(c.q.chest); })();
const H = Object.fromEntries(['r', 'l'].map((s) => { const h = c.q.hands[s]; return [s, { ...h, bones: null, poses: null, side: s, body: h.body, shoulder: at(c.q.bones.get(`upperarm_${s}`)).sub(restOf) }]; }));
const holds = {}; for (const U of UNIT_TIERS) { await body(U.weapon); holds[U.look] = c.holds.right; }

/** How deep a forearm from `e` to `w` with its hand goes into the trunk or the head (0: clear). */
function inside(e, w, hand, turn) {
  let s = 0; const p = V(), i = turn.clone().invert(), tip = w.clone().addScaledVector(hand, 0.10);
  for (let k = 0; k <= 5; k++) {
    if (k < 5) p.lerpVectors(e, w, k / 4); else p.copy(tip);
    p.applyQuaternion(i);
    if (p.y > TRUNK.low && p.y < TRUNK.high) s += Math.max(0, 1 - Math.hypot(p.x / TRUNK.x, (p.z - TRUNK.at) / TRUNK.z)) ** 2;
    s += Math.max(0, 1 - p.distanceTo(V(TRUNK.head)) / TRUNK.r) ** 2;
  }
  return s;
}

/** The right arm for one pose: `want` { pos, q (of the weapon), S, turn, pole | fore, strict: the blow falls here }, `prev` the solved pose before it. */
function solveRight(want, hold, size, prev) {
  const h = H.r, d = V([0, 0, -1]).applyQuaternion(want.q), a = V([0, 1, 0]).applyQuaternion(want.q), b = V([1, 0, 0]).applyQuaternion(want.q), view = !!want.fore;
  const limits = want.strict ? AT_BLOW : LIMITS;
  const make = ([e1, e2, spin, slant, x, y, z, t1, t2, flare = 0]) => {
    h.flare = Math.min(1, Math.max(0, flare));
    const dir = d.clone().addScaledVector(a, t1).addScaledVector(b, t2).normalize(), q = want.q.clone().premultiply(Q().setFromUnitVectors(d, dir)).premultiply(Q().setFromAxisAngle(dir, spin)), pos = want.pos.clone().add(V([x, y, z]).multiplyScalar(0.1));
    const g = gripTarget(h, hold, pos, q, size, slant); let A, pole;
    if (view) { const n = Math.abs(want.fore.y) < 0.9 ? V([0, 1, 0]) : V([1, 0, 0]), u = n.clone().cross(want.fore).normalize(), w = want.fore.clone().cross(u); pole = want.fore.clone().addScaledVector(u, e1).addScaledVector(w, e2).normalize(); A = bendArm(h, want.S, g.wrist, null, pole); } else {
      const along = g.wrist.clone().sub(want.S).normalize(); pole = want.pole.clone().addScaledVector(along, -want.pole.dot(along)).normalize().applyAxisAngle(along, e1); A = bendArm(h, want.S, g.wrist, pole);
    }
    const J = handAngles(h, A.q.clone().invert().multiply(g.q));
    return { ...J, slant, pole, flare: view ? h.flare : 0, arm: g.wrist.clone().sub(want.S), A, pos, q, dir, hand: h.along.clone().applyQuaternion(g.q), wrist: g.wrist };
  };
  const cost = (x) => {
    const o = make(x); let s = 0;
    for (const k of ['flex', 'radial', 'roll', 'slant']) s += near(o[k] / DEG, limits[k]);
    if (view) s += 4 * Math.max(0, -x[9], x[9] - 1) ** 2 + 0.02 * x[9] ** 2;
    s += (want.strict ? 1.6 : 0.5) * (1 - Math.cos(x[2])) + (want.strict ? 0.9 : 0.5) * (x[4] ** 2 + x[5] ** 2 + x[6] ** 2) + (want.strict ? 24 : 8) * (x[7] ** 2 + x[8] ** 2);
    s += view ? 0.35 * (x[0] ** 2 + x[1] ** 2) + 70 * seen(o.A.elbow) ** 2 + 400 * lost(o.pole, h) ** 2 + 60 * across(o.A.elbow, -1) ** 2 : 900 * locked(h, want.S, o.wrist) ** 2 + 0.35 * (1 - Math.cos(x[0])) + 30 * inside(o.A.elbow, o.wrist, o.hand, want.turn);
    if (!view) s += 2 * Math.max(0, o.A.elbow.y - want.S.y - 0.10) ** 2 * 10;
    for (const p of prev) s += (view ? 0.45 : 0.20) * (o.roll - p.roll) ** 2 + (view ? 0.15 * (o.flare - p.flare) ** 2 : 0) + (view ? 0.5 : 0.25) * (1 - o.pole.dot(p.pole));
    return s;
  };
  let best = null;
  for (const spin of [0, 0.8, -0.8, 1.6, -1.6]) for (const e of view ? [0] : [0, 0.8, -0.8]) for (const sl of [0.1]) {
    const r = minimise(cost, [e, 0, spin, sl, 0, 0, 0, 0, 0, ...(view ? [0.3] : [])], [0.3, 0.3, 0.4, 0.2, 0.3, 0.3, 0.3, 0.1, 0.1, ...(view ? [0.3] : [])], 900); if (!best || r.f < best.f) best = r;
  }
  best = minimise(cost, best.x, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.05, 0.05, ...(view ? [0.1] : [])], 1500);
  return { ...make(best.x), cost: best.f, give: Math.hypot(best.x[4], best.x[5], best.x[6]) * 10, off: d.angleTo(make(best.x).dir) / DEG, seen: view ? seen(make(best.x).A.elbow) : 0 };
}

/** The left hand on the weapon that the right arm holds now. */
function solveLeft(R, hold, size, S, pole, fore, turn, prev) {
  const h = H.l, view = !!fore, flare = view && hold.flat ? 1 : 0; h.flare = flare;
  const make = ([e1, e2, spin, slant]) => {
    const g = secondHand(h, hold, R.pos, R.q, size, spin, slant); let A, p;
    if (view) { const u = V([0, 1, 0]).cross(fore).normalize(), w = fore.clone().cross(u); p = fore.clone().addScaledVector(u, e1).addScaledVector(w, e2).normalize(); A = bendArm(h, S, g.wrist, null, p); } else {
      const along = g.wrist.clone().sub(S).normalize(); p = pole.clone().addScaledVector(along, -pole.dot(along)).normalize().applyAxisAngle(along, e1); A = bendArm(h, S, g.wrist, p);
    }
    return { ...handAngles(h, A.q.clone().invert().multiply(g.q)), slant, spin, flare, pole: p, A, wrist: g.wrist, hand: h.along.clone().applyQuaternion(g.q) };
  };
  const cost = (x) => {
    const o = make(x); let s = 0;
    for (const k of ['flex', 'radial', 'roll']) s += near(o[k] / DEG, LIMITS[k]);
    if (!hold.flat) s += near(o.slant / DEG, LIMITS.slant); else s += 0.1 * x[2] ** 2;
    s += (view ? 0.25 * (x[0] ** 2 + x[1] ** 2) + 70 * seen(o.A.elbow) ** 2 + 400 * lost(o.pole, h) ** 2 + 60 * across(o.A.elbow, 1) ** 2 : 60 * o.A.far ** 2 + 0.35 * (1 - Math.cos(x[0])) + 30 * inside(o.A.elbow, o.wrist, o.hand, turn));
    for (const p of prev) s += 0.7 * (o.roll - p.roll) ** 2 + 0.3 * ((o.flex - p.flex) ** 2 + (o.radial - p.radial) ** 2) + (view ? 0.8 : 0.3) * (1 - o.pole.dot(p.pole));
    return s;
  };
  let best = null;
  for (const spin of [0, 1, -1, 2, -2, 3]) for (const e of view ? [0, 0.5, -0.5] : [0, 0.9, -0.9]) { const r = minimise(cost, [e, 0, spin, 0.1], [0.3, 0.3, 0.4, 0.2], 600); if (!best || r.f < best.f) best = r; }
  const o = make(best.x); if (prev[0]) o.spin = prev[0].spin + Math.atan2(Math.sin(o.spin - prev[0].spin), Math.cos(o.spin - prev[0].spin));
  return { ...o, cost: best.f };
}

const half = (v) => V([-v[0], v[1], -v[2]]), r4 = (x) => +x.toFixed(4), L3 = (v) => v.toArray().map(r4), rows = [];
const RELAXED = { pole: V([0.62, -0.6, -0.5]).normalize(), spin: 0, slant: 0.1, roll: 0.35, flex: 0.1, radial: -0.05 };
/** `to`: the pose the arm goes to next when that is known already (the stance at the end of a move). */
function solvePose(set, side, id, k, up, prev, to) {
  const kind = KIND_OF[UNIT_TIERS.find((u) => u.look === set).weapon], view = side === 'view', size = view ? 1 : WEAPON_SIZE, vs = VIEW[kind].scale, strict = /\b1$/.test(id), want = { q: bladeTurn(k.dir, up), strict };
  let S, SL, turn = Q();
  if (view) { want.pos = half(k.pos).divideScalar(vs); want.q.premultiply(Q().setFromAxisAngle(V([0, 1, 0]), Math.PI)); want.fore = half(k.fore).normalize(); const s = VIEW_BLADE_ARMS.shoulder; S = half(s).divideScalar(vs); SL = half([-s[0], s[1], s[2]]).divideScalar(vs); } else {
    turn = chestTurn(k.yaw || 0, k.lean || 0, k.tilt || 0, REST); S = H.r.shoulder.clone().applyQuaternion(turn); SL = H.l.shoulder.clone().applyQuaternion(turn); want.pos = V(k.pos);
    const high = Math.min(1, Math.max(0, k.pos[1] * 2.2)); want.pole = V([-0.75 - high * 0.4 + (k.elbow || 0) * 1.5, -1 + high * 0.9, -0.35 + high * 0.2]).normalize();
  }
  Object.assign(want, { S, turn });
  const R = solveRight(want, holds[set], size, [prev?.R, to?.R].filter(Boolean)), names = BLADE_SETS[set].hold || { grip: 'grip', brace: 'brace' };
  const out = { arm: L3(R.arm), pole: L3(R.pole), roll: r4(R.roll), flex: r4(R.flex), radial: r4(R.radial), slant: r4(R.slant), flare: r4(R.flare) };
  let L = prev?.L ? { ...prev.L } : { ...RELAXED, ...(view && { pole: V([-0.2, 0.6, 0.77]).normalize() }) }, note = '';
  if (typeof k.off === 'string') {
    const high = Math.max(0, Math.min(1, (k.pos[1] || 0) * 2.2)), f = view && V([-want.fore.x, want.fore.y, want.fore.z]);
    L = solveLeft(R, OFF_HOLDS[names[k.off]], size, SL, V([0.8, -1 + high, 0]).normalize(), f, turn, [prev?.L, to?.L].filter((p) => p?.held && p.flat === !!OFF_HOLDS[names[k.off]].flat)); L.held = true; L.flat = !!OFF_HOLDS[names[k.off]].flat;
    out.off = L3(view ? L.wrist.clone().sub(SL) : L.wrist); note = ` L flex ${Math.round(L.flex / DEG)} rad ${Math.round(L.radial / DEG)} roll ${Math.round(L.roll / DEG)} far ${(L.A.far * 100).toFixed(0)} cost ${L.cost.toFixed(2)}`;
  } else out.off = [0, 0, 0];
  Object.assign(out, { poleL: L3(L.pole), spinL: r4(L.flat ? 0 : L.spin), flatL: r4(L.flat ? L.spin : 0), slantL: r4(L.slant), rollL: r4(L.roll), flexL: r4(L.flex), radialL: r4(L.radial), flareL: L.flare || 0 });
  rows.push(`${`${set}/${side} ${id}`.padEnd(26)} flex ${String(Math.round(R.flex / DEG)).padStart(4)} rad ${String(Math.round(R.radial / DEG)).padStart(4)} roll ${String(Math.round(R.roll / DEG)).padStart(4)} slant ${String(Math.round(R.slant / DEG)).padStart(3)} | grip off ${R.give.toFixed(1)} cm, blade ${R.off.toFixed(0)} deg, cost ${R.cost.toFixed(2)}${R.seen > 0.05 ? ` SEEN ${R.seen.toFixed(2)}` : ''}${note}`);
  return { out, R, L, hold: k.off };
}

const keysOut = {};
for (const [set, D] of Object.entries(BLADE_SETS)) for (const side of ['body', 'view']) {
  const S = D[side], one = (id, prev) => solvePose(set, side, id, S[id], S[id].up, prev), ready = one('ready'), J = { ready: ready.out, guard: one('guard', ready).out, stagger: [], moves: {} };
  for (let i = 0, prev = ready; i < S.stagger.length; i++) { const k = S.stagger[i]; prev = solvePose(set, side, `stagger ${k.t}`, k, k.up, prev, i === S.stagger.length - 1 ? ready : null); J.stagger.push(prev.out); }
  for (const [id, keys] of Object.entries(S.moves)) { let prev = ready; J.moves[id] = keys.map((k, i) => { prev = solvePose(set, side, `${id} ${k.t}`, k, k.up || edgeUp(keys, i), prev, i === keys.length - 1 ? ready : null); return prev.out; }); }
  (keysOut[set] ||= {})[side] = J;
}
if (report) console.log(rows.join('\n'));
const vec = (v) => L3(v), rig = { size: WEAPON_SIZE, rest: REST, hands: {}, holds: {}, view: {} };
for (const s of ['r', 'l']) { const h = H[s]; rig.hands[s] = { a: r4(h.a), b: r4(h.b), up: vec(h.up), lo: vec(h.lo), hinge: vec(h.hinge), along: vec(h.along), palm: vec(h.palm), center: vec(h.center), shoulder: vec(h.shoulder) }; }
for (const U of UNIT_TIERS) { const g = holds[U.look], f = g.fit[H.r.body], v = VIEW[KIND_OF[U.weapon]].scale; rig.holds[U.look] = { p: g.p, along: g.along, palm: g.palm, seat: g.seat, fit: { nominal: { at: f.at, q: f.q, joints: [] } } }; rig.view[U.look] = { size: v, shoulder: half(VIEW_BLADE_ARMS.shoulder).divideScalar(v).toArray().map(r4) }; }
const line = (o) => JSON.stringify(o).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w+:)/g, ', ');
let text = `// Written by tools/blade-solve.mjs: do not edit. The joints of the arm for every pose of blade-moves-data.js (arm-pose.js says what the angles are; radians, metres).\n\n/** The poses this was worked out from (blade-pose.js poseHash). */\nexport const SOLVED_FROM = '${poseHash()}';\n\n/** The arms the poses were solved for, in rig axes from the chest, how the weapons lie in the hand, and the eye's shoulders. */\nexport const ARM_RIG = ${line(rig)};\n\nexport const ARM_KEYS = {\n`;
for (const [set, D] of Object.entries(keysOut)) { text += `  ${set}: {\n`; for (const [side, J] of Object.entries(D)) { text += `    ${side}: {\n`; for (const k of ['ready', 'guard']) text += `      ${k}: ${line(J[k])},\n`; text += `      stagger: [\n${J.stagger.map((k) => `        ${line(k)},\n`).join('')}      ],\n`; text += '      moves: {\n'; for (const [id, ks] of Object.entries(J.moves)) text += `        ${id}: [\n${ks.map((k) => `          ${line(k)},\n`).join('')}        ],\n`; text += '      },\n    },\n'; } text += '  },\n'; }
fs.writeFileSync(new URL('../client/src/blade-arms-data.js', import.meta.url), `${text}};\n`);
process.exit();
