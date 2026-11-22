// The six garnishes for Infernus' Special Cocktail, each drawn from a Deadlock hero or item: Bebop's Sticky Bomb as a
// cherry, one of Rem's Lil Helpers on a pick, a Vindicta crow feather, a soul orb on a brass pick, the Golden Goose Egg
// and Infernus' flaming peel. Comic look like the rest of the bot's art: ink outlines with a little hand wobble (heavier
// on the shadow side), flat two-tone cel shading with a hard edge, halftone dots in the shadows, light from the top left.
//
// drawGarnish(g, key, x, y, size, { onRim = true }): about `size` px tall. onRim: (x, y) is where it touches the rim
// and the picks lean 20 degrees; otherwise it is centred on (x, y), upright (the picker).
//
// Each design is worked in its own units (1 = its height, y 0 at the top, x 0 on its axis) and mapped to px by T, so
// the ink width, the wobble and the halftone stay in px at every size.
const { halftone, seeded } = require('../art');

const INK = '#1a1512';
const CREAM = '#e8dcc4';
const TAU = Math.PI * 2;
const LEAN = (20 * Math.PI) / 180;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

// ---- shapes (design units) ---------------------------------------------------------------------------------------
const oval = (cx, cy, rx, ry, n = 48, f = () => 1) =>
  Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU - Math.PI / 2, r = f(a); return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]; });
function bez(p0, p1, p2, p3, n = 16, from = 0) { // a cubic, as points (from = 1 skips its first point when chaining)
  const out = [];
  for (let i = from; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}
const chain = (...curves) => curves.flatMap((c, i) => bez(...c, 14, i ? 1 : 0));
// a band of half width w either side of a centre line (open points), its ends cut square
function band(line, w) {
  const side = (s) => line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ww = typeof w === 'function' ? w(i / (line.length - 1)) : w;
    return [p[0] - ((b[1] - a[1]) / l) * ww * s, p[1] + ((b[0] - a[0]) / l) * ww * s];
  });
  return [...side(1), ...side(-1).reverse()];
}
const star = (cx, cy, R, r, n, rot = 0) =>
  Array.from({ length: n * 2 }, (_, i) => { const a = rot + (i / (n * 2)) * TAU - Math.PI / 2, q = i % 2 ? r : R; return [cx + Math.cos(a) * q, cy + Math.sin(a) * q]; });

// ---- drawing (px) ------------------------------------------------------------------------------------------------
function poly(g, pts, closed = true) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}
const bbox = (pts) => pts.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const centroid = (pts) => { const [a, b, c, d] = bbox(pts); return [(a + c) / 2, (b + d) / 2]; };

// The pen's wobble: every point pushed along its normal by a slow seeded wave (px).
function wobble(pts, rnd, amp) {
  const n = pts.length, p1 = rnd() * TAU, p2 = rnd() * TAU;
  let s = 0;
  return pts.map((p, i) => {
    if (i) s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const d = amp * (0.7 * Math.sin(s * 0.13 + p1) + 0.3 * Math.sin(s * 0.37 + p2));
    return [p[0] - ((b[1] - a[1]) / l) * d, p[1] + ((b[0] - a[0]) / l) * d];
  });
}

// The ink line: even all round, swelling on the edges that face away from the light (bottom right).
function ink(g, pts, lw, closed = true, heavy = 0.8) {
  g.save();
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.lineWidth = lw;
  poly(g, pts, closed);
  g.stroke();
  if (heavy) {
    const [cx, cy] = centroid(pts), n = pts.length;
    for (let i = 0; i < n - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
      const f = clamp(((mx * 0.55 + my * 0.83) / (Math.hypot(mx, my) || 1) - 0.1) / 0.6);
      if (f < 0.05) continue;
      g.lineWidth = lw * (1 + heavy * f);
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
    }
  }
  g.restore();
}

// Flat two-tone cel shading: the shape in its shadow colour with halftone dots, then the lit colour laid over it
// nudged toward the light, so a hard-edged crescent of shadow is left on the bottom right.
function cel(g, k, pts, { base, shade, dots, off = 0.1, dotsAt = 0.45 }) {
  const [x0, y0, x1, y1] = bbox(pts), w = x1 - x0, h = y1 - y0, d = off * Math.max(w, h);
  g.save();
  poly(g, pts);
  g.clip();
  g.fillStyle = shade;
  g.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
  if (dots) halftone(g, x0, y0, w, h, k.dot, (u, v) => clamp((u * 0.5 + v * 0.75 - dotsAt) * 1.5), dots);
  g.translate(-d * 0.55, -d * 0.83);
  poly(g, pts);
  g.fillStyle = base;
  g.fill();
  g.restore();
}
const fill = (g, pts, color, closed = true) => { poly(g, pts, closed); g.fillStyle = color; g.fill(); };
// one shape: wobbled, filled (cel or flat), inked. Returns the px points.
function shape(g, k, design, look, { amp = 0.7, heavy = 0.8, lw = k.lw } = {}) {
  const pts = wobble(design.map(k.T), k.rnd, amp * k.lw * 0.45);
  if (typeof look === 'string') fill(g, pts, look);
  else cel(g, k, pts, look);
  ink(g, pts, lw, true, heavy);
  return pts;
}
// a clip to px points for the duration of fn
function within(g, pts, fn) { g.save(); poly(g, pts); g.clip(); fn(); g.restore(); }
// an open line in design units, stroked in px: an ink casing under a coloured core
function cord(g, k, line, width, color) {
  const pts = wobble(line.map(k.T), k.rnd, k.lw * 0.25);
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = width * k.size + k.lw * 2;
  poly(g, pts, false);
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = width * k.size;
  g.stroke();
  g.restore();
  return pts;
}
// a cocktail pick from yTop to its point at yBot, half width w: the lit left side and a shaded right side
function pick(g, k, yTop, yBot, w, { base, shade, line }) {
  const tip = yBot - w * 4.5;
  const body = [[-w, yTop], [w, yTop], [w, tip], [0, yBot], [-w, tip]];
  const pts = wobble(body.map(k.T), k.rnd, k.lw * 0.15);
  fill(g, pts, base);
  within(g, pts, () => {
    fill(g, [[w * 0.15, yTop - 0.01], [w * 2, yTop - 0.01], [w * 2, yBot + 0.01], [w * 0.15, yBot + 0.01]].map(k.T), shade);
    if (line) { g.strokeStyle = line; g.lineWidth = Math.max(0.8, k.lw * 0.35); poly(g, [[-w * 0.45, yTop + 0.02], [-w * 0.45, tip]].map(k.T), false); g.stroke(); }
  });
  ink(g, pts, k.lw * 0.85, true, 0.5);
}
// a little four-point sparkle
function sparkle(g, k, x, y, r, color) {
  const pts = star(x, y, r, r * 0.28, 4).map(k.T);
  fill(g, pts, color);
  ink(g, pts, Math.max(1, k.lw * 0.6), true, 0);
}

// ---- the garnishes -----------------------------------------------------------------------------------------------

// Bebop's Sticky Bomb as a cocktail cherry: cherry red with the bomb's gunmetal strap across it (rivets on it), the
// pull ring off its shoulder, a stub of fuse for a stem with a spark on the end, its lower half coated in sticky goo that
// drips off it (and splats on the rim it lands on).
function bombCherry(g, k) {
  const { T } = k;
  // stuck to a rim: a splat of the goo where it landed
  if (k.onRim) {
    const splat = oval(0.01, 0.885, 0.2, 0.045, 40, (a) => 1 + 0.18 * Math.sin(a * 5 + 0.7) + 0.1 * Math.sin(a * 9));
    shape(g, k, splat, '#7e1620', { heavy: 0.4, lw: k.lw * 0.8 });
  }
  // the long drip hanging off the bottom, a droplet about to fall from it
  const hang = bez([0.03, 0.9], [0.035, 0.97], [0.02, 1.0], [0.03, 1.08], 14);
  shape(g, k, band(hang, (u) => 0.026 - 0.01 * u), '#7e1620', { heavy: 0.4, lw: k.lw * 0.8 });
  shape(g, k, oval(0.03, 1.11, 0.03, 0.036, 20, (a) => 1 - 0.25 * Math.max(0, -Math.sin(a)) ** 3), '#7e1620', { heavy: 0.6, lw: k.lw * 0.8 });
  fill(g, oval(0.018, 1.1, 0.007, 0.011, 8).map(T), '#f1c9b4');
  // the pull ring and its tab, behind the bomb
  const ring = [0.235, 0.385, 0.062];
  g.save();
  g.lineWidth = 0.03 * k.size + k.lw * 2;
  g.strokeStyle = INK;
  const rp = wobble(oval(ring[0], ring[1], ring[2], ring[2], 28).map(T), k.rnd, k.lw * 0.15);
  poly(g, rp); g.stroke();
  g.lineWidth = 0.03 * k.size; g.strokeStyle = '#7d8483'; g.stroke();
  g.lineWidth = 0.012 * k.size; g.strokeStyle = '#b9bdb6';
  g.beginPath(); g.arc(...T([ring[0], ring[1]]), ring[2] * k.size, Math.PI * 1.05 + k.angle, Math.PI * 1.45 + k.angle); g.stroke();
  g.restore();
  shape(g, k, [[0.13, 0.42], [0.19, 0.4], [0.205, 0.44], [0.16, 0.47]], { base: '#7d8483', shade: '#4c5352' }, { heavy: 0.3 });
  // the cherry: round, a dimple where the stem goes in
  const body = oval(0, 0.64, 0.305, 0.29, 64, (a) => 1 - 0.09 * Math.exp(-(((a + Math.PI / 2) / 0.32) ** 2)));
  const pts = shape(g, k, body, { base: '#b3232d', shade: '#741820', dots: '#4a0e14', off: 0.13, dotsAt: 0.5 }, { heavy: 1 });
  // the strap: a band round the bomb from top left to bottom right at 45 degrees, bowed as it wraps
  within(g, pts, () => {
    const line = Array.from({ length: 21 }, (_, i) => { const t = i / 10 - 1; return [0.27 * t + 0.05 * (1 - t * t), 0.62 + 0.27 * t - 0.05 * (1 - t * t)]; });
    const strap = wobble(band(line, 0.058).map(T), k.rnd, k.lw * 0.2);
    cel(g, k, strap, { base: '#3a4244', shade: '#22282a', off: 0.05 });
    ink(g, strap, k.lw * 0.8, true, 0);
    g.strokeStyle = '#6f7a78';
    g.lineWidth = Math.max(1, k.lw * 0.45);
    poly(g, band(line, 0.034).slice(0, 21).map(T), false);
    g.stroke();
    for (const t of [-0.55, 0, 0.55]) { // rivets
      const [x, y] = line[Math.round((t + 1) * 10)], r = 0.017;
      const rv = oval(x, y, r, r, 12).map(T);
      fill(g, rv, '#c9a35a');
      ink(g, rv, Math.max(0.9, k.lw * 0.45), true, 0);
    }
  });
  // the sticky goo: a splat over its top round the fuse, its wavy edge running down into three drips with round ends
  // (the middle one runs off the bottom and hangs), a 1 px highlight down each drip's lit side
  within(g, pts, () => {
    const drips = [[-0.17, 0.16, 0.028], [0.03, 0.47, 0.03], [0.19, 0.12, 0.022]];
    const edgeY = (x) => 0.48 + 0.022 * Math.sin(x * 19 + 1) + 0.05 * x + drips.reduce((d, [dx, L, r]) => d + L * Math.exp(-(((x - dx) / r) ** 6)), 0);
    const edge = Array.from({ length: 161 }, (_, i) => { const x = 0.38 - i * 0.00475; return [x, edgeY(x)]; });
    const gp = wobble([[0.4, 0.2], ...edge, [-0.4, 0.2]].map(T), k.rnd, 0.3);
    fill(g, gp, '#7e1620');
    const bulbs = drips.map(([x, L, r]) => wobble(oval(x, edgeY(x) - 0.005, r * 1.2, r * 1.3, 18).map(T), k.rnd, 0.2));
    for (const b of bulbs) fill(g, b, '#7e1620');
    g.lineCap = 'round';
    g.strokeStyle = INK;
    g.lineWidth = Math.max(1, k.lw * 0.6);
    poly(g, gp.slice(1, -1), false);
    g.stroke();
    for (const b of bulbs) { poly(g, b.slice(4, 15), false); g.stroke(); }
    g.strokeStyle = '#f1c9b4';
    g.lineWidth = 1;
    for (const [x, L, r] of drips) { poly(g, [[x - r * 0.45, 0.53], [x - r * 0.45, 0.48 + L - 0.02]].map(T), false); g.stroke(); }
    poly(g, edge.filter(([x]) => x < -0.02 && x > -0.13 || x < -0.22).map(([x, y]) => T([x, y - 0.014])), false);
    g.stroke();
  });
  // the shine: one flat shape, no gloss
  const [sx, sy, sa] = [-0.13, 0.43, 0.9];
  fill(g, wobble(oval(sx, sy, 0.06, 0.026, 20).map(([x, y]) => { const dx = x - sx, dy = y - sy; return T([sx + dx * Math.cos(sa) - dy * Math.sin(sa), sy + dx * Math.sin(sa) + dy * Math.cos(sa)]); }), k.rnd, 0.4), '#f1c9b4');
  fill(g, oval(-0.06, 0.4, 0.013, 0.013, 10).map(T), '#f1c9b4');
  // the fuse for a stem, scorched at the end, and the spark
  const fuse = bez([0.0, 0.39], [-0.015, 0.29], [0.04, 0.2], [0.115, 0.14], 18);
  const f = cord(g, k, fuse, 0.034, '#c9a46c');
  g.save();
  g.lineCap = 'butt';
  g.strokeStyle = '#7e6a48';
  g.lineWidth = Math.max(0.8, k.lw * 0.45);
  for (let i = 2; i < f.length - 3; i += 3) { // the twist of the cord
    const [x, y] = f[i], [x2, y2] = f[i + 1], l = Math.hypot(x2 - x, y2 - y) || 1, nx = -(y2 - y) / l, ny = (x2 - x) / l, h = 0.012 * k.size;
    g.beginPath(); g.moveTo(x + nx * h - (x2 - x) * 0.4, y + ny * h - (y2 - y) * 0.4); g.lineTo(x - nx * h + (x2 - x) * 0.4, y - ny * h + (y2 - y) * 0.4); g.stroke();
  }
  g.strokeStyle = '#2a1d14';
  g.lineCap = 'round';
  g.lineWidth = 0.034 * k.size;
  poly(g, f.slice(-4), false);
  g.stroke();
  g.restore();
  const sp = wobble(star(0.13, 0.115, 0.095, 0.035, 7, 0.2).map(T), k.rnd, 0.3);
  fill(g, sp, '#f6a63e');
  ink(g, sp, k.lw * 0.8, true, 0);
  fill(g, star(0.13, 0.115, 0.05, 0.02, 5, 0.5).map(T), '#fff2c8');
  g.save();
  g.strokeStyle = '#f6a63e';
  g.lineCap = 'round';
  g.lineWidth = Math.max(1, k.lw * 0.6);
  for (const [a, r0, r1] of [[-2.5, 0.12, 0.17], [-0.6, 0.12, 0.165], [0.5, 0.11, 0.15]]) {
    g.beginPath(); g.moveTo(...T([0.13 + Math.cos(a) * r0, 0.115 + Math.sin(a) * r0])); g.lineTo(...T([0.13 + Math.cos(a) * r1, 0.115 + Math.sin(a) * r1])); g.stroke();
  }
  g.restore();
}

// One of Rem's Lil Helpers on a wooden pick, as in its icon: a round pink body with a jagged ear point at each top
// corner, big white eyes with dark pupils, Rem's party hat tipped to the left with a cream pompom, stubby feet either
// side of the pick, and confetti shards flying round it.
const REM_PINK = '#ea86c0';
const REM_SHADE = '#b2558f';
function remling(g, k) {
  const { T } = k;
  pick(g, k, 0.47, 1.0, 0.017, { base: '#c99a5e', shade: '#8e6638', line: '#a87b45' });
  const shards = [[-0.25, 0.12, 0.04, 0.4, REM_PINK], [0.21, 0.05, 0.034, -0.6, CREAM], [-0.27, 0.42, 0.03, 1.2, CREAM], [0.28, 0.21, 0.034, 2.2, REM_PINK]];
  for (const [x, y, r, a, color] of shards) {
    const tri = [[x, y - r], [x + r, y + r * 0.8], [x - r * 0.9, y + r * 0.6]].map(([px, py]) => [x + (px - x) * Math.cos(a) - (py - y) * Math.sin(a), y + (px - x) * Math.sin(a) + (py - y) * Math.cos(a)]);
    const pts = tri.map(T); fill(g, pts, color); ink(g, pts, Math.max(0.9, k.lw * 0.5), true, 0);
  }
  const look = { base: REM_PINK, shade: REM_SHADE, off: 0.2 };
  for (const s of [-1, 1]) { // the stubby feet, toes out
    shape(g, k, [[s * 0.04, 0.45], [s * 0.11, 0.45], [s * 0.125, 0.5], [s * 0.16, 0.52], [s * 0.15, 0.545], [s * 0.05, 0.545]], look, { heavy: 0.4 });
  }
  // the body: a rounded square, a jagged ear point at each top corner (a big one and a small one beside it)
  const spike = (a, c, w, h) => { const d = Math.abs((((a - c) % TAU) + TAU + Math.PI) % TAU - Math.PI); return h * Math.max(0, 1 - d / w) ** 1.6; };
  const sq = (a) => (Math.abs(Math.cos(a)) ** 2.3 + Math.abs(Math.sin(a)) ** 2.3) ** (-1 / 2.3);
  const body = oval(0, 0.33, 0.2, 0.16, 112, (a) => sq(a) * (1 - 0.07 * Math.max(0, Math.sin(a)) ** 2)
    + spike(a, -2.5, 0.26, 0.48) + spike(a, -2.95, 0.16, 0.16) + spike(a, -0.98, 0.24, 0.48) + spike(a, -0.45, 0.14, 0.15));
  shape(g, k, body, { base: REM_PINK, shade: REM_SHADE, dots: '#8f3d74', off: 0.1, dotsAt: 0.6 }, { heavy: 1 });
  // the hat, tipped to the left, two cream stripes round it
  const hat = [[-0.11, 0.185], [-0.125, 0.0], [0.08, 0.16]];
  const hp = shape(g, k, [...bez(hat[0], [-0.115, 0.13], [-0.12, 0.06], hat[1], 6), ...bez(hat[1], [-0.07, 0.04], [0.01, 0.11], hat[2], 6, 1), ...bez(hat[2], [0.05, 0.2], [-0.05, 0.21], hat[0], 6, 1)],
    { base: '#f6b0d9', shade: REM_SHADE, off: 0.14 }, { heavy: 0.5 });
  within(g, hp, () => {
    g.strokeStyle = CREAM;
    g.lineWidth = 0.022 * k.size;
    for (const t of [0.4, 0.68]) { // across the cone, parallel to its base
      const y = hat[1][1] + (0.185 - hat[1][1]) * t;
      poly(g, [[-0.2, y + 0.05], [0.17, y - 0.04]].map(T), false); g.stroke();
    }
  });
  shape(g, k, oval(-0.125, 0.0, 0.03, 0.03, 16), { base: CREAM, shade: '#b8ab92', off: 0.2 }, { heavy: 0.3 });
  // the eyes: big white ovals, the pupils looking down and right
  for (const [x, y] of [[-0.06, 0.33], [0.075, 0.32]]) {
    const e = wobble(oval(x, y, 0.058, 0.068, 28).map(T), k.rnd, 0.25);
    fill(g, e, '#f4f1e8');
    ink(g, e, k.lw * 0.7, true, 0);
    fill(g, oval(x + 0.012, y + 0.012, 0.03, 0.04, 18).map(T), INK);
  }
}

// A crow feather of Vindicta's: black with a teal sheen in hard bands that follow the barbs, inked barbs raking
// toward the tip, a couple of splits in the vane, loose down at the base, the pale quill below.
function crowFeather(g, k) {
  const { T } = k;
  const rach = bez([0.03, 1.0], [0.1, 0.62], [0.06, 0.26], [-0.08, 0.015], 80);
  const at = (t) => { // the point t (0 base, 1 tip) along the shaft, its direction toward the tip and its right-hand normal
    const f = clamp(t) * (rach.length - 1), i = Math.min(rach.length - 2, Math.floor(f)), a = rach[i], b = rach[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l;
    return { x: a[0] + (b[0] - a[0]) * (f - i), y: a[1] + (b[1] - a[1]) * (f - i), tx, ty, nx: -ty, ny: tx };
  };
  const T0 = 0.16, RAKE = 0.6; // where the vane starts; how far the barbs lean toward the tip
  const splits = [[0.52, 1, 0.75], [0.7, -1, 0.7]]; // [t, side, depth]
  const width = (t, side) => {
    const u = clamp((t - T0) / (1 - T0));
    let w = (side > 0 ? 0.165 : 0.1) * Math.sin(Math.PI * (0.05 + 0.95 * u)) ** 0.5 * (1 - 0.15 * u);
    for (const [st, ss, sd] of splits) if (ss === side) w *= 1 - sd * Math.max(0, 1 - Math.abs(t - st) / 0.02);
    return w;
  };
  const barb = (t, side, w) => { const p = at(t); return [p.x + p.nx * side * w + p.tx * w * RAKE, p.y + p.ny * side * w + p.ty * w * RAKE]; };
  const edge = (side) => Array.from({ length: 180 }, (_, i) => { const t = T0 + (i / 179) * (1 - T0); return barb(t, side, width(t, side)); });
  // loose down at the base
  g.save();
  g.strokeStyle = '#2a2c33';
  g.lineCap = 'round';
  g.lineWidth = Math.max(0.9, k.lw * 0.55);
  for (let i = 0; i < 8; i++) {
    const t = 0.1 + i * 0.01, s = i % 2 ? 1 : -1, L = 0.05 + (i % 3) * 0.018, p = at(t), [ex, ey] = barb(t, s, L);
    g.beginPath(); g.moveTo(...T([p.x, p.y])); g.quadraticCurveTo(...T([(p.x + ex) / 2, (p.y + ey) / 2 + 0.015]), ...T([ex, ey + 0.02])); g.stroke();
  }
  g.restore();
  const vane = [...edge(1), ...edge(-1).reverse()];
  const pts = shape(g, k, vane, { base: '#1e1f26', shade: '#121318', dots: '#07080b', off: 0.06, dotsAt: 0.45 }, { heavy: 0.9 });
  within(g, pts, () => {
    // the sheen: chevrons along the barbs, dark teal with a thin pale edge, stronger on the wide side
    const chevron = (t0, t1, color, side) => {
      const q = [[at(t0).x, at(t0).y], barb(t0, side, 0.3), barb(t1, side, 0.3), [at(t1).x, at(t1).y]];
      fill(g, wobble(q.map(T), k.rnd, 0.5), color);
    };
    for (const [t0, t1] of [[0.3, 0.4], [0.54, 0.62], [0.76, 0.8]]) chevron(t0, t1, '#2f5f5a', 1);
    for (const [t0, t1] of [[0.33, 0.36], [0.56, 0.575]]) chevron(t0, t1, '#4fb3a6', 1);
    chevron(0.45, 0.52, '#264a47', -1);
    // the barbs: fine ink lines raking up toward the tip
    g.strokeStyle = 'rgba(12,13,20,.8)';
    g.lineWidth = Math.max(0.7, k.lw * 0.3);
    g.lineCap = 'round';
    for (let t = T0 + 0.012; t < 0.97; t += 0.022) {
      for (const s of [-1, 1]) {
        const p = at(t), w = width(t, s) * 1.15, [ex, ey] = barb(t, s, w), [mx, my] = barb(t, s, w * 0.5);
        g.beginPath(); g.moveTo(...T([p.x, p.y])); g.quadraticCurveTo(...T([mx - p.tx * w * 0.12, my - p.ty * w * 0.12]), ...T([ex, ey])); g.stroke();
      }
    }
  });
  ink(g, pts, k.lw, true, 0.9);
  // the shaft: pale quill below the vane, a grey line up the middle of it
  cord(g, k, rach.slice(0, Math.round(T0 * rach.length) + 2), 0.02, '#cfc5aa');
  g.save();
  g.strokeStyle = '#4a5a58';
  g.lineCap = 'round';
  g.lineWidth = Math.max(0.9, 0.011 * k.size);
  poly(g, wobble(rach.slice(Math.round(T0 * rach.length), Math.round(0.93 * rach.length)).map(T), k.rnd, 0.3), false);
  g.stroke();
  g.restore();
}

// The souls glyph, traced from assets/card/souls.png (height 1, centred on 0, 0).
const SOULS_GLYPH = [
  [0.041, -0.433], [0.074, -0.422], [0.102, -0.396], [0.117, -0.37], [0.121, -0.342], [0.119, -0.305], [0.106, -0.286], [0.048, -0.251],
  [0.041, -0.238], [0.054, -0.221], [0.141, -0.175], [0.195, -0.119], [0.223, -0.056], [0.225, 0.039], [0.21, 0.087], [0.184, 0.128],
  [0.154, 0.158], [0.13, 0.162], [0.067, 0.115], [0.026, 0.102], [-0.019, 0.1], [-0.048, 0.084], [-0.08, 0.048], [-0.093, 0.017],
  [-0.084, -0.05], [-0.093, -0.054], [-0.1, -0.048], [-0.113, -0.019], [-0.113, 0.039], [-0.089, 0.08], [-0.037, 0.119], [0.006, 0.132],
  [0.045, 0.134], [0.078, 0.147], [0.115, 0.19], [0.13, 0.24], [0.13, 0.264], [0.11, 0.305], [0.071, 0.333], [0.004, 0.351],
  [-0.009, 0.366], [-0.013, 0.413], [-0.03, 0.431], [-0.065, 0.42], [-0.091, 0.394], [-0.108, 0.346], [-0.102, 0.294], [-0.074, 0.268],
  [-0.03, 0.245], [-0.03, 0.221], [-0.123, 0.173], [-0.177, 0.119], [-0.208, 0.058], [-0.216, -0.028], [-0.193, -0.106], [-0.154, -0.158],
  [-0.132, -0.165], [-0.045, -0.115], [0.035, -0.102], [0.058, -0.087], [0.093, -0.039], [0.095, 0.015], [0.084, 0.037], [0.11, 0.037],
  [0.123, -0.009], [0.123, -0.041], [0.1, -0.089], [0.058, -0.119], [-0.063, -0.149], [-0.093, -0.18], [-0.115, -0.229], [-0.115, -0.273],
  [-0.102, -0.303], [-0.071, -0.329], [0.006, -0.353], [0.024, -0.374], [0.026, -0.418],
];

// A soul on a brass pick: the teal orb with the souls glyph in it, a hard ring of its light round it, a deco finial on top.
function soulOrb(g, k) {
  const { T } = k;
  const [ox, oy] = T([0, 0.38]), R = 0.2 * k.size;
  pick(g, k, 0.1, 1.0, 0.016, { base: '#c9a052', shade: '#8a6a2e', line: '#f0d58a' });
  // the finial: a little deco diamond and collar
  shape(g, k, [[0, 0.0], [0.045, 0.06], [0, 0.12], [-0.045, 0.06]], { base: '#d8b462', shade: '#8a6a2e', off: 0.25 }, { heavy: 0.4 });
  shape(g, k, [[-0.032, 0.13], [0.032, 0.13], [0.026, 0.155], [-0.026, 0.155]], { base: '#c9a052', shade: '#8a6a2e', off: 0.3 }, { heavy: 0.3 });
  const orb = shape(g, k, oval(0, 0.38, 0.2, 0.2, 56), { base: '#36ab98', shade: '#1f6e64', dots: '#12453f', off: 0.13, dotsAt: 0.6 }, { heavy: 1 });
  within(g, orb, () => {
    // a flat moon of light on the top left of the glass
    g.fillStyle = 'rgba(232,255,248,.5)';
    poly(g, wobble([...bez([-0.16, 0.33], [-0.15, 0.25], [-0.1, 0.205], [-0.04, 0.195], 10), ...bez([-0.04, 0.195], [-0.09, 0.225], [-0.125, 0.27], [-0.16, 0.33], 10, 1)].map(T), k.rnd, 0.3));
    g.fill();
  });
  shape(g, k, SOULS_GLYPH.map(([u, v]) => [0.005 + u * 0.33, 0.38 + v * 0.33]), { base: '#c9fff1', shade: '#86dcc6', off: 0.08 }, { heavy: 0.6, lw: k.lw * 0.8 });
  ink(g, orb, k.lw, true, 1);
  g.strokeStyle = 'rgba(95,224,200,0.35)'; // its light: one hard ring, a little off the glass
  g.lineWidth = 3;
  g.beginPath();
  g.arc(ox, oy, R + k.lw + 3, 0, TAU);
  g.stroke();
  sparkle(g, k, 0.22, 0.2, 0.04, '#c9fff1');
  sparkle(g, k, -0.23, 0.53, 0.028, '#7ff0d9');
}

// The Golden Goose Egg as the item draws it: a broad gold egg with a pale sash wrapped across it, the sash's end
// curled into a loop, sat in a little dark pewter egg cup, sparkles round it. On a rim the cup is left out and the egg
// tips into the drink.
function goldenEgg(g, k) {
  const { T } = k;
  const egg = oval(0, 0.43, 0.27, 0.37, 64, (a) => 1 - 0.1 * Math.max(0, -Math.sin(a)) * Math.abs(Math.cos(a)) * 1.6);
  const pts = shape(g, k, egg, { base: '#e8b43e', shade: '#a8731f', dots: '#73490f', off: 0.12, dotsAt: 0.5 }, { heavy: 1 });
  within(g, pts, () => {
    // the sash: a tapering stroke from high on the left down across to the right, bowed round the egg
    const line = Array.from({ length: 16 }, (_, i) => { const u = i / 15; return [-0.32 + u * 0.48, 0.21 + u * 0.21 + 0.06 * Math.sin(u * Math.PI)]; });
    const sash = wobble(band(line, (u) => 0.07 * (1 - 0.55 * u)).map(T), k.rnd, 0.5);
    cel(g, k, sash, { base: '#f8e4a4', shade: '#dcb764', off: 0.05 });
    // its end curled into a loop
    const loop = wobble(oval(0.155, 0.43, 0.05, 0.035, 24).map(T), k.rnd, 0.3);
    g.strokeStyle = '#f8e4a4';
    g.lineWidth = 0.024 * k.size;
    poly(g, loop);
    g.stroke();
    ink(g, sash, k.lw * 0.65, true, 0);
    // a flat shine on the top left
    fill(g, wobble(bez([-0.19, 0.3], [-0.18, 0.2], [-0.13, 0.13], [-0.07, 0.1], 10).concat(bez([-0.07, 0.1], [-0.11, 0.16], [-0.15, 0.23], [-0.19, 0.3], 10, 1)).map(T), k.rnd, 0.3), '#fff4cc');
  });
  ink(g, pts, k.lw, true, 1);
  if (k.onRim) { sparkle(g, k, 0.3, 0.1, 0.065, '#fff3c8'); sparkle(g, k, -0.31, 0.2, 0.042, '#fff3c8'); return; } // on a rim it sits in the drink itself
  // the egg cup: a shallow bowl holding the egg's bottom, a short stem, a round foot
  const cup = chain([[-0.24, 0.66], [-0.22, 0.79], [-0.12, 0.84], [-0.05, 0.86]], [[-0.05, 0.86], [-0.05, 0.9], [-0.08, 0.93], [-0.16, 0.95]],
    [[-0.16, 0.95], [-0.2, 0.96], [-0.2, 1.0], [-0.14, 1.0]], [[-0.14, 1.0], [-0.05, 1.005], [0.05, 1.005], [0.14, 1.0]],
    [[0.14, 1.0], [0.2, 1.0], [0.2, 0.96], [0.16, 0.95]], [[0.16, 0.95], [0.08, 0.93], [0.05, 0.9], [0.05, 0.86]],
    [[0.05, 0.86], [0.12, 0.84], [0.22, 0.79], [0.24, 0.66]], [[0.24, 0.66], [0.1, 0.7], [-0.1, 0.7], [-0.24, 0.66]]);
  const cp = shape(g, k, cup, { base: '#4a3d58', shade: '#2a2233', dots: '#140f1a', off: 0.1, dotsAt: 0.5 }, { heavy: 1 });
  within(g, cp, () => { // the cup's lip, a band of light along the top
    g.strokeStyle = '#7d6c92';
    g.lineWidth = Math.max(1, 0.016 * k.size);
    poly(g, bez([-0.23, 0.685], [-0.1, 0.725], [0.1, 0.725], [0.23, 0.685], 12).map(T), false);
    g.stroke();
  });
  sparkle(g, k, 0.3, 0.1, 0.065, '#fff3c8');
  sparkle(g, k, -0.31, 0.2, 0.042, '#fff3c8');
  sparkle(g, k, 0.33, 0.55, 0.03, '#fff3c8');
}

// Infernus' Flaming Peel: a wide orange twist hanging off the rim, the cream pith showing on its far turns, the top end
// alight with a small flame leaning off it, cut like his Afterburn icon: a tall tongue, two side licks and the notch of
// dark cut up into its root.
const FLAME = [ // unit flame, base at 0, tip at -1
  [[-0.3, 0], [-0.5, -0.12], [-0.5, -0.4], [-0.42, -0.6]], [[-0.42, -0.6], [-0.36, -0.48], [-0.28, -0.44], [-0.18, -0.46]],
  [[-0.18, -0.46], [-0.22, -0.72], [-0.04, -0.86], [0.06, -1.0]], [[0.06, -1.0], [0.12, -0.82], [0.27, -0.72], [0.22, -0.52]],
  [[0.22, -0.52], [0.3, -0.55], [0.36, -0.6], [0.42, -0.68]], [[0.42, -0.68], [0.52, -0.36], [0.46, -0.08], [0.3, 0]],
  [[0.3, 0], [0.15, 0.13], [-0.15, 0.13], [-0.3, 0]],
];
const NOTCH = [[[-0.14, 0.04], [-0.14, -0.12], [-0.06, -0.22], [0.02, -0.34]], [[0.02, -0.34], [0.05, -0.2], [0.14, -0.12], [0.13, 0.04]]];
function flamingPeel(g, k) {
  const { T } = k;
  const N = 300, Y0 = 0.37, Y1 = 0.97, TURNS = 2.5, R = 0.17;
  const at = (t) => { // the twist narrows where it turns away at the sides
    const a = t * TURNS * TAU - 1.2, c = Math.cos(a);
    return { x: R * Math.sin(a) * (1 - 0.3 * t), y: Y0 + (Y1 - Y0) * t + 0.06 * c * (1 - 0.3 * t), front: c > 0, lit: Math.sin(a) < 0.6, h: 0.081 * (1 - 0.45 * t ** 1.5) * (0.3 + 0.7 * Math.abs(c) ** 0.7) };
  };
  const S = Array.from({ length: N + 1 }, (_, i) => at(i / N));
  const runs = (key) => { // contiguous stretches where key(sample) holds, each as a ribbon polygon
    const out = [];
    let cur = null;
    S.forEach((p, i) => {
      if (key(p)) { if (!cur) { cur = []; if (i) cur.push(S[i - 1]); } cur.push(p); } else if (cur) { cur.push(p); out.push(cur); cur = null; }
    });
    if (cur) out.push(cur);
    return out.map((r) => [...r.map((p) => [p.x, p.y - p.h]), ...r.slice().reverse().map((p) => [p.x, p.y + p.h])]);
  };
  // far turns: the cream pith inside the peel
  for (const r of runs((p) => !p.front)) shape(g, k, r, { base: CREAM, shade: '#bfa682', off: 0.08 }, { heavy: 0.4, lw: k.lw * 0.85 });
  // near turns: orange skin, shaded on the right of each turn, a few darker zest pores
  for (const r of runs((p) => p.front)) {
    const pts = wobble(r.map(T), k.rnd, k.lw * 0.2);
    within(g, pts, () => {
      const [x0, y0, x1, y1] = bbox(pts);
      fill(g, pts, '#b0501f');
      halftone(g, x0, y0, x1 - x0, y1 - y0, k.dot * 0.8, (u) => clamp((u - 0.55) * 1.6), '#7a2f12');
      for (const l of runs((p) => p.front && p.lit)) fill(g, l.map(T), '#e2782b');
      const rnd = seeded(97);
      g.fillStyle = '#b5521c';
      for (let i = 0; i < 18; i++) { const p = S[Math.floor(rnd() * N)]; if (p.front && p.lit) { g.beginPath(); g.arc(...T([p.x + (rnd() - 0.5) * 0.03, p.y + (rnd() - 0.5) * p.h * 1.4]), Math.max(0.6, 0.007 * k.size), 0, TAU); g.fill(); } }
    });
    ink(g, pts, k.lw * 0.85, true, 0.6);
  }
  // the flame on the top end, leaning 15 degrees off it
  const [fx, fy] = [S[0].x, S[0].y - S[0].h * 0.3], H = 0.25, tilt = (-15 * Math.PI) / 180;
  const at2 = ([x, y], sc = 1, lift = 0) => { const u = x * H * 0.62 * sc, v = y * H * sc - lift; return T([fx + u * Math.cos(tilt) - v * Math.sin(tilt), fy + u * Math.sin(tilt) + v * Math.cos(tilt)]); };
  const outline = chain(...FLAME);
  const op = wobble(outline.map((p) => at2(p)), k.rnd, 0.4);
  fill(g, op, '#e4672a');
  within(g, op, () => {
    fill(g, outline.map((p) => at2([p[0] + 0.22, p[1] * 0.9 + 0.04])), '#b83f1c'); // the shadow side, a hard edge
    fill(g, outline.map((p) => at2([p[0] - 0.08, p[1] * 0.62 - 0.02])), '#f6b43e'); // the yellow lick inside
  });
  const np = chain(...NOTCH).map((p) => at2(p));
  fill(g, np, '#3a1a10'); // the Afterburn notch
  ink(g, op, k.lw * 0.9, true, 0.7);
  const [ex, ey] = at2([0.3, -1.3]); // an ember off the tip
  fill(g, [[ex, ey - 2.6], [ex + 1.5, ey], [ex, ey + 1.4], [ex - 1.5, ey]], '#f6b43e');
}

// [draw, design box (x0, x1), the rim point in design units, lean on the rim]
const DESIGNS = {
  bomb_cherry: { draw: bombCherry, box: [-0.31, 0.3], rim: [0, 0.86], lean: 0 },
  remling: { draw: remling, box: [-0.26, 0.27], rim: [0, 0.84], lean: LEAN },
  crow_feather: { draw: crowFeather, box: [-0.16, 0.2], rim: [0.06, 0.8], lean: LEAN },
  soul_orb: { draw: soulOrb, box: [-0.25, 0.26], rim: [0, 0.84], lean: LEAN },
  goose_egg: { draw: goldenEgg, box: [-0.33, 0.35], rim: [0, 0.74], lean: (15 * Math.PI) / 180 },
  flame_peel: { draw: flamingPeel, box: [-0.2, 0.2], rim: [0, 0.42], lean: 0 },
};
const SEEDS = { bomb_cherry: 11, remling: 23, crow_feather: 37, soul_orb: 41, goose_egg: 53, flame_peel: 67 };

function drawGarnish(g, key, x, y, size, { onRim = true } = {}) {
  const d = DESIGNS[key];
  if (!d) return;
  const [cx, cy] = onRim ? d.rim : [(d.box[0] + d.box[1]) / 2, 0.5];
  const a = onRim ? d.lean : 0, c = Math.cos(a), s = Math.sin(a);
  const T = ([px, py]) => { const u = (px - cx) * size, v = (py - cy) * size; return [x + u * c - v * s, y + u * s + v * c]; };
  const k = { T, size, onRim, angle: a, lw: clamp(size * 0.022, 1.3, 3.2), dot: Math.max(2.6, size * 0.042), rnd: seeded(SEEDS[key]) };
  const { fillStyle, strokeStyle } = g; // @napi-rs/canvas's restore() leaves these as the last ones set
  g.save();
  d.draw(g, k);
  g.restore();
  Object.assign(g, { fillStyle, strokeStyle });
}

module.exports = { drawGarnish, GARNISH_KEYS: Object.keys(DESIGNS) };
