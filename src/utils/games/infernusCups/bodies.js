// How a cup's body is drawn: see-through glass and opaque bodies.
const {
  E, GLASS_EDGE, GLASS_TINT, INK, PI, SHADOW, aboveArc, arc, dense, flame, front, glassLiquid, hwAt, iceCubes,
  ink, levels, outline, restingOn, shadowDots, shadowSide, surface, trace, wobble,
} = require('./shapes');

// ---- see-through glass -----------------------------------------------------------------------------------------

function drawGlass(g, cup, c) {
  const S = cup.seed;
  const sil = wobble(dense(outline(cup.outer), 3, true), S, 0.55, true);
  const lv = levels(cup, c), top = lv.at(-1), empty = !(c.fill > 0) || !c.layers.length;
  const rim = cup.rim, iw = cup.inner.at(-1)[1];
  cup.under?.(g, cup);
  // back: the glass tint, its shadow side, the decoration seen through the back wall
  g.save();
  trace(g, sil, true);
  g.clip();
  g.fillStyle = GLASS_TINT;
  g.fill();
  g.fillStyle = SHADOW;
  shadowSide(g, cup.outer, 0.4, S + 11);
  g.fill();
  shadowDots(g, cup.outer, 0.4, 4.6, 0.6, 'rgba(26,21,18,0.30)');
  cup.back?.(g, cup);
  g.restore();
  // the inside: liquid, ice and the flame
  const inside = wobble(dense([...cup.inner.map(([y, w]) => [-w, y]), ...arc(0, rim.y, iw, iw * E, PI, 2 * PI).slice(1, -1),
    ...cup.inner.slice().reverse().map(([y, w]) => [w, y]), ...arc(0, cup.inner[0][0], cup.inner[0][1], cup.inner[0][1] * E, 0, PI).slice(1, -1)], 3, true), S + 21, 0.3, true);
  g.save();
  trace(g, inside, true);
  g.clip();
  glassLiquid(g, cup, c, lv);
  iceCubes(g, cup, c, empty ? restingOn(cup) : top, empty);
  g.restore();
  if (c.lit && !empty) flame(g, top, S + 600, c.layers.at(-1), c.flicker);
  // front: the inner walls and floor, the decoration, the rim, the ink, the highlight
  g.save();
  trace(g, sil, true);
  g.clip();
  for (const side of [-1, 1]) ink(g, cup.inner.map(([y, w]) => [side * w, y]), S + 31 + side, 1.1, GLASS_EDGE, false, 0.3);
  const f = cup.inner[0];
  if (f[1] > 1) {
    ink(g, front(f[0], f[1]), S + 33, 1.1, GLASS_EDGE, false, 0.3);
    ink(g, front(f[0] + 1.5, f[1] - 1), S + 34, 0.9, 'rgba(26,21,18,0.5)', false, 0.3);
  }
  // a refraction line just inside the shaded edge
  ink(g, cup.outer.slice().reverse().map(([y, w]) => [w - 3.2, y]).filter((p) => p[0] > 2), S + 35, 1, 'rgba(214,236,228,0.28)', false, 0.4);
  cup.front?.(g, cup, c);
  g.restore();
  // the rim: a thick lip, its near side catching the light
  ink(g, arc(0, rim.y, rim.w, rim.w * E, 0, 2 * PI, 48), S + 41, 1.4, 'rgba(224,240,234,0.5)', true, 0.35);
  ink(g, arc(0, rim.y, iw, iw * E, 0, 2 * PI, 48), S + 42, 1.3, INK, true, 0.35);
  ink(g, arc(0, rim.y + 1.3, (rim.w + iw) / 2, ((rim.w + iw) / 2) * E, PI * 0.1, PI * 0.9, 24), S + 43, 1.2, 'rgba(240,250,246,0.6)', false, 0.25);
  // the ink: a heavier line on the shadow side, the way a brush leans
  trace(g, sil, true);
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.stroke();
  g.save();
  g.beginPath();
  g.rect(rim.w * 0.15, -400, 400, 800);
  g.clip();
  trace(g, sil, true);
  g.lineWidth = 3.8;
  g.stroke();
  g.restore();
  cup.after?.(g, cup);
  highlight(g, cup.shine, S + 51);
}
// The one crisp highlight stroke on glass, and a short tick beside it.
function highlight(g, [a, b, cpt, tick], seed) {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(255,253,246,0.92)';
  g.lineWidth = 2.6;
  const pts = Array.from({ length: 13 }, (_, i) => { const t = i / 12, s = 1 - t; return [s * s * a[0] + 2 * s * t * cpt[0] + t * t * b[0], s * s * a[1] + 2 * s * t * cpt[1] + t * t * b[1]]; });
  trace(g, wobble(pts, seed, 0.25));
  g.stroke();
  if (tick) {
    g.lineWidth = 2;
    trace(g, tick);
    g.stroke();
  }
  g.restore();
}
// ---- opaque bodies ---------------------------------------------------------------------------------------------

// A turned opaque body: flat colour per section (sections: [{ y: where it ends going up, color }], bottom
// first), the lit
// band, the hard shadow side with halftone, ink rings where the sections meet, the outline.
function solidBody(g, prof, sections, seed, { lit = [-0.74, -0.5], litAlpha = 0.2, k = 0.3, details } = {}) {
  const sil = wobble(dense(outline(prof), 3, true), seed, 0.55, true);
  g.save();
  trace(g, sil, true);
  g.clip();
  let below = null;
  for (const sec of sections) {
    g.save();
    if (below != null) { aboveArc(g, below, hwAt(prof, below)); g.clip(); }
    g.fillStyle = sec.color;
    g.fillRect(-300, -400, 600, 800);
    g.restore();
    below = sec.y;
  }
  details?.before?.(g);
  g.fillStyle = `rgba(255,240,212,${litAlpha})`; // the lit band
  g.beginPath();
  const yt = prof.at(-1)[0] - 30, yb = prof[0][0] + 20;
  const band = [];
  for (let y = yb; y >= yt; y -= 2) band.push([hwAt(prof, y) * lit[0], y]);
  for (let y = yt; y <= yb; y += 2) band.push([hwAt(prof, y) * lit[1], y]);
  trace(g, wobble(band, seed + 3, 0.6, true), true);
  g.fill();
  g.fillStyle = 'rgba(8,10,12,0.42)';
  shadowSide(g, prof, k, seed + 5);
  g.fill();
  shadowDots(g, prof, k, 4.4, 0.75);
  details?.after?.(g);
  // where the sections meet: an ink ring, a catch-light under it
  for (const sec of sections.slice(0, -1)) {
    const w = hwAt(prof, sec.y);
    ink(g, front(sec.y + 1.4, w), seed + 40 + sec.y, 1, 'rgba(255,236,200,0.35)', false, 0.3);
    ink(g, front(sec.y, w), seed + 41 + sec.y, 1.4, INK, false, 0.35);
  }
  g.restore();
  trace(g, sil, true);
  g.strokeStyle = INK;
  g.lineWidth = 2.6;
  g.stroke();
  g.save();
  g.beginPath();
  g.rect(Math.max(...prof.map((p) => p[1])) * 0.1, -400, 400, 800);
  g.clip();
  trace(g, sil, true);
  g.lineWidth = 3.8;
  g.stroke();
  g.restore();
  return sil;
}
// The open top of an opaque cup: the lip, the dark inside, the drink's surface and the ice inside the
// opening, the flame.
function opening(g, cup, c, lipColor) {
  const S = cup.seed, { y, w } = cup.rim, r = w - cup.lip;
  const outer = wobble(dense(arc(0, y, w, w * E, 0, 2 * PI, 48), 3, true), S + 61, 0.4, true);
  const hole = wobble(dense(arc(0, y, r, r * E, 0, 2 * PI, 48), 3, true), S + 62, 0.35, true);
  trace(g, outer, true);
  g.fillStyle = lipColor;
  g.fill();
  g.save();
  trace(g, outer, true);
  g.clip();
  g.fillStyle = 'rgba(8,10,12,0.4)';
  g.fillRect(w * 0.3, y - 30, 100, 60);
  g.restore();
  g.save();
  trace(g, hole, true);
  g.clip();
  g.fillStyle = cup.inside;
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.35)'; // the near wall's shadow falls on the back wall
  g.beginPath();
  g.ellipse(-r * 0.15, y + r * E * 0.55, r * 1.1, r * E * 0.95, 0, 0, 2 * PI);
  g.fill();
  const [top] = levels(cup, c), empty = !(c.fill > 0) || !c.layers.length;
  if (!empty) surface(g, cup, top, c.layers.at(-1));
  iceCubes(g, cup, c, empty ? { y: y + r * E * 1.6, w: r * 0.8 } : top, empty);
  g.restore();
  ink(g, arc(0, y, r, r * E, 0, 2 * PI, 48), S + 63, 1.6, INK, true, 0.35);
  ink(g, arc(0, y + 1.2, (w + r) / 2, ((w + r) / 2) * E, PI * 0.15, PI * 0.75, 20), S + 64, 1.3, 'rgba(255,244,222,0.5)', false, 0.25);
  ink(g, arc(0, y, w, w * E, 0, PI, 30), S + 65, 2.2, INK, false, 0.35);
  if (c.lit && !empty) {
    // the flame rises out of the opening: its base hidden by the near lip
    g.save();
    g.beginPath();
    g.ellipse(0, y, r, r * E, 0, 0, 2 * PI);
    g.rect(-200, y - 200, 400, 200);
    g.clip();
    flame(g, top, S + 600, c.layers.at(-1), c.flicker);
    g.restore();
  }
}

module.exports = { drawGlass, highlight, solidBody, opening };
