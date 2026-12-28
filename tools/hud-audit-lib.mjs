// HUD audit core (Track U, U.1/U.3), shared by tools/hud-overlap.mjs (the CLI) and tools/smoke.mjs (the hud-layout scenarios).
// No Playwright import here: callers pass a Playwright `page`. `forceOpen` and `measure` run inside the page (they are
// serialised by page.evaluate, so they must stay self-contained); `findProblems` is pure geometry, unit-tested in
// tests/hud-audit-lib.test.js.

/** Two boxes overlap when they share more than this many px on both axes (touching edges and 1px rounding do not count). */
export const OVERLAP_MIN = 1;
/** A box is clipped when it sticks out of the viewport by more than this many px. */
export const CLIP_SLACK = 0.5;

/**
 * Pure geometry. boxes: [{ name, l, t, r, b }]; returns the intersecting pairs and the boxes outside the viewport.
 */
export function findProblems(boxes, vw, vh) {
  const clipped = boxes
    .filter((x) => x.l < -CLIP_SLACK || x.t < -CLIP_SLACK || x.r > vw + CLIP_SLACK || x.b > vh + CLIP_SLACK)
    .map((x) => ({ name: x.name, r: [x.l, x.t, x.r, x.b].map(Math.round) }));
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      const w = Math.min(a.r, c.r) - Math.max(a.l, c.l), h = Math.min(a.b, c.b) - Math.max(a.t, c.t);
      if (w > OVERLAP_MIN && h > OVERLAP_MIN) overlaps.push({ a: a.name, b: c.name, w: Math.round(w), h: Math.round(h), ra: [a.l, a.t, a.r, a.b].map(Math.round), rb: [c.l, c.t, c.r, c.b].map(Math.round) });
    }
  }
  return { overlaps, clipped };
}

/** One line per problem, for CLI output and smoke failures. */
export function describeProblems(res, tag = '') {
  const p = tag ? `[${tag}] ` : '';
  return [
    ...res.overlaps.map((o) => `${p}${o.a} x ${o.b}: ${o.w}x${o.h}px  ${JSON.stringify(o.ra)} / ${JSON.stringify(o.rb)}`),
    ...res.clipped.map((c) => `${p}${c.name} clipped by the viewport: ${JSON.stringify(c.r)}`),
  ];
}

export const fastForward = (page, seconds) => page.evaluate((s) => {
  const m = window.starfall.game.net.match;
  for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05);
}, seconds);

/** Runs in the page: forces every optional HUD window open. Returns notes about what could not be opened. */
export function forceOpen(view) {
  const g = window.starfall.game;
  const notes = [];
  const $ = (s) => document.querySelector(s);
  try { g.combatText.toggleLog(true); } catch { notes.push('combat log'); }
  try {
    // team window: open it if it starts folded (phones)
    const tw = $('.tw-panel');
    if (tw && !tw.hidden && tw.classList.contains('collapsed')) tw.querySelector('.tw-btn:last-child').click();
  } catch { notes.push('team window'); }
  try {
    const fl = $('.fld-list');
    if (fl && fl.hidden) notes.push('fields list (not announced)');
  } catch { notes.push('fields list'); }
  try {
    const me = g.roster.get(g.myId);
    for (let i = 0; i < 12; i++) g.hud.chat({ name: 'Scout', color: '#8ac8ff' }, `Contact bearing ${i}, two hostiles near the tower, hold the line and watch the flank`, '', i % 2 === 0);
    g.hud.chat(null, 'Control Field opens soon', 'sys');
    const inp = document.getElementById('chat-input');
    if (inp) inp.hidden = false;
    void me;
  } catch { notes.push('chat'); }
  try {
    const foes = [...g.roster.values()].filter((r) => r.team !== g.team);
    const mates = [...g.roster.values()].filter((r) => r.team === g.team);
    for (let i = 0; i < 6; i++) g.hud.kill(mates[i % Math.max(1, mates.length)] || null, foes[i % Math.max(1, foes.length)] || null, 'rifle');
  } catch { notes.push('kill feed'); }
  try { g.hud.toast('Outpost lost: the western tower fell', 'alert', 60000); g.hud.toast('Reinforcements in 30 s', 'info', 60000); } catch { notes.push('toasts'); }
  try {
    const cap = $('.fld-cap');
    if (cap && cap.hidden) { cap.hidden = false; cap.querySelector('span').textContent = 'Capturing the Ridge tower'; cap.querySelector('small').textContent = 'Hold the zone'; }
  } catch { notes.push('capture bar'); }
  if (view === 'soldier') {
    try {
      g.target = `p${g.myId}`; // the frame shows at once for yourself (an enemy may be out of sight); the tall enemy frame is the same box
    } catch { notes.push('target'); }
    try { $('.prof-badge')?.click(); } catch { notes.push('profession panel'); }
  } else {
    try { document.getElementById('hud').classList.add('show-mods'); } catch { notes.push('modules'); }
    try { // §17.21: units in the Warband list, a production card with a queue, an assault under way
      const m = g.net.match, s = m.teams[g.team].stronghold;
      m.teams[g.team].flux = 4000;
      for (const kind of ['skimmer', 'warden', 'warden', 'crawler']) m.warband.spawn(g.team, kind);
      const b = m.teams[1 - g.team].stronghold, l = Math.hypot(b.x - s.x, b.z - s.z), relay = m.addStructure(g.team, 'beacon', s.x + (b.x - s.x) / l * 150, s.z + (b.z - s.z) / l * 150, 0, 1);
      m.production.queue(g.team, s.id, 'tech.cargo'); m.production.queue(g.team, s.id, 'tech.deepbore');
      m.assault.call(g.team, relay.id);
      g.commanderCtl.selected = s.id;
      setTimeout(() => g.warbandUi.all(), 300);
    } catch (e) { notes.push(`war room (${e.message})`); }
  }
  try { // §17.26 to §17.29: a found and a planted wiretap with lines, a Last Stand to decide, a carried lodestone
    const m = g.net.match, b = m.teams[g.team].stronghold, e = m.teams[1 - g.team].stronghold, S = (id) => g.systems.find((x) => x.id === id);
    const r = m.addStructure(1 - g.team, 'beacon', e.x * 0.5, e.z * 0.5, 0, 1), o = m.addStructure(g.team, 'beacon', b.x * 0.5, b.z * 0.5, 0, 1);
    const T = S('wiretap').messages.tap;
    T({ k: 'on', sid: r.id }); T({ k: 'found', sid: o.id });
    for (let i = 0; i < 4; i++) T({ k: 'line', l: { at: g.time, k: 'order', kind: 'attack', x: i * 40, z: 90 - i * 60 } });
    S('laststand').onWelcome({ gone: [[], []], shield: [0, 0], ask: { until: g.time + 600, pct: 62 } });
    if (view === 'soldier') { const p = m.players.get(g.myId), s = p?.alive && m.lodestone.add(p.pos.x, p.pos.z); if (s) m.lodestone.take(p); }
    S('scent').messages.scent({ k: 'raid', at: g.time + 600, to: [1, 1] }); // §17.30
  } catch (err) { notes.push(`gambits (${err.message})`); }
  return notes;
}

/** Runs in the page: the visible HUD boxes. */
export function measure() {
  const hud = document.getElementById('hud');
  const vw = innerWidth, vh = innerHeight;
  const IGNORE = '.hb-layer, .ct-layer, .tg-brackets, .tg-chip, #dmg-dir, #vignette, #crosshair, #order-marker, .cu-marker, .fm-mark, .ab-tip, .ab-armed, .inv-tip, .hud-ghost';
  const boxes = [];
  const label = (e) => {
    if (e.id) return `#${e.id}`;
    const c = [...e.classList].filter((x) => !/^(sheet|small|ghost)$/.test(x));
    return c.length ? `.${c[0]}` : e.tagName.toLowerCase();
  };
  const walk = (parent, inRegion) => {
    for (const c of parent.children) {
      if (c.matches(IGNORE)) continue;
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
      if (c.hasAttribute('data-hud-region')) { walk(c, true); continue; }
      const b = c.getBoundingClientRect();
      const pos = cs.position === 'absolute' || cs.position === 'fixed';
      if (!pos && !inRegion) { walk(c, false); continue; }
      if (b.width < 2 || b.height < 2) { if (!inRegion) walk(c, false); continue; }
      if (b.width * b.height > 0.6 * vw * vh) { walk(c, false); continue; } // a full-screen layer: look through it
      boxes.push({ name: label(c), l: b.left, t: b.top, r: b.right, b: b.bottom });
    }
  };
  walk(hud, false);
  return { boxes, vw, vh };
}

/**
 * Solo match as `view` ('soldier' | 'commander') with the HUD up and the match fast-forwarded, ready for forceOpen.
 * The page's viewport is the caller's choice.
 */
export async function prepareView(page, base, view) {
  await page.goto(base);
  await page.evaluate((role) => {
    for (const [k, v] of Object.entries({ tips: { soldier: 1, commander: 1 }, role, team: 'auto', size: 3, nolock: true })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
  }, view);
  await page.goto(`${base}/?solo`);
  await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  if (view === 'soldier') {
    await page.keyboard.press('Space');
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 100);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 15000 });
  } else {
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 100);
    await page.waitForFunction(() => !document.getElementById('cmdbar').hidden && document.getElementById('cmd-build').children.length > 0, null, { timeout: 15000 }); // a slow page has not drawn the bar yet
  }
  await page.waitForTimeout(800);
}

/** Opens every optional window, lets the layout settle, measures. Returns { count, overlaps, clipped, notes }. */
export async function openAndMeasure(page, view) {
  const notes = await page.evaluate(forceOpen, view);
  await page.waitForTimeout(700);
  if (view === 'commander') await page.waitForFunction(() => document.querySelector('.wr-prod:not([hidden])') && document.querySelector('.wr-band:not([hidden])'), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  // The layout moves panels over a few frames: measure it at rest, however slow the page is. What stays wrong still fails.
  const frames = () => page.evaluate(() => new Promise((done) => { let n = 3; const f = () => (n-- ? requestAnimationFrame(f) : done()); f(); }));
  const places = (r) => JSON.stringify(r.boxes, (k, v) => (typeof v === 'number' ? Math.round(v / 4) : v));
  let m = await page.evaluate(measure);
  for (let i = 0; i < 12; i++) {
    await frames();
    const next = await page.evaluate(measure), still = places(next) === places(m);
    m = next;
    if (still) break;
  }
  return { count: m.boxes.length, ...findProblems(m.boxes, m.vw, m.vh), notes };
}
