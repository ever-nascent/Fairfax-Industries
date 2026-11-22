// Each cup's own decoration.
const { halftone, seeded } = require('../../art');
const {
  CUPS, E, GLASS_EDGE, INK, PI, aboveArc, arc, clamp, darker, dense, front, hwAt, ink, lighter, tongueShape,
  trace, wobble,
} = require('./shapes');
const { highlight, opening, solidBody } = require('./bodies');

// ---- per-cup decoration ----------------------------------------------------------------------------------------

// A point on a turned surface: angle phi round from the front (-PI/2 left edge .. PI/2 right edge) at ring height y.
const onRing = (prof, y, phi) => { const w = hwAt(prof, y); return [w * Math.sin(phi), y + w * E * Math.cos(phi)]; };
// Rocks Glass: a diamond-cut base and Infernus' flame etched in frost on the front.
CUPS.rocks.front = (g, cup) => {
  const S = cup.seed, yTop = cup.inner[0][0] + 1, yBot = cup.outer[0][0], d = 0.36;
  const at = (phi, v) => onRing(cup.outer, yTop + (yBot - yTop) * v, phi);
  for (let k = -5; k <= 5; k++) {
    const p = k * d;
    if (Math.abs(p) > 1.5) continue;
    const dia = [at(p, 0), at(p + d / 2, 0.5), at(p, 1), at(p - d / 2, 0.5)];
    const s = Math.sin(p);
    g.fillStyle = s > 0.25 ? (k % 2 ? 'rgba(6,12,14,0.42)' : 'rgba(6,12,14,0.26)') : k % 2 ? 'rgba(220,240,234,0.26)' : 'rgba(220,240,234,0.12)';
    trace(g, dia, true);
    g.fill();
    ink(g, [dia[0], dia[1], dia[2]], S + 80 + k, 0.9, 'rgba(26,21,18,0.7)', false, 0.2);
    ink(g, [dia[3], [dia[0][0] - 0.8, dia[0][1] + 0.8]], S + 90 + k, 0.9, 'rgba(226,242,236,0.6)', false, 0.15);
  }
  ink(g, front(yTop - 1, hwAt(cup.outer, yTop)), S + 99, 1.2, INK, false, 0.3);
  // the etched flame: frosted, outlined in pale lines, with two inner licks and a pair of side tongues
  const cx = -3, base = -50, ETCH = 'rgba(236,244,238,0.72)';
  const shapes = [tongueShape(cx - 12, base, 12, 20, -5), tongueShape(cx + 12, base, 12, 22, 5), tongueShape(cx, base, 22, 40, 3)];
  for (const [i, sh] of shapes.entries()) {
    trace(g, sh, true);
    g.fillStyle = 'rgba(30,38,38,0.35)'; // knock out what is behind, so the frost reads over a dark drink
    g.fill();
    g.fillStyle = 'rgba(226,236,230,0.26)';
    g.fill();
    ink(g, sh, S + 101 + i, 1.2, ETCH, true, 0.3);
  }
  ink(g, tongueShape(cx + 1, base - 3, 9, 22, 2).slice(0, 26), S + 105, 1, ETCH, false, 0.2);
  // a deco double line under it, following the glass round
  for (const dy of [5, 8.5]) ink(g, Array.from({ length: 13 }, (_, i) => onRing(cup.outer, base + dy - 13, -0.42 + (0.84 * i) / 12)), S + 104 + dy, 1, 'rgba(236,244,238,0.6)', false, 0.2);
};
CUPS.rocks.shine = [[-46, -98], [-44, -50], [-49, -76], [[-42, -42], [-41.5, -37]]];
// Deco Coupe: an art-deco fan etched on the bowl, a brass foot.
CUPS.coupe.under = (g, cup) => {
  const BRASS = '#b8914a';
  solidBody(g, cup.foot, [{ y: -14.5, color: darker(BRASS, 0.15) }, { y: -26.5, color: BRASS }, { y: -99, color: lighter(BRASS, 0.08) }], cup.seed + 900,
    { lit: [-0.7, -0.42], litAlpha: 0.32, k: 0.28 });
  // a turned groove
  ink(g, front(-19, hwAt(cup.foot, -19)).slice(4, -4), cup.seed + 901, 1, 'rgba(60,40,16,0.8)', false, 0.3);
};
CUPS.coupe.front = (g, cup) => {
  const S = cup.seed, O = [0, -95], ETCH = 'rgba(238,230,206,0.66)', rays = 7, span = 2.2, RX = 50, RY = 25;
  const ray = (i) => -PI / 2 - span / 2 + (span * i) / rays;
  const at = (a, r) => [O[0] + Math.cos(a) * RX * r, O[1] + Math.sin(a) * RY * r];
  const steps = (i) => { const a0 = ray(i), a1 = ray(i + 1); return [a0 + (a1 - a0) * 0.25, a1 - (a1 - a0) * 0.25]; };
  for (let i = 0; i < rays; i += 2) { // frosted panels, every other one, stepped at the edge like a deco fan
    const [b0, b1] = steps(i);
    trace(g, [O, at(ray(i), 0.9), at(b0, 0.9), at(b0, 1), ...arc(O[0], O[1], RX, RY, b0, b1, 6), at(b1, 0.9), at(ray(i + 1), 0.9)], true);
    g.fillStyle = 'rgba(232,234,222,0.26)';
    g.fill();
  }
  for (let i = 0; i <= rays; i++) ink(g, [at(ray(i), 0.06), at(ray(i), 0.9)], S + 120 + i, 1, ETCH, false, 0.25);
  ink(g, arc(O[0], O[1], RX * 0.9, RY * 0.9, ray(0), ray(rays), 24), S + 140, 1.2, ETCH, false, 0.25);
  ink(g, arc(O[0], O[1], RX * 0.48, RY * 0.48, ray(0), ray(rays), 16), S + 141, 1, ETCH, false, 0.25);
  for (let i = 0; i < rays; i += 2) { // the steps on the frosted panels' edge
    const [b0, b1] = steps(i);
    ink(g, [at(b0, 0.9), at(b0, 1), ...arc(O[0], O[1], RX, RY, b0, b1, 6), at(b1, 0.9)], S + 150 + i, 1, ETCH, false, 0.2);
  }
  // the glass stem: a pale core line
  ink(g, [[-1.2, -37], [-1, -86]], S + 160, 1.1, GLASS_EDGE, false, 0.3);
};
CUPS.coupe.after = (g, cup) => { // the brass collar sits over the stem's foot
  const BRASS = '#b8914a', prof = [[-27, 10], [-28, 11.5], [-32.5, 11.5], [-35, 7]];
  solidBody(g, prof, [{ y: -99, color: BRASS }], cup.seed + 950, { lit: [-0.7, -0.4], litAlpha: 0.35, k: 0.25 });
};
CUPS.coupe.shine = [[-70, -133], [-34, -103], [-62, -110], [[-26, -99], [-22, -97.5]]];
// Highball: two thin gold deco bands near the top, seen again faintly through the back wall.
const BANDS = [-160, -168];
const GOLD = '#c9a24e';
CUPS.highball.back = (g, cup) => {
  for (const y of BANDS) ink(g, arc(0, y, hwAt(cup.outer, y), hwAt(cup.outer, y) * E, PI, 2 * PI, 28), cup.seed + 160 + y, 2, 'rgba(201,162,78,0.45)', false, 0.3);
};
CUPS.highball.front = (g, cup) => {
  const S = cup.seed;
  for (const y of BANDS) {
    const w = hwAt(cup.outer, y);
    ink(g, front(y, w), S + 170 + y, 3.2, GOLD, false, 0.3);
    ink(g, front(y + 1.9, w), S + 171 + y, 0.9, 'rgba(26,21,18,0.85)', false, 0.3);
    ink(g, front(y - 1.2, w * 0.98).slice(2, 16), S + 172 + y, 0.9, '#f2dc9a', false, 0.2);
  }
  // little deco diamonds between the bands
  for (const phi of [-1.15, -0.58, 0, 0.58, 1.15]) {
    const [px, py] = onRing(cup.outer, (BANDS[0] + BANDS[1]) / 2, phi), sx = Math.cos(phi) * 2.6;
    const dia = [[px, py - 2.6], [px + sx, py], [px, py + 2.6], [px - sx, py]];
    trace(g, dia, true);
    g.fillStyle = phi > 0.3 ? darker(GOLD, 0.3) : GOLD;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.7;
    g.stroke();
  }
  // the thick floor: a couple of refraction ticks
  for (const x of [-22, -8, 14]) ink(g, [[x, -16], [x + 1, -23]], S + 180 + x, 0.9, 'rgba(214,236,228,0.4)', false, 0.2);
};
CUPS.highball.shine = [[-32, -184], [-31, -112], [-33.5, -150], [[-31, -104], [-31, -99]]];
// Cultist Chalice: pewter with brass fittings, an engraved ring of sigils with oxblood gems, gems on the knop.
const PEWTER = '#5f6564', BRASS = '#b8914a';
CUPS.chalice.inside = '#24292a';
const SIGILS = [
  // eye in a ring
  (g) => { g.beginPath(); g.arc(0, 0, 3.6, 0, 2 * PI); g.moveTo(-3.2, -1.6); g.lineTo(3.2, -1.6); g.lineTo(0, 3.4); g.closePath(); },
  // crescent and cross
  (g) => { g.beginPath(); g.arc(0.8, -0.4, 3.4, PI * 0.55, PI * 1.6); g.moveTo(0, -4.5); g.lineTo(0, 4.5); g.moveTo(-2.4, 2); g.lineTo(2.4, 2); },
  // the forked rune
  (g) => { g.beginPath(); g.moveTo(0, -4.4); g.lineTo(0, 4.4); g.moveTo(0, -1); g.lineTo(-3.2, -4); g.moveTo(0, -1); g.lineTo(3.2, -4); g.moveTo(-2.6, 3); g.lineTo(2.6, 3); },
  // the altar triangle
  (g) => { g.beginPath(); g.moveTo(-3.6, 3.2); g.lineTo(0, -3.8); g.lineTo(3.6, 3.2); g.closePath(); g.moveTo(-1.8, 0.4); g.lineTo(1.8, 0.4); g.moveTo(0, 3.2); g.lineTo(0, 5); },
];
function gem(g, x, y, rx, ry, seed, color = '#8e2a22') {
  g.fillStyle = darker(BRASS, 0.2); // the bezel
  g.beginPath();
  g.ellipse(x, y, rx + 1.6, ry + 1.6, 0, 0, 2 * PI);
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, 2 * PI);
  g.fill();
  g.fillStyle = darker(color, 0.45); // the cut's dark lower facet
  g.beginPath();
  g.moveTo(x - rx, y);
  g.lineTo(x + rx, y);
  g.ellipse(x, y, rx, ry, 0, 0, PI);
  g.fill();
  g.fillStyle = lighter(color, 0.3);
  g.beginPath();
  g.moveTo(x - rx * 0.55, y - ry * 0.2);
  g.lineTo(x, y - ry * 0.8);
  g.lineTo(x + rx * 0.3, y - ry * 0.2);
  g.closePath();
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, 2 * PI);
  g.stroke();
  g.fillStyle = '#fff7ea';
  g.fillRect(x - rx * 0.45, y - ry * 0.55, Math.max(1, rx * 0.35), 1.3);
}
CUPS.chalice.draw = (g, cup, c) => {
  const S = cup.seed, P = cup.outer;
  const RING = [-150, -130];
  solidBody(g, P, [
    { y: -15, color: darker(BRASS, 0.1) }, { y: -21, color: BRASS }, { y: -56, color: PEWTER }, { y: -80, color: BRASS },
    { y: -168, color: PEWTER }, { y: -999, color: BRASS },
  ], S, {
    k: 0.3,
    details: {
      after: (g) => {
        // the sigil ring: two engraved lines, sigils and gems round it
        for (const y of RING) {
          const w = hwAt(P, y);
          ink(g, front(y + 1.1, w), S + 200 + y, 1, 'rgba(200,206,200,0.45)', false, 0.3);
          ink(g, front(y, w), S + 201 + y, 1.2, INK, false, 0.3);
        }
        const yc = (RING[0] + RING[1]) / 2;
        [-1.25, -0.84, -0.42, 0, 0.42, 0.84, 1.25].forEach((phi, i) => {
          const [px, py] = onRing(P, yc, phi), sx = Math.cos(phi);
          if (i % 2) { gem(g, px, py, 3.6 * sx, 4, S + 210 + i); return; }
          g.save();
          g.translate(px, py);
          g.scale(sx * 1.25, 1.25);
          SIGILS[(i / 2) % SIGILS.length](g);
          g.restore();
          g.save(); // engraved: a dark cut with the light catching its lower edge
          g.translate(px + 0.6, py + 0.8);
          g.scale(sx * 1.25, 1.25);
          SIGILS[(i / 2) % SIGILS.length](g);
          g.restore();
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(214,220,212,0.4)';
          g.stroke();
          g.save();
          g.translate(px, py);
          g.scale(sx * 1.25, 1.25);
          SIGILS[(i / 2) % SIGILS.length](g);
          g.restore();
          g.lineWidth = 1.3;
          g.strokeStyle = INK;
          g.stroke();
        });
        // little dotted chain under the ring
        for (let phi = -1.35; phi <= 1.36; phi += 0.15) {
          const [px, py] = onRing(P, RING[1] + 6, phi);
          g.fillStyle = 'rgba(26,21,18,0.7)';
          g.fillRect(px - 0.6, py - 0.6, 1.3 * Math.cos(phi) + 0.3, 1.3);
        }
        // gems on the knop
        for (const phi of [-0.9, 0, 0.9]) { const [px, py] = onRing(P, -67.5, phi); gem(g, px, py, 2.8 * Math.cos(phi), 3, S + 230, phi ? '#8e2a22' : '#3aa592'); }
        // brass tracery on the bowl: drips of the rim band
        for (const phi of [-1.05, -0.35, 0.35, 1.05]) {
          const [px, py] = onRing(P, -168, phi), sx = Math.cos(phi);
          g.beginPath();
          g.moveTo(px - 3.5 * sx, py - 0.5);
          g.quadraticCurveTo(px - 1 * sx, py + 3, px, py + 7.5);
          g.quadraticCurveTo(px + 1 * sx, py + 3, px + 3.5 * sx, py - 0.5);
          g.closePath();
          g.fillStyle = phi > 0.5 ? darker(BRASS, 0.35) : BRASS;
          g.fill();
          g.strokeStyle = INK;
          g.lineWidth = 1;
          g.stroke();
        }
      },
    },
  });
  opening(g, cup, c, lighter(BRASS, 0.05));
  highlight(g, [[-48, -160], [-36, -104], [-47, -128], [[-11, -66], [-11, -62]]], S + 51);
};
// Krill Tiki Mug: Krill's round head in cream-white glaze, his tan tweed newsboy cap making the top band
// round the mouth
// of the mug with its short brim over his small grumpy eyes, his snout running down to its big pink tip, and his khaki
// armour plates banding the bottom.
const FUR = '#e2d8c2', CAP = '#a88f68', CAP_PANEL = '#977f5b', BRIM = '#6c573b', SNOUT = '#d9908a', PLATE = '#9b8a64';
CUPS.tiki.inside = '#2b2420';
CUPS.tiki.draw = (g, cup, c) => {
  const S = cup.seed, P = cup.outer, CAP_Y = -131;
  const BANDS = [-50, -35, -21]; // where each armour plate's top edge sits, top first
  // A plate's top edge round the front: it arches up 5 px at the centre (the ring droops less than the rim) and is cut
  // into seven scallops, the overlapping plates of an armadillo's shell.
  const plateEdge = (y, n = 56) => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, phi = -PI / 2 + PI * t, w = hwAt(P, y);
    return [w * Math.sin(phi), y + (w * E - 5) * Math.cos(phi) - 2.2 * Math.abs(Math.sin(7 * PI * t))];
  });
  const belowEdge = (pts) => { g.beginPath(); g.moveTo(-400, pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]); g.lineTo(400, pts.at(-1)[1]); g.lineTo(400, 600); g.lineTo(-400, 600); g.closePath(); };
  const blob = (x, y, rx, ry, seed, amp = 0.4) => wobble(dense(arc(x, y, rx, ry, 0, 2 * PI, 36), 2.5, true), seed, amp, true);
  solidBody(g, P, [{ y: CAP_Y, color: FUR }, { y: -999, color: CAP }], S, {
    lit: [-0.8, -0.58], litAlpha: 0.22, k: 0.46,
    details: {
      before: (g) => {
        // the cap: tweed panels running up to the rim, every other one a shade darker, a flecked weave over all of it
        const seams = [-1.3, -0.65, 0, 0.65, 1.3].map((phi) => [onRing(P, CAP_Y - 1, phi), onRing(P, -144, phi * 0.9), onRing(P, -158, phi * 0.72), onRing(P, -167, phi * 0.6)]);
        g.save();
        aboveArc(g, CAP_Y, hwAt(P, CAP_Y));
        g.clip();
        for (const i of [0, 2]) { trace(g, [...seams[i], ...seams[i + 1].slice().reverse()], true); g.fillStyle = CAP_PANEL; g.fill(); }
        const rnd = seeded(S + 290);
        for (let y = -172; y < CAP_Y + 8; y += 3.4) for (let x = -64; x < 64; x += 3.4) {
          const d = rnd();
          g.fillStyle = d < 0.45 ? 'rgba(60,44,28,0.32)' : d < 0.7 ? 'rgba(240,226,196,0.26)' : 'rgba(0,0,0,0)';
          g.fillRect(x + rnd() * 1.4, y + rnd() * 1.4, 1.6, 1.1);
        }
        g.restore();
        for (const [i, s] of seams.entries()) ink(g, s, S + 300 + i, 1.1, 'rgba(40,28,18,0.75)', false, 0.3);
        // the armour: khaki plates from the top one down, each a shade darker
        BANDS.forEach((y, i) => {
          const edge = plateEdge(y);
          g.save();
          belowEdge(edge);
          g.clip();
          g.fillStyle = darker(PLATE, i * 0.07);
          g.fillRect(-300, y - 30, 600, 200);
          g.fillStyle = 'rgba(10,8,6,0.4)'; // the shadow the plate above throws under its edge
          trace(g, [...edge, ...edge.slice().reverse().map(([x, py]) => [x, py + 4])], true);
          g.fill();
          g.restore();
        });
      },
      after: (g) => {
        // the plate edges: an ink line, the light catching the lip above it, a rivet on each plate
        BANDS.forEach((y, i) => {
          const edge = plateEdge(y);
          ink(g, edge.slice(4, 32).map(([x, py]) => [x, py - 1.3]), S + 330 + i, 1.2, 'rgba(244,232,204,0.55)', false, 0.3);
          ink(g, edge, S + 333 + i, 1.5, INK, false, 0.35);
          for (const phi of [-0.9, -0.3, 0.3, 0.9]) {
            const t = (phi + PI / 2) / PI, [px, py] = edge[Math.round(t * 56)];
            g.fillStyle = phi > 0.5 ? '#5e5238' : '#cdbb92';
            g.beginPath();
            g.arc(px, py + 7, 1.5, 0, 2 * PI);
            g.fill();
            g.strokeStyle = INK;
            g.lineWidth = 0.8;
            g.stroke();
          }
        });
        // small dark eyes, wide set under the brim, the lids drawn down at the inner corner: Krill always looks put out
        for (const side of [-1, 1]) {
          const ex = side * 20, ey = -92;
          g.fillStyle = 'rgba(90,72,52,0.35)';
          g.beginPath();
          g.ellipse(ex, ey + 0.5, 7, 5.2, 0, 0, 2 * PI);
          g.fill();
          g.save();
          g.beginPath(); // the lid: everything above a line sloping down to the snout is cut off
          g.moveTo(ex - 9, ey - 2.4 + side * 2.4);
          g.lineTo(ex + 9, ey - 2.4 - side * 2.4);
          g.lineTo(ex + 9, ey + 9);
          g.lineTo(ex - 9, ey + 9);
          g.closePath();
          g.clip();
          g.fillStyle = INK;
          g.beginPath();
          g.ellipse(ex, ey + 0.6, 4, 3.8, 0, 0, 2 * PI);
          g.fill();
          g.fillStyle = '#fff6e2';
          g.beginPath();
          g.arc(ex - 1.3, ey + 0.2, 0.9, 0, 2 * PI);
          g.fill();
          g.restore();
          const lid = (x) => [x, ey - 2.6 - (side * 2.4 * (x - ex)) / 9];
          ink(g, [lid(ex - 7), lid(ex + 7)], S + 352 + side, 1.8, INK, false, 0.2);
        }
        // the snout: a long bridge from between the eyes down to the tip, lit on the left, a hard shadow on the right
        const sy = -70; // the pink tip's centre
        const sideOf = (k) => [[k * 7.5, -101], [k * 8.5, -94], [k * 10.5, -84], [k * 12.5, sy - 4]];
        g.fillStyle = 'rgba(40,30,20,0.3)'; // the tip's shadow on the face
        g.beginPath();
        g.ellipse(5, sy + 9, 19, 7, 0, 0, 2 * PI);
        g.fill();
        const bridge = wobble(dense([...sideOf(-1), ...sideOf(1).reverse()], 2.5, true), S + 355, 0.4, true);
        trace(g, bridge, true);
        g.fillStyle = lighter(FUR, 0.1);
        g.fill();
        g.fillStyle = 'rgba(70,56,40,0.32)';
        trace(g, [[2.5, -101], ...sideOf(1), [4, sy - 4]], true);
        g.fill();
        ink(g, sideOf(-1).slice(1), S + 356, 1.4, INK, false, 0.3);
        ink(g, sideOf(1).slice(1), S + 357, 1.8, INK, false, 0.3);
        // creases
        for (const y of [-91, -85]) ink(g, [[-6, y], [0, y + 1.3], [4, y + 0.6]], S + 358 + y, 0.9, 'rgba(26,21,18,0.45)', false, 0.2);
        // the tip: a big pink pad, darker underneath, two dark nostrils, the glaze catching its top
        const nose = blob(0, sy, 16, 10.5, S + 360, 0.45);
        trace(g, nose, true);
        g.fillStyle = SNOUT;
        g.fill();
        g.save();
        trace(g, nose, true);
        g.clip();
        g.fillStyle = '#a95f5a';
        g.beginPath();
        g.ellipse(4, sy + 8, 18, 7, -0.15, 0, 2 * PI);
        g.fill();
        halftone(g, -16, sy - 11, 32, 22, 2.8, (u, v) => clamp((u - 0.5) * 1.4 + (v - 0.55)) * 0.6, 'rgba(90,40,36,0.55)');
        g.restore();
        ink(g, nose, S + 361, 2, INK, true, 0.35);
        for (const side of [-1, 1]) {
          g.fillStyle = '#3a1814';
          g.beginPath();
          g.ellipse(side * 5.6, sy + 1.8, 2.4, 3.4, side * 0.35, 0, 2 * PI);
          g.fill();
        }
        ink(g, [[-10, sy - 4.5], [-5, sy - 7.2]], S + 363, 1.7, '#fdeee6', false, 0.15);
        // the mouth under the tip: a short flat line with a grim dip at each end
        const my = sy + 18;
        ink(g, [[-11, my + 2], [-6, my], [0, my + 0.6], [6, my], [11, my + 2]], S + 372, 1.8, INK, false, 0.3);
        // the brim, short and pulled down over his brow, its shadow across his eyes
        // cocked a little to his right
        const A = -1.12, B = 0.82, drop = (phi) => 15 * Math.cos((phi + 0.15) * 1.25) ** 1.3;
        g.fillStyle = 'rgba(40,30,20,0.45)';
        g.beginPath();
        for (let i = 0; i <= 20; i++) { const phi = A + ((B - A) * i) / 20, [px, py] = onRing(P, CAP_Y, phi); g.lineTo(px * 1.04, py + drop(phi) + 6); }
        for (let i = 20; i >= 0; i--) { const [px, py] = onRing(P, CAP_Y, A + ((B - A) * i) / 20); g.lineTo(px, py); }
        g.fill();
        const brim = [];
        for (let i = 0; i <= 20; i++) brim.push(onRing(P, CAP_Y - 1, A + ((B - A) * i) / 20));
        for (let i = 20; i >= 0; i--) { const phi = A + ((B - A) * i) / 20, [px, py] = onRing(P, CAP_Y, phi); brim.push([px * 1.12, py + drop(phi)]); }
        const bp = wobble(dense(brim, 3, true), S + 340, 0.5, true);
        trace(g, bp, true);
        g.fillStyle = BRIM;
        g.fill();
        g.save();
        trace(g, bp, true);
        g.clip();
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(18, -160, 80, 50);
        g.restore();
        const lip = brim.slice(21).map(([x, y]) => [x, y + 2.6]);
        trace(g, [...brim.slice(21), ...lip.reverse()], true);
        g.fillStyle = darker(BRIM, 0.35);
        g.fill();
        ink(g, bp, S + 341, 2, INK, true, 0.4);
        ink(g, brim.slice(21).map(([x, y]) => [x, y + 2.6]), S + 342, 2, INK, false, 0.4);
        // its front edge catching the light
        ink(g, brim.slice(24, 38).map(([x, y]) => [x * 0.98, y - 1.3]), S + 343, 1.3, '#d2bd94', false, 0.3);
      },
    },
  });
  opening(g, cup, c, CAP);
  highlight(g, [[-55, -122], [-58, -88], [-60, -106], null], S + 51);
};

module.exports = {  };
