// Sound recipes and mixer rules (R0.9). Every sound is synthesized in sfx.js from the parameters here: no audio files.
// This module is data and small pure helpers only (no WebAudio, no DOM), so tests import it in Node. Balance sounds here.
//
// A recipe: { vol, cool, prio, vary, layers: [layer, ...] }
//   vol   loudness of the whole sound, 0..2 (before the mixer sliders)
//   cool  ms: the same sound will not start again sooner than this (rate limit)
//   prio  1 ambient detail, 2 normal, 3 important (kept when the voice cap is full)
//   vary  random pitch spread (0.05 = +-5%), so repeats do not sound identical
// A layer is filtered noise or an oscillator, shaped by an attack/decay envelope:
//   { k: 'n', filter, f, f2?, q, dur, vol, att?, delay? }   noise through a filter, cutoff f gliding to f2
//   { k: 'o', type, f, f2?, dur, vol, att?, delay? }        oscillator, pitch f gliding to f2

const n = (filter, f, q, dur, vol, x = {}) => ({ k: 'n', filter, f, q, dur, vol, ...x });
const o = (type, f, dur, vol, x = {}) => ({ k: 'o', type, f, dur, vol, ...x });

export const RECIPES = {
  // ---- weapons: one per family (what the shooter and the bystanders hear)
  'shot.pistol': { vol: 0.5, cool: 40, prio: 2, vary: 0.05, layers: [n('lowpass', 2400, 0.8, 0.12, 1), o('square', 900, 0.07, 0.12, { f2: 300 })] },
  'shot.carbine': { vol: 0.45, cool: 30, prio: 2, vary: 0.05, layers: [n('lowpass', 1800, 0.7, 0.09, 1), o('sawtooth', 500, 0.06, 0.1, { f2: 200 })] },
  'shot.scatter': { vol: 0.8, cool: 80, prio: 3, vary: 0.04, layers: [n('lowpass', 900, 0.5, 0.3, 1), n('bandpass', 2500, 1, 0.1, 0.4), o('sine', 160, 0.2, 0.25, { f2: 60 })] },
  'shot.rail': { vol: 0.6, cool: 120, prio: 3, vary: 0.03, layers: [n('bandpass', 5000, 3, 0.5, 1, { f2: 1500 }), o('sawtooth', 1800, 0.4, 0.25, { f2: 300 }), o('sine', 90, 0.25, 0.3, { f2: 40 })] },
  'shot.siege': { vol: 0.65, cool: 100, prio: 3, vary: 0.04, layers: [n('lowpass', 500, 0.5, 0.45, 1), o('sine', 140, 0.4, 0.4, { f2: 45 })] },
  'shot.grenade': { vol: 0.25, cool: 120, prio: 2, vary: 0.05, layers: [n('lowpass', 1200, 0.7, 0.1, 1), o('triangle', 400, 0.12, 0.2, { f2: 700 })] },
  'shot.sentry': { vol: 0.35, cool: 50, prio: 1, vary: 0.06, layers: [n('lowpass', 2600, 0.8, 0.07, 1), o('square', 700, 0.05, 0.1, { f2: 350 })] },
  // ---- melee swings; the hit itself is an impact
  'swing.blade': { vol: 0.35, cool: 80, prio: 2, vary: 0.06, layers: [n('bandpass', 1500, 1.1, 0.14, 1, { f2: 4200, att: 0.03 })] },
  'swing.arc': { vol: 0.4, cool: 80, prio: 2, vary: 0.05, layers: [n('bandpass', 2000, 1.2, 0.16, 1, { f2: 5000, att: 0.03 }), o('sawtooth', 1400, 0.16, 0.12, { f2: 2600 })] },
  // ---- guard (systems/guard.js): a windup you can hear coming, the ring of a stopped blow, a guard giving way
  'guard.windup': { vol: 0.3, cool: 80, prio: 3, vary: 0.04, layers: [n('bandpass', 500, 1.4, 0.3, 0.8, { f2: 1300, att: 0.16 })] },
  'guard.heavy': { vol: 0.6, cool: 80, prio: 3, vary: 0.03, layers: [o('sawtooth', 90, 0.7, 0.3, { f2: 260, att: 0.35 }), n('bandpass', 400, 1.2, 0.7, 0.6, { f2: 1100, att: 0.4 })] },
  'guard.up': { vol: 0.25, cool: 80, prio: 2, vary: 0.03, layers: [o('sine', 420, 0.12, 0.4, { f2: 640 }), n('highpass', 3000, 0.7, 0.05, 0.3)] },
  'guard.clash': { vol: 0.9, cool: 60, prio: 3, vary: 0.05, layers: [n('highpass', 2600, 0.8, 0.08, 1), o('square', 1180, 0.4, 0.16, { f2: 1120 }), o('sine', 1770, 0.5, 0.24, { f2: 1720 }), o('sine', 120, 0.14, 0.5, { f2: 60 })] },
  'guard.soft': { vol: 0.6, cool: 60, prio: 3, vary: 0.05, layers: [n('bandpass', 1300, 0.9, 0.12, 1), o('triangle', 380, 0.14, 0.3, { f2: 220 })] },
  'guard.break': { vol: 1, cool: 100, prio: 3, vary: 0.03, layers: [n('lowpass', 1400, 0.6, 0.4, 1, { f2: 300 }), o('sawtooth', 700, 0.35, 0.25, { f2: 90 }), o('sine', 100, 0.35, 0.6, { f2: 38 })] },
  // ---- profession extras (systems/extras.js)
  'extra.gather': { vol: 0.6, cool: 100, prio: 3, vary: 0.03, layers: [o('sawtooth', 60, 0.6, 0.35, { f2: 190, att: 0.4 }), n('lowpass', 300, 0.8, 0.6, 0.7, { f2: 900, att: 0.4 })] },
  'extra.slam': { vol: 1, cool: 80, prio: 3, vary: 0.03, layers: [n('lowpass', 700, 0.6, 0.6, 1, { f2: 160 }), o('sine', 95, 0.5, 0.8, { f2: 32 }), n('bandpass', 1800, 0.8, 0.18, 0.4)] },
  'extra.chain': { vol: 0.7, cool: 80, prio: 3, vary: 0.05, layers: [n('bandpass', 3200, 4, 0.35, 0.9, { f2: 1900 }), o('square', 640, 0.3, 0.14, { f2: 210 }), o('triangle', 1500, 0.18, 0.2, { f2: 900 })] },
  'extra.coat': { vol: 0.5, cool: 80, prio: 2, vary: 0.04, layers: [n('bandpass', 900, 2, 0.4, 0.8, { f2: 2600, att: 0.08 }), o('sine', 300, 0.35, 0.3, { f2: 520 })] },
  'extra.dose': { vol: 0.35, cool: 60, prio: 2, vary: 0.08, layers: [n('bandpass', 1400, 3, 0.16, 0.8, { f2: 500 }), o('sine', 520, 0.12, 0.3, { f2: 260 })] },
  'extra.vial': { vol: 0.35, cool: 80, prio: 2, vary: 0.05, layers: [n('bandpass', 1200, 1, 0.2, 0.8, { f2: 2400, att: 0.05 })] },
  'extra.burst': { vol: 0.7, cool: 80, prio: 3, vary: 0.05, layers: [n('highpass', 3800, 0.9, 0.12, 0.8), n('lowpass', 900, 0.7, 0.9, 0.8, { f2: 260 }), o('sine', 220, 0.3, 0.3, { f2: 90 })] },
  'extra.vault': { vol: 0.6, cool: 80, prio: 3, vary: 0.05, layers: [n('bandpass', 500, 1.2, 0.45, 0.9, { f2: 2400, att: 0.1 }), o('sine', 140, 0.3, 0.4, { f2: 420 })] },
  'extra.rest': { vol: 0.45, cool: 80, prio: 3, vary: 0.02, layers: [o('sine', 1250, 0.25, 0.3, { f2: 1500 }), o('sine', 2500, 0.2, 0.12)] },
  'extra.veil': { vol: 0.5, cool: 80, prio: 3, vary: 0.03, layers: [o('sine', 900, 0.6, 0.3, { f2: 180 }), n('highpass', 5200, 0.8, 0.5, 0.5, { f2: 1800, att: 0.05 })] },
  'extra.banner': { vol: 0.8, cool: 80, prio: 3, vary: 0.03, layers: [o('sine', 90, 0.3, 0.8, { f2: 45 }), n('lowpass', 600, 0.7, 0.2, 0.8), o('sawtooth', 294, 0.8, 0.16, { att: 0.05 }), o('sawtooth', 440, 0.9, 0.14, { att: 0.16 })] },
  'extra.furl': { vol: 0.5, cool: 80, prio: 2, vary: 0.05, layers: [n('bandpass', 700, 0.9, 0.3, 0.8, { f2: 250 }), o('triangle', 260, 0.3, 0.3, { f2: 90 })] },
  'extra.command': { vol: 0.5, cool: 80, prio: 3, vary: 0.03, layers: [o('sawtooth', 220, 0.6, 0.2, { f2: 330, att: 0.35 }), o('sine', 660, 0.6, 0.2, { f2: 990, att: 0.4 })] },
  'extra.hold': { vol: 0.8, cool: 80, prio: 3, vary: 0.03, layers: [o('square', 180, 0.5, 0.22, { f2: 88 }), o('sine', 1320, 0.7, 0.3, { f2: 1310 }), n('bandpass', 2400, 3, 0.2, 0.6)] },
  'extra.wire': { vol: 0.35, cool: 80, prio: 2, vary: 0.04, layers: [o('square', 880, 0.06, 0.3), o('square', 1320, 0.1, 0.2, { att: 0.08 })] },
  'extra.growl': { vol: 0.8, cool: 80, prio: 3, vary: 0.06, layers: [o('sawtooth', 72, 0.6, 0.4, { f2: 130, att: 0.2 }), n('lowpass', 420, 1.2, 0.6, 0.8, { f2: 900, att: 0.3 })] },
  'extra.cry': { vol: 0.8, cool: 80, prio: 3, vary: 0.04, layers: [o('sawtooth', 1900, 0.5, 0.25, { f2: 900 }), o('square', 2500, 0.4, 0.12, { f2: 1300 }), n('bandpass', 3000, 3, 0.5, 0.5, { f2: 1500 })] },
  'swing.heavy': { vol: 0.8, cool: 120, prio: 3, vary: 0.04, layers: [n('lowpass', 260, 0.6, 0.35, 1, { f2: 700, att: 0.06 }), o('sine', 160, 0.3, 0.3, { f2: 50 })] },
  // ---- impacts and hit confirmation
  'impact.flesh': { vol: 0.28, cool: 45, prio: 2, vary: 0.1, layers: [n('lowpass', 700, 0.8, 0.09, 1), o('sine', 180, 0.08, 0.5, { f2: 90 })] },
  'impact.structure': { vol: 0.3, cool: 45, prio: 2, vary: 0.1, layers: [n('bandpass', 2200, 2.5, 0.12, 0.8), o('triangle', 620, 0.1, 0.35, { f2: 380 })] },
  'hit.mark': { vol: 0.18, cool: 35, prio: 3, vary: 0.02, layers: [o('square', 2200, 0.06, 1, { f2: 1800 })] },
  'hit.kill': { vol: 0.3, cool: 60, prio: 3, vary: 0.02, layers: [o('square', 1400, 0.2, 1, { f2: 700 }), o('triangle', 2100, 0.18, 0.5, { f2: 1400, delay: 0.05 })] },
  'boom': { vol: 1, cool: 60, prio: 3, vary: 0.05, layers: [n('lowpass', 500, 0.4, 0.9, 1), o('sine', 120, 0.5, 0.4, { f2: 40 })] },
  'boom.big': { vol: 1.6, cool: 120, prio: 3, vary: 0.04, layers: [n('lowpass', 300, 0.4, 1.6, 1), o('sine', 100, 0.8, 0.45, { f2: 32 })] },
  'mend': { vol: 0.05, cool: 120, prio: 1, vary: 0.05, layers: [o('triangle', 900, 0.15, 1, { f2: 1300 })] },
  // ---- work with the hands (systems/work.js): the pick in the ground, the crystal that gives, the arc
  'work.pick': { vol: 0.42, cool: 60, prio: 2, vary: 0.08, layers: [n('bandpass', 2600, 1.8, 0.07, 0.9), o('triangle', 1450, 0.16, 0.28, { f2: 1320 }), n('lowpass', 420, 0.8, 0.14, 1), o('sine', 120, 0.12, 0.5, { f2: 55 })] },
  'work.crack': { vol: 0.24, cool: 60, prio: 1, vary: 0.12, layers: [n('highpass', 3600, 1, 0.09, 0.7), o('sine', 2100, 0.22, 0.35, { f2: 1850 }), o('sine', 3150, 0.16, 0.2, { f2: 2900 })] },
  'work.arc': { vol: 0.13, cool: 70, prio: 1, vary: 0.2, layers: [n('bandpass', 3400, 1.4, 0.13, 1, { f2: 2300 }), o('sawtooth', 118, 0.13, 0.35, { f2: 104 })] },
  // ---- the player's body
  'step.ground': { vol: 0.16, cool: 90, prio: 1, vary: 0.18, layers: [n('lowpass', 520, 0.9, 0.08, 1, { att: 0.005 }), n('highpass', 3000, 0.7, 0.04, 0.2)] },
  'step.hard': { vol: 0.15, cool: 90, prio: 1, vary: 0.15, layers: [n('bandpass', 1400, 1.5, 0.06, 1), o('triangle', 300, 0.05, 0.3, { f2: 180 })] },
  'jump': { vol: 0.14, cool: 150, prio: 2, vary: 0.06, layers: [n('lowpass', 600, 0.7, 0.14, 1, { f2: 1200, att: 0.02 })] },
  'land': { vol: 0.28, cool: 150, prio: 2, vary: 0.08, layers: [n('lowpass', 380, 0.8, 0.16, 1), o('sine', 110, 0.14, 0.5, { f2: 55 })] },
  'hurt': { vol: 0.3, cool: 100, prio: 3, vary: 0.06, layers: [n('lowpass', 400, 0.6, 0.18, 1), o('sawtooth', 220, 0.15, 0.2, { f2: 110 })] },
  'lowhp': { vol: 0.3, cool: 900, prio: 3, vary: 0.01, layers: [o('sine', 70, 0.16, 1, { f2: 50 }), o('sine', 70, 0.16, 0.7, { f2: 50, delay: 0.22 })] },
  'death': { vol: 0.5, cool: 800, prio: 3, vary: 0.02, layers: [o('sawtooth', 300, 0.9, 0.3, { f2: 40 }), n('lowpass', 700, 0.6, 0.7, 0.8, { f2: 120 })] },
  'respawn': { vol: 0.25, cool: 800, prio: 3, vary: 0.01, layers: [o('triangle', 330, 0.5, 0.8, { f2: 880 }), o('sine', 660, 0.5, 0.4, { f2: 1320, delay: 0.1 })] },
  // ---- interface
  'ui.hover': { vol: 0.05, cool: 40, prio: 1, vary: 0.02, layers: [o('sine', 1700, 0.045, 1, { f2: 2100 })] },
  'ui.click': { vol: 0.15, cool: 30, prio: 2, vary: 0.02, layers: [o('triangle', 880, 0.08, 1, { f2: 1320 })] },
  'ui.confirm': { vol: 0.18, cool: 60, prio: 3, vary: 0.01, layers: [o('triangle', 660, 0.1, 1, { f2: 880 }), o('triangle', 990, 0.14, 0.8, { f2: 1320, delay: 0.09 })] },
  'ui.error': { vol: 0.15, cool: 100, prio: 3, vary: 0.01, layers: [o('square', 300, 0.15, 1, { f2: 200 })] },
  'buy': { vol: 0.2, cool: 80, prio: 3, vary: 0.02, layers: [o('triangle', 1200, 0.07, 1, { f2: 1500 }), o('triangle', 1800, 0.1, 0.8, { f2: 2100, delay: 0.06 }), n('highpass', 5000, 0.7, 0.06, 0.2, { delay: 0.04 })] },
  'target.switch': { vol: 0.1, cool: 50, prio: 2, vary: 0.02, layers: [o('sine', 1500, 0.05, 1, { f2: 1900 })] },
  'target.engage': { vol: 0.14, cool: 100, prio: 3, vary: 0.01, layers: [o('square', 520, 0.06, 0.7, { f2: 700 }), o('square', 780, 0.08, 0.7, { f2: 1050, delay: 0.06 })] },
  'pickup': { vol: 0.18, cool: 80, prio: 3, vary: 0.02, layers: [o('sine', 700, 0.12, 1, { f2: 1400 }), o('sine', 1050, 0.12, 0.6, { f2: 2100, delay: 0.05 })] },
  // ---- structures
  'build.place': { vol: 0.2, cool: 80, prio: 3, vary: 0.02, layers: [o('triangle', 400, 0.25, 1, { f2: 900 }), n('lowpass', 800, 0.7, 0.1, 0.5)] },
  'build.done': { vol: 0.22, cool: 150, prio: 3, vary: 0.02, layers: [o('triangle', 523, 0.16, 1), o('triangle', 784, 0.3, 0.9, { delay: 0.14 })] },
  'build.destroyed': { vol: 1.2, cool: 150, prio: 3, vary: 0.04, layers: [n('lowpass', 350, 0.4, 1.3, 1), o('sine', 100, 0.7, 0.45, { f2: 34 }), n('bandpass', 1800, 1, 0.35, 0.3, { delay: 0.05 })] },
  // ---- creatures
  'alien.aggro': { vol: 0.3, cool: 600, prio: 3, vary: 0.12, layers: [o('sawtooth', 120, 0.55, 0.6, { f2: 70, att: 0.08 }), n('bandpass', 500, 2, 0.5, 0.5, { f2: 250, att: 0.08 })] },
  'alien.growl': { vol: 0.22, cool: 250, prio: 2, vary: 0.15, layers: [o('sawtooth', 160, 0.3, 0.5, { f2: 90 }), n('bandpass', 700, 2.5, 0.25, 0.5)] },
  'alien.die': { vol: 0.35, cool: 150, prio: 2, vary: 0.15, layers: [o('sawtooth', 260, 0.5, 0.5, { f2: 50 }), n('lowpass', 900, 0.7, 0.45, 0.8, { f2: 200 })] },
  // ---- the beacon, alarms, stingers, command cues (N.10: the command UI calls playCue)
  'recall.start': { vol: 0.12, cool: 100, prio: 2, vary: 0, layers: [o('sine', 300, 0.6, 1, { f2: 900 })] },
  'recall.end': { vol: 0.22, cool: 100, prio: 3, vary: 0, layers: [o('triangle', 1500, 0.5, 1, { f2: 400 }), n('lowpass', 3000, 1, 0.3, 0.9)] },
  'recall.cancel': { vol: 0.1, cool: 100, prio: 2, vary: 0, layers: [o('square', 700, 0.2, 1, { f2: 200 })] },
  'scout.plant': { vol: 0.1, cool: 150, prio: 2, vary: 0.04, layers: [o('triangle', 600, 0.18, 1, { f2: 880 }), n('lowpass', 900, 0.7, 0.08, 0.5)] },
  'scout.found': { vol: 0.12, cool: 400, prio: 3, vary: 0, layers: [o('sine', 980, 0.12, 1), o('sine', 740, 0.16, 0.8, { delay: 0.1 })] },
  'scout.break': { vol: 0.4, cool: 120, prio: 3, vary: 0.06, layers: [n('bandpass', 2200, 1.2, 0.25, 1, { f2: 700 }), o('square', 520, 0.2, 0.3, { f2: 120 })] },
  'scout.expire': { vol: 0.1, cool: 200, prio: 1, vary: 0.04, layers: [o('sine', 700, 0.5, 1, { f2: 200 })] },
  'alarm': { vol: 0.25, cool: 600, prio: 3, vary: 0, layers: [o('sawtooth', 700, 0.5, 1, { f2: 500 })] },
  'stinger.victory': { vol: 0.3, cool: 3000, prio: 3, vary: 0, layers: [o('triangle', 392, 0.3, 1), o('triangle', 523, 0.3, 1, { delay: 0.25 }), o('triangle', 659, 0.3, 1, { delay: 0.5 }), o('triangle', 784, 0.9, 1, { delay: 0.75 }), o('sine', 392, 0.9, 0.5, { delay: 0.75 })] },
  'stinger.defeat': { vol: 0.3, cool: 3000, prio: 3, vary: 0, layers: [o('triangle', 392, 0.35, 1, { f2: 370 }), o('triangle', 311, 0.35, 1, { f2: 293, delay: 0.3 }), o('triangle', 233, 1.1, 1, { f2: 196, delay: 0.6 }), o('sine', 117, 1.1, 0.6, { f2: 98, delay: 0.6 })] },
  'cue.command': { vol: 0.16, cool: 80, prio: 3, vary: 0, layers: [o('square', 440, 0.07, 0.6), o('square', 660, 0.1, 0.6, { delay: 0.08 })] },
  'cue.ping': { vol: 0.16, cool: 120, prio: 3, vary: 0, layers: [o('sine', 1320, 0.35, 1, { f2: 1200 }), o('sine', 1980, 0.25, 0.3, { f2: 1800 })] },
  // Control Fields (P3.5, systems/fields.js): a soft double chime before a window opens, a rising triad when it opens, a tick as a capture starts,
  // a bright fanfare when your team takes a field, a falling pair when it is lost, a rough buzz when the zone is contested.
  'cue.field.warn': { vol: 0.14, cool: 1500, prio: 2, vary: 0, layers: [o('sine', 660, 0.25, 1), o('sine', 660, 0.3, 0.8, { delay: 0.22 })] },
  'cue.field.open': { vol: 0.2, cool: 800, prio: 3, vary: 0, layers: [o('triangle', 392, 0.14, 1), o('triangle', 523, 0.14, 1, { delay: 0.12 }), o('triangle', 784, 0.4, 1, { delay: 0.24 })] },
  'cue.field.tick': { vol: 0.12, cool: 400, prio: 2, vary: 0.03, layers: [o('square', 1500, 0.04, 0.7), n('bandpass', 3200, 2, 0.05, 0.4)] },
  'cue.field.captured': { vol: 0.24, cool: 600, prio: 3, vary: 0, layers: [o('triangle', 523, 0.14, 1), o('triangle', 659, 0.14, 1, { delay: 0.12 }), o('triangle', 784, 0.14, 1, { delay: 0.24 }), o('triangle', 1047, 0.6, 1, { delay: 0.36 }), o('sine', 523, 0.6, 0.5, { delay: 0.36 })] },
  'cue.field.lost': { vol: 0.22, cool: 600, prio: 3, vary: 0, layers: [o('triangle', 523, 0.2, 1, { f2: 494 }), o('triangle', 392, 0.5, 1, { f2: 330, delay: 0.2 }), o('sine', 196, 0.5, 0.6, { f2: 165, delay: 0.2 })] },
  'cue.field.contested': { vol: 0.16, cool: 900, prio: 3, vary: 0, layers: [o('sawtooth', 300, 0.12, 0.8), o('sawtooth', 300, 0.12, 0.8, { delay: 0.18 }), n('bandpass', 900, 1.5, 0.1, 0.3, { delay: 0.18 })] },
};

/** Cue names (sfx.playCue(name)) to recipes: the command UI (command, ping) and the Control Fields system (field.*) call these by name. */
export const CUES = {
  command: 'cue.command', ping: 'cue.ping',
  'field.warn': 'cue.field.warn', 'field.open': 'cue.field.open', 'field.tick': 'cue.field.tick',
  'field.captured': 'cue.field.captured', 'field.lost': 'cue.field.lost', 'field.contested': 'cue.field.contested',
};

/** Weapon id to the recipe of its fire (or swing) sound; null = silent (the mender has its own beam sound). */
export const WEAPON_SOUND = {
  pistol: 'shot.pistol', carbine: 'shot.carbine', scatter: 'shot.scatter', rail: 'shot.rail', launcher: 'shot.siege',
  cannon: 'shot.siege', grenade: 'shot.grenade', sentry: 'shot.sentry', mender: null,
  blade: 'swing.blade', arcblade: 'swing.arc', breaker: 'swing.heavy', ram: 'swing.heavy',
};

/** Voice limits per graphics preset: simultaneous voices, how many may be positional, how far a sound is still played. */
export const QUALITY_AUDIO = {
  low: { maxVoices: 10, maxPositional: 5, maxDistance: 60, ambient: ['wind'] },
  medium: { maxVoices: 16, maxPositional: 9, maxDistance: 100, ambient: ['wind', 'drone'] },
  high: { maxVoices: 24, maxPositional: 14, maxDistance: 140, ambient: ['wind', 'drone'] },
};

/** Quiet looping bed: a wind of filtered noise that swells slowly, and a low drone (two sines a fifth apart). */
export const AMBIENT = {
  wind: { filter: 'lowpass', f: 380, q: 0.7, lfoHz: 0.07, lfoDepth: 140, vol: 0.5 },
  drone: { f: 55, fifth: 1.5, detune: 6, lfoHz: 0.05, lfoDepth: 0.35, vol: 0.12 },
};

export const MASTER_GAIN = 0.35;    // gain after the sliders, before the output
export const FALLOFF = 400;         // positional gain = vol / (1 + d^2 / FALLOFF)
export const MIN_AUDIBLE = 0.004;   // below this gain a sound is not started
export const PAN_WIDTH = 0.8;       // max stereo pan for a sound exactly to one side

/** Slider defaults and the storage key. */
export const MIX_DEFAULTS = { master: 0.8, effects: 1, music: 0.6, ambient: 0.6, muted: false };
export const MIX_KEY = 'starfall.audio';

/** Footsteps: metres per step by gait, loudness by gait, and the fall speeds that make a landing audible or hard. */
export const FOOTSTEP = { stride: 2.1, sprintStride: 2.7, minSpeed: 0.8, sprintSpeed: 7, quietScale: 0.7, loudScale: 1.15, landMinFall: 5, landHardFall: 14, lowHpFrac: 0.25 };

// ---------------------------------------------------------------- pure helpers

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** A well-formed mixer state from anything (saved JSON). */
export function sanitizeMix(saved) {
  const m = { ...MIX_DEFAULTS };
  if (saved && typeof saved === 'object') {
    for (const k of ['master', 'effects', 'music', 'ambient']) if (Number.isFinite(saved[k])) m[k] = clamp01(saved[k]);
    if (typeof saved.muted === 'boolean') m.muted = saved.muted;
  }
  return m;
}

/** Positional loudness: full at the listener, falling with distance squared. d2 = squared distance. */
export const distanceGain = (vol, d2) => vol / (1 + d2 / FALLOFF);

/** Stereo pan -1..1 of a source at (dx, dz) from a listener facing `yaw` (three.js convention: forward is -z at yaw 0). */
export function panFor(dx, dz, yaw) {
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return 0;
  const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d; // dot with the listener's right vector
  return side * PAN_WIDTH * Math.min(1, d / 6);
}

/** Per-sound rate limiter: ok() says whether the sound may start now; mark() records that it did. */
export function makeLimiter() {
  const last = new Map();
  return {
    ok(name, now, cool) { const t = last.get(name); return t === undefined || now - t >= cool; },
    mark(name, now) { last.set(name, now); },
    reset() { last.clear(); },
  };
}

/**
 * Voice cap. `voices` is a list of { end, prio, gain }. Returns { ok, drop }: ok = the new voice may start; drop = the voice
 * to cut first (or null). A full cap admits a newcomer only by replacing the lowest-priority, quietest voice that is of
 * lower priority than it, or of equal priority and quieter.
 */
export function admitVoice(voices, max, prio, gain) {
  if (voices.length < max) return { ok: true, drop: null };
  let worst = null;
  for (const v of voices) {
    if (v.prio > prio) continue;
    if (!worst || v.prio < worst.prio || (v.prio === worst.prio && v.gain < worst.gain)) worst = v;
  }
  if (worst && (worst.prio < prio || worst.gain < gain)) return { ok: true, drop: worst };
  return { ok: false, drop: null };
}

/** Removes voices whose end time has passed (in place); returns the list. */
export function pruneVoices(voices, now) {
  for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= now) voices.splice(i, 1);
  return voices;
}

/** Total length in seconds of a recipe (longest layer, delay included). */
export const recipeLength = (r) => Math.max(...r.layers.map((l) => (l.delay || 0) + l.dur));

/**
 * Footstep, jump and landing tracker, fed every frame with the soldier's state. Returns this frame's events:
 * { ev: 'step', scale }, { ev: 'jump' }, { ev: 'land', hard }.
 */
export function makeGait() { return { dist: 0, wasGround: true, fall: 0 }; }
/** Metres between two footfalls at this speed. */
export const strideFor = (speed, sprinting) => (sprinting || speed > FOOTSTEP.sprintSpeed ? FOOTSTEP.sprintStride : FOOTSTEP.stride);
export function stepGait(s, { speed, onGround, vy, sprinting, dt }) {
  const out = [];
  if (onGround) {
    if (!s.wasGround) {
      if (s.fall >= FOOTSTEP.landMinFall) out.push({ ev: 'land', hard: s.fall >= FOOTSTEP.landHardFall });
      s.fall = 0; s.dist = 0;
    }
    if (speed > FOOTSTEP.minSpeed) {
      s.dist += speed * dt;
      const stride = strideFor(speed, sprinting);
      if (s.dist >= stride) { s.dist -= stride; out.push({ ev: 'step', scale: sprinting ? FOOTSTEP.loudScale : speed < 3 ? FOOTSTEP.quietScale : 1 }); }
    } else s.dist = 0;
  } else {
    if (s.wasGround && vy > 1) out.push({ ev: 'jump' });
    if (vy < 0) s.fall = Math.max(s.fall, -vy);
  }
  s.wasGround = onGround;
  return out;
}
