// Cosmetics painted into the armour material (soldier-kit.js armourMaterial). Everything is worked out from the body as modelled
// (positionGeometry) and its joints, so one definition fits every family on every body: markings run along the wearer's limbs, the
// emblem is projected onto whatever chest or shoulder plate is worn. The same marking is mirrored on both sides.

import * as THREE from 'three';
import { abs, attribute, float, fract, max, min, mix, normalGeometry, positionGeometry, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';
import { EMBLEM_LOOK, GLYPHS, MARK_LOOK, FINISH_LOOK, LIMBS } from './cosmetics-look-data.js';

const rgb = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

const glyphs = new Map();
function glyphTexture(id) {
  if (!glyphs.has(id)) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    g.scale(2, 2); g.fillStyle = '#fff'; g.fill(new Path2D(GLYPHS[id]));
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
    glyphs.set(id, t);
  }
  return glyphs.get(id);
}

/** A badge for the menu: the emblem drawn on a 2D canvas. */
export function drawEmblem(canvas, id) {
  const g = canvas.getContext('2d'), k = canvas.width / 64;
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, 64, 64);
  g.fillStyle = EMBLEM_LOOK.disc; g.beginPath(); g.arc(32, 32, 31, 0, Math.PI * 2); g.fill();
  g.strokeStyle = EMBLEM_LOOK.ink; g.lineWidth = 2; g.stroke();
  g.translate(32, 32); g.scale(0.7, 0.7); g.translate(-32, -32);
  g.fillStyle = EMBLEM_LOOK.ink; g.fill(new Path2D(GLYPHS[id]));
}

/**
 * Where the badge goes on this body in this piece: { u, v: uv nodes across the badge, on: mask of the face it may be painted on }.
 * `piece` = the drawn geometry (both sides) of the worn chest or shoulder armour.
 */
function emblemSpot(body, slot, piece) {
  const p = positionGeometry, n = normalGeometry, at = piece.attributes.position.array, nr = piece.attributes.normal.array;
  if (slot === 'chest') {
    const L = EMBLEM_LOOK.chest, cx = L.side, cy = body.joints[body.names.indexOf('spine_03')][1] + L.up;
    let front = -Infinity;
    for (let i = 0; i < at.length; i += 3) if (nr[i + 2] > 0.3 && Math.abs(at[i] - cx) < L.size / 2 && Math.abs(at[i + 1] - cy) < L.size / 2) front = Math.max(front, at[i + 2]);
    if (!Number.isFinite(front)) return null;
    return { u: p.x.sub(cx).div(L.size), v: p.y.sub(cy).div(L.size), on: step(front - 0.07, p.z).mul(step(0.2, n.z)) };
  }
  // The shoulder: the middle of the faces that look out to the wearer's left.
  const L = EMBLEM_LOOK.shoulder, face = [];
  for (let i = 0; i < at.length; i += 3) if (at[i] > 0 && nr[i] > 0.6) face.push(i);
  if (!face.length) return null;
  const mid = (axis) => { const v = face.map((i) => at[i + axis]); return (Math.min(...v) + Math.max(...v)) / 2; };
  const cx = mid(0), cy = mid(1), cz = mid(2);
  return { u: float(cz).sub(p.z).div(L.size), v: p.y.sub(cy).div(L.size), on: step(cx - 0.06, p.x).mul(step(0.2, n.x)) };
}

const band = (t, a, b) => step(a, t).mul(step(t, b));

/** The marking on one slot: { paint, edge } masks (0 or 1), or null when this marking leaves the slot bare. */
function markMask(id, slot, body) {
  const p = positionGeometry, x = abs(p.x);
  const line = (d, half, rim = 0.006) => ({ paint: step(abs(d), half), edge: step(abs(d), half + rim) });
  const limb = () => {
    const [a, b] = LIMBS[slot].map((name) => vec3(...body.joints[body.names.indexOf(name)])), d = b.sub(a);
    return vec3(x, p.y, p.z).sub(a).dot(d).div(d.dot(d));   // 0 at the upper joint, 1 at the lower
  };
  if (id === 'marking.stripe') {
    if (slot === 'head') return line(p.x, 0.016);
    if (slot === 'chest') return line(p.x.add(0.085), 0.013);   // the right breast: the left carries the emblem
    return null;
  }
  if (id === 'marking.bands') {
    if (!LIMBS[slot]) return slot === 'head' ? { paint: float(0), edge: float(0) } : null;
    const t = limb(), [at, w] = slot === 'shoulders' ? [0.3, 0.07] : slot === 'hands' ? [0.5, 0.08] : [0.2, 0.06];
    const two = (half) => max(band(t, at - half, at + half), band(t, at + w * 2 - half / 2, at + w * 2 + half / 2));
    return { paint: two(w / 1.4), edge: two(w) };
  }
  if (id === 'marking.chevrons') {
    if (!LIMBS[slot]) return null;
    // Three V shapes down the limb, pointing at the hand or foot.
    const t = limb(), [from, to] = slot === 'shoulders' ? [0.2, 0.65] : slot === 'hands' ? [0.4, 0.85] : [0.12, 0.48];
    const mid = vec3(...body.joints[body.names.indexOf(LIMBS[slot][0])]).x;
    const bent = t.sub(abs(x.sub(mid)).mul(1.6)), f = fract(bent.sub(from).div((to - from) / 3)), inside = band(bent, from, to);
    return { paint: inside.mul(band(f, 0.14, 0.4)), edge: inside.mul(band(f, 0.04, 0.5)) };
  }
  if (id === 'marking.claws') {
    if (slot !== 'chest' && slot !== 'shoulders' && slot !== 'head') return null;
    // Three slashes across the right side of the body as worn (the emblem keeps the left).
    const top = body.joints[body.names.indexOf(slot === 'head' ? 'head' : 'spine_03')][1] + 0.08;
    const d = p.y.sub(top).add(p.x.add(0.09).mul(0.9)), f = abs(fract(d.div(0.055)).sub(0.5)).mul(0.055);
    const near = step(p.x, -0.015).mul(band(d, -0.0825, 0.0825)), taper = min(float(1), float(1).sub(abs(p.x.add(0.1)).mul(4)).max(0.35));
    return { paint: near.mul(step(f, taper.mul(0.012))), edge: near.mul(step(f, taper.mul(0.012).add(0.006))) };
  }
  return null;
}

/**
 * The cosmetic layers of one armour piece: { paint(base, cls) -> colour, metal(default) -> colour node, dark: hex | null, rough }.
 * cos = { emblem?, marking?, finish? }; slot, body and the piece's geometry say where it goes.
 */
export function cosmeticPaint(faction, cos, { slot, body, piece }) {
  const M = MARK_LOOK[faction] || MARK_LOOK.aurex, finish = FINISH_LOOK[cos.finish] || null;
  const mask = cos.marking ? markMask(cos.marking, slot, body) : null;
  const spot = cos.emblem && (slot === 'chest' || slot === 'shoulders') ? emblemSpot(body, slot, piece) : null;
  return {
    finish,
    /** Paint over the armour colour. Plates only (classes below `trim`): tier trim, faction glow and visor stay as they are. */
    paint(base) {
      const cls = attribute('cls', 'float'), plate = step(cls, 1.5);
      let c = base;
      if (mask) c = mix(mix(c, rgb(M.edge), mask.edge.mul(plate).mul(MARK_LOOK.strength)), rgb(M.paint), mask.paint.mul(plate).mul(MARK_LOOK.strength));
      return c;
    },
    /** The badge lies over everything but the lamps and glass, so a cloth harness carries it too. */
    badge(colour) {
      if (!spot) return { colour, cover: float(0) };
      const cls = attribute('cls', 'float'), solid = step(cls, 4.5), r = vec2(spot.u, spot.v).length();
      const cover = step(r, 0.5).mul(spot.on).mul(solid);
      const glyph = texture(glyphTexture(cos.emblem), vec2(spot.u.div(0.72).add(0.5), spot.v.div(0.72).add(0.5))).r.mul(step(r, 0.36));
      const ink = max(glyph, smoothstep(0.42, 0.44, r));
      return { colour: mix(colour, mix(rgb(EMBLEM_LOOK.disc), rgb(EMBLEM_LOOK.ink), ink), cover), cover };
    },
  };
}
