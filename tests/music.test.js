import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { MUSIC, baseTrack, swell, foeKind, pickTrack } from '../client/src/music-data.js';
import { sanitizeMix } from '../client/src/sfx-data.js';
import { ESCALATION } from '../shared/game/escalation-data.js';

test('the base score changes with the threat level and only gets louder', () => {
  assert.equal(baseTrack(1), 'base-calm');
  assert.equal(baseTrack(4), 'base-gathering');
  assert.equal(baseTrack(ESCALATION.surgeAt), 'base-extinction');
  for (let l = 2; l <= ESCALATION.maxThreat; l++) assert.ok(swell(l) > swell(l - 1));
  assert.equal(swell(MUSIC.volume.maxThreat), 1);
  assert.equal(MUSIC.volume.maxThreat, ESCALATION.maxThreat);
});

test('who is being fought', () => {
  const camp = (id) => id === 'a7';
  assert.equal(foeKind('p3', camp), 'team');
  assert.equal(foeKind('s12', camp), 'team');
  assert.equal(foeKind('a7', camp), 'camp');
  assert.equal(foeKind('a8', camp), 'aliens');
  assert.equal(foeKind(undefined, camp), null);
});

test('battle music: the other team wins over creatures, and it ends after the hold', () => {
  assert.equal(pickTrack(1, {}, 100).track, 'base-calm');
  assert.equal(pickTrack(1, { aliens: 99 }, 100).track, 'battle-aliens');
  assert.equal(pickTrack(1, { aliens: 99, camp: 98 }, 100).track, 'battle-camp');
  assert.equal(pickTrack(1, { aliens: 99, team: 95 }, 100).track, 'battle-team');
  assert.equal(pickTrack(8, { team: 50 }, 100).track, 'base-extinction');
});

test('every track has its file', () => {
  for (const { track } of [...MUSIC.tiers, ...MUSIC.battles]) assert.ok(existsSync(new URL(`../client/public/music/${track}.mp3`, import.meta.url)), track);
});

test('the mixer has a music slider', () => {
  assert.equal(sanitizeMix({ music: 2 }).music, 1);
  assert.equal(sanitizeMix({ music: 0 }).music, 0);
  assert.ok(sanitizeMix({ master: 0.5 }).music > 0);
});
