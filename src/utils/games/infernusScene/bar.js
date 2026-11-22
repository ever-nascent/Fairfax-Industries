// The bar: wall, back shelf, lamps and counter.
const path = require('node:path');
const { createCanvas, loadImage, ImageData } = require('@napi-rs/canvas');
const { ASSETS, seeded, halftone } = require('../../art');
const { drawCup } = require('../infernusCups');
const {
  BOTTLES, BRASS, COUNTER_Y, GLASS_X, H, INK, PI, SHELF, SHELF_Y, TEAL, W, clamp, cut, darker, drawBottle,
  ellipsePts, fill, ink, lighter, mix, rect, silhouette, trace, wobble,
} = require('./bottles');

// ---- the bar: wall, back shelf, lamps, counter ---------------------------------------------------------------------

// Flat stepped lamp light: nested shapes a little lighter each, a ring of halftone dots at the edge (comic
// light, no glow).
function lightPool(g, cx, cy, rx, ry, color, steps = [0.07, 0.06, 0.06], seed = 1) {
  g.save();
  g.globalCompositeOperation = 'screen';
  steps.forEach((a, i) => {
    const k = 1 - i * 0.28;
    trace(g, wobble(ellipsePts(cx, cy, rx * k, ry * k, 0, 2 * PI, 40), seed + i, 3, true), true);
    g.fillStyle = color.replace('A', a);
    g.fill();
  });
  halftone(g, cx - rx * 1.25, cy - ry * 1.25, rx * 2.5, ry * 2.5, 7, (u, v) => {
    const d = Math.hypot((u - 0.5) * 2.5, (v - 0.5) * 2.5);
    return d > 1 && d < 1.25 ? (1.25 - d) * 1.6 : 0;
  }, color.replace('A', 0.2));
  g.restore();
}
// A graffiti piece of a game icon, the way a writer paints one: the icon's shape filled flat in `color`
// (where `keep` likes the
// icon's brightness; a number keeps its lit side, brighter than that share of its median, and shades the
// rest), a light rim
// and white shines on the fill, a thick black outline, a 3D block in `back` behind it, black splatter and drips.
const SPRAY_INK = '#0d0b0a';
const stencils = new Map();
const tint = (src, color) => {
  const t = createCanvas(src.width, src.height), tg = t.getContext('2d');
  tg.drawImage(src, 0, 0);
  tg.globalCompositeOperation = 'source-in';
  tg.fillStyle = color;
  tg.fillRect(0, 0, t.width, t.height);
  return t;
};
// the shape grown by r on every side (drawn r further up and left than the shape)
const grow = (src, r, color) => {
  const t = createCanvas(src.width + 2 * r, src.height + 2 * r), tg = t.getContext('2d');
  for (const rr of [r / 2, r]) for (let a = 0; a < 24; a++) tg.drawImage(src, r + rr * Math.cos((a * PI) / 12), r + rr * Math.sin((a * PI) / 12));
  return tint(t, color);
};
async function stencil(file, size, color, keep, seed, back = '#2f7f86') {
  const id = `${file}:${size}:${color}:${back}`;
  if (stencils.has(id)) return stencils.get(id);
  const img = await loadImage(path.join(ASSETS, file));
  const k = size / Math.max(img.width, img.height), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const src = createCanvas(w, h), sg = src.getContext('2d');
  sg.drawImage(img, 0, 0, w, h);
  const px = sg.getImageData(0, 0, w, h).data, lum = (i) => (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) / 255;
  const twoTone = typeof keep === 'number';
  if (twoTone) {
    const ls = [];
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) ls.push(lum(i));
    const cut = ls.sort((a, b) => a - b)[ls.length >> 1] * keep;
    keep = (l) => l > cut;
  }
  // two masks: the whole shape (outlined) and the lit part of it (filled bright)
  const shape = createCanvas(w, h), solid = createCanvas(w, h), sd = new ImageData(w, h), ld = new ImageData(w, h), low = new Array(w).fill(-1), pts = [];
  for (let i = 0; i < px.length; i += 4) {
    const lit = px[i + 3] > 128 && keep(lum(i)), on = lit || (twoTone && px[i + 3] > 128), p = i / 4;
    if (on) { sd.data[i + 3] = 255; low[p % w] = Math.floor(p / w); }
    if (lit) { ld.data[i + 3] = 255; pts.push([p % w, Math.floor(p / w)]); }
  }
  shape.getContext('2d').putImageData(sd, 0, 0);
  solid.getContext('2d').putImageData(ld, 0, 0);
  const P = 34, E = [5, 6], c = createCanvas(w + P * 2 + E[0], h + P * 2 + 40), g = c.getContext('2d'), rnd = seeded(seed);
  // splatter round the piece (under it, so none lands on the fill): a few clusters thrown off its edge, each a lumpy
  // blot with droplets flung outward, teardrop flecks pointing away and a fine mist, in its paint and in black
  if (pts.length) {
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i += 7) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= Math.ceil(pts.length / 7); cy /= Math.ceil(pts.length / 7);
    const dot = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 2 * PI); g.fill(); };
    // one big splat, and maybe a smaller one or two near it: clustered on one side, never straight down where
    // the drips hang
    for (let n = 0, clusters = 1 + Math.floor(rnd() * 2.6), a0 = rnd() * 2 * PI; n < clusters; n++) {
      let a = a0 + (n ? (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6) : 0);
      if (Math.sin(a) > 0.55) a -= PI * 0.5;
      const ca = Math.cos(a), sa = Math.sin(a), big = n === 0, sc = big ? 1 : 0.65;
      let ex = 0, ey = 0, best = -1e9; // the edge point facing that way
      for (let i = 0; i < pts.length; i += 3) { const d = pts[i][0] * ca + pts[i][1] * sa; if (d > best) { best = d; ex = pts[i][0]; ey = pts[i][1]; } }
      const paint = n === 1 ? SPRAY_INK : color, other = n === 1 ? color : SPRAY_INK;
      const bx = P + ex + ca * (10 + rnd() * 2), by = P + ey + sa * (10 + rnd() * 2), br = (2.3 + rnd() * 1.3) * sc;
      // the blot: stretched along its throw, lumpy, ringed dark when it's in paint
      const lumps = [[0, 0, br], [ca * br * 0.6, sa * br * 0.6, br * 0.8]];
      for (let i = 0; i < 2; i++) { const b2 = a + (rnd() - 0.5) * 2.6; lumps.push([Math.cos(b2) * br * 0.75, Math.sin(b2) * br * 0.75, br * (0.4 + rnd() * 0.25)]); }
      if (paint !== SPRAY_INK) for (const [x, y, r] of lumps) dot(bx + x, by + y, r + 0.9, SPRAY_INK);
      for (const [x, y, r] of lumps) dot(bx + x, by + y, r, paint);
      // droplets flung in a line from it, smaller and further apart the further they flew
      const ray = a + (rnd() - 0.5) * 0.5;
      for (let i = 0, k = 3 + Math.floor(rnd() * 3), d = br + 1.8; i < k; i++) {
        const r = Math.max(0.5, (1.4 - i * 0.25) * sc), b2 = ray + (rnd() - 0.5) * 0.25;
        d += r + 1.1 + i * 0.7;
        dot(bx + Math.cos(b2) * d, by + Math.sin(b2) * d, r, i === k - 1 ? other : paint);
      }
      // teardrop flecks off to the sides: a round head, a tail pointing away from the spray
      for (let i = 0, k = 1 + Math.floor(rnd() * 2); i < k; i++) {
        const b2 = a + (i % 2 ? 1 : -1) * (0.45 + rnd() * 0.35), d = br + 3 + rnd() * 5, hx = bx + Math.cos(b2) * d, hy = by + Math.sin(b2) * d, r = 0.9 * sc + 0.3, L = (3.5 + rnd() * 2.5) * sc;
        g.fillStyle = paint;
        g.beginPath();
        g.arc(hx, hy, r, b2 + PI / 2, b2 - PI / 2);
        g.lineTo(hx + Math.cos(b2) * L, hy + Math.sin(b2) * L);
        g.closePath();
        g.fill();
      }
      // fine mist round it
      for (let i = 0; i < 5; i++) {
        const b2 = a + (rnd() - 0.5) * 2.2, d = br + 2 + rnd() * 9;
        dot(bx + Math.cos(b2) * d, by + Math.sin(b2) * d, 0.45 + rnd() * 0.3, rnd() < 0.5 ? paint : other);
      }
    }
  }
  // the 3D block and the outline, black first so both get a black edge
  g.drawImage(grow(shape, 7, SPRAY_INK), P - 7 + E[0], P - 7 + E[1]);
  g.drawImage(grow(shape, 7, SPRAY_INK), P - 7, P - 7);
  g.drawImage(grow(shape, 3.5, back), P - 3.5 + E[0], P - 3.5 + E[1]);
  g.drawImage(grow(shape, 3.5, SPRAY_INK), P - 3.5, P - 3.5);
  // the fill: shaded where the icon is dark, bright where it's lit, with a light rim up and left and a few shines
  g.drawImage(tint(shape, darker(color, 0.5)), P, P);
  const fillC = tint(solid, lighter(color, 0.45)), fg = fillC.getContext('2d');
  fg.globalCompositeOperation = 'source-atop';
  fg.drawImage(tint(solid, color), 2.5, 2.5);
  fg.fillStyle = 'rgba(255,255,255,0.85)';
  for (let n = 0; n < Math.min(4, pts.length / 200); n++) {
    const [x, y] = pts[Math.floor(rnd() * pts.length * 0.5)];
    fg.beginPath();
    fg.ellipse(x, y, 2 + rnd() * 3, 1 + rnd() * 1.4, -0.6, 0, 2 * PI);
    fg.fill();
  }
  g.drawImage(fillC, P, P);
  // drips off its bottom edge in its own paint: where the shape bottoms out the paint pools, bulges, runs straight down
  // (most runs short, one long), tapers and swells into a round bead, sometimes with a drop fallen below it. Each one
  // gets the piece's black outline (kept off the fill above) and a light rim, and its bead a white shine.
  // where it bottoms out (the long run comes from one of these), and gentle downward slopes low on it (short runs)
  const bottoms = [], slopes = [];
  for (let x = 3; x < w - 3; x++) {
    const y = low[x];
    if (y < h * 0.5) continue;
    let ok = true;
    for (let d = -5; d <= 5 && ok; d++) if (low[x + d] > y) ok = false;
    if (ok) bottoms.push(x);
    else if (y > h * 0.62 && Math.abs(low[x + 2] - low[x - 2]) <= 3) slopes.push(x);
  }
  const dm = createCanvas(w, h + 70), dg = dm.getContext('2d'), beads = [];
  dg.fillStyle = '#fff';
  for (let n = 0, tries = 0, runs = 3 + Math.floor(rnd() * 3), taken = []; n < runs && tries < 30 && bottoms.length; tries++) {
    const from = n && slopes.length && rnd() < 0.5 ? slopes : bottoms, x = from[Math.floor(rnd() * from.length)];
    if (taken.some((t) => Math.abs(t - x) < 8)) continue;
    taken.push(x);
    const long = n === 0, mid = n === 1 && rnd() < 0.6, Y = low[x] - 2;
    let span = 0; // how wide the shape's bottom is here: a thin leg can't pool a wide bulge
    while (span < 8 && Math.abs(low[x - span - 1] - low[x]) <= 2 && Math.abs(low[x + span + 1] - low[x]) <= 2) span++;
    const pw = Math.min(span + 1.5, 4 + rnd() * 2), rw = Math.min(pw * 0.6, (long ? 1.9 : 1.6) + rnd() * 0.6);
    const len = long ? 12 + rnd() * 12 : mid ? 7 + rnd() * 6 : rnd() * 4, br = rw * 1.3, neck = Y + pw * 1.4, by = neck + len + br * 0.6;
    n++;
    // the pool bulging under the edge, pinching into the run, the run thinning, then swelling into a bead
    dg.beginPath();
    dg.moveTo(x - pw, Y);
    dg.bezierCurveTo(x - pw, Y + pw * 1.1, x - rw, Y + pw * 0.8, x - rw, neck);
    dg.lineTo(x - rw * 0.8, by - br);
    dg.lineTo(x + rw * 0.8, by - br);
    dg.lineTo(x + rw, neck);
    dg.bezierCurveTo(x + rw, Y + pw * 0.8, x + pw, Y + pw * 1.1, x + pw, Y);
    dg.closePath();
    dg.fill();
    dg.beginPath(); dg.ellipse(x, by, br, br * 1.15, 0, 0, 2 * PI); dg.fill();
    beads.push([x, by, br]);
    if (long && rnd() < 0.7) { // a drop fallen off the end
      const dy = by + br + 4 + rnd() * 5, r = br * 0.8;
      dg.beginPath(); dg.ellipse(x, dy, r, r * 1.2, 0, 0, 2 * PI); dg.fill();
      beads.push([x, dy, r]);
    }
  }
  if (beads.length) {
    const edge = grow(dm, 2.5, SPRAY_INK), eg = edge.getContext('2d');
    eg.globalCompositeOperation = 'destination-out';
    eg.drawImage(grow(shape, 1, '#000'), 1.5, 1.5);
    g.drawImage(edge, P - 2.5, P - 2.5);
    const run = tint(dm, lighter(color, 0.45)), rg = run.getContext('2d');
    rg.globalCompositeOperation = 'source-atop';
    rg.drawImage(tint(dm, color), 1.3, 0);
    rg.globalCompositeOperation = 'source-over';
    rg.fillStyle = 'rgba(255,255,255,0.9)';
    for (const [x, y, r] of beads) { rg.beginPath(); rg.ellipse(x - r * 0.38, y - r * 0.35, r * 0.38, r * 0.28, -0.6, 0, 2 * PI); rg.fill(); }
    g.drawImage(run, P, P);
  }
  stencils.set(id, c);
  return c;
}
// The designs a writer might spray in this bar: [icon, what to paint (see stencil)]. At most one Patron goes up.
const WALL_PATRONS = [['patrons/hidden_king.png', (l) => l < 0.45], ['patrons/archmother.png', 0.8]];
const WALL_POOL = [
  ['farm/icons/mid-boss.png', 0.8], ['farm/icons/trooper-amber.png', 0.75], ['farm/icons/trooper.png', 0.75],
  ['farm/icons/guardian.png', 0.8], ['farm/haunts/gutter_ghoul_large.png', 0.8], ['farm/haunts/slum_shroom_large.png', 0.8],
  ['ranks/06_ritualist.png', 0.8], ['ranks/10_ascendant.png', 0.8], ['emojis/powerup_casting.png', 0.8], ['emojis/rejuv.png', 0.8],
  ['emojis/a_afterburn.png', (l) => l > 0.55], ['farm/icons/soul-urn.png', 0.8], ['card/souls.png', 0.8],
];
// fill and 3D block colours, each piece its own pair
const WALL_COLORS = [
  ['#e0a13a', '#7a2620'], ['#8fd3c7', '#c06a2b'], ['#b58ad6', '#e0a13a'], ['#d9682b', '#2f4a6b'], ['#c94a4a', '#e8dcc4'],
  ['#9cc95a', '#2f4a6b'], ['#e8dcc4', '#b8323e'], ['#f0c05a', '#5a3a7a'], ['#6fb3d9', '#d9682b'], ['#e67fa8', '#2f7f86'],
  ['#7fd1a0', '#7a2620'], ['#f08a4b', '#3a2a5a'], ['#d14fd1', '#2f4a6b'],
];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// Paint on old plaster: worn thin in a few soft patches (and a little everywhere) through a 4x4 ordered dither, darker
// toward its foot and the further it is from the lamp (`lit`, 0-1).
function weather(img, seed, lit) {
  const c = createCanvas(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data, rnd = seeded(seed);
  const wornAt = Array.from({ length: 4 }, () => [rnd() * c.width, rnd() * c.height, 18 + rnd() * 36]);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (!p[i + 3]) continue;
      let wear = 0.07;
      for (const [bx, by, r] of wornAt) wear += Math.max(0, 1 - Math.hypot(x - bx, y - by) / r) * 0.6;
      if (wear > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) { p[i + 3] = 0; continue; }
      const k = (1 - 0.28 * (y / c.height)) * (0.6 + 0.4 * lit);
      p[i] *= k; p[i + 1] *= k; p[i + 2] *= k;
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}
// Where the pieces go: Mitchell's best-candidate sampling. Biggest first, each piece tries a batch of random spots and
// takes the one with the most room around it (its gap to the nearest piece or wall edge), so the wall fills
// unevenly but
// never clumps or lines up. Sizes fall off steeply (one big piece, a few small tags), and every Patron's bar
// gets its own
// wall: 4 to 7 pieces, its own picks, sizes and colours.
const wallArt = async (key = '') => {
  const rnd = seeded([...String(key)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 23));
  const shuffle = (list) => list.map((v) => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const n = 4 + Math.floor(rnd() * 4), colors = shuffle(WALL_COLORS);
  const picks = shuffle([...shuffle(WALL_PATRONS).slice(0, 1), ...shuffle(WALL_POOL).slice(0, n - 1)]);
  const sizes = picks.map((_, i) => (i === 0 ? 140 + rnd() * 30 : 46 + 84 * rnd() ** 1.8)).sort((a, b) => b - a);
  const X0 = 20, X1 = W - 20, Y0 = 24, Y1 = 290, placed = []; // the plaster above the chair rail
  for (let i = 0; i < picks.length; i++) {
    const size = Math.round(sizes[i]), r = size * 0.5;
    let best = null, bestGap = -Infinity;
    for (let t = 0; t < 10 + 6 * placed.length; t++) {
      const x = X0 + r + rnd() * (X1 - X0 - 2 * r), y = Y0 + r + rnd() * (Y1 - Y0 - 2 * r);
      // room around it: to the nearest piece (edge to edge) and, at half weight, to the wall's edges
      let gap = Math.min(x - X0 - r, X1 - x - r, y - Y0 - r, Y1 - y - r) * 2;
      for (const q of placed) gap = Math.min(gap, Math.hypot(q.x - x, q.y - y) - q.r - r);
      if (gap > bestGap) { bestGap = gap; best = { x, y }; }
    }
    const [file, keep] = picks[i], [color, back] = colors[i % colors.length], lit = clamp(1 - Math.hypot(best.x - GLASS_X, best.y - 80) / 750);
    const img = weather(await stencil(file, size, color, keep, 40 + i, back), 60 + i, lit);
    placed.push({ ...best, r, img, rot: (rnd() - 0.5) * 0.45, alpha: 0.82 + rnd() * 0.12 });
  }
  return placed;
};
function wall(g, art) {
  g.fillStyle = TEAL;
  g.fillRect(0, 0, W, H);
  // old plaster: soft lighter and darker blotches, a few hairline cracks
  const rnd = seeded(12);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * W, y = rnd() * 300, rx = 30 + rnd() * 120, ry = 16 + rnd() * 60;
    fill(g, wobble(ellipsePts(x, y, rx, ry, 0, 2 * PI, 18), 200 + i, 6, true), rnd() < 0.5 ? 'rgba(150,190,180,0.018)' : 'rgba(0,0,0,0.05)');
  }
  for (const [x, y, n] of [[960, 30, 7], [180, 120, 6], [1120, 250, 5], [40, 230, 5]]) {
    const pts = [[x, y]];
    for (let k = 0; k < n; k++) { const [px, py] = pts[pts.length - 1]; pts.push([px + (rnd() - 0.5) * 26, py + 8 + rnd() * 12]); }
    ink(g, pts, x + y, 1, 'rgba(5,9,10,0.45)', false, 0.6);
  }
  // wallpaper: tall deco fans, faint
  g.strokeStyle = 'rgba(120,160,150,0.045)';
  g.lineWidth = 2;
  for (let x = -40; x < W + 80; x += 80) {
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(x, 300, 28 + k * 14, PI, 2 * PI);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 300 - 70);
    g.stroke();
  }
  // the wainscot below the chair rail: raised panels, lit from above, with a brass inlay and a small deco fan
  g.fillStyle = '#142022';
  g.fillRect(0, 300, W, COUNTER_Y - 300);
  for (let x = 0; x < W; x += 150) {
    const y = 318, w = 122, h = COUNTER_Y - 330, p = rect(x + 14, y, w, h);
    fill(g, p, '#182628');
    fill(g, [[x + 14, y], [x + 14 + w, y], [x + 10 + w, y + 4], [x + 18, y + 4], [x + 18, y + h - 4], [x + 14, y + h]], 'rgba(150,190,180,0.07)');
    fill(g, [[x + 14 + w, y], [x + 14 + w, y + h], [x + 14, y + h], [x + 18, y + h - 4], [x + 10 + w, y + h - 4], [x + 10 + w, y + 4]], 'rgba(0,0,0,0.3)');
    ink(g, p, 40 + x, 1.2, 'rgba(0,0,0,0.6)', true, 0.4);
    ink(g, rect(x + 28, y + 14, w - 28, h - 28), 41 + x, 1, 'rgba(184,145,74,0.2)', true, 0.3);
    for (let r = 0; r < 5; r++) {
      const a = PI + (PI * (r + 1)) / 6;
      ink(g, [[x + 75, y + h - 14], [x + 75 + Math.cos(a) * 26, y + h - 14 + Math.sin(a) * 26]], 42 + x + r, 1, 'rgba(184,145,74,0.16)', false, 0.2);
    }
  }
  // the graffiti, sprayed over the plaster and panels and worn with age
  for (const { x, y, img, rot, alpha } of art) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    g.rotate(rot);
    g.drawImage(img, -img.width / 2, -img.height / 2 + 12);
    g.restore();
  }
  // shadow dots in the top corners and down the sides
  halftone(g, 0, 0, W, 320, 9, (u, v) => clamp(Math.max(Math.abs(u - 0.5) * 2 - 0.55, 0) * 1.6 + (0.25 - v) * 0.8) * 0.75, 'rgba(6,10,11,0.55)');
  // the chair rail, brass
  fill(g, rect(0, 296, W, 8), '#6e5530');
  fill(g, rect(0, 296, W, 3), BRASS);
  ink(g, [[0, 304], [W, 304]], 44, 1.4, INK, false, 0.5);
}
// The back bar: a deco mirror, the shelf and the nine bottles (but `without`, the one in Infernus' hand).
function backBar(g, without) {
  const x0 = 318, x1 = 882, y0 = 26;
  // the mirror: dark teal glass, two pale streaks, a stepped deco top
  const frame = [[x0, SHELF_Y], [x0, y0 + 30], [x0 + 40, y0 + 30], [x0 + 40, y0 + 14], [x0 + 150, y0 + 14], [x0 + 150, y0], [x1 - 150, y0], [x1 - 150, y0 + 14], [x1 - 40, y0 + 14], [x1 - 40, y0 + 30], [x1, y0 + 30], [x1, SHELF_Y]];
  fill(g, frame, '#4a3a22');
  const glass = frame.map(([x, y]) => [x + (x < 600 ? 7 : -7), y + (y < SHELF_Y ? 7 : 0)]);
  fill(g, glass, '#0f1a1b');
  g.save();
  trace(g, glass, true);
  g.clip();
  g.fillStyle = 'rgba(150,190,180,0.06)';
  for (const [x, w] of [[380, 60], [470, 16], [760, 40]]) { g.beginPath(); g.moveTo(x, SHELF_Y); g.lineTo(x + w, SHELF_Y); g.lineTo(x + w + 150, y0); g.lineTo(x + 150, y0); g.fill(); }
  halftone(g, x0, y0, x1 - x0, SHELF_Y - y0, 6, (u, v) => clamp(0.55 - v) * 0.5, 'rgba(120,160,150,0.12)');
  // a hidden bulb behind the bottles
  lightPool(g, 600, SHELF_Y - 34, 290, 64, 'rgba(240,140,60,A)', [0.09, 0.09, 0.1], 95);
  g.restore();
  ink(g, frame, 50, 2.2, INK, true, 0.6);
  ink(g, glass, 51, 1.2, 'rgba(184,145,74,0.8)', true, 0.4);
  // the shelf: dark wood, a brass lip, two brackets
  fill(g, rect(300, SHELF_Y, 600, 12), '#3a2618');
  fill(g, rect(300, SHELF_Y, 600, 3), BRASS);
  fill(g, rect(300, SHELF_Y + 9, 600, 3), '#21150d');
  ink(g, rect(300, SHELF_Y, 600, 12), 65, 1.6, INK, true, 0.5);
  for (const bx of [340, 860]) {
    const br = [[bx - 6, SHELF_Y + 12], [bx + 6, SHELF_Y + 12], [bx + 2, SHELF_Y + 34], [bx - 2, SHELF_Y + 34]];
    fill(g, br, '#6e5530');
    ink(g, br, 66 + bx, 1.3, INK, true, 0.3);
  }
  // shelf shadow on the wall
  fill(g, rect(300, SHELF_Y + 12, 600, 10), 'rgba(0,0,0,0.25)');
  // a back row of bottles in shadow, an upside-down rocks glass at each end, then the nine bottles
  for (const [i, key] of [[0, 'rye'], [2, 'absinthe'], [4, 'soda'], [6, 'lemon']]) {
    const x = (SHELF[i].x + SHELF[i + 1].x) / 2 + 3, sil = silhouette(BOTTLES[key].prof.map(([y, w]) => [y * 1.0, w * 1.0]));
    g.save();
    g.translate(x, SHELF_Y - 8);
    fill(g, sil, darker(TEAL, 0.2));
    ink(g, sil, 60 + i, 1.2, 'rgba(0,0,0,0.6)', true, 0.4);
    g.restore();
  }
  for (const x of [326, 874]) {
    g.save();
    g.translate(x, SHELF_Y - 112 * 0.35 - 3);
    g.scale(1, -1);
    drawCup(g, 'rocks', 0, 0, 0.35, {});
    g.restore();
  }
  for (const b of SHELF) {
    if (b.key === without) continue;
    g.save();
    g.translate(b.x + 3, SHELF_Y + 1);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.ellipse(0, 0, b.w * 0.55, 4, 0, 0, 2 * PI);
    g.fill();
    g.translate(-3 + (b.rot ? -b.w / 2 : 0), -1);
    if (b.rot) { g.rotate(b.rot); g.translate(b.w / 2, 0); } // leaning: pivots on its left foot
    drawBottle(g, b.key, b.sc, 0, false, b.labelTilt);
    g.restore();
  }
}
// A deco wall sconce: a brass fan cup with the bulb's warm light thrown up the wall.
function sconce(g, x, y, seed) {
  lightPool(g, x, y - 34, 90, 70, 'rgba(240,140,60,A)', [0.08, 0.07, 0.07], seed);
  const cupPts = [[x - 22, y - 10], [x + 22, y - 10], [x + 8, y + 14], [x - 8, y + 14]];
  fill(g, ellipsePts(x, y - 14, 10, 7), '#ffd98a');
  fill(g, cupPts, '#9a7838');
  fill(g, [[x + 4, y - 10], [x + 22, y - 10], [x + 8, y + 14], [x + 2, y + 14]], '#6e5226');
  for (const dx of [-12, 0, 12]) ink(g, [[x + dx, y - 10], [x + dx * 0.35, y + 14]], seed + dx, 1, 'rgba(26,21,18,0.6)', false, 0.2);
  ink(g, cupPts, seed + 1, 1.8, INK, true, 0.3);
  fill(g, rect(x - 4, y + 14, 8, 16), '#5a4422');
  ink(g, rect(x - 4, y + 14, 8, 16), seed + 2, 1.4, INK, true, 0.3);
}
// The pendant lamp over the glass: a brass bell shade on a cord, and the bulb's halo.
// Its cone of light, in flat steps brightest in the core, with dust hanging in it: drawn over the heroes, so
// it lights them.
function beam(g) {
  g.save();
  g.globalCompositeOperation = 'screen';
  const x = GLASS_X, by = 72, cone = (k) => [[x - 30 * k, by], [x + 30 * k, by], [x + 200 * k, COUNTER_Y + 24], [x - 200 * k, COUNTER_Y + 24]];
  for (const [k, a] of [[1.15, 0.05], [0.9, 0.055], [0.65, 0.06], [0.4, 0.07]]) fill(g, cone(k), `rgba(245,160,80,${a})`);
  const rnd = seeded(91);
  for (let i = 0; i < 70; i++) {
    const v = rnd(), y = by + 20 + v * (COUNTER_Y - by - 40), half = 30 + v * 170;
    const dx = (rnd() * 2 - 1) * half * 0.8;
    g.fillStyle = `rgba(255,220,160,${0.1 + rnd() * 0.2})`;
    g.beginPath();
    g.arc(x + dx, y, 0.6 + rnd() * 1.1, 0, 2 * PI);
    g.fill();
  }
  g.restore();
}
function pendant(g) {
  const x = GLASS_X, sy = 40, by = 78; // shade top, rim bottom
  // a clean warm halo round the bulb, in flat steps
  g.save();
  g.globalCompositeOperation = 'screen';
  for (const [rx, ry, a] of [[96, 34, 0.06], [70, 24, 0.08], [50, 15, 0.1]]) fill(g, ellipsePts(x, by + 2, rx, ry, 0, 2 * PI, 40), `rgba(255,200,120,${a})`);
  g.restore();
  // the cord and the socket collar it hangs from
  ink(g, [[x, 0], [x, sy - 8]], 70, 2, INK, false, 0.15);
  fill(g, rect(x - 6, sy - 9, 12, 10), '#6e5530');
  fill(g, rect(x - 6, sy - 9, 4, 10), '#c9a25a');
  ink(g, rect(x - 6, sy - 9, 12, 10), 71, 1.2, INK, true, 0.15);
  // the shade: a smooth bell, lit from the left, with four ribs and a brass band at the rim
  const half = (t) => 9 + 35 * t ** 1.7, N = 16, bandY = by - 7;
  const side = (s) => Array.from({ length: N + 1 }, (_, i) => { const t = i / N; return [x + s * half(t), sy + (bandY - sy) * t]; });
  const bell = [...side(-1), ...side(1).reverse()];
  fill(g, bell, '#8f6c32');
  // the shadowed right
  fill(g, [...side(1).map(([px, py]) => [x + (px - x) * 0.35, py]).reverse(), ...side(1)], '#5e4724');
  // the lit flank
  fill(g, [...side(-1).map(([px, py]) => [x + (px - x) * 0.55, py]), ...side(-1).map(([px, py]) => [x + (px - x) * 0.78, py]).reverse()], 'rgba(255,226,160,0.5)');
  for (const f of [-0.62, -0.2, 0.2, 0.62]) ink(g, side(1).slice(3).map(([px, py]) => [x + (px - x) * f, py]), 72 + f * 10, 0.9, 'rgba(26,21,18,0.45)', false, 0.1);
  ink(g, bell, 73, 1.6, INK, true, 0.15);
  const band = rect(x - 46, bandY, 92, 7);
  fill(g, band, '#b8914a');
  fill(g, rect(x - 46, bandY, 92, 2), '#e3c27a');
  fill(g, rect(x + 14, bandY, 32, 7), 'rgba(60,40,15,0.45)');
  ink(g, band, 74, 1.4, INK, true, 0.15);
  // the open bottom: the bulb seen from below
  fill(g, ellipsePts(x, by, 45, 6), '#ffe2a0');
  fill(g, ellipsePts(x, by + 1, 17, 4), '#fff6dc');
  ink(g, ellipsePts(x, by, 45, 6), 75, 1.2, INK, true, 0.15);
}
// The counter: a walnut top of long planks seen a little from above (grain, the odd knot, a lacquer sheen
// where the lamp
// hits it), a rounded brass nosing, and a front of raised panels under a deco frieze, split by fluted pilasters.
function counter(g) {
  const top = COUNTER_Y, edge = 504, nose = 516, rnd = seeded(77);
  const WOOD = '#4a2e1c', DARK = '#2a170d';
  fill(g, rect(0, top, W, edge - top), WOOD);
  g.save();
  trace(g, rect(0, top, W, edge - top), true);
  g.clip();
  // planks: three courses front to back, butt joints staggered along each
  const rows = [top, top + 13, top + 28, edge];
  for (let r = 0; r < 3; r++) {
    const y0 = rows[r], y1 = rows[r + 1];
    fill(g, rect(0, y0, W, y1 - y0), mix(WOOD, r === 1 ? '#5a3822' : '#3e2617', 0.5));
    for (let k = 0; k < 5; k++) {
      const y = y0 + 2 + rnd() * (y1 - y0 - 4), ph = rnd() * 9, amp = 0.6 + rnd() * 1.2;
      g.strokeStyle = rnd() > 0.45 ? 'rgba(20,10,6,0.35)' : 'rgba(150,100,60,0.22)';
      g.lineWidth = 0.8 + rnd() * 0.6;
      g.beginPath();
      for (let x = 0; x <= W; x += 12) g.lineTo(x, y + Math.sin(x * (0.004 + rnd() * 0.0004) + ph) * amp);
      g.stroke();
    }
    for (let x = rnd() * 220; x < W; x += 260 + rnd() * 180) {
      ink(g, [[x, y0], [x - 1, y1]], 300 + x, 1, 'rgba(10,5,3,0.7)', false, 0.2);
      if (rnd() < 0.35) { // a knot near the joint
        const kx = x + 30 + rnd() * 80, ky = (y0 + y1) / 2;
        for (const [rx, a] of [[9, 0.25], [5, 0.35], [2, 0.5]]) ink(g, ellipsePts(kx, ky, rx, Math.min(rx * 0.35, 3), 0, 2 * PI, 14), kx + rx, 0.8, `rgba(20,10,6,${a})`, true, 0.3);
      }
    }
    ink(g, [[0, y1], [W, y1]], 310 + r, 1, 'rgba(10,5,3,0.55)', false, 0.3);
  }
  // the lamp on the lacquer: a flat stepped pool, then a bright streak of reflected shade
  g.globalCompositeOperation = 'screen';
  for (const [rx, a] of [[300, 0.05], [210, 0.06], [130, 0.07]]) fill(g, wobble(ellipsePts(GLASS_X, top + 20, rx, 22, 0, 2 * PI, 30), rx, 2, true), `rgba(240,150,70,${a})`);
  fill(g, ellipsePts(GLASS_X - 10, top + 9, 70, 2.5), 'rgba(255,220,160,0.22)');
  fill(g, ellipsePts(GLASS_X + 150, top + 12, 26, 1.6), 'rgba(255,220,160,0.12)');
  fill(g, ellipsePts(GLASS_X - 190, top + 13, 34, 1.6), 'rgba(255,220,160,0.1)');
  g.globalCompositeOperation = 'source-over';
  // halftone dark toward the ends, away from the lamp
  halftone(g, 0, top, W, edge - top, 5, (u) => clamp(Math.abs(u - 0.5) * 2 - 0.35) * 0.8, 'rgba(10,5,3,0.5)');
  g.restore();
  // the back edge against the wall
  fill(g, rect(0, top, W, 3), 'rgba(0,0,0,0.55)');
  fill(g, rect(0, top, W, 1.5), BRASS);
  // the nosing: a rounded brass edge, lit along its top, dark underneath
  fill(g, rect(0, edge, W, nose - edge), '#8a6a36');
  fill(g, rect(0, edge, W, 3), '#e3c27a');
  fill(g, rect(0, edge + 3, W, 3), BRASS);
  fill(g, rect(0, nose - 3, W, 3), '#4e3a1c');
  g.save();
  g.globalCompositeOperation = 'screen';
  fill(g, ellipsePts(GLASS_X, edge + 2, 260, 2), 'rgba(255,230,170,0.35)');
  g.restore();
  ink(g, [[0, edge], [W, edge]], 80, 1.4, INK, false, 0.4);
  ink(g, [[0, nose], [W, nose]], 81, 1.4, INK, false, 0.4);
  // the front
  fill(g, rect(0, nose, W, H - nose), '#241409');
  fill(g, rect(0, nose, W, 12), 'rgba(0,0,0,0.5)'); // shadow under the nosing
  // the frieze: a band of brass deco steps and fans just under the edge
  const fy = nose + 14, fh = 30;
  fill(g, rect(0, fy, W, fh), '#1c0f07');
  ink(g, [[0, fy], [W, fy]], 82, 1, 'rgba(184,145,74,0.45)', false, 0.2);
  ink(g, [[0, fy + fh], [W, fy + fh]], 83, 1, 'rgba(184,145,74,0.45)', false, 0.2);
  for (let x = 0; x < W; x += 60) {
    const cx = x + 30, b = fy + fh - 4;
    for (let k = 0; k < 5; k++) { // a little sunburst fan
      const a = PI + (PI * (k + 1)) / 6;
      ink(g, [[cx, b], [cx + Math.cos(a) * 16, b + Math.sin(a) * 16]], 400 + x + k, 1, 'rgba(200,160,90,0.4)', false, 0.15);
    }
    ink(g, ellipsePts(cx, b, 17, 17, PI, 2 * PI, 14), 420 + x, 1, 'rgba(200,160,90,0.5)', false, 0.2);
    // a brass diamond between fans
    fill(g, [[x, fy + fh / 2 - 5], [x + 5, fy + fh / 2], [x, fy + fh / 2 + 5], [x - 5, fy + fh / 2]], 'rgba(200,160,90,0.45)');
  }
  // raised panels with brass inlay, split by fluted pilasters
  const py = fy + fh + 8, ph = H - py - 18;
  for (let x = 0; x < W; x += 200) {
    // pilaster
    fill(g, rect(x - 10, py - 4, 20, ph + 8), '#2e1a0c');
    for (const dx of [-5, 0, 5]) ink(g, [[x + dx, py], [x + dx, py + ph]], 460 + x + dx, 1, 'rgba(0,0,0,0.55)', false, 0.2);
    ink(g, [[x - 4, py], [x - 4, py + ph]], 470 + x, 0.8, 'rgba(200,150,90,0.18)', false, 0.2);
    // panel
    const px = x + 18, pw = 164, p = rect(px, py, pw, ph);
    fill(g, p, '#2f1b0d');
    fill(g, [[px, py], [px + pw, py], [px + pw - 5, py + 5], [px + 5, py + 5], [px + 5, py + ph - 5], [px, py + ph]], 'rgba(200,140,80,0.1)');
    fill(g, [[px + pw, py], [px + pw, py + ph], [px, py + ph], [px + 5, py + ph - 5], [px + pw - 5, py + ph - 5], [px + pw - 5, py + 5]], 'rgba(0,0,0,0.35)');
    ink(g, p, 480 + x, 1.2, 'rgba(0,0,0,0.7)', true, 0.3);
    ink(g, cut(px + 16, py + 14, pw - 32, ph - 28, 10), 490 + x, 1, 'rgba(184,145,74,0.35)', true, 0.2);
  }
  // the lamp's spill on the front, and the floor's dark creeping up
  g.save();
  g.globalCompositeOperation = 'screen';
  fill(g, ellipsePts(GLASS_X, nose + 30, 240, 40), 'rgba(240,150,70,0.05)');
  g.restore();
  halftone(g, 0, nose, W, H - nose, 7, (u, v) => clamp(0.2 + v * 0.55 + Math.abs(u - 0.5) * 0.4) * 0.75, 'rgba(0,0,0,0.5)');
}

module.exports = { wall, backBar, sconce, beam, pendant, counter };
