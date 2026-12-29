// The soundtrack: a base score that grows with the Vey threat, and battle music while you are fighting the other team,
// the Vey or a brood camp. Presentation only; which track plays when is in ../music-data.js. It plays through the mixer
// (sfx.js, the Music slider), and a track is fetched only when it is first needed.

import { MUSIC, foeKind, pickTrack } from '../music-data.js';
import { musicOut } from '../sfx.js';
import { ALIENS } from '../../../shared/game/aliens-data.js';

export default function music(game) {
  let level = 1, over = false, current = null, wait = 0;
  const last = {};
  const cache = new Map(); // track -> Promise<AudioBuffer | null>, oldest first

  const clock = () => performance.now() / 1000;
  const aliens = () => game.systems?.find((s) => s.id === 'aliens');
  const isCamp = (id) => !!ALIENS[aliens()?.typeOf?.(id)]?.camp;
  const fight = (id) => { const k = foeKind(id, isCamp); if (k) last[k] = clock(); };

  function load(ctx, track) {
    let p = cache.get(track);
    cache.delete(track);
    p ??= fetch(`${MUSIC.path}${track}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null); // no music is no reason to stop the game
    cache.set(track, p);
    while (cache.size > MUSIC.cache) cache.delete(cache.keys().next().value);
    return p;
  }

  function fadeOut(voice, seconds) {
    if (!voice?.src) return;
    const t = voice.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(t);
    voice.gain.gain.setTargetAtTime(0, t, seconds / 4);
    voice.src.stop(t + seconds);
  }

  function start({ ctx, bus }, want, seconds) {
    const voice = { track: want.track, ctx, level: want.gain, gain: ctx.createGain(), src: null, dead: false };
    const previous = current;
    current = voice;
    load(ctx, want.track).then((buffer) => {
      if (voice.dead || current !== voice) { fadeOut(previous, seconds); return; }
      fadeOut(previous, seconds);
      if (!buffer) return;
      const src = ctx.createBufferSource(), t = ctx.currentTime;
      src.buffer = buffer;
      src.loop = true;
      voice.gain.gain.setValueAtTime(0, t);
      voice.gain.gain.setTargetAtTime(voice.level * MUSIC.volume.level, t, seconds / 4);
      src.connect(voice.gain).connect(bus);
      // The base score picks up where it would have been, so a fight does not restart it from the top.
      src.start(t, want.battle ? 0 : t % buffer.duration);
      voice.src = src;
    });
  }

  function stop(seconds) {
    if (!current) return;
    current.dead = true;
    fadeOut(current, seconds);
    current = null;
  }

  return {
    id: 'music',
    onWelcome() { level = 1; over = false; },
    /** A `hit` event (game.js): I struck someone, or was struck. */
    onHit(msg) {
      const me = `p${game.myId}`;
      if (msg.heal || game.spectating) return;
      if (msg.a === me && msg.v !== me) fight(msg.v);
      else if (msg.v === me && msg.a !== me) fight(msg.a);
    },
    messages: {},
    /** A creature attacked (the aliens system owns `alienatk` and passes it on): was it me? */
    onAlienAttack(msg) {
      const s = game.soldier;
      if (game.mode === 'soldier' && s.alive && Math.hypot(msg.tx - s.pos.x, msg.tz - s.pos.z) < MUSIC.near) fight(`a${String(msg.id).replace(/\D/g, '')}`);
    },
    frame(dt) {
      wait -= dt;
      if (wait > 0) return;
      wait = 0.25;
      level = game.systems?.find((s) => s.id === 'escalation')?.level?.() ?? level;
      over ||= game.mode === 'over';
      if (game.mode === 'dead') for (const k of Object.keys(last)) delete last[k];
      const out = musicOut();
      if (!out || over) { stop(2); return; }
      const want = pickTrack(level, last, clock());
      if (current?.track !== want.track) {
        const fade = want.battle ? MUSIC.fade.battleIn : current && !current.track.startsWith('base') ? MUSIC.fade.battleOut : MUSIC.fade.tier;
        start(out, want, fade);
      } else if (current.level !== want.gain) {
        current.level = want.gain;
        current.gain.gain.setTargetAtTime(want.gain * MUSIC.volume.level, out.ctx.currentTime, 2);
      }
    },
    dispose() { stop(0.5); cache.clear(); },
  };
}
