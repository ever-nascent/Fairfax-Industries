// Victor's Abomination (Descend; of a design panel's 4 templates, "D"): two Items sewn into one tile.
// One fixed template for every pair: a curved scar from the top edge to the bottom, Item A's picture on its
// left, Item B's on its right, each over its own kind's tile colours, then the scar drawn over the join:
// a dark groove with bruised edges and a faint electric green glow in it, dark surgical sutures across it
// with their needle holes, and two
// metal staples. The scar layer is drawn once per tile size and kept (the "template"); a tile is then two
// clipped pictures and one drawImage.
const { createCanvas } = require('@napi-rs/canvas');

// The seam, as fractions of the tile: two cubic curves, top edge to bottom edge (A is left of it, B right).
// It starts left of the tier tab.
const SEAM = {
  start: [0.6, -0.04],
  curves: [
    [[0.47, 0.16], [0.7, 0.34], [0.52, 0.5]],
    [[0.34, 0.66], [0.55, 0.86], [0.4, 1.04]],
  ],
  // where along the seam (0 = top, 1 = bottom) each crossing sits, and what it is
  marks: [
    [0.1, 'suture'], [0.23, 'suture'], [0.37, 'staple'], [0.51, 'suture'], [0.64, 'suture'], [0.78, 'staple'],
    [0.91, 'suture'],
  ],
};

// The seam as a polyline in tile pixels, with each point's distance along it.
function seamPoints(size, segmentCount = 80) {
  const pts = [];
  let [px, py] = SEAM.start;
  for (const [c1, c2, end] of SEAM.curves) {
    for (let index = pts.length ? 1 : 0; index <= segmentCount; index++) {
      const ratio = index / segmentCount, inverse = 1 - ratio;
      const bezier = (start, controlOne, controlTwo, finish) =>
        inverse * inverse * inverse * start
          + 3 * inverse * inverse * ratio * controlOne
          + 3 * inverse * ratio * ratio * controlTwo
          + ratio * ratio * ratio * finish;
      pts.push([bezier(px, c1[0], c2[0], end[0]) * size, bezier(py, c1[1], c2[1], end[1]) * size]);
    }
    [px, py] = end;
  }
  let len = 0;
  pts.forEach((end, index) => {
    if (index) len += Math.hypot(end[0] - pts[index - 1][0], end[1] - pts[index - 1][1]);
    end.push(len);
  });
  return { pts, len };
}
// The point at fraction f of the seam's length, with the unit normal pointing right (toward B).
function along({ pts, len }, fraction) {
  const distance = fraction * len;
  let index = 1;
  while (index < pts.length - 1 && pts[index][2] < distance) index++;
  const [ax, ay, ad] = pts[index - 1], [bx, by, bd] = pts[index];
  const ratio = (distance - ad) / (bd - ad || 1);
  const tx = bx - ax, ty = by - ay, tl = Math.hypot(tx, ty) || 1;
  return { x: ax + tx * ratio, y: ay + ty * ratio, nx: ty / tl, ny: -tx / tl };
}
const traceSeam = (context, x, y, size) => {
  const [sx, sy] = SEAM.start;
  context.lineTo(x + sx * size, y + sy * size);
  for (const [c1, c2, end] of SEAM.curves) context.bezierCurveTo(
    x + c1[0] * size,
    y + c1[1] * size,
    x + c2[0] * size,
    y + c2[1] * size,
    x + end[0] * size,
    y + end[1] * size,
  );
};
// One half of the tile as a path (side 'a' = left of the seam, 'b' = right), for clipping a picture or an
// overlay to it.
function halfPath(context, x, y, size, side) {
  const inset = size * 0.1, edgeX = side === 'a' ? x - inset : x + size + inset;
  context.beginPath();
  context.moveTo(edgeX, y - inset);
  traceSeam(context, x, y, size);
  context.lineTo(edgeX, y + size + inset);
  context.closePath();
}

const GLOW = 'rgba(132,255,96,';
// The scar layer for one tile size, transparent everywhere but the scar.
const layers = new Map();
function scarLayer(size) {
  if (layers.has(size)) return layers.get(size);
  const scale = size / 100;
  const canvas = createCanvas(size, size);
  const context = canvas.getContext('2d');
  context.beginPath(); context.roundRect(0, 0, size, size, 12 * scale); context.clip();
  const seam = () => {
    context.beginPath();
    context.moveTo(SEAM.start[0] * size, SEAM.start[1] * size);
    traceSeam(context, 0, 0, size);
  };
  context.lineCap = 'round'; context.lineJoin = 'round';
  // the skin pulled in along the cut: a soft dark shadow, then a bruised raw edge
  seam();
  context.strokeStyle = 'rgba(0,0,0,0.45)';
  context.lineWidth = 9 * scale;
  context.filter = `blur(${2.5 * scale}px)`;
  context.stroke();
  context.filter = 'none';
  seam(); context.strokeStyle = 'rgba(128,52,72,0.6)'; context.lineWidth = 5 * scale; context.stroke();
  // the groove, then the green spark in it
  seam(); context.strokeStyle = '#140e11'; context.lineWidth = 2.6 * scale; context.stroke();
  context.save();
  context.shadowColor = `${GLOW}0.9)`; context.shadowBlur = 5 * scale;
  seam(); context.strokeStyle = `${GLOW}0.55)`; context.lineWidth = 0.8 * scale; context.stroke();
  context.restore();

  const points = seamPoints(size);
  const hole = (hx, hy) => {
    context.beginPath();
    context.arc(hx, hy, 1.6 * scale, 0, Math.PI * 2);
    context.fillStyle = 'rgba(128,52,72,0.75)';
    context.fill();
    context.beginPath(); context.arc(hx, hy, 1 * scale, 0, Math.PI * 2); context.fillStyle = '#140e11'; context.fill();
  };
  for (const [fraction, kind] of SEAM.marks) {
    const point = along(points, fraction);
    const tx = -point.ny, ty = point.nx; // along the seam (downward)
    if (kind === 'suture') {
      // a thread pulled tight straight across the cut, a needle hole at each end, the skin pinched a little under it
      const radius = 6.5 * scale;
      const ax = point.x - point.nx * radius, ay = point.y - point.ny * radius, bx = point.x
        + point.nx * radius, by = point.y + point.ny * radius;
      context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by);
      context.strokeStyle = 'rgba(0,0,0,0.35)'; context.lineWidth = 4.4 * scale; context.stroke(); // the pinch
      const thread = (width, col) => {
        context.beginPath(); context.moveTo(ax, ay);
        context.quadraticCurveTo(point.x + tx * 0.9 * scale, point.y + ty * 0.9 * scale, bx, by);
        context.strokeStyle = col; context.lineWidth = width; context.stroke();
      };
      thread(3.2 * scale, 'rgba(238,230,208,0.85)'); // a pale edge so it reads on dark art
      thread(1.8 * scale, '#1a1311');
      hole(ax, ay); hole(bx, by);
    } else {
      // a skin staple: a flat steel crown straight across the cut, its legs bent down into the skin
      const radius = 7 * scale;
      const ax = point.x - point.nx * radius, ay = point.y - point.ny * radius, bx = point.x
        + point.nx * radius, by = point.y + point.ny * radius;
      hole(ax + tx * 0.6 * scale, ay + ty * 0.6 * scale); hole(bx + tx * 0.6 * scale, by + ty * 0.6 * scale);
      context.save();
      context.shadowColor = 'rgba(0,0,0,0.65)'; context.shadowBlur = 2.5 * scale; context.shadowOffsetY = 1.2 * scale;
      context.beginPath();
      context.moveTo(ax + tx * 1.6 * scale, ay + ty * 1.6 * scale);
      context.lineTo(ax, ay);
      context.lineTo(bx, by);
      context.lineTo(bx + tx * 1.6 * scale, by + ty * 1.6 * scale);
      context.strokeStyle = '#2a2e33'; context.lineWidth = 4.2 * scale; context.lineJoin = 'miter'; context.stroke();
      context.restore();
      const steel = context.createLinearGradient(ax, ay, bx, by);
      steel.addColorStop(0, '#9aa3ab');
      steel.addColorStop(0.45, '#f4f8fb');
      steel.addColorStop(0.6, '#c5ccd3');
      steel.addColorStop(1, '#7d868f');
      context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by);
      context.strokeStyle = steel;
      context.lineWidth = 2.3 * scale;
      context.lineCap = 'butt';
      context.stroke();
      context.lineCap = 'round';
      // a little spark where the steel crosses the live scar
      context.save();
      context.shadowColor = `${GLOW}1)`; context.shadowBlur = 4 * scale;
      context.beginPath();
      context.arc(point.x, point.y, 0.9 * scale, 0, Math.PI * 2);
      context.fillStyle = '#e9ffd8';
      context.fill();
      context.restore();
    }
  }
  layers.set(size, canvas);
  return canvas;
}

// One half: its kind's tile colours, then its picture pushed toward its own side so more of it shows.
function half(context, x, y, size, side, card) {
  context.save();
  context.beginPath(); context.roundRect(x, y, size, size, 12 * size / 100); context.clip();
  halfPath(context, x, y, size, side); context.clip();
  const fill = context.createLinearGradient(x, y, x, y + size);
  fill.addColorStop(0, card.tile[0]); fill.addColorStop(1, card.tile[1]);
  context.fillStyle = fill; context.fillRect(x, y, size, size);
  const shift = (side === 'a' ? -0.1 : 0.1) * size;
  if (card.art) context.drawImage(card.art, x + shift, y, size, size);
  card.over?.(context); // this Item's own marks (Enhanced, corrupted, Fragile, painted), kept to its half
  // the edge of this half flushed in its kind's colour, so two pale pictures still read as two pieces
  context.beginPath();
  context.moveTo(x + SEAM.start[0] * size, y + SEAM.start[1] * size);
  traceSeam(context, x, y, size);
  context.strokeStyle = `rgba(${card.rgb},0.22)`; context.lineWidth = 16 * size / 100; context.stroke();
  context.strokeStyle = `rgba(${card.rgb},0.3)`; context.lineWidth = 8 * size / 100; context.stroke();
  context.restore();
}

// The whole tile picture at (x, y): A left of the seam, B right of it, then the scar. a, b = { art:
// Image|null, tile: [top, bottom], rgb,
// over(g)?: drawn after the picture, clipped to that half }.
// No border, tier tab or name: heroCard.js draws those.
async function fusedTile(context, x, y, size, firstItem, secondItem) {
  half(context, x, y, size, 'a', firstItem);
  half(context, x, y, size, 'b', secondItem);
  context.drawImage(scarLayer(size), x, y, size, size);
}

module.exports = { fusedTile, SEAM, halfPath };
