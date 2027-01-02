// Synthesized sound (R0.9): every sound is built at play time from the recipes in sfx-data.js with WebAudio oscillators and
// filtered noise. No audio files, no network. Mixer: master / effects / music / ambient sliders and a mute, saved in localStorage.
// Safe by design: with no AudioContext (tests, headless, old browsers) every call is a silent no-op and nothing throws.
// Browsers only start audio after a user gesture, so the context is created and resumed on the first pointer or key press.
//
// World sounds take a position [x, y, z]: they fall off with distance, pan left/right, and far ones are dropped. The number of
// simultaneous voices (and of positional ones) is capped per graphics preset, and each sound has its own rate limit.

import {
  RECIPES, CUES, WEAPON_SOUND, QUALITY_AUDIO, AMBIENT, MASTER_GAIN, MIN_AUDIBLE, MIX_KEY, MIX_DEFAULTS,
  sanitizeMix, distanceGain, panFor, makeLimiter, admitVoice, pruneVoices, recipeLength,
} from './sfx-data.js';
import { getQuality, onQualityChange } from './quality.js';

const hasWindow = typeof window !== 'undefined';
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

let ctx = null, master = null, fxBus = null, ambBus = null, musBus = null, noise = null, ambient = null;
let listener = { x: 0, y: 0, z: 0 }, yaw = null;
let mix = (() => { try { return sanitizeMix(JSON.parse(store()?.getItem(MIX_KEY) ?? 'null')); } catch { return { ...MIX_DEFAULTS }; } })();
const limiter = makeLimiter();
const voices = [];

const preset = () => QUALITY_AUDIO[getQuality().name] || QUALITY_AUDIO.medium;
const clock = () => (ctx ? ctx.currentTime : 0);
const running = () => !!ctx && ctx.state === 'running';

function applyMix() {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(mix.muted ? 0 : mix.master * MASTER_GAIN, t, 0.02);
  fxBus.gain.setTargetAtTime(mix.effects, t, 0.02);
  ambBus.gain.setTargetAtTime(mix.ambient, t, 0.05);
  musBus.gain.setTargetAtTime(mix.music, t, 0.05);
}

function init() {
  if (ctx) return true;
  try {
    const AC = hasWindow && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    fxBus = ctx.createGain();
    ambBus = ctx.createGain();
    musBus = ctx.createGain();
    musBus.connect(master);
    fxBus.connect(master);
    ambBus.connect(master);
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyMix();
    return true;
  } catch { ctx = null; return false; }
}

function wake() {
  if (!init()) return;
  if (ctx.state === 'suspended') ctx.resume().then(startAmbient, () => {});
  else startAmbient();
}
if (hasWindow) for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, wake, { passive: true });

// ---------------------------------------------------------------- voices

function layerNodes(l, t, scale) {
  const t0 = t + (l.delay || 0), att = l.att || 0.003, f2 = l.f2 ?? l.f;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(l.vol, t0 + att);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + l.dur);
  let src, head;
  if (l.k === 'n') {
    src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = scale;
    const f = ctx.createBiquadFilter();
    f.type = l.filter;
    f.Q.value = l.q;
    f.frequency.setValueAtTime(l.f, t0);
    if (f2 !== l.f) f.frequency.exponentialRampToValueAtTime(f2, t0 + l.dur);
    src.connect(f);
    head = f;
    src.start(t0, Math.random() * 0.5, l.dur + 0.05);
  } else {
    src = ctx.createOscillator();
    src.type = l.type;
    src.frequency.setValueAtTime(l.f * scale, t0);
    if (f2 !== l.f) src.frequency.exponentialRampToValueAtTime(f2 * scale, t0 + l.dur);
    head = src;
    src.start(t0);
    src.stop(t0 + l.dur + 0.02);
  }
  head.connect(env);
  return { env, src };
}

/**
 * Plays a recipe. pos = [x, y, z] for a world sound, omitted for one in the player's head. opts.scale multiplies the
 * loudness. Returns true when it started. Never throws.
 */
function play(name, pos, opts) {
  try {
    const r = RECIPES[name];
    if (!r || !running() || mix.muted) return false;
    const now = performance.now();
    if (!limiter.ok(name, now, r.cool)) return false;
    const q = preset();
    let gain = r.vol * (opts?.scale ?? 1), pan = 0;
    if (pos) {
      const dx = pos[0] - listener.x, dy = pos[1] - listener.y, dz = pos[2] - listener.z;
      if (Math.hypot(dx, dz) > q.maxDistance) return false;
      gain = distanceGain(gain, dx * dx + dy * dy + dz * dz);
      if (yaw !== null) pan = panFor(dx, dz, yaw);
    }
    if (gain < MIN_AUDIBLE) return false;
    const t = clock();
    pruneVoices(voices, t);
    const all = admitVoice(voices, q.maxVoices, r.prio, gain);
    if (!all.ok) return false;
    let cut = all.drop;
    if (pos) {
      const posVoices = voices.filter((v) => v.pos);
      const p = admitVoice(posVoices, q.maxPositional, r.prio, gain);
      if (!p.ok) return false;
      cut = cut || p.drop;
    }
    if (cut) { cut.stop(); voices.splice(voices.indexOf(cut), 1); }
    const scale = 1 + (Math.random() * 2 - 1) * r.vary;
    const out = ctx.createGain();
    out.gain.value = gain;
    let tail = out;
    if (pos && ctx.createStereoPanner) { const sp = ctx.createStereoPanner(); sp.pan.value = pan; out.connect(sp); tail = sp; }
    tail.connect(fxBus);
    const srcs = r.layers.map((l) => { const n = layerNodes(l, t, scale); n.env.connect(out); return n.src; });
    const voice = {
      end: t + recipeLength(r) + 0.05, prio: r.prio, gain, pos: !!pos,
      stop() { try { out.gain.setTargetAtTime(0, ctx.currentTime, 0.01); for (const s of srcs) s.stop(ctx.currentTime + 0.05); } catch { /* already stopped */ } },
    };
    voices.push(voice);
    limiter.mark(name, now);
    return true;
  } catch { return false; }
}

// ---------------------------------------------------------------- ambient bed

function stopAmbient() {
  if (!ambient) return;
  try { for (const s of ambient.srcs) s.stop(); ambient.out.disconnect(); } catch { /* already stopped */ }
  ambient = null;
}

/** A quiet loop: slowly swelling wind and (on Medium and High) a low drone. Rebuilt when the graphics preset changes. */
function startAmbient() {
  if (!running()) return;
  const want = preset().ambient.join();
  if (ambient && ambient.key === want) return;
  stopAmbient();
  try {
    const out = ctx.createGain();
    out.connect(ambBus);
    const srcs = [];
    const lfo = (hz, depth, target) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz; g.gain.value = depth;
      o.connect(g).connect(target);
      o.start(); srcs.push(o);
    };
    if (want.includes('wind')) {
      const A = AMBIENT.wind, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noise; src.loop = true; src.playbackRate.value = 0.5;
      f.type = A.filter; f.frequency.value = A.f; f.Q.value = A.q;
      g.gain.value = A.vol;
      src.connect(f).connect(g).connect(out);
      lfo(A.lfoHz, A.lfoDepth, f.frequency);
      src.start(); srcs.push(src);
    }
    if (want.includes('drone')) {
      const A = AMBIENT.drone, g = ctx.createGain();
      g.gain.value = A.vol;
      g.connect(out);
      for (const [mul, det] of [[1, 0], [A.fifth, A.detune]]) {
        const o = ctx.createOscillator();
        o.type = 'sine'; o.frequency.value = A.f * mul; o.detune.value = det;
        o.connect(g); o.start(); srcs.push(o);
      }
      lfo(A.lfoHz, A.lfoDepth * A.vol, g.gain);
    }
    ambient = { out, srcs, key: want };
  } catch { ambient = null; }
}
try { onQualityChange(() => startAmbient()); } catch { /* quality module unavailable */ }

// ---------------------------------------------------------------- public API

export function setListener(p, facingYaw = null) { listener = p; yaw = facingYaw; }

export const getMix = () => ({ ...mix });
/** Change mixer values ({ master, effects, music, ambient, muted }); applied at once and saved. */
export function setMix(patch) {
  mix = sanitizeMix({ ...mix, ...patch });
  applyMix();
  try { store()?.setItem(MIX_KEY, JSON.stringify(mix)); } catch { /* private mode */ }
  return getMix();
}

/** Where the soundtrack plays (systems/music.js): { ctx, bus }, or null while audio is not running or the music cannot be heard. */
export const musicOut = () => (running() && !mix.muted && mix.music > 0 && mix.master > 0 ? { ctx, bus: musBus } : null);

/** Audio state for tests and the options screen: 'running', 'suspended' or 'unavailable' (no AudioContext yet or at all). */
export const audioState = () => (ctx ? ctx.state : 'unavailable');

/** Command audio cues (N.10): playCue('command') and playCue('ping'). Unknown names are ignored. */
export function playCue(name) { const r = CUES[name]; return r ? play(r) : false; }

export const sfx = {
  play, playCue,
  /** A weapon fire or melee swing sound for a weapon id, at pos. */
  shot(weapon, pos) { const n = WEAPON_SOUND[weapon]; if (n) play(n, pos); },
  /** An attack landing on a target: flesh (players, creatures) or structure. */
  /** Guard and committed swings: kind = windup | heavy | up | clash | soft | break. */
  guard(kind, pos) { play(`guard.${kind}`, pos); },
  extra(kind, pos) { play(`extra.${kind}`, pos); },
  impact(structure, pos) { play(structure ? 'impact.structure' : 'impact.flesh', pos); },
  mend(pos) { play('mend', pos); },
  /** Work with the hands: 'pick' | 'crack' | 'arc'. */
  work(kind, pos) { play(`work.${kind}`, pos); },
  boom(pos, big = false) { play(big ? 'boom.big' : 'boom', pos); },
  hit(kill) { play(kill ? 'hit.kill' : 'hit.mark'); },
  hurt() { play('hurt'); },
  lowHp() { play('lowhp'); },
  death() { play('death'); },
  respawn() { play('respawn'); },
  step(scale = 1, surface = 'ground') { play(surface === 'hard' ? 'step.hard' : 'step.ground', null, { scale }); },
  jump() { play('jump'); },
  land(hard = false) { play('land', null, { scale: hard ? 1.6 : 1 }); },
  ui() { play('ui.click'); },
  hover() { play('ui.hover'); },
  confirm() { play('ui.confirm'); },
  deny() { play('ui.error'); },
  buy() { play('buy'); },
  switchTarget() { play('target.switch'); },
  engage() { play('target.engage'); },
  pickup() { play('pickup'); },
  build() { play('build.place'); },
  built(pos) { play('build.done', pos); },
  destroyed(pos) { play('build.destroyed', pos); },
  /** Creature sounds: kind 'aggro' | 'growl' | 'die'. */
  alien(kind, pos) { play(`alien.${kind}`, pos); },
  /** The Recall Beacon: 'start' | 'end' | 'cancel'. */
  recall(kind, pos) { play(`recall.${kind === 'start' || kind === 'end' ? kind : 'cancel'}`, pos); },
  /** The Scout Beacon: 'plant' | 'found' | 'break' | 'expire'. */
  scout(kind, pos) { play(`scout.${kind}`, pos); },
  alarm() { play('alarm'); },
  stinger(win) { play(win ? 'stinger.victory' : 'stinger.defeat'); },
};

if (hasWindow) { try { (window.starfallAudio = { sfx, getMix, setMix, audioState }); } catch { /* frozen window */ } }
