// The cups' geometry, the cups themselves, and the liquid, ice and flame inside them.
const { halftone, seeded } = require('../../art');

const INK = '#1a1512';
const E = 0.25; // how far we look down onto a rim: an ellipse's height over its width
const PI = Math.PI;
const GLASS_TINT = 'rgba(190,226,218,0.10)';
const GLASS_EDGE = 'rgba(214,236,228,0.55)'; // the pale lines where light bends through thick glass
const SHADOW = 'rgba(6,10,12,0.30)';
const DOTS = 'rgba(26,21,18,0.42)';
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => { const B = rgb(b); return '#' + rgb(a).map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const darker = (h, k) => mix(h, '#000000', k);
const lighter = (h, k) => mix(h, '#ffffff', k);
const lum = (h) => { const [r, g, b] = rgb(h); return (0.3 * r + 0.59 * g + 0.11 * b) / 255; };
// ---- geometry --------------------------------------------------------------------------------------------------

// Half width of a profile at height y (straight lines between its points).
function hwAt(prof, y) {
  if (y >= prof[0][0]) return prof[0][1];
  for (let i = 1; i < prof.length; i++) {
    const [y1, w1] = prof[i - 1], [y2, w2] = prof[i];
    if (y >= y2) return w1 + ((w2 - w1) * (y - y1)) / (y2 - y1);
  }
  return prof.at(-1)[1];
}
// Points round an ellipse from angle a0 to a1 (0..PI is the front, PI..2PI the back).
const arc = (cx, cy, rx, ry, a0, a1, n = 28) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
const front = (y, w, n) => arc(0, y, w, w * E, PI, 0, n); // left to right, round the near side
// The closed silhouette of a lathe profile: up the left, over the back of the rim, down the right, round the
// near side of the foot.
function outline(prof) {
  const [y0, w0] = prof[0], [yt, wt] = prof.at(-1);
  return [
    ...prof.map(([y, w]) => [-w, y]),
    ...arc(0, yt, wt, wt * E, PI, 2 * PI).slice(1, -1),
    ...prof.slice().reverse().map(([y, w]) => [w, y]),
    ...arc(0, y0, w0, w0 * E, 0, PI).slice(1, -1),
  ];
}
// Extra points along each segment, so the wobble bends lines instead of moving corners.
function dense(pts, step = 3, closed = false) {
  const out = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  if (!closed) out.push(pts.at(-1));
  return out;
}
// A hand's unsteadiness: a smooth seeded drift of up to `amp` px, changing every `wave` px along the line.
function wobble(pts, seed, amp = 0.7, closed = false, wave = 24) {
  const rnd = seeded(seed), L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = L.at(-1) + (closed ? Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) : 0) || 1;
  const n = Math.max(2, Math.ceil(total / wave));
  const kx = Array.from({ length: n + 1 }, () => rnd() * 2 - 1), ky = Array.from({ length: n + 1 }, () => rnd() * 2 - 1);
  if (closed) { kx[n] = kx[0]; ky[n] = ky[0]; }
  return pts.map((p, i) => {
    const u = (L[i] / total) * n, k = Math.min(n - 1, Math.floor(u)), f = u - k, t = f * f * (3 - 2 * f);
    return [p[0] + (kx[k] + (kx[k + 1] - kx[k]) * t) * amp, p[1] + (ky[k] + (ky[k + 1] - ky[k]) * t) * amp];
  });
}
function trace(g, pts, closed = false) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}
// An inked line through `pts`, wobbled (seed), `w` px wide.
function ink(g, pts, seed, w, color = INK, closed = false, amp = 0.6) {
  trace(g, wobble(dense(pts, 3, closed), seed, amp, closed), closed);
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}
// The region below (nearer than) the front arc of the ring at height y: liquid up to y, or a band's lower part.
function belowArc(g, y, w) {
  g.beginPath();
  g.moveTo(-400, y);
  for (const [px, py] of front(y, w)) g.lineTo(px, py);
  g.lineTo(400, y);
  g.lineTo(400, 600);
  g.lineTo(-400, 600);
  g.closePath();
}
function aboveArc(g, y, w) {
  g.beginPath();
  g.moveTo(-400, -600);
  g.lineTo(-400, y);
  for (const [px, py] of front(y, w)) g.lineTo(px, py);
  g.lineTo(400, y);
  g.lineTo(400, -600);
  g.closePath();
}
// The shadow side of a turned body: right of k x the half width, a hard edge with a slight hand wobble.
function shadowSide(g, prof, k, seed) {
  const yTop = prof.at(-1)[0] - prof.at(-1)[1] * E - 4, yBot = prof[0][0] + prof[0][1] * E + 4;
  const edge = wobble(dense([[hwAt(prof, yTop) * k, yTop], ...prof.slice().reverse().map(([y, w]) => [w * k, y]), [hwAt(prof, yBot) * k, yBot]], 4), seed, 0.8);
  trace(g, [...edge, [300, yBot], [300, yTop]], true);
}
// Halftone dots over the shadow side, growing towards the far edge.
function shadowDots(g, prof, k, step, strength, color = DOTS) {
  const yTop = prof.at(-1)[0] - prof.at(-1)[1] * E - 4, yBot = prof[0][0] + prof[0][1] * E + 4, w = Math.max(...prof.map((p) => p[1]));
  halftone(g, -w, yTop, 2 * w, yBot - yTop, step, (u, v) => {
    const px = -w + u * 2 * w, py = yTop + v * (yBot - yTop), hw = hwAt(prof, py);
    return clamp((px / hw - k) / (1 - k)) * strength;
  }, color);
}
// ---- the cups (scale 1) ----------------------------------------------------------------------------------------

// The coupe's bowl: a flattened quarter ellipse from its foot to the rim, steep only at the rim.
const bowl = (yBot, wBot, yTop, wTop, n = 12) =>
  Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [yBot + (yTop - yBot) * t, wBot + (wTop - wBot) * Math.sqrt(1 - (1 - t) ** 2)]; });
const CUPS = {
  rocks: { // short heavy cut glass, a diamond-cut base and an etched flame: Infernus' own bar glassware
    glass: true, seed: 1201,
    outer: [[-13.5, 54], [-22, 54.5], [-36, 55.5], [-112, 60]],
    inner: [[-36, 49], [-112, 55.5]],
  },
  coupe: { // wide shallow coupe on a glass stem, art-deco fan etched on the bowl, brass foot
    glass: true, seed: 2203,
    outer: [[-34, 4.6], [-62, 3.8], [-86, 4.4], [-91, 8], ...bowl(-93, 11, -140, 80).slice(1)],
    inner: bowl(-97, 0, -140, 76),
    foot: [[-10, 40], [-14.5, 40], [-16.5, 36.5], [-20, 25], [-24, 14], [-26.5, 9.5], [-28, 11.5], [-32.5, 11.5], [-35, 7]],
  },
  highball: { // tall and straight, two thin gold deco bands
    glass: true, seed: 3307,
    outer: [[-9.5, 38], [-196, 41.5]],
    inner: [[-25, 34], [-196, 38]],
  },
  chalice: { // dark pewter and brass, an engraved ring of occult sigils with gems: the Patron cult's ritual cup
    glass: false, seed: 4409, lip: 5,
    outer: [[-12, 48], [-15, 48], [-19, 46], [-21, 40], [-25, 37], [-31, 28], [-40, 17], [-50, 10], [-56, 8],
      [-59, 12], [-64, 17], [-71, 17], [-76, 12], [-80, 8], [-88, 8], [-91, 14], [-97, 29], [-106, 40], [-124, 47.5], [-150, 54], [-176, 60]],
  },
  // glazed ceramic tiki mug shaped like Krill's head (Mo & Krill): round cream face, tan tweed newsboy cap
  // round the rim, pink snout
  tiki: {
    glass: false, seed: 5501, lip: 6,
    outer: [[-11, 42], [-14, 46.5], [-20, 51.5], [-32, 57], [-50, 62.5], [-72, 65.5], [-96, 65], [-116, 61], [-126, 56.5], [-131, 55.5], [-135, 60], [-143, 65.5], [-153, 65], [-162, 61], [-168, 56]],
  },
};
for (const cup of Object.values(CUPS)) {
  const all = [...cup.outer, ...(cup.foot ?? [])], top = cup.outer.at(-1);
  cup.w = 2 * Math.max(...all.map((p) => p[1]));
  cup.h = Math.ceil(-top[0] + top[1] * E);
  cup.rim = { y: top[0], w: top[1] }; // the rim's ring: center height and half width
}
// ---- liquid, ice, flame ----------------------------------------------------------------------------------------

// Where the drink's layers end: [floor, boundary 1, ..., surface], each with its half width.
function levels(cup, c) {
  const n = c.layers.length, fill = clamp(c.fill ?? 0);
  if (cup.glass) {
    const floor = cup.inner[0][0], top = cup.rim.y + (floor - cup.rim.y) * 0.09;
    return Array.from({ length: n + 1 }, (_, k) => { const y = floor + ((top - floor) * fill * k) / Math.max(1, n); return { y, w: hwAt(cup.inner, y) }; });
  }
  // Opaque: only the surface shows, so the drink rises through the part of the cup you can see into.
  const r = cup.rim.w - cup.lip, deep = 2 * r * E * 0.92;
  const y = cup.rim.y + 3 + (deep - 3) * (1 - fill);
  return [{ y, w: r - 1 }];
}
// A liquid colour light enough to be see-through (soda) is laid on thin.
const layerAlpha = (color) => (lum(color) > 0.78 ? 0.5 : 1);
// The layers of a see-through glass, clipped to its inside: bands bottom first, a darker line between them,
// cel shading,
// then the lighter surface on top.
function glassLiquid(g, cup, c, lv) {
  const n = c.layers.length;
  if (!n || !(c.fill > 0)) return;
  // each layer is only its own band (above the boundary under it), so a see-through one never shows the layer above it
  for (let i = n - 1; i >= 0; i--) {
    g.save();
    if (i > 0) { aboveArc(g, lv[i].y, lv[i].w); g.clip(); }
    g.globalAlpha = layerAlpha(c.layers[i]);
    g.fillStyle = c.layers[i];
    belowArc(g, lv[i + 1].y, lv[i + 1].w);
    g.fill();
    g.restore();
  }
  g.globalAlpha = 1;
  const top = lv[n];
  g.save();
  belowArc(g, top.y, top.w);
  g.clip();
  g.fillStyle = 'rgba(8,6,6,0.26)'; // the shadow side
  shadowSide(g, cup.inner, 0.36, cup.seed + 71);
  g.fill();
  shadowDots(g, cup.inner, 0.36, 4.2, 0.55, 'rgba(20,12,10,0.45)');
  g.fillStyle = 'rgba(255,246,226,0.14)'; // light caught through the near wall, a flat stripe
  g.beginPath();
  for (let y = top.y + 2; y <= lv[0].y + 30; y += 2) { const w = hwAt(cup.inner, y); g.rect(-w * 0.8, y, w * 0.16, 2.2); }
  g.fill();
  g.restore();
  for (let k = 1; k < n; k++) ink(g, front(lv[k].y, lv[k].w), cup.seed + 300 + k, 1, darker(c.layers[k], 0.35), false, 0.3);
  surface(g, cup, top, c.layers[n - 1]);
}
// The drink's top: a lighter ellipse with a darker edge and a pale catch-light along its far side.
function surface(g, cup, top, color) {
  const pts = wobble(dense(arc(0, top.y, top.w, top.w * E, 0, 2 * PI, 40), 3, true), cup.seed + 401, 0.35, true);
  g.globalAlpha = layerAlpha(color);
  g.fillStyle = lighter(color, 0.22);
  trace(g, pts, true);
  g.fill();
  g.globalAlpha = 1;
  g.save();
  trace(g, pts, true);
  g.clip();
  g.fillStyle = darker(color, 0.12); // the surface's own shadow half
  g.beginPath();
  g.ellipse(top.w * 0.55, top.y + top.w * E * 0.25, top.w * 0.75, top.w * E * 1.3, 0, 0, 2 * PI);
  g.fill();
  g.restore();
  trace(g, pts, true);
  g.strokeStyle = darker(color, 0.4);
  g.lineWidth = 1.1;
  g.stroke();
  ink(g, arc(0, top.y + 1.4, top.w * 0.86, top.w * E * 0.8, PI * 1.12, PI * 1.6, 16), cup.seed + 402, 1.2, lighter(color, 0.55), false, 0.2);
}
// Where ice rests in an empty glass: the lowest height wide enough for the cubes (the coupe's bowl comes to a point).
function restingOn(cup) {
  let y = cup.inner[0][0];
  while (hwAt(cup.inner, y) < cup.rim.w * 0.55 && y > cup.rim.y) y -= 1;
  return { y, w: hwAt(cup.inner, y) };
}
// Ice cubes floating at the surface (or resting on the floor of an empty glass): see-through with inked edges, the part
// under the drink tinted by it. Fixed spots, so adding ice never moves the cubes already there.
const ICE_SPOTS = [[-0.36, 0.1, 0.35], [0.34, -0.35, 1.05], [0.04, 0.5, 0.7], [-0.12, -0.6, 1.4], [0.52, 0.35, 0.15]];
function iceCubes(g, cup, c, top, empty) {
  const count = [0, 2, 5][c.ice] ?? 0;
  if (!count) return;
  const size = clamp(top.w * 0.3, 8.5, 14.5), ry = top.w * E;
  const tint = !empty && c.layers.length ? c.layers.at(-1) : null;
  // a lit drink pushes its cubes out to the sides, clear of the flame's root
  const lit = c.lit && !empty, spread = lit ? 0.97 : 0.72;
  const spots = ICE_SPOTS.slice(0, count).map(([u, v, rot], i) => ({ x: u * top.w * spread, y: top.y + v * ry * 0.75 - (empty ? size * 0.55 : size * 0.15), rot, i }))
    .filter((s) => !lit || Math.abs(s.x) > top.w * 0.22)
    .sort((a, b) => a.y - b.y);
  for (const s of spots) cube(g, s.x, s.y, size * (1 - 0.06 * (s.i % 2)), s.rot, tint, empty ? null : top.y + (s.y - top.y) + size * 0.1, cup.seed + 500 + s.i * 13);
}
function cube(g, x, y, c, rot, tint, waterline, seed) {
  const T = [0, 1, 2, 3].map((j) => [x + c * 0.72 * Math.cos(rot + (j * PI) / 2), y + c * 0.72 * Math.sin(rot + (j * PI) / 2) * 0.5]);
  const h = c * 0.62, faces = [];
  for (let j = 0; j < 4; j++) {
    const a = T[j], b = T[(j + 1) % 4];
    if ((a[1] + b[1]) / 2 > y) faces.push([a, b, [b[0], b[1] + h], [a[0], a[1] + h]]);
  }
  const hull = [...faces.flat(), ...T];
  for (const [k, f] of faces.entries()) {
    g.fillStyle = k % 2 ? 'rgba(170,200,205,0.34)' : 'rgba(225,240,240,0.30)';
    trace(g, f, true);
    g.fill();
  }
  if (tint && waterline != null) { // under the drink
    g.save();
    g.beginPath();
    g.rect(x - c * 2, waterline, c * 4, c * 3);
    g.clip();
    g.fillStyle = tint;
    g.globalAlpha = 0.45 * layerAlpha(tint);
    for (const f of faces) { trace(g, f, true); g.fill(); }
    g.restore();
  }
  g.fillStyle = 'rgba(236,248,246,0.55)';
  trace(g, T, true);
  g.fill();
  for (const f of faces) ink(g, f, seed + 1, 1.1, INK, true, 0.25);
  ink(g, T, seed + 2, 1.1, INK, true, 0.25);
  ink(g, [[T[2][0] * 0.7 + T[3][0] * 0.3, T[2][1] * 0.7 + T[3][1] * 0.3 + 1], [T[3][0] * 0.6 + T[0][0] * 0.4, T[3][1] * 0.6 + T[0][1] * 0.4 + 1]], seed + 3, 1.2, 'rgba(255,255,255,0.85)', false, 0.15);
}
// Infernus' flambe on the drink, cut like his Afterburn icon: three uneven tongues (two in a narrow glass), the tallest
// with the icon's notch at its root, a burnt-orange base, a yellow lick inside, an ember flying off the top, a halftone
// warmth over the rim and a thin wisp of smoke. `flicker` (a frame number) moves the tongues a little.
function flame(g, top, seed, color, flicker = 0) {
  const H = clamp(top.w * 0.8, 20, 34), rnd = seeded(seed + flicker * 101), spread = Math.min(top.w, 46);
  // [across, height, lean]: the tallest last, so it sits in front
  const tongues = spread > 30 ? [[-0.38, 0.62, -6], [0.42, 0.45, 7], [0.06, 1, 2]] : [[0.4, 0.55, 6], [-0.08, 1, -2]];
  const y = top.y + top.w * E * 0.2;
  // the warmth it throws on the rim: dots, no blur
  halftone(g, -spread * 1.2, y - H * 1.3, spread * 2.4, H * 1.6, 4, (u, v) => clamp(1 - Math.hypot((u - 0.5) * 2, (v - 0.8) * 1.5)) * 0.7, 'rgba(240,130,50,0.35)');
  const parts = tongues.map(([u, k, lean0], i) => ({ tall: i === tongues.length - 1, x: u * spread * 0.5, h: H * k * (0.92 + rnd() * 0.16), w: H * 0.36 * (0.7 + 0.3 * k), lean: lean0 + (rnd() * 2 - 1) * 3 }));
  const tall = parts.at(-1), tipX = tall.x + tall.lean, tipY = y - tall.h;
  // a thin wisp of smoke off the tallest tip, paler dots where it spreads (holliday.js' fuse smoke)
  const wisp = (t) => [tipX - 3 + Math.sin(t * 4.2 + flicker * 0.7) * 3.5 * t - t * 6, tipY - 6 - t * 34];
  const sm = g.createLinearGradient(0, tipY - 6, 0, tipY - 42);
  sm.addColorStop(0, 'rgba(111,142,136,0.55)');
  sm.addColorStop(1, 'rgba(111,142,136,0)');
  g.save();
  g.beginPath();
  for (let i = 0; i <= 18; i++) { const t = i / 18, [px, py] = wisp(t), r = 1.4 + 4.6 * t ** 1.4; g.moveTo(px + r, py); g.arc(px, py, r, 0, 2 * PI); }
  g.fillStyle = sm;
  g.fill();
  g.clip();
  halftone(g, tipX - 20, tipY - 44, 34, 40, 3.2, (u, v) => 0.55 * clamp(1 - Math.abs(v - 0.35) * 3), 'rgba(165,187,181,0.55)');
  g.restore();
  for (const p of parts) {
    const { x, h, w, lean } = p, shape = tongueShape(x, y, w, h, lean);
    trace(g, shape, true);
    g.fillStyle = '#e4672a';
    g.fill();
    g.save();
    trace(g, shape, true);
    g.clip();
    g.fillStyle = '#b83f1c'; // the burnt base and the shadow side, a hard edge
    trace(g, tongueShape(x + w * 0.34, y + 2, w * 0.62, h * 0.82, lean * 1.1), true);
    g.fill();
    g.fillRect(x - w, y - h * 0.14, w * 2, h * 0.3);
    g.fillStyle = '#f6b43e'; // the yellow lick inside
    trace(g, tongueShape(x - w * 0.12 + lean * 0.15, y - h * 0.08, w * 0.5, h * 0.66, lean * 0.6), true);
    g.fill();
    if (p.tall) {
      g.fillStyle = '#fbe3a0'; // one pale core lick
      trace(g, tongueShape(x - w * 0.16 + lean * 0.1, y - h * 0.2, w * 0.24, h * 0.36, lean * 0.3), true);
      g.fill();
    }
    g.restore();
    if (p.tall) { // the Afterburn notch: a tongue of the drink cut up into the flame's root
      const notch = tongueShape(x + w * 0.06 + lean * 0.1, y + 1.5, w * 0.36, h * 0.35, lean * 0.15);
      trace(g, notch, true);
      g.fillStyle = color ? lighter(color, 0.22) : '#2b2420';
      g.fill();
      ink(g, notch.slice(8, 26), seed + 9, 1.1, INK, false, 0.2);
    }
    ink(g, shape, seed + 7 + Math.round(x * 10), 1.4, INK, true, 0.3);
  }
  // an ember flying off the tallest tip: a little teardrop
  const ex = tipX + 4 + (flicker % 3), ey = tipY - 7 - (flicker % 4) * 1.5;
  const drop = [[ex, ey - 4.2], [ex + 2.2, ey], [ex, ey + 2.2], [ex - 2.2, ey]];
  trace(g, dense(drop, 1.5, true), true);
  g.fillStyle = '#f6b43e';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.stroke();
}
function tongueShape(x, y, w, h, lean) {
  const pts = [];
  const q = (p0, p1, p2, n = 8) => { for (let i = 1; i <= n; i++) { const t = i / n, s = 1 - t; pts.push([s * s * p0[0] + 2 * s * t * p1[0] + t * t * p2[0], s * s * p0[1] + 2 * s * t * p1[1] + t * t * p2[1]]); } };
  const A = [x - w / 2, y], tip = [x + lean, y - h], B = [x + w / 2, y];
  pts.push(A);
  // the left edge, a kink where the tongue narrows
  q(A, [x - w * 0.62, y - h * 0.42], [x - w * 0.12 + lean * 0.4, y - h * 0.62]);
  q(pts.at(-1), [x - w * 0.05 + lean * 0.5, y - h * 0.8], tip);
  q(tip, [x + w * 0.24 + lean * 0.3, y - h * 0.55], [x + w * 0.3, y - h * 0.34]);
  q(pts.at(-1), [x + w * 0.62, y - h * 0.12], B);
  q(B, [x, y + w * 0.28], A);
  return pts;
}

module.exports = {
  INK, E, PI, GLASS_TINT, GLASS_EDGE, SHADOW, clamp, darker, lighter, hwAt, arc, front, outline, dense,
  wobble, trace, ink, aboveArc, shadowSide, shadowDots, CUPS, levels, glassLiquid, surface, restingOn,
  iceCubes, flame, tongueShape,
};
