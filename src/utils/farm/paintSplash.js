// The paint over an Item Violet painted in Descend (her replica; heroCard.js itemTile, only her copies:
// `replicas` on the run).
// Nov 7: "much more effort", then his second reference picture (a flat vector spatter frame; round 1's "a
// line with a dot" was rejected).
// Built by a design panel (4 designers, 3 judges, a refine and an art director's pass), . About 3 ms a 100 px tile.
// Violet's replica: a flat paint-spatter frame over an item tile, after separate ragged splats hugging the
// edges and corners (each its own blot, with white between them), arms and fingers radiating out of them,
// small paler specks inside,
// white knocked through their inner side where they break up, and a long cloud of small flecks (teardrops,
// slivers, shards, mostly
// tiny) flying in toward a clean middle. Drawn with paths only, seeded only by the item name.
const TAU = Math.PI * 2;
const COLORS = {
  magenta: '#e5127f', purple: '#5b4ea3', lilac: '#9f6db0', mauve: '#c77fae', orange: '#f28e23', redorange: '#e9482a',
  yellow: '#f6b41a', peach: '#f9c66c', ygreen: '#c9d834', cyan: '#2fb2e6', lightblue: '#a2d3f1', teal: '#35b07e',
  coral: '#f47b58', cream: '#fbe7a4', paleyellow: '#f7dd78', palepink: '#f3bedb', lavender: '#c8b6e6',
};
// The reference's composition, clockwise from the top-left corner: [x, y] (fractions of the tile), size
// (fraction of the short side),
// colour, the paler specks inside it, how much it sprays.
const TEMPLATE = [
  [0.00, 0.03, 0.140, 'magenta', ['palepink', 'lilac'], 0.5],
  [0.07, 0.10, 0.231, 'purple', ['lightblue', 'lilac'], 1.5],
  [0.25, 0.00, 0.119, 'orange', ['peach', 'cream'], 1.0],
  [0.42, 0.00, 0.085, 'peach', ['orange', 'cream'], 0.8],
  [0.60, 0.00, 0.105, 'cyan', ['lightblue', 'ygreen'], 0.9],
  [0.75, 0.05, 0.091, 'ygreen', ['paleyellow', 'cream'], 2.0],
  [0.96, 0.00, 0.126, 'orange', ['peach', 'lightblue'], 0.8],
  [1.00, 0.16, 0.119, 'lilac', ['lightblue', 'lavender'], 1.0],
  [1.00, 0.38, 0.126, 'magenta', ['mauve', 'peach'], 1.2],
  [1.00, 0.52, 0.070, 'orange', ['teal', 'paleyellow'], 0.6],
  [1.00, 0.64, 0.091, 'paleyellow', ['cream', 'ygreen'], 0.9],
  [1.00, 0.77, 0.091, 'lightblue', ['cream', 'teal'], 0.9],
  [0.93, 0.97, 0.231, 'redorange', ['lightblue', 'cream', 'lightblue', 'peach'], 1.5],
  [0.66, 1.00, 0.085, 'orange', ['paleyellow', 'cream'], 0.8],
  [0.44, 1.00, 0.105, 'cyan', ['lightblue', 'redorange'], 1.2],
  [0.24, 1.00, 0.111, 'orange', ['yellow', 'cream'], 1.0],
  [0.03, 0.99, 0.126, 'redorange', ['peach', 'magenta'], 0.8],
  [0.00, 0.81, 0.099, 'mauve', ['magenta', 'lavender'], 1.1],
  [0.00, 0.63, 0.119, 'magenta', ['palepink', 'mauve'], 1.2],
  [0.00, 0.45, 0.091, 'coral', ['peach', 'redorange'], 1.5],
  [0.00, 0.28, 0.099, 'lilac', ['lightblue', 'palepink'], 0.9],
];
// which zones a smaller tile keeps (fewer, bigger blots read better at 100 px)
const SMALL = [1, 4, 6, 8, 12, 14, 16, 18];
const MEDIUM = [0, 1, 2, 4, 5, 6, 8, 10, 12, 14, 15, 16, 18, 19];
const CORNERS = [1, 12];
const STRONG = new Set(['purple', 'magenta', 'redorange', 'orange', 'cyan']);
// a small tile swaps a pale colour for its strong cousin (pale paint vanishes into the cream shop art there)
const BOLD = {
  peach: 'orange',
  paleyellow: 'yellow',
  lightblue: 'cyan',
  lavender: 'lilac',
  mauve: 'magenta',
  coral: 'redorange',
  ygreen: 'ygreen',
};
// the paler, slightly muted spray a splat throws further out (the reference's mauve flecks out of magenta)
const PALER = {
  magenta: 'mauve',
  purple: 'lilac',
  lilac: 'lavender',
  orange: 'peach',
  redorange: 'coral',
  yellow: 'paleyellow',
  cyan: 'lightblue',
  mauve: 'palepink',
  ygreen: 'paleyellow',
  coral: 'peach',
  peach: 'cream',
  paleyellow: 'cream',
  lightblue: 'lavender',
};

function paintOverlay(context, x, y, width, height, name) {
  let st = 2166136261;
  for (const character of String(name)) st = Math.imul(st ^ character.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => {
    st = (st + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(st ^ (st >>> 15), 1 | st);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const between = (low, high) => low + rnd() * (high - low);
  const shortSide = Math.min(width, height);
  const small = shortSide < 150, medium = !small && shortSide < 300;
  const MIN = small ? 0.75 : 0.55; // smallest fleck radius in real pixels
  // a small tile throws fewer specks: they would only read as grain
  const lod = Math.min(1, Math.sqrt(shortSide / 700));
  const k01 = Math.max(0, Math.min(1, (lod - 0.378) / 0.622)); // 0 at a 100 px tile, 1 at the 706 px frame
  // how far in the paint reaches (fraction of the short side)
  const capHard = 0.17 + 0.11 * k01, capSoft = capHard * 0.7;
  // a small tile throws fewer, bigger flecks: they read as paint, not grain
  const big2 = small ? 1.6 : medium ? 1.2 : 1;
  const mx = x + width / 2, my = y + height / 2;
  const edge = (px, py) => Math.min(px - x, x + width - px, py - y, y + height - py) / shortSide;

  // per item: one of four layouts that keep the heavy corners on the top-left / bottom-right diagonal (the
  // top-right stays light:
  // the Hero card's tier tab sits there), now and then the colours turned along the ring, every splat nudged
  // and weighted
  const variant = Math.floor(rnd() * 4);
  const templateLength = TEMPLATE.length;
  let shift = 0;
  if (rnd() > 0.35) {
    const shifts = [];
    for (let candidateShift = 1; candidateShift < templateLength; candidateShift++) if (CORNERS.every((index) => STRONG.has(TEMPLATE[(index + candidateShift)
      % templateLength][3]))) shifts.push(candidateShift);
    shift = shifts[Math.floor(rnd() * shifts.length)];
  }
  const heavy = rnd() < 0.5 ? 1 : 12; // the one corner that gets the most paint
  const keep = small ? SMALL : medium ? MEDIUM : null;
  const grow = small ? 1.3 : medium ? 1.1 : 1;
  const zones = [];
  TEMPLATE.forEach((spec, index) => {
    const src = TEMPLATE[(index + shift) % templateLength];
    // drawn for every zone, so the seed stays in step
    const along = between(-0.025, 0.025), sz = between(0.7, 1.05), quiet = rnd();
    if (keep && !keep.includes(index)) return;
    const corner = CORNERS.includes(index);
    if (!corner && quiet < (keep ? 0.12 : 0.08)) return; // a quiet stretch of edge now and then
    let zx = spec[0], zy = spec[1];
    if (variant === 1) { zx = 1 - zx; zy = 1 - zy; } else if (variant === 2) {
      [zx, zy] = [zy, zx];
    } else if (variant === 3) { [zx, zy] = [1 - zy, 1 - zx]; }
    if (zx < 0.05 || zx > 0.95) zy += along; else zx += along;
    const cx = x + zx * width, cy = y + zy * height;
    // flying inward: away from the nearest edge, leaning toward the middle
    const nx = zx < 0.05 ? 1 : zx > 0.95 ? -1 : 0, ny = zy < 0.05 ? 1 : zy > 0.95 ? -1 : 0;
    const toMid = Math.atan2(my - cy, mx - cx);
    const inward = nx || ny ? Math.atan2(ny + Math.sin(toMid) * 0.8, nx + Math.cos(toMid) * 0.8) : toMid;
    const blobRadius = spec[2] * shortSide * sz * (corner ? 1 : grow) * (index === heavy ? 1.12 : corner ? 0.92 : 1);
    let col = src[3];
    if (small && BOLD[col]) col = BOLD[col];
    zones.push({
      cx,
      cy,
      R: blobRadius,
      col,
      tints: src[4],
      spray: spec[5] * between(0.75, 1.25) * (index === heavy ? 1.2 : 1),
      inward,
      corner,
    });
  });

  // shapes, batched by layer and colour: each entry is [kind, points]; layer 0 = bodies (holes knocked
  // through), 1 = tints, 2 = spray
  const layers = [new Map(), new Map(), new Map()];
  const holes = [];
  const put = (layer, col, shape) => {
    const colorMap = layers[layer];
    let shapesInColor = colorMap.get(col);
    if (!shapesInColor) colorMap.set(col, (shapesInColor = []));
    shapesInColor.push(shape);
  };
  // a ragged blob: a wobbly outline with many lobes, notches and nicks, as a closed curve through points
  const blob = (cx, cy, blobRadius, rag) => {
    const pointCount = Math.max(7, Math.min(64, Math.round(blobRadius * 1.3)));
    const p0 = rnd() * TAU, p1 = rnd() * TAU, p2 = rnd() * TAU, p3 = rnd() * TAU;
    const a0 = 0.1 * rag * between(0.4, 1.4), a1 = 0.08 * rag * between(0.4, 1.4), a2 = 0.05
      * rag
      * between(0.4, 1.4), a3 = 0.04 * rag;
    const pts = new Array(pointCount * 2);
    for (let index = 0; index < pointCount; index++) {
      const angle = (index / pointCount) * TAU;
      let radius = blobRadius
        * (1
          + a0 * Math.sin(2 * angle + p0)
          + a1 * Math.sin(3 * angle + p1)
          + a2 * Math.sin(5 * angle + p2)
          + a3 * Math.sin(13 * angle + p3)
          + (rnd() - 0.5) * 0.18 * rag);
      const roll = rnd();
      if (roll < 0.1 * rag) radius *= between(0.72, 0.86); else if (roll < 0.17 * rag) radius *= between(1.1, 1.28);
      pts[index * 2] = cx + Math.cos(angle) * radius; pts[index * 2 + 1] = cy + Math.sin(angle) * radius;
    }
    return [1, pts];
  };
  // an arm: a finger of paint jutting out of a splat, a little bulge then a long taper to a point, slightly bent
  const arm = (cx, cy, ang, len, wid) => {
    const ca = Math.cos(ang), sa = Math.sin(ang), bend = between(-0.3, 0.3) * wid;
    const pts = [];
    const at = (along, across) => pts.push(cx + along * ca - across * sa, cy + along * sa + across * ca);
    at(-wid * 1.2, 0);
    at(0, -wid);
    at(len * 0.3, -wid * between(0.7, 0.95) + bend * 0.3);
    at(len * 0.65, -wid * 0.42 + bend);
    at(len, bend * 1.6);
    at(len * 0.65, wid * 0.42 + bend);
    at(len * 0.3, wid * between(0.7, 0.95) + bend * 0.3);
    at(0, wid);
    return [1, pts];
  };
  // a fleck flying at angle ang, radius r: a teardrop, a sliver, an almond or a shard, stretched along its flight
  const fleck = (cx, cy, radius, ang, stretch, mix) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const pts = [];
    const at = (along, across) => pts.push(cx + along * ca - across * sa, cy + along * sa + across * ca);
    if (radius < 1.1) { // too small for its shape to show: a little irregular sliver-ish pentagon, along its flight
      const length = radius * between(1.1, 1.4 + stretch * 0.7), thickness = radius * between(0.6, 0.9);
      at(length, 0);
      at(length * 0.15, thickness);
      at(-length * 0.8, thickness * 0.5);
      at(-length * 0.9, -thickness * 0.4);
      at(length * 0.2, -thickness);
      return [0, pts];
    }
    const kind = rnd() * (mix || 1);
    if (kind < 0.2) { // teardrop: a rounded head flying ahead, a short pointed tail back toward where it came from
      const tail = radius * between(1.25, 1.7 + stretch * 0.5);
      for (let index = 0; index < 6; index++) {
        const angle = -Math.PI / 2 + (index / 5) * Math.PI;
        at(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.9);
      }
      at(-tail * 0.45, radius * 0.5); at(-tail, (rnd() - 0.5) * radius * 0.4); at(-tail * 0.45, -radius * 0.5);
      return [1, pts];
    }
    if (kind < 0.3) { // a sliver, pointed at both ends (at most about 3:1, never a stick)
      const length = radius * between(1.5, 2 + stretch * 0.4), thickness = radius * between(0.5, 0.7);
      at(length, 0);
      at(length * 0.15, thickness);
      at(-length, (rnd() - 0.5) * thickness * 0.4);
      at(-length * 0.1, -thickness);
      return [0, pts];
    }
    // an irregular piece: a lumpy, notched outline with a point or two, stretched a little along its flight
    const spikeCount = 5 + Math.floor(rnd() * 3), asp = 1 + stretch * between(0, 0.6), off = rnd()
      * TAU, sharp = kind < 0.6;
    for (let index = 0; index < spikeCount; index++) {
      const angle = off + (index / spikeCount) * TAU + (rnd() - 0.5) * (TAU / spikeCount) * 0.7, rr = radius
        * (rnd() < 0.2 ? between(1.2, 1.55) : between(0.5, 1.05));
      at(Math.cos(angle) * rr * asp, (Math.sin(angle) * rr) / Math.sqrt(asp));
    }
    return [sharp ? 0 : 1, pts];
  };
  // too small to show: keep some at the smallest size, so the same paint lands on average (fewer on a small tile)
  const size = (radius) => (radius >= MIN ? radius : rnd() < (radius / MIN) ** 2 * (small ? 0.5 : 1) ? MIN : 0);
  const reach = (px, py, radius) => {
    const edgeDistance = edge(px, py);
    return !(edgeDistance > capHard || (edgeDistance > capSoft && rnd() < 0.7) || edgeDistance < -radius);
  };

  for (const spec of zones) {
    const { cx, cy, R: blobRadius, inward } = spec;
    const Rn = blobRadius / (0.1 * shortSide);
    const dirs = (spread) => inward + (rnd() - 0.5) * spread;
    const paler = PALER[spec.col] || spec.col;
    // the body: a core plus a few overlapping drops, mostly along the edge, so the outline is many-lobed
    put(
      0,
      spec.col,
      blob(cx - Math.cos(inward) * blobRadius * 0.08, cy - Math.sin(inward) * blobRadius * 0.08, blobRadius * 0.5, 1.3),
    );
    for (const side of [-1, 1]) { // wider along the edge than it reaches in
      const angle = inward + side * Math.PI / 2;
      put(
        0,
        spec.col,
        blob(
          cx + Math.cos(angle) * blobRadius * between(0.3, 0.45) - Math.cos(inward) * blobRadius * 0.12,
          cy + Math.sin(angle) * blobRadius * between(0.3, 0.45) - Math.sin(inward) * blobRadius * 0.12,
          blobRadius * between(0.36, 0.46),
          1.4,
        ),
      );
    }
    const drops = 6 + Math.floor(rnd() * 5);
    for (let index = 0; index < drops; index++) {
      const angle = dirs(3.8), distance = blobRadius * between(0.25, 0.65);
      put(
        0,
        spec.col,
        blob(
          cx + Math.cos(angle) * distance,
          cy + Math.sin(angle) * distance,
          blobRadius * between(0.1, 0.27) * (1 - distance / blobRadius / 2),
          1.7,
        ),
      );
    }
    for (const side of [-1, 1]) { // along the edge a little way, tapering off: the blot stays its own
      for (const [d0, d1, r0, r1] of [[0.55, 0.85, 0.392, 0.4], [1.0, 1.35, 0.16, 0.26]]) {
        const angle = inward + side * Math.PI / 2 + (rnd() - 0.5) * 0.5, distance = blobRadius * between(d0, d1);
        put(
          0,
          spec.col,
          blob(
            cx + Math.cos(angle) * distance - Math.cos(inward) * blobRadius * 0.25,
            cy + Math.sin(angle) * distance - Math.sin(inward) * blobRadius * 0.25,
            blobRadius * between(r0, r1),
            1.6,
          ),
        );
      }
    }
    // arms and fingers radiating out of it, long and short, some with a fleck flying on past the tip
    const arms = Math.round((small ? 3 : 5) + rnd() * (small ? 3 : 6) * Math.min(1.5, Rn));
    for (let index = 0; index < arms; index++) {
      const angle = dirs(3.3), distance = blobRadius * between(0.3, 0.5), len = blobRadius
        * between(0.25, 0.7)
        * (rnd() < 0.25 ? 1.15 : 1);
      const wid = Math.max(small ? 1.4 : 1, blobRadius * between(0.06, 0.11));
      const bx = cx + Math.cos(angle) * distance, by = cy + Math.sin(angle) * distance, aa = angle
        + (rnd() - 0.5) * 0.25;
      put(0, spec.col, arm(bx, by, aa, len, wid));
      if (rnd() < 0.5) { // a piece that broke off the tip, smaller than the arm is wide, flying on
        const edgeDistance = distance + len + blobRadius * between(0.06, 0.2), radius = size(wid * between(0.4, 0.8));
        if (radius) put(
          2,
          spec.col,
          fleck(cx + Math.cos(aa) * edgeDistance, cy + Math.sin(aa) * edgeDistance, radius, aa, 1.2, 0.6),
        );
      }
    }
    // where the splat breaks up: ragged chunks of every size from its edge a little way out, lined up along
    // the ways they flew
    const nc = Math.round(70 * spec.spray * Math.min(2.5, Rn) * lod / big2);
    const bands = [];
    for (let index = 0; index < 7; index++) bands.push(dirs(3.3));
    for (let index = 0; index < nc; index++) {
      const angle = rnd() < 0.6
        ? bands[index % 7] + (rnd() - 0.5) * 0.35
        : dirs(3.4), weight = rnd() ** 1.3, distance = blobRadius * (0.55 + 0.8 * weight);
      const px = cx + Math.cos(angle) * distance, py = cy + Math.sin(angle) * distance;
      const r0 = blobRadius * (0.015 + 0.075 * rnd() ** 2.2) * (1.15 - weight * 0.6) * big2;
      if (!reach(px, py, r0)) continue;
      const radius = size(r0);
      if (!radius) continue;
      put(
        0,
        spec.col,
        radius > blobRadius * 0.045
          ? blob(px, py, radius, 1.9)
          : fleck(px, py, radius, angle + (rnd() - 0.5) * 0.6, 0.6),
      );
    }
    // white knocked through the body where it breaks up (more toward its inner side; the outermost strip stays solid)
    const nhole = Math.round(between(26, 38) * Math.min(3, Rn) * Math.sqrt(lod) * (small ? 0.3 : medium ? 0.9 : 1.6));
    for (let index = 0; index < nhole; index++) {
      const angle = dirs(3.6), distance = blobRadius * (0.2 + 0.85 * rnd() ** 0.55);
      const px = cx + Math.cos(angle) * distance, py = cy + Math.sin(angle) * distance;
      if (edge(px, py) < 0.035) continue;
      const radius = Math.max(small ? 1.3 : 0.8, blobRadius * between(0.012, 0.05) * (0.5 + distance / blobRadius));
      holes.push(rnd() < 0.6 ? blob(px, py, radius, 1.6) : fleck(px, py, radius, angle + (rnd() - 0.5) * 0.8, 0.5));
    }
    // paler specks inside it: small, on a dominant body colour (a corner splat now and then gets one bigger drop)
    // the reference's big cream drops sit in its red corner
    let rounds = spec.corner && !small && spec.tints.includes('cream') && rnd() < 0.7 ? 1 : 0;
    const nt = Math.round(between(26, 40) * Math.min(3, Rn) * lod * (small ? 0.5 : 1));
    for (let index = 0; index < nt; index++) {
      const angle = rnd() * TAU, distance = blobRadius * Math.sqrt(rnd()) * 0.8;
      const px = cx + Math.cos(angle) * distance, py = cy + Math.sin(angle) * distance;
      const radius = size(blobRadius * (0.01 + 0.03 * rnd() ** 3));
      if (!radius || edge(px, py) < -radius) continue;
      const col = spec.tints[Math.floor(rnd() * spec.tints.length)];
      if (rounds > 0 && distance < blobRadius * 0.5) {
        rounds--;
        put(1, col, blob(px, py, blobRadius * between(0.08, 0.11), 0.6));
        continue;
      }
      put(1, col, radius < 1.4 ? fleck(px, py, radius, rnd() * TAU, 0.3) : blob(px, py, radius, 1.3));
    }
    // the spray: jets, clusters and a loose fan, plus some flying sideways into the neighbours' paint; a few
    // chunky pieces right at
    // the splat, then mostly small and tiny flecks, thinning out on a long tail toward the middle, the far
    // ones often paler
    const jets = [];
    for (let index = 0; index < 6; index++) jets.push(dirs(2.6));
    const clusters = [];
    for (let index = 0; index < 7; index++) {
      const angle = dirs(3.0), distance = blobRadius * (0.9 + -Math.log(1 - rnd() * 0.95) * 0.7);
      clusters.push([cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance, angle]);
    }
    const nf = Math.round(1500 * spec.spray * Math.min(2.2, Rn) * lod ** 1.6 / big2 ** 1.3);
    const paleShare = small ? 0.06 : 0.25;
    for (let index = 0; index < nf; index++) {
      const mode = rnd();
      let px, py, angle, spread;
      if (mode < 0.22) { // a cluster: a tight clump
        const cluster = clusters[index % 7], sd = blobRadius * 0.18, along = Math.sqrt(-2
          * Math.log(1 - rnd() * 0.999)), across = rnd() * TAU;
        px = cluster[0] + Math.cos(across) * along * sd;
        py = cluster[1] + Math.sin(across) * along * sd;
        angle = cluster[2];
        spread = Math.hypot(px - cx, py - cy) / blobRadius - 0.6;
      } else {
        if (mode < 0.76) angle = jets[index % 6] + (rnd() - 0.5) * 0.55;
        // sideways, into the neighbours
        else if (mode < 0.82) angle = inward + (rnd() < 0.5 ? -1 : 1) * between(1.1, 1.55);
        else angle = dirs(2.6);
        spread = -Math.log(1 - rnd() * 0.99) * (mode < 0.7 ? 0.8 : 0.5);
        const distance = blobRadius * (0.5 + spread);
        px = cx + Math.cos(angle) * distance; py = cy + Math.sin(angle) * distance;
      }
      spread = Math.max(0, spread);
      const near = Math.max(0, 1 - spread * 1.4); // right at the splat: bigger pieces
      const r0 = shortSide
        * (0.0014 + 0.0055 * rnd() ** 3 + 0.008 * near * rnd() ** 2)
        * Math.max(0.4, 1 - spread * 0.3)
        * big2;
      if (!reach(px, py, r0)) continue;
      const radius = size(r0);
      if (!radius) continue;
      const roll = rnd();
      const col = roll < 0.05
        ? spec.tints[Math.floor(rnd() * spec.tints.length)]
        : roll < 0.05 + paleShare * Math.min(1, spread * 0.8) ? paler : spec.col;
      put(2, col, fleck(px, py, radius, angle + (rnd() - 0.5) * 0.9, radius < 2.2 ? 0.25 : 0.7));
    }
  }

  const trace = (sh) => {
    const pts = sh[1], pointCount = pts.length / 2;
    if (sh[0] === 0) { // straight-sided
      context.moveTo(pts[0], pts[1]);
      for (let index = 1; index < pointCount; index++) context.lineTo(pts[index * 2], pts[index * 2 + 1]);
    } else { // curved through the midpoints
      context.moveTo((pts[0] + pts[2]) / 2, (pts[1] + pts[3]) / 2);
      for (let index = 1; index <= pointCount; index++) {
        const innerIndex = (index % pointCount) * 2, nextOffset = ((index + 1) % pointCount) * 2;
        context.quadraticCurveTo(
          pts[innerIndex],
          pts[innerIndex + 1],
          (pts[innerIndex] + pts[nextOffset]) / 2,
          (pts[innerIndex + 1] + pts[nextOffset + 1]) / 2,
        );
      }
    }
    context.closePath();
  };
  context.save();
  context.beginPath(); context.rect(x, y, width, height); context.clip();
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.filter = 'none';
  // the bodies, through a clip with the holes cut out of it (even-odd: the tile's rectangle minus every hole)
  context.save();
  context.beginPath(); context.rect(x, y, width, height);
  for (const sh of holes) trace(sh);
  context.clip('evenodd');
  for (const [col, shapes] of layers[0]) {
    context.beginPath();
    for (const sh of shapes) trace(sh);
    context.fillStyle = COLORS[col];
    context.fill('nonzero');
  }
  context.restore();
  // then the tints and the spray, one path per colour and layer, filled once
  for (const layer of [layers[1], layers[2]]) {
    for (const [col, shapes] of layer) {
      context.beginPath();
      for (const sh of shapes) trace(sh);
      context.fillStyle = COLORS[col];
      context.fill('nonzero');
    }
  }
  context.restore();
  context.beginPath(); // leave no path of ours behind
}

module.exports = { paintOverlay };
