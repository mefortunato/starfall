// The soldiers' own models: the file format, every body and armour piece, what is worn, the clips on our skeleton, and the arms that reach for a weapon.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { ARMOR_FAMILIES, ARMOR_PIECES } from '../shared/game/items-data.js';
import { RACE_IDS } from '../shared/races.js';
import { parseSfm, buildBody, makeSkeleton, pieceGeometry, outfit } from '../client/src/soldier-kit.js';
import { SOLDIER, OPEN_HELMS, BASE_PIECES } from '../client/src/soldier-data.js';
import { armOf, freeArm } from '../client/src/q-arms.js';
import { alignFrames } from '../client/src/retarget.js';
import { handRest, closeHand, reach, rigAxes, rigPoint, rigTurn, gripTarget, heldAt } from '../client/src/hands.js';
import { gaitStep, weaponUp, curve } from '../client/src/q-locomotion.js';
import { Q_MOTION } from '../client/src/q-character-data.js';
import { CARRY_MOVE } from '../client/src/arsenal-data.js';

const dir = new URL('../client/public/models/soldier/', import.meta.url);
const read = (n) => { const b = zlib.gunzipSync(fs.readFileSync(new URL(n, dir))); return parseSfm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const bodyFile = read('body.sfm'), near = (a, b, e, m) => assert.ok(a.distanceTo(b) < e, `${m}: ${a.distanceTo(b)}`);

test('every race has a male and a female body with sane geometry at three levels of detail', () => {
  for (const id of RACE_IDS) for (const s of ['m', 'f']) {
    const b = buildBody(bodyFile, `${id}-${s}`), [g0, g1, g2] = b.geo.suit;
    g0.computeBoundingBox();
    const h = g0.boundingBox.max.y - Math.min(0, g0.boundingBox.min.y);
    assert.ok(Math.abs(h - SOLDIER.height) < 0.12, `${id}-${s} is ${h} m tall`);
    for (const g of [...b.geo.skin, ...b.geo.suit]) {   // skin and suit are meshes of their own that draw their whole index
      assert.equal(g.groups.length, 0); assert.ok(g.index.count > 300, `${id}-${s} has something to draw`); assert.ok(g.index.array.every((v) => v < g.attributes.position.count));
    }
    assert.ok(b.geo.suit.every((g) => g.attributes.glove.count === g.attributes.position.count));
    assert.ok(g0.index.count > g1.index.count && g1.index.count > g2.index.count, 'fewer triangles further away');
    assert.ok([...g0.attributes.position.array].every(Number.isFinite));
  }
});

test('the first-person arms share the body\'s vertices and never free them', () => {
  const b = buildBody(bodyFile, 'terran-m'), suit = b.geo.suit[0], bones = new Set(b.names.flatMap((n, i) => (/^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky).*_r$/.test(n) ? [i] : [])));
  const arm = armOf(suit, bones); let freed = null;
  assert.equal(arm.attributes.position, suit.attributes.position);
  assert.ok(arm.index.count > 100 && arm.index.count < suit.index.count / 2);
  arm.addEventListener('dispose', () => { freed = Object.keys(arm.attributes); });   // the renderer frees the buffers of what is still on the geometry
  freeArm(arm);
  assert.deepEqual(freed, []);
  assert.ok(suit.attributes.position && suit.attributes.glove, 'the body keeps its own');
  assert.equal(armOf(b.geo.skin[0], new Set()), null, 'no empty meshes');
});

test('all 8 families have all 6 pieces with textures, and a piece refits to every body, close to it', () => {
  for (const f of [...Object.keys(ARMOR_FAMILIES), 'base']) {
    const file = read(`${f}.sfm`);
    for (const p of f === 'base' ? BASE_PIECES : ARMOR_PIECES) assert.ok(file.meta.pieces[p], `${f} ${p}`);
    for (const t of ['n', 'm']) assert.ok(fs.statSync(new URL(`${f}-${t}.webp`, dir)).size > 5000, `${f}-${t}`);
  }
  const file = read('weave.sfm');
  for (const id of ['terran-m', 'lumen-f', 'graven-m']) {
    const body = buildBody(bodyFile, id);
    for (const p of ARMOR_PIECES) {
      const g = pieceGeometry(body, 'weave', p, file)[0]; g.computeBoundingBox(); body.geo.suit[0].computeBoundingBox();
      const near = body.geo.suit[0].boundingBox.clone().union(body.geo.skin[0].computeBoundingBox() ?? body.geo.skin[0].boundingBox).expandByScalar(0.16);
      assert.ok(near.containsBox(g.boundingBox), `${id} ${p} stays on the body`);
    }
  }
});

test('the outfit: empty slots show the base harness and boots, open helms leave the face free', () => {
  const bare = outfit({}, { openHelm: false, openFamilies: OPEN_HELMS });
  assert.deepEqual(bare.map((x) => x.piece).sort(), [...BASE_PIECES].sort());
  const legs = outfit({ legs: { f: 'aegis', t: 2 } }, { openHelm: false, openFamilies: OPEN_HELMS });
  assert.ok(legs.some((x) => x.piece === 'legs' && x.family === 'aegis') && legs.length === BASE_PIECES.length + 1);
});

test('alignFrames takes one pair of axes onto another', () => {
  const v = (...a) => new THREE.Vector3(...a), q = alignFrames(v(0, -1, 0), v(1, 0, 0), v(1, 0, 0), v(0, 0, 1));
  near(v(0, -1, 0).applyQuaternion(q), v(1, 0, 0), 1e-6, 'first'); near(v(1, 0, 0).applyQuaternion(q), v(0, 0, 1), 1e-6, 'second');
});

test('both hands reach the holds of a weapon, and a held weapon stands where the hand says', () => {
  const body = buildBody(bodyFile, 'terran-m'), { root, skeleton } = makeSkeleton(body), scene = new THREE.Group();
  scene.position.set(5, 1, -3); scene.rotation.y = 0.8; scene.scale.setScalar(1.05); scene.add(root); scene.updateMatrixWorld(true);
  const B = new Map(skeleton.bones.map((b) => [b.name, b])), R = rigAxes(scene), pos = new THREE.Vector3(-0.1, 1.35, 0.32), quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  for (const [s, hold] of [['r', { p: [0.012, 0, 0], along: [0, -0.4, -1], palm: [-1, 0, 0] }], ['l', { p: [0, 0.03, -0.15], along: [0.6, 0.1, -0.8], palm: [0, 1, 0] }]]) {
    const H = handRest(B, s), g = gripTarget(H, hold, pos, quat, 1);
    assert.equal(reach(H, g.wrist, new THREE.Vector3(s === 'r' ? -0.6 : 0.6, -1, 0), g.q, R), 0, `${s} is within reach`);
    near(rigPoint(R, H.bones[2]), g.wrist, 1e-4, `${s} wrist`);
    assert.ok(Math.abs(rigTurn(R, H.bones[2]).dot(g.q)) > 0.99999, `${s} hand turn`);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(); heldAt(H, hold, g.wrist, g.q, 1, p, q);
    near(p, pos, 1e-5, 'weapon back in place'); assert.ok(Math.abs(q.dot(quat)) > 0.99999);
    const elbow = rigPoint(R, H.bones[1]);
    assert.ok(elbow.y < rigPoint(R, H.bones[0]).y, 'the elbow hangs down');
  }
  // a grip fitted to a body puts wrist and fingers exactly where it says
  const fit = { p: [0, 0, 0], fit: { 'terran-m': { at: [0.03, -0.05, 0.09], q: [0, 0.7071068, 0, 0.7071068], joints: Array.from({ length: 15 }, () => [0.4, 0, 0]) } } }, F = handRest(B, 'r', 'terran-m'), t = gripTarget(F, fit, pos, quat, 1);
  near(t.wrist, new THREE.Vector3(0.03, -0.05, 0.09).applyQuaternion(quat).add(pos), 1e-6, 'fitted wrist'); closeHand(F, {}, 1, fit);
  assert.ok(Math.abs(B.get('index_02_r').quaternion.x - Math.sin(0.2)) < 1e-6);
  const p2 = new THREE.Vector3(), q2 = new THREE.Quaternion(); heldAt(F, fit, t.wrist, t.q, 1, p2, q2); near(p2, pos, 1e-6, 'and back');
  const L = handRest(B, 'l'); assert.ok(reach(L, new THREE.Vector3(3, 1, 0), new THREE.Vector3(0, -1, 0), null, R) > 1, 'says how far out of reach a point is');
});

test('one gait phase: it follows the ground covered, whatever the frame rate, and the step rate stays human', () => {
  const S = Q_MOTION.stride, run = (dt) => { let p = 0; for (let t = 0; t < 2 - 1e-9; t += dt) p += gaitStep(8.5, { jog: 1 }, S, dt); return p; };
  assert.ok(Math.abs(run(1 / 30) - run(1 / 120)) < 1e-6);
  assert.ok(Math.abs(run(1 / 60) * S.jog - 17) < 1e-6, 'no skating: two seconds of jogging cover 17 m');
  for (const [v, w] of [[1.6, { walk: 1 }], [8.5, { jog: 1 }], [13, { sprint: 1 }]]) { const steps = gaitStep(v, w, S, 1) * 2; assert.ok(steps > 1.6 && steps < 4.8, `${v} m/s: ${steps} steps/s`); }
  assert.equal(gaitStep(0, { idle: 1 }, S, 0.1), 0);
});

test('a weapon comes down on the run and goes up to shoot', () => {
  const C = CARRY_MOVE;
  assert.equal(weaponUp({}, C), 1); assert.equal(weaponUp({ sprint: 1 }, C), 0);
  assert.equal(weaponUp({ sprint: 1, since: 0.2 }, C), 1); assert.equal(weaponUp({ sprint: 1, forward: false }, C), 1);
  const j = weaponUp({ jog: 1 }, C); assert.ok(j > 0.3 && j < 0.9);
  assert.equal(curve([[0, 0], [0.5, 1], [1, 0]], 0.5), 1); assert.equal(curve([[0, 0], [0.5, 1], [1, 0]], 2), 0);
});

test('the boots of every armour set, and of a soldier without armour, close around the foot', () => {
  // from inside the ankle and the heel, look outward all round: the boot must be there (a torn mesh let the undersuit show through)
  const body = buildBody(bodyFile, 'terran-m'), ankle = body.joints[body.names.indexOf('foot_l')], ray = new THREE.Raycaster();
  for (const fam of ['base', ...Object.keys(ARMOR_FAMILIES)]) {
    const geos = pieceGeometry(body, fam, 'feet', read(`${fam}.sfm`));
    geos.slice(0, 2).forEach((g, lod) => {
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); let open = 0, n = 0;
      for (const y of [0.05, 0.07, 0.09, 0.11, 0.13, ...(fam === 'base' ? [0.16, 0.19, 0.22] : [])]) for (let a = 0; a < 48; a++) {
        ray.set(new THREE.Vector3(ankle[0], y, ankle[2]), new THREE.Vector3(Math.cos(a / 48 * Math.PI * 2), 0, Math.sin(a / 48 * Math.PI * 2))); ray.far = 0.35;
        n++; if (!ray.intersectObject(mesh).length) open++;
      }
      assert.ok(open <= n * 0.01, `${fam} boots, detail ${lod}: ${open} of ${n} looks go through a hole`);
    });
  }
});
