// The UI drawn over the scene.
const { seeded, halftone, drawSouls } = require('../../art');
const D = require('../infernusDrinks');
const {
  CREAM, GLASS, INGREDIENT, INK, ORANGE, OXBLOOD, PAPER, PI, STEPS, clamp, cut, ellipsePts, fill, ink, panel,
  rect, text, trace, wrap,
} = require('./bottles');

// ---- the UI ---------------------------------------------------------------------------------------------------------

function checkMark(g, x, y, ok, seed, color = '#1f5e4e') {
  g.lineCap = 'round';
  if (ok) ink(g, [[x - 6, y], [x - 1, y + 6], [x + 9, y - 9]], seed, 3, color, false, 0.5);
  else { ink(g, [[x - 6, y - 6], [x + 7, y + 7]], seed, 3, OXBLOOD, false, 0.5); ink(g, [[x + 7, y - 6], [x - 6, y + 7]], seed + 1, 3, OXBLOOD, false, 0.5); }
}
function box(g, x, y, seed) {
  ink(g, rect(x - 9, y - 9, 18, 18), seed, 1.5, 'rgba(26,21,18,0.85)', true, 0.5);
}
// The Order ticket: a torn bar ticket pinned up top left, the Patron's order and the checklist.
// Before Serve a requirement not met yet is an empty box; the X only shows on Serve.
function ticket(g, order, drink, step) {
  const patron = D.PATRONS[order.patron] ?? { name: order.patron };
  const rows = D.ticketRows(order, drink);
  const w = 316, lineFont = '16px "IM Fell"', PITCH = 32;
  const lines = wrap(g, `“${order.line}”`, lineFont, w - 40);
  const h = 124 + lines.length * 20 + rows.length * PITCH;
  g.save();
  g.translate(24, 18);
  g.rotate(-0.03);
  // torn bottom edge
  const rnd = seeded(order.line.length * 7 + 3), torn = [];
  for (let x = w; x >= 0; x -= 9) torn.push([x, h + (rnd() - 0.5) * 7]);
  const shape = [[0, 0], [w, 0], ...torn];
  fill(g, shape.map(([x, y]) => [x + 6, y + 8]), 'rgba(0,0,0,0.45)');
  fill(g, shape, PAPER);
  g.save();
  trace(g, shape, true);
  g.clip();
  // age: a darker edge, a coffee ring, a fold
  const age = g.createRadialGradient(w * 0.45, h * 0.4, w * 0.3, w * 0.5, h * 0.5, w * 0.95);
  age.addColorStop(0, 'rgba(160,120,70,0)');
  age.addColorStop(1, 'rgba(140,100,55,0.35)');
  g.fillStyle = age;
  g.fillRect(0, 0, w, h + 10);
  fill(g, [[0, h * 0.52], [w, h * 0.49], [w, h * 0.49 + 2], [0, h * 0.52 + 2]], 'rgba(120,90,50,0.12)');
  halftone(g, 0, 0, w, h + 10, 6, (u, v) => clamp(Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2 - 0.8) * 0.6, 'rgba(120,85,45,0.35)');
  g.restore();
  ink(g, shape, 8, 1.4, 'rgba(26,21,18,0.8)', true, 0.4);
  // header
  text(g, 'ORDER', 22, 38, '14px Retail', OXBLOOD, 'left', 3);
  text(g, `No. ${11 + (order.line.length % 88)}`, w - 22, 38, 'italic 16px "IM Fell"', 'rgba(26,21,18,0.55)', 'right');
  text(g, patron.name.toUpperCase(), 22, 72, '32px Retail', INK);
  ink(g, [[20, 84], [w - 20, 84]], 9, 1.4, INK, false, 0.4);
  ink(g, [[20, 88], [w - 20, 88]], 10, 0.8, INK, false, 0.4);
  let y = 110;
  lines.forEach((l) => { text(g, l, 22, y, lineFont, '#2a211b'); y += 20; });
  y += 10;
  // one row per thing the Patron asked for, in words: a box, the ask, and its kind faded on the right.
  // Before Serve a row not met yet is an empty box; the X only shows on Serve.
  rows.forEach((r, i) => {
    const seed = 20 + i * 5;
    box(g, 32, y + 4, seed);
    if (r.ok || step === 'serve') checkMark(g, 33, y + 3, r.ok, seed + 2);
    const tagW = text(g, r.label.toUpperCase(), w - 22, y + 9, '11px Retail', 'rgba(26,21,18,0.45)', 'right', 2);
    // a long ask shrinks until it clears its tag (measured a letter at a time, the way text() draws it)
    const widthAt = (px) => { g.font = `${px}px "IM Fell"`; return [...r.text].reduce((a, ch) => a + g.measureText(ch).width, 0); };
    let size = 21;
    while (size > 15 && widthAt(size) > w - 22 - tagW - 28 - 52) size--;
    text(g, r.text, 52, y + 11, `${size}px "IM Fell"`, '#2a211b');
    y += PITCH;
  });
  // the pin
  fill(g, ellipsePts(w / 2 + 3, 14, 9, 9), 'rgba(0,0,0,0.35)');
  fill(g, ellipsePts(w / 2, 11, 8, 8), '#9a2e24');
  fill(g, ellipsePts(w / 2 + 2, 13, 5, 5, -0.6, 2.2, 10), '#6e1e18');
  ink(g, ellipsePts(w / 2, 11, 8, 8), 12, 1.5, INK, true, 0.3);
  ink(g, [[w / 2 - 3, 8], [w / 2 - 1, 6]], 13, 1.6, 'rgba(255,230,210,0.8)', false, 0.1);
  g.restore();
}
// The flavor meter: one row per axis. Its name and the word for where it is now ("Very Mellow", no numbers) on a line
// of their own, the bar under them across the glass's flavor range (Small -6..6, Large -8..8, Extra Large
// -10..10; Extra
// Large before a glass is picked), filled out from the zero tick. Where the Patron asked for that flavor the
// cells of the
// target zone are tinted cream and bracketed underneath. The current value is a cream tick through the bar.
const AXIS_COLOR = { kick: ORANGE, sweet: '#b8323e', smoke: '#6f8f9c' };
function meter(g, order, drink) {
  const x = 18, y = 494, w = 384, h = 172;
  panel(g, x, y, w, h);
  const flavor = D.flavorOf(drink), N = GLASS[drink.glass]?.range ?? 10;
  const bx0 = x + 20, bw = w - 40, gap = 2, mid = 6, ch = 14;
  const cw = (bw - mid - (2 * N - 2) * gap) / (2 * N), zeroX = bx0 + bw / 2;
  const cellX = (k) => (k < 0 ? zeroX - mid / 2 - (-k) * cw - (-k - 1) * gap : zeroX + mid / 2 + (k - 1) * (cw + gap));
  const centreX = (k) => (k ? cellX(k) + cw / 2 : zeroX);
  const ks = Array.from({ length: 2 * N + 1 }, (_, i) => i - N);
  D.AXES.forEach((axis, i) => {
    const ry = y + 18 + i * 52, by = ry + 14; // the text line, then the bar
    const reqs = order.flavor.filter((r) => r.axis === axis), asked = reqs.length > 0, v = flavor[axis];
    const ok = reqs.every((r) => D.meets(r, flavor)), inZone = (k) => asked && reqs.every((r) => D.meets(r, { [axis]: k }));
    text(g, axis.toUpperCase(), bx0, ry + 6, '14px Retail', asked ? CREAM : 'rgba(232,220,196,0.45)', 'left', 2);
    text(g, D.describe(axis, v).toUpperCase(), bx0 + bw, ry + 6, '13px Retail', !asked ? 'rgba(232,220,196,0.45)' : ok ? '#5fe0c8' : CREAM, 'right', 1);
    for (const k of ks) {
      if (!k) continue;
      const cx = cellX(k), filled = (v > 0 && k > 0 && k <= v) || (v < 0 && k < 0 && k >= v);
      fill(g, rect(cx, by, cw, ch), filled ? AXIS_COLOR[axis] : inZone(k) ? 'rgba(232,220,196,0.22)' : '#1c2527');
      if (filled) fill(g, rect(cx, by + ch * 0.6, cw, ch * 0.4), 'rgba(0,0,0,0.22)');
    }
    fill(g, rect(zeroX - 1, by - 3, 2, ch + 6), inZone(0) ? CREAM : 'rgba(232,220,196,0.5)');
    // the target zone's bracket under the bar
    const zone = ks.filter(inZone);
    if (zone.length) {
      const zx0 = zone[0] ? cellX(zone[0]) : zeroX - 3, zx1 = zone.at(-1) ? cellX(zone.at(-1)) + cw : zeroX + 3;
      ink(g, [[zx0, by + ch + 3], [zx0, by + ch + 7], [zx1, by + ch + 7], [zx1, by + ch + 3]], 200 + i, 1.4, CREAM, false, 0.15);
    }
    // the current value: a cream tick with a dark edge, just proud of the bar
    const mx = centreX(clamp(v, -N, N));
    fill(g, rect(mx - 2.5, by - 3, 5, ch + 6), INK);
    fill(g, rect(mx - 1.5, by - 2, 3, ch + 4), CREAM);
  });
}
// The timer: a burning matchstick and the seconds left; the bet under it.
function timer(g, msLeft, bet, souls) {
  const x = 968, y = 14, w = 216, h = 128, left = clamp(msLeft / D.TIME_MS), secs = Math.max(0, Math.ceil(msLeft / 1000));
  panel(g, x, y, w, h);
  text(g, 'TIME', x + 16, y + 24, '13px Retail', 'rgba(232,220,196,0.6)', 'left', 3);
  text(g, String(secs), x + w - 16, y + 72, '58px Retail', secs <= 15 ? ORANGE : CREAM, 'right');
  // the match: burns from the head (right) toward the end you hold
  const m0 = x + 18, m1 = x + 110, my = y + 72, burnX = m0 + (m1 - m0) * left;
  const stick = [[m0, my - 3], [burnX, my - 3], [burnX, my + 3], [m0, my + 3]];
  fill(g, stick, '#d9b27a');
  fill(g, [[m0, my + 0.5], [burnX, my + 0.5], [burnX, my + 3], [m0, my + 3]], '#a8834e');
  ink(g, stick, 220, 1.3, INK, true, 0.2);
  if (left < 1) { // the burnt part: a thin black curl that droops
    const burnt = Array.from({ length: 12 }, (_, i) => { const t = i / 11, px = burnX + (m1 - burnX) * t; return [px, my + Math.sin(t * PI) * 2 + t * t * 6]; });
    ink(g, burnt, 221, 3, '#6a5848', false, 0.4);
    ink(g, burnt.map(([px, py]) => [px, py - 1]), 222, 1, 'rgba(150,138,124,0.6)', false, 0.4);
    ink(g, burnt.slice(-3), 224, 2, '#9a9086', false, 0.2); // the ash at the end
  } else { // the unstruck head
    fill(g, ellipsePts(m1 + 3, my, 7, 5), '#9a2e24');
    ink(g, ellipsePts(m1 + 3, my, 7, 5), 223, 1.3, INK, true, 0.2);
  }
  if (left > 0) { // the flame: flat comic tongues, blue at its root
    const fx = burnX, fy = my - 1, k = 1.35;
    const tongue = (s) => [[fx - 6 * s * k, fy + 3], [fx - 8 * s * k, fy - 8 * s * k], [fx - 2 * s * k, fy - 19 * s * k], [fx + 3 * s * k, fy - 27 * s * k], [fx + 5 * s * k, fy - 15 * s * k], [fx + 8 * s * k, fy - 5 * s * k], [fx + 5 * s * k, fy + 3]];
    fill(g, tongue(1), '#c2461d');
    fill(g, tongue(0.72).map(([px, py]) => [px, py + 1]), '#f6a63e');
    fill(g, tongue(0.4).map(([px, py]) => [px, py + 1]), '#ffe7a8');
    fill(g, ellipsePts(fx, fy + 1, 4.5, 3.2), '#3f6fbf');
    ink(g, tongue(1), 231, 1.4, INK, true, 0.3);
    // sparks
    for (const [dx, dy] of [[-5, -26], [8, -22]]) fill(g, ellipsePts(fx + dx, fy + dy, 1.4, 1.4, 0, 2 * PI, 6), '#f6a63e');
  }
  ink(g, [[x + 14, y + 90], [x + w - 14, y + 90]], 232, 1, 'rgba(232,220,196,0.35)', false, 0.2);
  text(g, 'BET', x + 16, y + 116, '13px Retail', 'rgba(232,220,196,0.6)', 'left', 3);
  const nw = text(g, Number(bet ?? 0).toLocaleString('en-US'), x + w - 16, y + 118, '24px Retail', '#f2c14e', 'right');
  drawSouls(g, souls, x + w - 16 - nw - 18, y + 98, 22);
}
// The step tabs along the bottom, the current one lit.
function tabs(g, step, drink) {
  const x0 = 418, y = 620, w = 766, gap = 8, tw = (w - gap * 4) / 5, at = STEPS.indexOf(step);
  const cap = GLASS[drink.glass]?.pours;
  STEPS.forEach((s, i) => {
    const x = x0 + i * (tw + gap), shape = cut(x, y, tw, 44, 9), now = i === at, done = i < at;
    fill(g, shape.map(([px, py]) => [px + 3, py + 4]), 'rgba(0,0,0,0.4)');
    fill(g, shape, now ? CREAM : done ? '#2c3a3b' : 'rgba(18,25,27,0.94)');
    trace(g, shape, true);
    g.strokeStyle = now ? INK : 'rgba(232,220,196,0.45)';
    g.lineWidth = 1.4;
    g.stroke();
    if (now) fill(g, rect(x + 9, y, tw - 18, 4), ORANGE);
    const label = s === 'pour' && cap ? `POUR ${drink.pours.length} OF ${cap}` : s.toUpperCase();
    text(g, label, x + tw / 2 + (done ? 8 : 0), y + 29, '18px Retail', now ? INK : done ? 'rgba(232,220,196,0.8)' : 'rgba(232,220,196,0.6)', 'center', 1);
    if (done) {
      g.font = '18px Retail';
      const lw = g.measureText(label).width + label.length - 1;
      checkMark(g, x + tw / 2 - lw / 2 - 6, y + 22, true, 240 + i, '#5fe0c8');
    }
  });
}
// What is in the glass so far (Ice, each pour, Light It), on the counter front.
function recipe(g, drink) {
  const y = 568, slots = [];
  if (drink.glass) text(g, 'IN THE GLASS', 420, y - 10, '12px Retail', 'rgba(232,220,196,0.5)', 'left', 3);
  if (drink.ice) slots.push({ name: D.ICE.find((i) => i.key === drink.ice).name, color: '#cfe3e0', ice: true });
  for (const k of drink.pours) slots.push({ name: INGREDIENT[k].name, color: INGREDIENT[k].color });
  const cap = GLASS[drink.glass]?.pours ?? 0;
  for (let i = drink.pours.length; i < cap; i++) slots.push({ empty: true });
  if (drink.stirred) slots.push({ name: 'Stirred', color: '#b3aa96' });
  if (drink.lit) slots.push({ name: 'Lit', color: '#e4672a', fire: true });
  g.font = '13px Retail';
  for (const s of slots) s.w = s.empty ? 38 : Math.max(76, g.measureText(s.name.toUpperCase()).width + 40);
  const total = slots.reduce((a, s) => a + s.w + 6, -6), k = Math.min(1, 766 / total); // a long recipe shrinks to fit
  g.save();
  g.translate(418, y);
  g.scale(k, k);
  g.translate(-418, -y);
  let x = 418;
  for (const [i, s] of slots.entries()) {
    const sw = s.w, shape = cut(x, y, sw, 34, 6);
    fill(g, shape, s.empty ? 'rgba(18,25,27,0.6)' : 'rgba(18,25,27,0.92)');
    trace(g, shape, true);
    g.strokeStyle = s.empty ? 'rgba(232,220,196,0.25)' : 'rgba(232,220,196,0.6)';
    g.setLineDash(s.empty ? [3, 3] : []);
    g.lineWidth = 1.2;
    g.stroke();
    g.setLineDash([]);
    if (!s.empty) {
      const sq = s.ice ? cut(x + 9, y + 9, 16, 16, 3) : s.fire ? [[x + 17, y + 6], [x + 25, y + 20], [x + 21, y + 28], [x + 13, y + 28], [x + 9, y + 20]] : [[x + 12, y + 8], [x + 22, y + 8], [x + 24, y + 26], [x + 10, y + 26]];
      fill(g, sq, s.color);
      ink(g, sq, 260 + i, 1.2, INK, true, 0.2);
      text(g, s.name.toUpperCase(), x + 32, y + 22, '13px Retail', CREAM);
    }
    x += sw + 6;
  }
  g.restore();
}

module.exports = { ticket, meter, timer, tabs, recipe };
