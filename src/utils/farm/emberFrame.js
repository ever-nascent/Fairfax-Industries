// A Tempered Item's fire on the Hero card (Descend, Infernus' Stoke the Fire; heroCard.js). Two functions,
// both (g, x, y, size, name):
// `flameFrame` is drawn behind the tile, before every tile and name of the grid (the tile hides the flames'
// roots); `emberOverlay` is drawn
// over the Item's picture, inside the tile's rounded clip. Everything random is seeded by the Item's name, so
// a redraw never moves it.
// A Tempered Item's fire (the "hot vector frames", a frame burning on every side). Fire always rises: the tongues on
// the top edge stand tall, the ones on the sides climb up and lean out, the ones on the bottom edge rise up
// over the bottom of the picture. Each
// tongue is three layers added together (a red outer flame with a soft glow, an orange one, a yellow-white
// core), seeded by the Item's name so a
// redraw never moves them. `flameFrame` is drawn behind the tile (the tile hides their roots), `emberOverlay`
// inside it.
const seeded = (name, salt) => {
  let hash = salt;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return () => ((hash = (hash * 1664525 + 1013904223) >>> 0) / 4294967296);
};
const FLAME = [ // [size, glow, gradient stops from the root up]
  [1, 6, [[0, 'rgba(255,90,10,0.9)'], [0.5, 'rgba(220,40,0,0.6)'], [1, 'rgba(120,0,0,0)']]],
  [0.62, 2, [[0, 'rgba(255,170,40,0.95)'], [0.6, 'rgba(255,110,10,0.45)'], [1, 'rgba(255,80,0,0)']]],
  [0.32, 0, [[0, 'rgba(255,250,210,0.95)'], [0.7, 'rgba(255,220,110,0.35)'], [1, 'rgba(255,200,80,0)']]],
];
function tongue(context, bx, by, width, height, lean) { // root at (bx, by), rising h, the tip pushed sideways by lean
  for (const [scale, blur, stops] of FLAME) {
    const scaledWidth = width * scale, scaledHeight = height * scale, scaledLean = lean * scale;
    const grad = context.createLinearGradient(0, by, 0, by - scaledHeight);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    context.shadowColor = 'rgba(255,80,0,0.9)';
    context.shadowBlur = blur;
    context.beginPath();
    context.moveTo(bx - scaledWidth / 2, by);
    context.bezierCurveTo(
      bx - scaledWidth * 0.75,
      by - scaledHeight * 0.35,
      bx + scaledLean * 0.2 - scaledWidth * 0.4,
      by - scaledHeight * 0.72,
      bx + scaledLean,
      by - scaledHeight,
    );
    context.bezierCurveTo(
      bx + scaledLean * 0.45 + scaledWidth * 0.2,
      by - scaledHeight * 0.62,
      bx + scaledWidth * 0.72,
      by - scaledHeight * 0.3,
      bx + scaledWidth / 2,
      by,
    );
    context.quadraticCurveTo(bx, by + scaledWidth * 0.4, bx - scaledWidth / 2, by);
    context.fillStyle = grad;
    context.fill();
  }
}
function flameFrame(context, x, y, TILE, name) {
  const rnd = seeded(name, 7);
  context.save();
  context.globalCompositeOperation = 'lighter';
  context.shadowColor = 'rgba(255,90,0,0.9)'; // the heat round the whole tile
  context.shadowBlur = 22;
  context.beginPath();
  context.roundRect(x + 2, y + 2, TILE - 4, TILE - 4, 12);
  context.fillStyle = 'rgba(255,70,0,0.35)';
  context.fill();
  // the top edge: the tallest flames, tallest at the middle
  for (let offset = -2; offset <= TILE + 2; offset += 7 + rnd() * 5) {
    const mid = 1 - Math.abs(offset - TILE / 2) / (TILE / 2);
    tongue(context, x + offset, y + 6, 9 + rnd() * 7, 18 + mid * 12 + rnd() * 14, (rnd() - 0.5) * 18);
  }
  for (const side of [-1, 1]) { // the sides: flames climbing up, leaning out, taller toward the top
    const ex = side < 0 ? x + 3 : x + TILE - 3;
    for (let offset = TILE - 6; offset > 6; offset -= 8 + rnd() * 5) {
      const up = 1 - offset / TILE;
      tongue(context, ex, y + offset, 8 + rnd() * 5, 12 + up * 18 + rnd() * 10, side * (7 + rnd() * 10));
    }
  }
  for (let index = 0; index < 4; index++) { // loose flickers torn off above the top
    const fx = x + 10 + rnd() * (TILE - 20);
    tongue(context, fx, y - 22 - rnd() * 8, 4 + rnd() * 3, 7 + rnd() * 6, (rnd() - 0.5) * 6);
  }
  context.shadowBlur = 0;
  for (let index = 0; index < 12; index++) { // embers drifting up
    const ex = x - 8 + rnd() * (TILE + 16), ey = y - 6 - rnd() * 26;
    context.beginPath();
    context.arc(ex, ey, 0.7 + rnd() * 1.1, 0, Math.PI * 2);
    context.fillStyle = `rgba(255,${170 + Math.floor(rnd() * 70)},90,${0.5 + rnd() * 0.5})`;
    context.fill();
  }
  context.restore();
}
function emberOverlay(context, x, y, TILE, name) { // inside the tile's clip
  const rnd = seeded(name, 13);
  context.save();
  // the picture darkens to a red-hot edge
  const scorch = context.createRadialGradient(
    x + TILE / 2,
    y + TILE * 0.42,
    TILE * 0.28,
    x + TILE / 2,
    y + TILE / 2,
    TILE * 0.75,
  );
  scorch.addColorStop(0, 'rgba(90,0,0,0)');
  scorch.addColorStop(1, 'rgba(110,8,0,0.75)');
  context.fillStyle = scorch;
  context.fillRect(x, y, TILE, TILE);
  context.globalCompositeOperation = 'lighter';
  context.globalAlpha = 0.85;
  // flames rising off the bottom edge over the picture, taller at the corners
  for (let offset = 2; offset <= TILE - 2; offset += 9 + rnd() * 6) {
    const edge = Math.min(offset, TILE - offset) / (TILE / 2); // lower in the middle, so the picture still shows
    tongue(context, x + offset, y + TILE + 4, 8 + rnd() * 6, 10 + (1 - edge) * 16 + rnd() * 10, (rnd() - 0.5) * 12);
  }
  context.globalAlpha = 1;
  context.shadowColor = 'rgba(255,120,0,1)';
  context.shadowBlur = 8;
  context.lineWidth = 3;
  context.strokeStyle = 'rgba(255,150,40,0.7)'; // the inner rim, glowing
  context.beginPath();
  context.roundRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3, 11);
  context.stroke();
  context.restore();
}

module.exports = { flameFrame, emberOverlay };
