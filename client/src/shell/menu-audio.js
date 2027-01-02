// Sound on the menu: the calm base theme while the menu is up, and a tick as the pointer moves over buttons. It uses the
// game's mixer (sfx.js), so the Music and Effects sliders apply, and it is silent until the browser lets audio start.

import { musicOut, sfx } from '../sfx.js';
import { MUSIC } from '../music-data.js';

export function mountMenuAudio(menu) {
  let buffer = null, src = null, gain = null, loading = false, over = null;
  const stop = () => {
    if (!src) return;
    const t = gain.context.currentTime;
    gain.gain.setTargetAtTime(0, t, 0.3);
    src.stop(t + 1.5);
    src = null;
  };
  setInterval(() => {
    const out = !menu.hidden && !document.hidden ? musicOut() : null;
    if (!out) { stop(); return; }
    if (src) return;
    if (!buffer) {
      if (loading) return;
      loading = true;
      fetch(`${MUSIC.path}base-calm.mp3`).then((r) => r.arrayBuffer()).then((b) => out.ctx.decodeAudioData(b)).then((b) => { buffer = b; }).catch(() => {});
      return;
    }
    gain = out.ctx.createGain();
    gain.gain.setValueAtTime(0, out.ctx.currentTime);
    gain.gain.setTargetAtTime(MUSIC.volume.level, out.ctx.currentTime, 0.8);
    src = out.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain).connect(out.bus);
    src.start();
  }, 400);
  menu.addEventListener('pointerover', (e) => {
    const b = e.target.closest?.('button:not(:disabled)') ?? null;
    if (b && b !== over) sfx.hover();
    over = b;
  });
  menu.addEventListener('click', (e) => { if (e.target.closest?.('button')) sfx.ui(); });
}
