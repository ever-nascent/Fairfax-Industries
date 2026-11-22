// The broken glass over a Fragile Item's picture (Descend's Broker; after picture of a shattered pane).
// Drawn by code, never from a picture. A panel of three designers drew candidates from the reference, a judge
// picked the cleanest at the
// 100 px Hero card tile as the base, its hole and rim were improved, and he then picked the looks he likes by
// seeing them on four items
// ("I liked how all of these looked except for 2, just use those with no rotation changes").
// So there are exactly THREE looks, fixed: the glass this drawing makes for the seeds in LOOKS (Extra Health,
// Mystic Burst, Close Quarters),
// always at that orientation, never turned or re-rolled. An item gets one of the three by its name (FNV-1a),
// so different items still
// differ a little. What drawGlass makes: the item greyed a bit (a 45-degree gradient like the Enhanced one:
// colour drained, strongest
// bottom-left); hairline cracks as filled tapered ribbons (sharp kinks, Y forks, fading to hairlines) over a
// thin dark edge so they show on
// pale art; a few broken arcs; one or two pale shard wedges; then the hole: off-centre, lopsided, thin dark
// spikes, see-through on its lit
// side, a broken white rim with chipped bands and a few chips. Used by itemArt.js (crackOverlay,
// crackedPicture: the Hero card tile and the
// Broker's stall picture). About 1.3 ms a 192 px draw.
function drawGlass(context, x, y, width, height, seed) {
  // Seeded PRNG: FNV-1a hash of the seed -> mulberry32. Same name, same glass.
  let st = 2166136261;
  for (const character of String(seed)) st = Math.imul(st ^ character.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => {
    st = (st + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(st ^ (st >>> 15), 1 | st);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const between = (low, high) => low + rnd() * (high - low);
  const shortSide = Math.min(width, height);
  const px = shortSide / 100; // 1 at the 100 px tile
  const big = shortSide > 150; // the 192 px picture gets the finer details
  const TAU = Math.PI * 2;
  const wrap = (angle) => ((angle % TAU) + TAU) % TAU;
  const angGap = (firstAngle, secondAngle) => Math.abs(wrap(firstAngle - secondAngle + Math.PI) - Math.PI); // 0..PI

  context.save();
  context.beginPath();
  context.rect(x, y, width, height);
  context.clip();

  // Grey-out, strongest bottom-left, fading to the top-right (like the enhanced overlay): mostly a loss of colour,
  // with a light neutral wash on top, so dark art keeps its contrast.
  const half = (width + height) / 4;
  const greyOut = (op, a0, a1) => {
    const gr = context.createLinearGradient(
      x + width / 2 - half,
      y + height / 2 + half,
      x + width / 2 + half,
      y + height / 2 - half,
    );
    gr.addColorStop(0.2, `rgba(128,132,140,${a0})`);
    gr.addColorStop(0.8, `rgba(128,132,140,${a1})`);
    context.globalCompositeOperation = op;
    context.fillStyle = gr;
    context.fillRect(x, y, width, height);
  };
  greyOut('saturation', 0.6, 0.1);
  greyOut('source-over', 0.25, 0.04);
  context.globalCompositeOperation = 'source-over';

  // The hole: off-centre, a lopsided two-lobed blob with a few bites and 2-4 thin dark spikes.
  const oa = rnd() * TAU, od = shortSide * between(0.07, 0.13);
  const cx = x + width / 2 + Math.cos(oa) * od;
  const cy = y + height / 2 + Math.sin(oa) * od;
  const r0 = shortSide * between(0.092, 0.108);
  const p1 = rnd() * TAU, p2 = rnd() * TAU, p3 = rnd() * TAU;
  const e1 = between(0.2, 0.32), e2 = between(0.14, 0.24), e3 = between(0.05, 0.1);
  const blob = (angle) =>
    r0 * (1 + e1 * Math.sin(angle + p1) + e2 * Math.sin(2 * angle + p2) + e3 * Math.sin(3 * angle + p3));

  // Spikes: jittered so never evenly spread, never straight opposite, never overlapping (an overlapping one is
  // dropped, so a hole can end up with a single spike).
  const spikes = [];
  const nSpikes = 2 + Math.floor(rnd() * 3);
  const sp0 = rnd() * TAU;
  const [mLo, mHi, mLong] = big ? [2.2, 3.0, 3.4] : [2.0, 2.6, 3.0];
  let long = false; // at most one long spike
  for (let spikeIndex = 0; spikeIndex < nSpikes; spikeIndex++) {
    let angle = wrap(sp0 + (spikeIndex / nSpikes) * TAU + (rnd() - 0.5) * 1.2);
    const sh = between(0.09, 0.16);
    let margin = between(mLo, mHi);
    if (!long && rnd() < 0.35) { margin = between(mHi, mLong); long = true; }
    if (nSpikes === 2 && spikeIndex === 1 && angGap(angle, spikes[0].a) > Math.PI - 0.3) angle = wrap(angle
      + (rnd() < 0.5 ? -0.4 : 0.4));
    if (spikes.some((spike) => angGap(angle, spike.a) < spike.half + sh + 0.15)) continue;
    spikes.push({ a: angle, half: sh, len: blob(angle) * margin });
  }
  const SLIVER_COUNT = 16;
  const verts = [];
  let bite = 0; // a bite pulls two neighbouring vertices in together
  for (let index = 0; index < SLIVER_COUNT; index++) {
    const angle = wrap(((index + (rnd() - 0.5) * 0.9) / SLIVER_COUNT) * TAU);
    // the spike takes this stretch
    if (spikes.some((spike) => angGap(angle, spike.a) < spike.half + 0.06)) { bite = 0; continue; }
    if (!bite && rnd() < 0.15) bite = 2;
    const radius = blob(angle) * (bite ? between(0.6, 0.8) : between(0.95, 1.05));
    if (bite) bite--;
    verts.push({ a: angle, r: radius });
  }
  for (const spike of spikes) { // a thin sliver: a slight kink on each flank (opposite sides), a sharp tip
    const rim = blob(spike.a), side = rnd() < 0.5 ? 1 : -1;
    verts.push({ a: wrap(spike.a - spike.half), r: rim * 1.03, base: spike });
    verts.push({ a: wrap(spike.a - spike.half * 0.3 * side), r: rim + (spike.len - rim) * 0.45, spike: true });
    verts.push({ a: spike.a, r: spike.len, spike: true, tip: true });
    verts.push({
      a: wrap(spike.a + spike.half * 0.2 * side),
      r: rim + (spike.len - rim) * 0.6,
      spike: true,
      after: true,
    });
    verts.push({ a: wrap(spike.a + spike.half), r: rim * 1.03, base: spike });
  }
  verts.sort((left, right) => left.a - right.a);
  for (const vertex of verts) {
    vertex.x = cx + Math.cos(vertex.a) * vertex.r;
    vertex.y = cy + Math.sin(vertex.a) * vertex.r;
  }
  const NV = verts.length;
  const body = verts.filter((vertex) => !vertex.spike);
  const holeR = (angle) => { // the hole's radius towards angle a, ignoring the spikes (linear between vertices)
    angle = wrap(angle);
    for (let index = 0; index < body.length; index++) {
      const current = body[index], following = body[(index + 1) % body.length];
      const qa = index + 1 === body.length ? following.a + TAU : following.a;
      const aa = angle < current.a ? angle + TAU : angle;
      if (aa >= current.a && aa <= qa) return current.r
        + (following.r - current.r) * ((aa - current.a) / (qa - current.a || 1));
    }
    return r0;
  };
  const nearSpike = (angle, pad) => spikes.some((spike) => angGap(angle, spike.a) < spike.half + pad);
  const polygon = (pts) => {
    context.moveTo(pts[0].x, pts[0].y);
    for (let index = 1; index < pts.length; index++) context.lineTo(pts[index].x, pts[index].y);
    context.closePath();
  };

  // Distance from the centre to the square's edge along angle a.
  const toEdge = (angle) => {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const tx = dx > 0 ? (x + width - cx) / dx : dx < 0 ? (x - cx) / dx : Infinity;
    const ty = dy > 0 ? (y + height - cy) / dy : dy < 0 ? (y - cy) / dy : Infinity;
    return Math.min(tx, ty);
  };

  // A crack: a polyline of few, nearly straight segments with sharp kinks; an optional steady curl bends it. Its
  // heading never strays more than `clamp` from `dir`, so neighbouring cracks don't cross.
  const crack = (sx, sy, dir, len, segs, wobble, clamp = 0.4, curl = 0) => {
    const pts = [[sx, sy]];
    let off = 0;
    const parts = Array.from({ length: segs }, () => between(0.6, 1.4));
    const sum = parts.reduce((total, part) => total + part, 0);
    for (const part of parts) {
      off = Math.max(-clamp, Math.min(clamp, off + curl + (rnd() - 0.5) * wobble));
      const share = (part / sum) * len;
      const [lx, ly] = pts[pts.length - 1];
      pts.push([lx + Math.cos(dir + off) * share, ly + Math.sin(dir + off) * share]);
    }
    return pts;
  };

  // Tapered ribbon along a polyline: half-width hw0 at the start to hw1 at the end.
  const ribbon = (pts, hw0, hw1, extra = 0) => {
    const pointCount = pts.length;
    const lens = [0];
    for (let index = 1; index < pointCount; index++) lens.push(lens[index - 1]
      + Math.hypot(pts[index][0] - pts[index - 1][0], pts[index][1] - pts[index - 1][1]));
    const total = lens[pointCount - 1] || 1;
    const left = [], right = [];
    for (let index = 0; index < pointCount; index++) {
      const before = pts[Math.max(0, index - 1)], after = pts[Math.min(pointCount - 1, index + 1)];
      const point = pts[index];
      // miter normal: average of the neighbouring segment normals
      let nx = 0, ny = 0;
      if (index > 0) {
        const dx = point[0] - before[0], dy = point[1] - before[1], segmentLength = Math.hypot(dx, dy) || 1;
        nx += -dy / segmentLength;
        ny += dx / segmentLength;
      }
      if (index < pointCount - 1) {
        const dx = after[0] - point[0], dy = after[1] - point[1], segmentLength = Math.hypot(dx, dy) || 1;
        nx += -dy / segmentLength;
        ny += dx / segmentLength;
      }
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      const fraction = lens[index] / total;
      const hw = hw0 + (hw1 - hw0) * Math.pow(fraction, 0.7) + extra;
      left.push([point[0] + nx * hw, point[1] + ny * hw]);
      right.push([point[0] - nx * hw, point[1] - ny * hw]);
    }
    context.moveTo(left[0][0], left[0][1]);
    for (let index = 1; index < pointCount; index++) context.lineTo(left[index][0], left[index][1]);
    for (let index = pointCount - 1; index >= 0; index--) context.lineTo(right[index][0], right[index][1]);
    context.closePath();
  };

  // Radial cracks: unevenly spaced (clustered, with a minimum gap), from the rim and every spike tip.
  const nRad = Math.round(7 + shortSide / 24); // 11 at 100 px, 15 at 192
  const gaps = Array.from({ length: nRad }, () => 0.6 + Math.pow(rnd(), 2.2) * 2);
  const gsum = gaps.reduce((total, part) => total + part, 0);
  let angleSoFar = rnd() * TAU;
  const angles = gaps.map((gp) => wrap(angleSoFar += (gp / gsum) * TAU));
  const fromTip = new Map(); // angle index -> the spike whose tip it starts at
  for (const spike of spikes) {
    let best = -1;
    angles.forEach((angle, index) => {
      if (!fromTip.has(index) && (best < 0 || angGap(angle, spike.a) < angGap(angles[best], spike.a))) best = index;
    });
    angles[best] = spike.a;
    fromTip.set(best, spike);
  }
  // each radial's gap to its neighbours (after the tip angles moved): prev = clockwise, next = counter-clockwise
  const order = angles.map((angle, index) => index).sort((left, right) => angles[left] - angles[right]);
  const nb = new Map();
  order.forEach((ai, rank) => {
    const previous = angles[order[(rank - 1 + nRad) % nRad]], next = angles[order[(rank + 1) % nRad]];
    nb.set(ai, { prev: wrap(angles[ai] - previous), next: wrap(next - angles[ai]) });
  });
  const lines = []; // { pts, hw0, hw1, alpha }
  const radials = [];
  const base = 0.3 + 0.3 * px; // root half-width: 1.2 px wide at 100 px, 1.75 at 192
  const farHw = 0.45; // far ends: a 0.9 px hairline at either size
  angles.forEach((angle, ai) => {
    const tip = fromTip.get(ai);
    const { prev: previous, next } = nb.get(ai);
    const clamp = Math.min(0.4, 0.45 * Math.min(previous, next));
    // a few start just off the rim
    const radius = tip ? tip.len : holeR(angle) * (rnd() < 0.2 ? between(1.15, 1.5) : 1);
    const sx = cx + Math.cos(angle) * radius, sy = cy + Math.sin(angle) * radius;
    const room = Math.max(toEdge(angle) - radius, shortSide * 0.05);
    const reach = rnd() < 0.55;
    const len = reach ? room * 1.25 : room * between(0.35, 0.85);
    const segs = 2 + Math.floor(rnd() * 2) + (big ? 1 : 0) + (rnd() < 0.3 ? 1 : 0);
    const curl = rnd() < 0.4 ? between(-0.15, 0.15) : 0; // some bend steadily
    const pts = crack(sx, sy, angle, len, segs, 0.8, clamp, curl);
    const alpha = big ? between(0.62, 1) : between(0.75, 1);
    const hw0 = base * between(0.85, 1.25);
    lines.push({ pts, hw0, hw1: reach ? Math.max(farHw, hw0 * 0.2) : 0, alpha });
    radials.push({ a: angle, pts });
    const roomy = Math.max(previous, next);
    if (rnd() < 0.42 && pts.length > 2 && roomy > 0.5) { // a Y fork near the end, towards the roomier side
      const innerIndex = Math.max(1, pts.length - 2 - Math.floor(rnd() * 2));
      const [fx, fy] = pts[innerIndex];
      const fd = Math.atan2(pts[innerIndex + 1][1] - fy, pts[innerIndex + 1][0] - fx)
        + (next >= previous ? 1 : -1) * between(0.3, 0.6);
      lines.push({
        pts: crack(fx, fy, fd, len * between(0.18, 0.32), 2, 0.5),
        hw0: hw0 * 0.6,
        hw1: 0,
        alpha: alpha * 0.85,
      });
    }
  });
  // A tuft of short bright cracks fanning out of each spike tip.
  for (const spike of spikes) {
    const tx = cx + Math.cos(spike.a) * spike.len, ty = cy + Math.sin(spike.a) * spike.len;
    const branchCount = big ? 2 + Math.floor(rnd() * 2) : 2;
    for (let crackIndex = 0; crackIndex < branchCount; crackIndex++) {
      const bend = spike.a + (crackIndex % 2 ? 1 : -1) * between(0.15, 0.4);
      lines.push({
        pts: crack(tx, ty, bend, shortSide * between(0.05, 0.12), 2, 0.4),
        hw0: base * 0.8,
        hw1: 0,
        alpha: between(0.8, 1),
      });
    }
  }
  // Short cracks between the radials near the hole; their roots start inside the hole and are clipped away.
  const nShort = big ? Math.round(3 + shortSide / 40) : 2;
  for (let index = 0; index < nShort; index++) {
    const angle = rnd() * TAU;
    const radius = holeR(angle) * 0.97;
    lines.push({
      pts: crack(
        cx + Math.cos(angle) * radius,
        cy + Math.sin(angle) * radius,
        angle,
        shortSide * between(0.05, 0.13),
        2,
        0.6,
      ),
      hw0: base * 0.7,
      hw1: 0,
      alpha: between(0.55, 0.85),
    });
  }

  // Connecting arcs: short, angular (one kink), at uneven radii, densest near the hole where they cut small shards.
  const sorted = radials.slice().sort((left, right) => left.a - right.a);
  const atRadius = (pts, ringRadius) => { // where a crack crosses distance R from the centre
    for (let index = 1; index < pts.length; index++) {
      const d0 = Math.hypot(pts[index - 1][0] - cx, pts[index - 1][1] - cy), d1 = Math.hypot(
        pts[index][0] - cx,
        pts[index][1] - cy,
      );
      if (d0 <= ringRadius && d1 >= ringRadius) {
        const fraction = (ringRadius - d0) / (d1 - d0 || 1);
        return [
          pts[index - 1][0] + (pts[index][0] - pts[index - 1][0]) * fraction,
          pts[index - 1][1] + (pts[index][1] - pts[index - 1][1]) * fraction,
        ];
      }
    }
    return null;
  };
  const rings = big ? [between(1.4, 1.8), 2.4, 3.6, 5.4] : [between(1.4, 1.8), 2.6];
  rings.forEach((ringScale, ri) => {
    const ringRadius = r0 * ringScale * (ri ? between(0.8, 1.2) : 1);
    let previous = false;
    for (let index = 0; index < sorted.length; index++) {
      const skip = ri === 0 ? rnd() < (big ? 0.3 : 0.45) : rnd() > (previous ? 0.15 : 0.45);
      previous = false;
      if (skip) continue;
      const startPoint = sorted[index], endPoint = sorted[(index + 1) % sorted.length];
      const R2 = ringRadius * between(0.82, 1.18);
      let startCrossing = atRadius(startPoint.pts, ringRadius), endCrossing = atRadius(endPoint.pts, R2);
      if (!startCrossing || !endCrossing) continue;
      const a0 = Math.atan2(startCrossing[1] - cy, startCrossing[0] - cx);
      const span = wrap(Math.atan2(endCrossing[1] - cy, endCrossing[0] - cx) - a0);
      if (span > 1.1 || span < 0.08) continue;
      const am = a0 + span * between(0.35, 0.65);
      const Rm = ((ringRadius + R2) / 2) * between(0.95, 1.12);
      const middle = [cx + Math.cos(am) * Rm, cy + Math.sin(am) * Rm];
      // broken: an arc may stop short of either crack
      if (rnd() < 0.4) {
        const fraction = between(0.15, 0.5);
        startCrossing = [
          startCrossing[0] + (middle[0] - startCrossing[0]) * fraction,
          startCrossing[1] + (middle[1] - startCrossing[1]) * fraction,
        ];
      }
      else if (rnd() < 0.3) {
        const fraction = between(0.15, 0.5);
        endCrossing = [
          endCrossing[0] + (middle[0] - endCrossing[0]) * fraction,
          endCrossing[1] + (middle[1] - endCrossing[1]) * fraction,
        ];
      }
      const hw0 = base * 0.8;
      lines.push({ pts: [startCrossing, middle, endCrossing], hw0, hw1: hw0 * 0.75, alpha: between(0.75, 1) });
      previous = true;
    }
  });

  // Everything up to the hole is clipped to outside it, so no crack root or wedge shows through the see-through fill.
  context.save();
  context.beginPath();
  context.rect(x, y, width, height);
  polygon(verts);
  context.clip('evenodd');

  // 1) Dark edges under the cracks and arcs (crisp, not a shadow: same shape, slightly wider).
  context.fillStyle = 'rgba(12,14,20,0.2)';
  context.beginPath();
  for (const crackLine of lines) ribbon(crackLine.pts, crackLine.hw0, crackLine.hw1, 0.35);
  context.fill();

  // 2) Pale shard wedges between neighbouring crack starts: 1 (2 at 192), never side by side, never across a spike.
  const pt = (angle, radius) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  let nWedges = 0, lastWedge = -9;
  const off0 = Math.floor(rnd() * sorted.length);
  for (let sortedIndex = 0; sortedIndex < sorted.length && nWedges < (big ? 2 : 1); sortedIndex++) {
    const index = (off0 + sortedIndex) % sorted.length;
    if (sortedIndex - lastWedge < 2 || (lastWedge === 0 && sortedIndex === sorted.length - 1)) continue;
    const a1 = sorted[index].a;
    const da = wrap(sorted[(index + 1) % sorted.length].a - a1);
    if (da > 1.3 || da < 0.3) continue;
    if (spikes.some((spike) => wrap(spike.a - a1) < da + spike.half)) continue;
    lastWedge = sortedIndex;
    const r1 = holeR(a1), r2 = holeR(a1 + da);
    const e1p = pt(a1, r1 * 0.9), e2p = pt(a1 + da, r2 * 0.9);
    const am = a1 + da * between(0.3, 0.7);
    const outerPoint = pt(am, holeR(am) + r0 * between(0.5, 0.9));
    const shape = rnd() < 0.5
      ? [e1p, outerPoint, e2p]
      : [e1p, pt(a1 + da * 0.15, r1 + r0 * between(0.2, 0.4)), outerPoint, e2p];
    const al = between(0.38, 0.55);
    const lg = context.createLinearGradient(...pt(am, holeR(am)), ...outerPoint);
    lg.addColorStop(0, `rgba(240,246,255,${al.toFixed(2)})`);
    lg.addColorStop(1, `rgba(240,246,255,${(al * 0.45).toFixed(2)})`);
    context.fillStyle = lg;
    context.beginPath();
    shape.forEach(([shapeX, shapeY], innerIndex) => (innerIndex
      ? context.lineTo(shapeX, shapeY)
      : context.moveTo(shapeX, shapeY)));
    context.closePath();
    context.fill();
    // only the outer edges catch the light
    context.strokeStyle = `rgba(255,255,255,${Math.min(0.85, al + 0.3).toFixed(2)})`;
    context.lineWidth = Math.max(1, px * 0.6);
    context.lineJoin = 'miter';
    context.beginPath();
    shape.forEach(([shapeX, shapeY], innerIndex) => (innerIndex
      ? context.lineTo(shapeX, shapeY)
      : context.moveTo(shapeX, shapeY)));
    context.stroke();
    nWedges++;
  }

  // 3) White hairlines, brightest by the hole and fading towards the far ends (a faint glow at 192 only).
  const fade = context.createRadialGradient(cx, cy, r0, cx, cy, 0.75 * width);
  fade.addColorStop(0, 'rgba(250,252,255,1)');
  fade.addColorStop(1, 'rgba(250,252,255,0.75)');
  context.fillStyle = fade;
  // Batched into four brightness levels: one fill per level, not per crack; at 192 only the brightest gets the glow
  // (a blur pass per fill is the costliest thing here).
  const levels = new Map();
  for (const crackLine of lines) {
    const level = Math.round(Math.max(0, crackLine.alpha - 0.5) * 6) / 6 + 0.5;
    if (!levels.has(level)) levels.set(level, []);
    levels.get(level).push(crackLine);
  }
  for (const [level, ls] of levels) {
    const glow = big && level >= 1;
    context.shadowColor = glow ? 'rgba(220,235,255,0.25)' : 'transparent';
    context.shadowBlur = glow ? 0.7 * px : 0;
    context.globalAlpha = Math.min(1, level);
    context.beginPath();
    for (const crackLine of ls) ribbon(crackLine.pts, crackLine.hw0, crackLine.hw1);
    context.fill();
  }
  context.globalAlpha = 1;
  context.shadowBlur = 0;
  context.shadowColor = 'transparent';
  context.restore(); // back to the tile clip

  // 4) The hole: see-through blue-grey on the lit side, darkening across it; the spikes are dark slivers.
  const la = rnd() * TAU; // lit side angle; the gradient runs across the hole from its rim, symmetric on its centre
  const HR = holeR(la) * 0.95, HD = holeR(la + Math.PI);
  const ux = Math.cos(la), uy = Math.sin(la);
  const hg = context.createLinearGradient(cx + ux * HR, cy + uy * HR, cx - ux * HD, cy - uy * HD);
  hg.addColorStop(0, 'rgba(40,58,82,0.34)');
  hg.addColorStop(0.4, 'rgba(20,30,44,0.62)');
  hg.addColorStop(0.75, 'rgba(4,6,10,0.9)');
  hg.addColorStop(1, 'rgba(4,6,10,0.9)');
  context.fillStyle = hg;
  context.beginPath();
  polygon(body);
  context.fill();
  context.fillStyle = 'rgba(4,6,10,0.85)';
  context.beginPath();
  for (let index = 0; index < NV; index++) { // each spike, from its base pair, reaching a little into the hole
    if (!verts[index].base || !verts[(index + 1) % NV].spike) continue;
    const sp = verts[index].base, pts = [];
    for (let innerIndex = index; ; innerIndex = (innerIndex + 1) % NV) {
      pts.push(verts[innerIndex]);
      if (innerIndex !== index && verts[innerIndex].base) break;
    }
    const rim = blob(sp.a) * 0.8;
    pts.push({ x: cx + Math.cos(sp.a) * rim, y: cy + Math.sin(sp.a) * rim });
    polygon(pts);
  }
  context.fill();

  // 5) The rim: thin, bright, broken, each stretch its own brightness (a stretch is drawn as one polyline so its joins
  // stay crisp); the spikes stay dark slivers (lit on one flank only).
  const rimW = Math.max(0.9, 0.85 * px);
  context.lineJoin = 'miter';
  context.lineWidth = rimW;
  let run = null;
  const endRun = () => {
    if (run && run.length > 1) {
      context.strokeStyle = `rgba(255,255,255,${run.al.toFixed(2)})`;
      context.beginPath();
      run.forEach((vertex, position) => (position
        ? context.lineTo(vertex.x, vertex.y)
        : context.moveTo(vertex.x, vertex.y)));
      context.stroke();
    }
    run = null;
  };
  for (let index = 0; index < NV; index++) {
    const startPoint = verts[index], endPoint = verts[(index + 1) % NV];
    const onSpike = startPoint.spike || endPoint.spike;
    if ((onSpike && (startPoint.tip || startPoint.after || rnd() < 0.4)) || rnd() < 0.05) { endRun(); continue; }
    if (run && rnd() < 0.35) endRun(); // a new brightness
    if (!run) { run = [startPoint]; run.al = rnd() < 0.2 ? between(0.1, 0.3) : between(0.7, 1); }
    run.push(endPoint);
  }
  endRun();

  // 6) Chipped bands: 2-3 ragged white bands of broken edge just outside the rim, on the lit side and the bottom.
  const bands = [la + between(-0.5, 0.5), Math.PI / 2 + between(-0.5, 0.5)];
  if (rnd() < 0.5) bands.push(rnd() * TAU);
  const chipAt = [];
  for (const bc of bands) {
    const span = between(0.5, 1.0), stretch = between(1.12, 1.28);
    const al = between(0.55, 0.85);
    const steps = Math.max(4, Math.round(span / 0.11));
    let piece = [];
    const flush = () => {
      if (piece.length > 1) {
        const inner = piece.map((angle) => {
          const radius = holeR(angle) * 0.98;
          return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
        });
        const outer = piece.map((angle, innerIndex) => { // tapered at the ends, ragged in between
          const end = innerIndex === 0 || innerIndex === piece.length - 1;
          const hr = holeR(angle), radius = end
            ? hr * 1.01
            : hr + (hr * (stretch - 1) + 0.6 * px) * between(0.45, 1.25);
          return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
        });
        context.fillStyle = `rgba(255,255,255,${al.toFixed(2)})`;
        context.beginPath();
        polygon(inner.concat(outer.reverse()));
        context.fill();
        context.strokeStyle = 'rgba(255,255,255,0.9)';
        context.lineWidth = 1;
        context.beginPath();
        outer.forEach((vertex, innerIndex) => (innerIndex
          ? context.lineTo(vertex.x, vertex.y)
          : context.moveTo(vertex.x, vertex.y)));
        context.stroke();
        chipAt.push({ a: piece[Math.floor(piece.length / 2)], k: stretch });
      }
      piece = [];
    };
    for (let innerIndex = 0; innerIndex <= steps; innerIndex++) {
      const angle = wrap(bc - span / 2 + (span * innerIndex) / steps);
      if (nearSpike(angle, 0.08)) flush(); else piece.push(angle);
    }
    flush();
  }

  // 7) A few chips hugging the bands.
  context.fillStyle = 'rgba(255,255,255,0.9)';
  const nChips = 3 + Math.floor(rnd() * 2);
  for (let chipIndex = 0; chipIndex < nChips && chipAt.length; chipIndex++) {
    const chip = chipAt[chipIndex % chipAt.length];
    const angle = chip.a + between(-0.3, 0.3), radius = holeR(angle) * chip.k * between(1.08, 1.25), sz = between(
      1.1,
      1.6,
    ) * px;
    const qx = cx + Math.cos(angle) * radius, qy = cy + Math.sin(angle) * radius, rot = rnd() * TAU;
    context.beginPath();
    for (let ringIndex = 0; ringIndex < 3; ringIndex++) {
      const va = rot + (ringIndex / 3) * TAU + (rnd() - 0.5) * 0.8, vr = sz * between(0.6, 1.2);
      ringIndex
        ? context.lineTo(qx + Math.cos(va) * vr, qy + Math.sin(va) * vr)
        : context.moveTo(qx + Math.cos(va) * vr, qy + Math.sin(va) * vr);
    }
    context.closePath();
    context.fill();
  }
  context.restore();
}


// The three looks he picked: drawGlass's output for these seeds, which must never change (changing
// drawGlass's random draws changes them).
const LOOKS = ['Extra Health', 'Mystic Burst', 'Close Quarters'];

// FNV-1a of the item's name: which of the three looks it gets.
const lookOf = (name) => {
  let hash = 2166136261;
  for (const character of String(name)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return LOOKS[hash % LOOKS.length];
};

const crackOverlay = (context, x, y, width, height, name = '') => drawGlass(context, x, y, width, height, lookOf(name));

module.exports = { crackOverlay, lookOf, LOOKS };
