// Client half of the commander modules (shared/game/systems/modules.js). Only the Deep Scan module draws anything: every
// alien nest and loot crate on the team's minimap, from `deepscan` messages and welcome.sys.modules.scan.
// Like the aliens and camps halves it wraps hud.drawMinimap (the minimap has no hook for systems).

import { DEEP_SCAN_MARKS as M } from '../minimap-data.js';

export default function modules(game) {
  let nests = [], crates = [];
  const take = (d) => { nests = d?.n ?? []; crates = d?.c ?? []; };

  const hud = game.hud;
  const origDraw = hud?.drawMinimap;
  let patched = null;
  if (origDraw && hud.mctx) {
    patched = function patchedMinimap() {
      origDraw.call(this);
      try { draw(this); } catch { /* never break the HUD */ }
    };
    hud.drawMinimap = patched;
  }

  function draw(h) {
    if (!nests.length && !crates.length) return;
    const ctx = h.mctx, N = h.minimap.width, s = h.mmScale || 1;
    ctx.save();
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.lineWidth = M.line * s;
    for (const [x, z, alive] of nests) { // a ring around where the nest marker sits
      const [px, py] = h.map(x, z, N);
      ctx.strokeStyle = alive ? M.nest : M.deadNest;
      ctx.beginPath(); ctx.arc(px, py, M.nestRadius * s, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = M.crateEdge;
    for (const [x, z, supply] of crates) {
      const [px, py] = h.map(x, z, N), half = (supply ? M.supplyHalf : M.crateHalf) * s;
      ctx.fillStyle = supply ? M.supply : M.crate;
      ctx.fillRect(px - half, py - half, half * 2, half * 2);
      ctx.strokeRect(px - half, py - half, half * 2, half * 2);
    }
    ctx.restore();
  }

  return {
    id: 'modules',
    onWelcome(d) { take(d?.scan); },
    // `modules` (team effects, heal zones) needs nothing drawn here.
    messages: { deepscan(m) { if (m.team === game.team) take(m); } },
    dispose() { if (hud && patched && hud.drawMinimap === patched) hud.drawMinimap = origDraw; },
    get state() { return { nests: nests.length, crates: crates.length }; },
  };
}
