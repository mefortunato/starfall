// Tiny synthesized sound effects (no audio files): filtered noise and tone envelopes.
// Volume falls off with distance from the listener.

let ctx = null, master = null, noise = null;

function init() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.35;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}
// Browsers only start audio after a user gesture.
window.addEventListener('pointerdown', () => { if (init() && ctx.state === 'suspended') ctx.resume(); });
window.addEventListener('keydown', () => { if (init() && ctx.state === 'suspended') ctx.resume(); });

let listener = { x: 0, y: 0, z: 0 };
export function setListener(p) { listener = p; }

function gainFor(pos, vol) {
  if (!pos) return vol;
  const d = Math.hypot(pos[0] - listener.x, pos[1] - listener.y, pos[2] - listener.z);
  return vol / (1 + d * d / 400);
}

function burst({ vol, dur, freq, q = 1, type = 'lowpass', pos, pitch }) {
  if (!ctx || ctx.state !== 'running') return;
  const g = gainFor(pos, vol);
  if (g < 0.005) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = pitch || 1;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const env = ctx.createGain();
  env.gain.setValueAtTime(g, t);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(env).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}

function tone({ vol, dur, from, to, type = 'sine', pos }) {
  if (!ctx || ctx.state !== 'running') return;
  const g = gainFor(pos, vol);
  if (g < 0.005) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const env = ctx.createGain();
  env.gain.setValueAtTime(g, t);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(env).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SHOTS = {
  pistol: () => ({ vol: 0.5, dur: 0.12, freq: 2400, q: 0.8 }),
  carbine: () => ({ vol: 0.45, dur: 0.09, freq: 1800, q: 0.7 }),
  scatter: () => ({ vol: 0.8, dur: 0.3, freq: 900, q: 0.5 }),
  rail: () => ({ vol: 0.6, dur: 0.5, freq: 5000, q: 3, type: 'bandpass' }),
  launcher: () => ({ vol: 0.6, dur: 0.45, freq: 500, q: 0.5 }),
  grenade: () => ({ vol: 0.2, dur: 0.1, freq: 1200 }),
  sentry: () => ({ vol: 0.35, dur: 0.07, freq: 2600, q: 0.8 }),
  blade: () => ({ vol: 0.35, dur: 0.12, freq: 2600, q: 1.1, type: 'bandpass' }),
  arcblade: () => ({ vol: 0.4, dur: 0.14, freq: 3200, q: 1.2, type: 'bandpass' }),
  breaker: () => ({ vol: 0.9, dur: 0.35, freq: 260, q: 0.6 }),
};

export const sfx = {
  shot(weapon, pos) {
    const s = SHOTS[weapon];
    if (s) burst({ ...s(), pos });
    if (weapon === 'arcblade') tone({ vol: 0.12, dur: 0.16, from: 1400, to: 2600, type: 'sawtooth', pos });
    if (weapon === 'breaker') tone({ vol: 0.3, dur: 0.3, from: 160, to: 50, pos });
    if (weapon === 'rail') tone({ vol: 0.25, dur: 0.4, from: 1800, to: 300, type: 'sawtooth', pos });
  },
  mend(pos) { tone({ vol: 0.05, dur: 0.15, from: 900, to: 1300, type: 'triangle', pos }); },
  boom(pos, big = false) {
    burst({ vol: big ? 1.6 : 1, dur: big ? 1.6 : 0.9, freq: big ? 300 : 500, q: 0.4, pos, pitch: 0.6 });
    tone({ vol: big ? 0.7 : 0.4, dur: 0.5, from: 120, to: 40, pos });
  },
  hit(kill) { tone({ vol: kill ? 0.3 : 0.18, dur: kill ? 0.2 : 0.06, from: kill ? 1400 : 2200, to: kill ? 700 : 1800, type: 'square' }); },
  hurt() { burst({ vol: 0.3, dur: 0.18, freq: 400, q: 0.6 }); },
  ui() { tone({ vol: 0.15, dur: 0.08, from: 880, to: 1320, type: 'triangle' }); },
  deny() { tone({ vol: 0.15, dur: 0.15, from: 300, to: 200, type: 'square' }); },
  build() { tone({ vol: 0.2, dur: 0.25, from: 400, to: 900, type: 'triangle' }); },
  /** The Recall Beacon: a rising hum at the start, a sweep at the arrival, a short fizzle when interrupted (positional). */
  recall(kind, pos) {
    if (kind === 'start') tone({ vol: 0.12, dur: 0.6, from: 300, to: 900, type: 'sine', pos });
    else if (kind === 'end') { tone({ vol: 0.22, dur: 0.5, from: 1500, to: 400, type: 'triangle', pos }); burst({ vol: 0.2, dur: 0.3, freq: 3000, q: 1, pos }); }
    else tone({ vol: 0.1, dur: 0.2, from: 700, to: 200, type: 'square', pos });
  },
  alarm() { tone({ vol: 0.25, dur: 0.5, from: 700, to: 500, type: 'sawtooth' }); },
};
