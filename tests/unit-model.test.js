// The Warband's looks (client/src/unit-model.js): every unit of both teams can be drawn without the model files, moves, and the looks
// the data names exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unitModel } from '../client/src/unit-model.js';
import { UNIT_LOOKS, CREATURE_MODELS } from '../client/src/creature-models-data.js';
import { checkSpecs } from '../client/src/creature-models-logic.js';
import { WARBAND, WARBAND_KINDS } from '../shared/game/warband-data.js';

test('every unit kind names a look, or none, for both teams; each look is a complete model of about the size of its hit box', () => {
  assert.deepEqual(Object.keys(UNIT_LOOKS).sort(), [...WARBAND_KINDS].sort());
  for (const [kind, looks] of Object.entries(UNIT_LOOKS)) {
    assert.equal(looks.length, 2);
    for (const look of looks.filter(Boolean)) {
      assert.deepEqual(checkSpecs(CREATURE_MODELS, [look]), []);
      const { height, hoverAt = 0 } = CREATURE_MODELS[look], h = WARBAND[kind].height;
      assert.ok(height + hoverAt >= h * 0.6 && height + hoverAt <= h * 1.6, `${look}: ${height + hoverAt} m vs hit box ${h} m`);
    }
  }
});

test('the built-in machines: walkers stride, a shot kicks, and they can be thrown away', () => {
  for (const kind of WARBAND_KINDS) for (const team of [0, 1]) {
    const m = unitModel(kind, team), body = m.root.children[0];
    assert.equal(m.kit, null);
    m.animate({ dt: 0.1, t: 1, num: 1, speed: 4, kick: 1, hurt: 0.5, rate: 'full' });
    assert.ok(body.position.z > 0, `${kind} kicks`);
    if (kind === 'warden') assert.notEqual(body.children.find((o) => o.type === 'Group').rotation.x, 0);
    m.shoot();
    assert.equal(m.die(0.5), false);
    m.dispose();
  }
});
