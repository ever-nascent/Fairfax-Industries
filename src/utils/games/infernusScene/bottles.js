// Small drawing helpers, and the bottles: one flat comic bottle per ingredient.
const path = require('node:path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { ASSETS, seeded, halftone } = require('../../art');
const D = require('../infernusDrinks');

GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'IMFeENrm28P.ttf'), 'IM Fell');
const W = 1200, H = 680;
const INK = '#1a1512', CREAM = '#e8dcc4', TEAL = '#1b2426', ORANGE = '#d9682b', BRASS = '#b8914a', OXBLOOD = '#7a2620';
const PAPER = '#e6d6b4';
const PI = Math.PI;
const GLASS_X = 600, COUNTER_Y = 458, GLASS_Y = 486, GLASS_S = 1.4; // the glass on the counter
const SHELF_Y = 190; // the back shelf the bottles stand on
const STEPS = ['glass', 'ice', 'pour', 'garnish', 'serve'];
const ICE_LEVEL = { none: 0, less: 1, more: 2 };
const INGREDIENT = Object.fromEntries(D.INGREDIENTS.map((i) => [i.key, i]));
const GLASS = Object.fromEntries(D.GLASSES.map((x) => [x.key, x]));
// ---- small drawing helpers ---------------------------------------------------------------------------------------

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const rgbOf = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => { const B = rgb(b); return '#' + rgb(a).map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const darker = (h, k) => mix(h, '#000000', k);
const lighter = (h, k) => mix(h, '#ffffff', k);
const ease = (t) => t * t * (3 - 2 * t);
// Extra points along a line, then a smooth seeded drift of up to `amp` px: a hand's unsteadiness.
function wobble(pts, seed, amp = 0.7, closed = false) {
  const out = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  if (!closed) out.push(pts.at(-1));
  const rnd = seeded(seed), p1 = rnd() * 9, p2 = rnd() * 9, p3 = rnd() * 9, p4 = rnd() * 9;
  return out.map(([x, y], i) => [x + amp * (Math.sin(i * 0.21 + p1) * 0.7 + Math.sin(i * 0.53 + p2) * 0.3), y + amp * (Math.sin(i * 0.19 + p3) * 0.7 + Math.sin(i * 0.47 + p4) * 0.3)]);
}
function trace(g, pts, closed = false) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}
function ink(g, pts, seed, w, color = INK, closed = false, amp = 0.7) {
  trace(g, wobble(pts, seed, amp, closed), closed);
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}
function fill(g, pts, color) {
  trace(g, pts, true);
  g.fillStyle = color;
  g.fill();
}
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
// A box with its corners cut off (the Deadlock UI shape).
const cut = (x, y, w, h, c) => [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]];
const ellipsePts = (cx, cy, rx, ry, a0 = 0, a1 = 2 * PI, n = 36) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
// A dark UI panel: slate, a thin cream double rule, cut corners.
function panel(g, x, y, w, h, c = 12, alpha = 0.93) {
  fill(g, cut(x + 4, y + 5, w, h, c), 'rgba(0,0,0,0.35)');
  fill(g, cut(x, y, w, h, c), `rgba(20,28,30,${alpha})`);
  trace(g, cut(x, y, w, h, c), true);
  g.strokeStyle = 'rgba(232,220,196,0.85)';
  g.lineWidth = 1.5;
  g.stroke();
  trace(g, cut(x + 4, y + 4, w - 8, h - 8, c - 2), true);
  g.strokeStyle = 'rgba(232,220,196,0.3)';
  g.lineWidth = 1;
  g.stroke();
}
// Retail only has letters, digits, '.' and ','; anything else (- & : + ' ...) is drawn in IM Fell at the same size,
// a minus as an en dash so it is as wide as the digits' stroke.
const RETAIL_HAS = /[A-Za-z0-9 .,]/;
function text(g, str, x, y, font, color, align = 'left', spacing = 0) {
  const fallback = font.includes('Retail') ? font.replace('Retail', '"IM Fell"') : font;
  const chars = [...str].map((ch) => (RETAIL_HAS.test(ch) || fallback === font ? [ch, font] : [ch === '-' ? '–' : ch, fallback]));
  const widths = chars.map(([ch, f]) => { g.font = f; return g.measureText(ch).width + spacing; });
  const total = widths.reduce((a, b) => a + b, 0) - spacing;
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  g.fillStyle = color;
  g.textAlign = 'left';
  chars.forEach(([ch, f], i) => { g.font = f; g.fillText(ch, cx, y); cx += widths[i]; });
  return total;
}
function wrap(g, str, font, max) {
  g.font = font;
  const lines = [];
  let line = '';
  for (const word of str.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
// ---- the bottles: one flat comic bottle per ingredient --------------------------------------------------------------
// Each is a turned profile ([y, half width] from the base up, y up is negative) at scale 1, (0, 0) the base's centre.
// glass: the bottle's own glass, liquid: how high the drink inside comes (0..1 of the body), label: [top,
// bottom, band],
// cap: how its top is closed, glyph: the little mark on its label.

const BOTTLES = {
  rye: { prof: [[0, 17], [-70, 17], [-76, 14], [-84, 7], [-102, 6], [-104, 7]], glass: '#3d2a1c', liquid: 0.92, label: [-56, -24, ORANGE], cap: 'wax', glyph: 'flame' },
  rum: { prof: [[0, 21], [-48, 21], [-58, 16], [-66, 8], [-84, 7], [-86, 8]], glass: '#2b1a12', liquid: 0, label: [-42, -14, OXBLOOD], cap: 'black', glyph: 'anchor' },
  absinthe: { prof: [[0, 14], [-62, 14], [-74, 9], [-84, 5], [-112, 5], [-114, 6]], glass: '#2e4a1f', liquid: 0.85, label: [-50, -22, '#5d8a2e'], cap: 'foil', glyph: 'star' },
  scotch: { prof: [[0, 20], [-58, 20], [-62, 17], [-66, 9], [-74, 9], [-76, 10]], glass: '#2a2a26', liquid: 0.88, label: [-46, -20, '#3a3f3c'], cap: 'stopper', glyph: 'smoke' },
  cordial: { prof: [[0, 10], [-3, 17], [-10, 23], [-22, 25], [-34, 23], [-44, 16], [-50, 9], [-54, 5], [-78, 5], [-80, 6]], glass: '#3a1216', liquid: 0.95, label: [-32, -14, '#d9a24a'], cap: 'cork', glyph: 'cherry' },
  honey: { prof: [[0, 20], [-4, 22], [-50, 22], [-55, 18], [-59, 14], [-66, 14]], glass: '#4a3414', liquid: 0.8, label: [-40, -16, '#7a4e1c'], cap: 'cloth', glyph: 'hex' },
  bitters: { prof: [[0, 13], [-46, 13], [-53, 9], [-58, 5], [-68, 5], [-70, 6]], glass: '#2a0e0c', liquid: 0, label: [-48, -6, OXBLOOD], cap: 'dasher', glyph: 'b' },
  lemon: { prof: [[0, 15], [-6, 19], [-28, 19], [-44, 13], [-54, 8], [-66, 8], [-68, 9]], glass: '#4b4a2c', liquid: 0.78, label: [-30, -12, '#b9a73a'], cap: 'cork', glyph: 'lemon' },
  soda: { prof: [[0, 17], [-72, 17], [-76, 15], [-78, 12]], glass: '#38544f', liquid: 0.7, label: [-50, -26, '#3f7f8c'], cap: 'siphon', glyph: 'bubbles' },
  // ponytail: the five below borrow the shapes above until the bottles are redesigned
  ginger: { prof: [[0, 13], [-46, 13], [-53, 9], [-58, 5], [-70, 5], [-72, 6]], glass: '#4a3414', liquid: 0.8, label: [-40, -14, '#b8862e'], cap: 'cork', glyph: 'hex' },
  mint: { prof: [[0, 15], [-6, 19], [-28, 19], [-44, 13], [-54, 8], [-66, 8], [-68, 9]], glass: '#2e4a33', liquid: 0.8, label: [-30, -12, '#5d9a6a'], cap: 'cork', glyph: 'star' },
  tonic: { prof: [[0, 16], [-62, 16], [-70, 11], [-80, 6], [-92, 6], [-94, 7]], glass: '#3c514a', liquid: 0.75, label: [-48, -22, '#6c8f86'], cap: 'foil', glyph: 'bubbles' },
  cider: { prof: [[0, 20], [-4, 22], [-50, 22], [-55, 18], [-59, 12], [-66, 12]], glass: '#4a2414', liquid: 0.85, label: [-40, -16, ORANGE], cap: 'cloth', glyph: 'flame' },
  cream: { prof: [[0, 18], [-40, 18], [-48, 13], [-54, 9], [-62, 9], [-64, 10]], glass: '#4e463a', liquid: 0.9, label: [-34, -14, '#8a7a5a'], cap: 'stopper', glyph: 'smoke' },
};
const BOTTLE_ORDER = D.INGREDIENTS.map((i) => i.key);
// The Deadlock card each bottle's label is printed with, as a small one-colour stamp in the label's own colour (the
// card's motif inked, the rest left paper): Infernus' own fire on the hard stuff, items for the rest.
const LABEL_ART = {
  rye: 'a_afterburn', scotch: 'a_concussive_combustion', absinthe: 'i_ethereal_shift', cordial: 'i_blood_tribute',
  honey: 'i_golden_goose_egg', bitters: 'i_decay', lemon: 'i_lucky_shot', ginger: 'i_fleetfoot', mint: 'i_healing_rite',
  tonic: 'i_restorative_shot', soda: 'i_mystic_burst', cream: 'i_spirit_burn', cider: 'i_alchemical_fire',
};
const labelArt = new Map();
const loadLabelArt = async () => {
  for (const [key, icon] of Object.entries(LABEL_ART)) {
    if (labelArt.has(key)) continue;
    const img = await loadImage(path.join(ASSETS, 'emojis', icon + '.png')), N = 64, c = createCanvas(N, N), g = c.getContext('2d');
    g.drawImage(img, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N), p = d.data, [R, G, B] = rgbOf(darker(BOTTLES[key].label[2], 0.15)), ls = [];
    const lum = (i) => 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) ls.push(lum(i));
    // Otsu's split between the card's light and dark, then ink the smaller side: that's its motif
    const hist = new Array(256).fill(0);
    for (const l of ls) hist[Math.min(255, Math.floor(l))]++;
    let cut = 128, best = -1, wB = 0, sB = 0;
    const sum = hist.reduce((a, h, i) => a + h * i, 0);
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; sB += t * hist[t];
      const wF = ls.length - wB;
      if (!wB || !wF) continue;
      const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
      if (v > best) { best = v; cut = t; }
    }
    const darkIsSmall = ls.filter((l) => l <= cut).length < ls.length / 2;
    for (let i = 0; i < p.length; i += 4) {
      const on = p[i + 3] > 128 && (lum(i) <= cut) === darkIsSmall;
      p[i] = R; p[i + 1] = G; p[i + 2] = B; p[i + 3] = on ? 255 : 0;
    }
    g.putImageData(d, 0, 0);
    labelArt.set(key, c);
  }
};
// Where they stand on the back shelf: seeded gaps and sizes so the row looks stocked by hand, one leaning on its
// neighbour, two labels stuck on crooked. Fixed, so a bottle taken down leaves its own gap.
const SHELF = (() => {
  const rnd = seeded(4242), x0 = 356, x1 = 846;
  const items = BOTTLE_ORDER.map((key) => { const sc = 0.82 * (0.86 + rnd() * 0.22); return { key, sc, w: 2 * Math.max(...BOTTLES[key].prof.map((p) => p[1])) * sc }; });
  const gaps = items.slice(1).map(() => 6 + rnd() * 24), k = (x1 - x0 - items.reduce((a, b) => a + b.w, 0)) / gaps.reduce((a, b) => a + b, 0);
  let x = x0;
  items.forEach((it, i) => { it.x = x + it.w / 2; x += it.w + (gaps[i] ?? 0) * k; });
  items[3].rot = 0.087;
  items[1].labelTilt = 0.05;
  items[6].labelTilt = -0.05;
  return items;
})();
function hwAt(prof, y) {
  if (y >= prof[0][0]) return prof[0][1];
  for (let i = 1; i < prof.length; i++) {
    const [y1, w1] = prof[i - 1], [y2, w2] = prof[i];
    if (y >= y2) return w1 + ((w2 - w1) * (y - y1)) / (y2 - y1);
  }
  return prof.at(-1)[1];
}
const silhouette = (prof) => [...prof.map(([y, w]) => [-w, y]), ...prof.slice().reverse().map(([y, w]) => [w, y])];
function glyph(g, kind, x, y, r, seed) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const L = (pts, w = 1.1) => ink(g, pts, seed++, w, INK, false, 0.25);
  if (kind === 'flame') {
    fill(g, [[x, y - r], [x + r * 0.55, y - r * 0.1], [x + r * 0.4, y + r * 0.6], [x, y + r * 0.8], [x - r * 0.45, y + r * 0.55], [x - r * 0.5, y - r * 0.05], [x - r * 0.15, y + r * 0.1]], INK);
  } else if (kind === 'anchor') {
    L([[x, y - r * 0.8], [x, y + r * 0.8]]); L([[x - r * 0.4, y - r * 0.4], [x + r * 0.4, y - r * 0.4]]);
    L(ellipsePts(x, y + r * 0.2, r * 0.7, r * 0.6, 0.2, PI - 0.2, 10));
  } else if (kind === 'star') {
    fill(g, Array.from({ length: 8 }, (_, i) => { const a = (i * PI) / 4 - PI / 2, k = i % 2 ? 0.35 : 1; return [x + Math.cos(a) * r * k, y + Math.sin(a) * r * k]; }), INK);
  } else if (kind === 'smoke') {
    for (let i = -1; i <= 1; i++) L(Array.from({ length: 7 }, (_, k) => [x + i * r * 0.55 + Math.sin(k * 1.1) * r * 0.18, y + r * 0.8 - (k * r * 1.6) / 6]), 1);
  } else if (kind === 'cherry') {
    for (const dx of [-0.4, 0.4]) { trace(g, ellipsePts(x + dx * r, y + r * 0.4, r * 0.38, r * 0.38), true); g.fillStyle = OXBLOOD; g.fill(); }
    L([[x - r * 0.4, y + r * 0.1], [x, y - r * 0.8], [x + r * 0.4, y + r * 0.1]], 0.9);
  } else if (kind === 'hex') {
    L(Array.from({ length: 7 }, (_, i) => [x + Math.cos((i * PI) / 3) * r * 0.8, y + Math.sin((i * PI) / 3) * r * 0.8]), 1.2);
  } else if (kind === 'b') {
    text(g, 'B', x, y + r * 0.55, `${Math.round(r * 1.7)}px "IM Fell"`, INK, 'center');
  } else if (kind === 'lemon') {
    trace(g, [...ellipsePts(x, y + r * 0.3, r * 0.85, r * 0.85, PI, 2 * PI, 14)], true);
    g.fillStyle = '#d8c23a'; g.fill();
    L([...ellipsePts(x, y + r * 0.3, r * 0.85, r * 0.85, PI, 2 * PI, 14), [x - r * 0.85, y + r * 0.3]]);
    for (const a of [1.25, 1.5, 1.75]) L([[x, y + r * 0.3], [x + Math.cos(a * PI) * r * 0.7, y + r * 0.3 + Math.sin(a * PI) * r * 0.7]], 0.8);
  } else if (kind === 'bubbles') {
    for (const [dx, dy, k] of [[-0.3, 0.4, 0.3], [0.25, 0, 0.38], [-0.1, -0.5, 0.22]]) L(ellipsePts(x + dx * r, y + dy * r, r * k, r * k, 0, 2 * PI, 12), 1);
  }
}
// One bottle with its base's centre at the origin of the current transform, scale s. open: uncorked (pouring).
function drawBottle(g, key, s, seed = 0, open = false, labelTilt = 0) {
  const b = BOTTLES[key], ing = INGREDIENT[key], prof = b.prof.map(([y, w]) => [y * s, w * s]);
  const sil = silhouette(prof), top = prof.at(-1)[0], maxW = Math.max(...prof.map((p) => p[1]));
  const S = 900 + BOTTLE_ORDER.indexOf(key) * 37 + seed;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // body: its own glass, the drink inside up to its level (dark bottles show only a hint of it)
  fill(g, sil, b.glass);
  g.save();
  trace(g, sil, true);
  g.clip();
  const bodyTop = prof.find(([, w], i) => i && w < prof[i - 1][1] * 0.8)?.[0] ?? top;
  const level = b.liquid ? bodyTop * b.liquid : null;
  if (level != null) {
    g.fillStyle = mix(ing.color, b.glass, 0.25);
    g.fillRect(-maxW - 2, level, maxW * 2 + 4, -level + 2);
    g.fillStyle = lighter(ing.color, 0.25);
    g.fillRect(-maxW - 2, level, maxW * 2 + 4, 1.6 * s);
  }
  // the label: cream paper, its colour band, the mark; top and bottom edges curve round the body
  const [l0, l1, band] = b.label.map((v, i) => (i < 2 ? v * s : v));
  const lw = hwAt(prof, (l0 + l1) / 2) * 0.86, sag = lw * 0.18;
  g.save();
  if (labelTilt) { // stuck on crooked: turned about its middle and slipped a little down
    g.translate(0, (l0 + l1) / 2 + Math.sign(labelTilt) * 2.5 * s);
    g.rotate(labelTilt);
    g.translate(0, -(l0 + l1) / 2);
  }
  const labelPts = [...ellipsePts(0, l0, lw, sag, PI, 0, 14), ...ellipsePts(0, l1, lw, sag, 0, PI, 14)];
  fill(g, labelPts, '#e3d3ae');
  g.save();
  trace(g, labelPts, true);
  g.clip();
  g.fillStyle = band;
  g.fillRect(-lw, l1 - (l1 - l0) * 0.26 + sag * 0.3, lw * 2, (l1 - l0) * 0.12);
  g.fillRect(-lw, l0 + (l1 - l0) * 0.08 + sag * 0.3, lw * 2, (l1 - l0) * 0.06);
  g.restore();
  const art = labelArt.get(key);
  if (art) { // the stamp, in a thin ring of the same colour, in the clear paper between the two bands
    const clearTop = l0 + (l1 - l0) * 0.14 + sag * 0.3, clearBot = l1 - (l1 - l0) * 0.26 + sag * 0.3, my = (clearTop + clearBot) / 2;
    const mr = Math.min(lw * 0.42, (clearBot - clearTop) / 2 - 1.6 * s), disc = ellipsePts(0, my, mr, mr, 0, 2 * PI, 20);
    g.save();
    trace(g, disc, true);
    g.clip();
    g.drawImage(art, -mr * 1.15, my - mr * 1.15, mr * 2.3, mr * 2.3);
    g.restore();
    ink(g, disc, S + 5, 0.8 * s, darker(band, 0.15), true, 0.15);
  } else glyph(g, b.glyph, 0, (l0 + l1) / 2 - 1 * s, Math.min(lw, (l1 - l0)) * 0.36, S + 5);
  ink(g, labelPts, S + 6, 0.9 * s, 'rgba(26,21,18,0.75)', true, 0.3);
  g.restore();
  // shadow side: a hard edge, dots growing toward the far side
  g.fillStyle = 'rgba(8,6,6,0.34)';
  trace(g, [...wobble(prof.map(([y, w]) => [w * 0.28, y]), S + 7, 0.6), [maxW + 4, top], [maxW + 4, 4]], true);
  g.fill();
  halftone(g, -maxW, top, maxW * 2, -top, 3.6 * s, (u) => clamp((u - 0.62) * 2.6) * 0.8, 'rgba(10,6,6,0.5)');
  g.restore();
  // the one clean highlight on the glass, plus a short tick
  const hy0 = -6 * s, hy1 = bodyTop * 0.9;
  ink(g, [[-hwAt(prof, hy0) * 0.62, hy0], [-hwAt(prof, (hy0 + hy1) / 2) * 0.62, (hy0 + hy1) / 2], [-hwAt(prof, hy1) * 0.6, hy1]], S + 8, 1.8 * s, 'rgba(240,236,222,0.75)', false, 0.4);
  ink(g, [[-hwAt(prof, top * 0.9) * 0.5, top * 0.94], [-hwAt(prof, top * 0.9) * 0.5, top * 0.84]], S + 9, 1.3 * s, 'rgba(240,236,222,0.6)', false, 0.2);
  if (!open || b.cap === 'siphon') cap(g, b.cap, top, prof.at(-1)[1], s, S);
  else fill(g, ellipsePts(0, top, prof.at(-1)[1] - 1.2 * s, 2.4 * s), INK); // the open neck
  ink(g, sil, S + 10, 1.9 * s, INK, true, 0.55);
}
function cap(g, kind, y, w, s, S) {
  if (kind === 'wax') { // a cork sealed in dripping red wax
    const pts = [[-w - 1.5 * s, y + 9 * s], [-w - 1.5 * s, y - 7 * s], [w + 1.5 * s, y - 7 * s], [w + 1.5 * s, y + 6 * s], [w * 0.4, y + 6 * s], [w * 0.2, y + 13 * s], [-w * 0.1, y + 6 * s], [-w * 0.6, y + 9 * s]];
    fill(g, pts, '#8e2a22');
    fill(g, rect(w * 0.15, y - 7 * s, w + 1.5 * s - w * 0.15, 13 * s), '#6e1e18');
    ink(g, pts, S + 20, 1.5 * s, INK, true, 0.3);
  } else if (kind === 'black' || kind === 'foil') {
    const c = kind === 'foil' ? '#c9a24e' : '#24201c', pts = rect(-w - 1.2 * s, y - 9 * s, (w + 1.2 * s) * 2, 14 * s);
    fill(g, pts, c);
    fill(g, rect(w * 0.2, y - 9 * s, w + 1.2 * s - w * 0.2, 14 * s), darker(c, 0.35));
    if (kind === 'foil') ink(g, [[-w, y - 2 * s], [w, y - 2 * s]], S + 21, 0.9 * s, '#7a5a26', false, 0.2);
    ink(g, pts, S + 22, 1.5 * s, INK, true, 0.3);
  } else if (kind === 'stopper') { // a round glass stopper
    const pts = ellipsePts(0, y - 8 * s, 9 * s, 8 * s);
    fill(g, pts, '#4a4e4a');
    fill(g, ellipsePts(2 * s, y - 7 * s, 6 * s, 6 * s, -1.2, 1.9, 12), '#33362f');
    ink(g, [[-4 * s, y - 12 * s], [-2 * s, y - 14 * s]], S + 23, 1.4 * s, 'rgba(240,236,222,0.8)', false, 0.2);
    ink(g, pts, S + 24, 1.5 * s, INK, true, 0.3);
  } else if (kind === 'cork') {
    const pts = [[-w + 0.5 * s, y + 2 * s], [-w - 0.5 * s, y - 9 * s], [w + 0.5 * s, y - 9 * s], [w - 0.5 * s, y + 2 * s]];
    fill(g, pts, '#b08a5a');
    fill(g, [[w * 0.25, y + 2 * s], [w * 0.25, y - 9 * s], [w + 0.5 * s, y - 9 * s], [w - 0.5 * s, y + 2 * s]], '#8a6a42');
    ink(g, pts, S + 25, 1.4 * s, INK, true, 0.3);
  } else if (kind === 'cloth') { // a cloth tied over a jar
    const pts = [[-w - 4 * s, y + 7 * s], [-w - 2 * s, y - 4 * s], [-w * 0.3, y - 8 * s], [w * 0.4, y - 8 * s], [w + 2 * s, y - 4 * s], [w + 5 * s, y + 8 * s], [w * 0.5, y + 4 * s], [0, y + 9 * s], [-w * 0.5, y + 4 * s]];
    fill(g, pts, '#c9b58f');
    fill(g, [[w * 0.3, y - 8 * s], [w + 2 * s, y - 4 * s], [w + 5 * s, y + 8 * s], [w * 0.5, y + 4 * s]], '#a08c66');
    ink(g, pts, S + 26, 1.4 * s, INK, true, 0.3);
    ink(g, [[-w - 1 * s, y + 1 * s], [w + 1 * s, y + 1 * s]], S + 27, 1.6 * s, OXBLOOD, false, 0.3);
  } else if (kind === 'dasher') { // a bitters dasher top
    const pts = [[-w - 1 * s, y + 2 * s], [-w - 1 * s, y - 5 * s], [-2 * s, y - 9 * s], [2 * s, y - 9 * s], [w + 1 * s, y - 5 * s], [w + 1 * s, y + 2 * s]];
    fill(g, pts, '#9a9a90');
    fill(g, [[w * 0.2, y + 2 * s], [w * 0.2, y - 6 * s], [w + 1 * s, y - 5 * s], [w + 1 * s, y + 2 * s]], '#6e6e66');
    ink(g, pts, S + 28, 1.3 * s, INK, true, 0.3);
  } else if (kind === 'siphon') { // a soda siphon's metal head, lever and spout
    const head = [[-w - 2 * s, y + 4 * s], [-w + 1 * s, y - 20 * s], [w - 1 * s, y - 24 * s], [w + 2 * s, y + 4 * s]];
    fill(g, head, '#8f9590');
    fill(g, [[w * 0.2, y + 4 * s], [w * 0.2, y - 23 * s], [w - 1 * s, y - 24 * s], [w + 2 * s, y + 4 * s]], '#5f6562');
    ink(g, head, S + 29, 1.5 * s, INK, true, 0.3);
    const spout = [[-w + 1 * s, y - 16 * s], [-w - 12 * s, y - 22 * s], [-w - 13 * s, y - 18 * s], [-w + 1 * s, y - 10 * s]];
    fill(g, spout, '#8f9590');
    ink(g, spout, S + 30, 1.3 * s, INK, true, 0.3);
    ink(g, [[w * 0.2, y - 24 * s], [w + 10 * s, y - 34 * s], [w + 14 * s, y - 31 * s]], S + 31, 2.4 * s, INK, false, 0.3);
    ink(g, [[w * 0.2, y - 24 * s], [w + 10 * s, y - 34 * s], [w + 14 * s, y - 31 * s]], S + 32, 1 * s, '#b8b8ae', false, 0.3);
    ink(g, [[-w + 3 * s, y - 2 * s], [-w + 4 * s, y - 16 * s]], S + 33, 1.2 * s, 'rgba(240,236,222,0.8)', false, 0.2);
  }
}

module.exports = {
  W, H, INK, CREAM, TEAL, ORANGE, BRASS, OXBLOOD, PAPER, PI, GLASS_X, COUNTER_Y, GLASS_Y, GLASS_S, SHELF_Y,
  STEPS, ICE_LEVEL, INGREDIENT, GLASS, clamp, rgbOf, rgb, mix, darker, lighter, ease, wobble, trace, ink,
  fill, rect, cut, ellipsePts, panel, text, wrap, BOTTLES, loadLabelArt, SHELF, hwAt, silhouette, drawBottle,
};
