// The pictures the game sends.
const { createCanvas } = require('@napi-rs/canvas');
const { jpeg, grain, grainAndVignette, loadSouls } = require('../../art');
const { encodeGif } = require('../../gif');
const { CUPS, drawCup, cupRim } = require('../infernusCups');
const {
  GLASS, GLASS_S, GLASS_X, GLASS_Y, H, INGREDIENT, INK, PI, W, clamp, darker, ellipsePts, fill, hwAt, ink,
  lighter, trace, wobble,
} = require('./bottles');
const { contents, frontOver, garnishIn, glassOnCounter, stage } = require('./stage');
const { meter, recipe, tabs, ticket, timer } = require('./ui');

// ---- the pictures -------------------------------------------------------------------------------------------------

let grainTex;
async function renderMix(view) {
  const { order, drink, step, msLeft, bet } = view;
  const c = createCanvas(W, H), g = c.getContext('2d');
  g.drawImage(await stage(order.patron), 0, 0);
  glassOnCounter(g, drink);
  // grain and vignette over the bar only: the UI on top stays crisp and readable into the corners
  grainTex ??= grain(W, H, 31, 70);
  grainAndVignette(g, W, H, grainTex, { grainAlpha: 0.55, inner: 300, outer: 620, dark: 0.6 });
  ticket(g, order, drink, step);
  meter(g, order, drink);
  timer(g, msLeft, bet, await loadSouls());
  recipe(g, drink);
  tabs(g, step, drink);
  return jpeg(c);
}
// Where a glass's drink surface is at `fill` (scale 1, cup coordinates): the same rule infernusCups.js draws by.
// ponytail: mirrors infernusCups.js levels(); export it from there if the two ever drift.
function surfaceAt(key, f) {
  const cup = CUPS[key];
  if (cup.glass) {
    const floor = cup.inner[0][0], top = cup.rim.y + (floor - cup.rim.y) * 0.09, y = floor + (top - floor) * f;
    return { y, w: hwAt(cup.inner.map(([py, w]) => [py, w]), y) };
  }
  const r = cup.rim.w - cup.lip, deep = 2 * r * 0.25 * 0.92;
  return { y: cup.rim.y + 3 + (deep - 3) * (1 - f), w: r - 1 };
}
// One falling drop: a teardrop (round bottom, point up) in the liquid's colour, inked, with a light glint.
// (x, y) is the
// centre of its round part, r its radius, stretch how much longer it pulls as it speeds up, u one output pixel.
function drop(g, x, y, r, color, stretch, u) {
  const h = r * 2.1 * stretch;
  const shape = () => {
    g.beginPath();
    g.moveTo(0, -h);
    g.bezierCurveTo(r * 0.5, -h * 0.6, r, -r * 0.7, r, 0);
    g.arc(0, 0, r, 0, PI);
    g.bezierCurveTo(-r, -r * 0.7, -r * 0.5, -h * 0.6, 0, -h);
    g.closePath();
  };
  g.save();
  g.translate(x, y);
  shape();
  g.fillStyle = color;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = 'rgba(0,0,0,0.2)'; // the shade side, a hard edge
  g.beginPath();
  g.ellipse(r * 0.55, r * 0.1, r * 0.8, h, -0.15, 0, 2 * PI);
  g.fill();
  g.restore();
  shape();
  g.lineWidth = 1.5 * u;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.beginPath();
  g.ellipse(-r * 0.38, -r * 0.25, r * 0.22, r * 0.34, -0.4, 0, 2 * PI);
  g.fill();
  g.restore();
}
// The pour: a close-up of the glass on the counter (the mix screen's own drawing, zoomed). Drops of the ingredient fall
// in from above one after another, each landing with a small splash, and the new layer rises as they land; then the
// surface settles. view.drink is the drink after this pour (key its last pour); a drink without it gets it added.
async function renderPour(view, key) {
  const { order } = view;
  const after = view.drink.pours.at(-1) === key ? view.drink : { ...view.drink, pours: [...view.drink.pours, key] };
  const before = { ...after, pours: after.pours.slice(0, -1) };
  const glass = after.glass, cup = CUPS[glass], cap = GLASS[glass].pours;
  const pw = 600, ph = 340;
  // the camera (zoom, and the scene point at the frame's top left): from the coaster up to a little above the rim
  const rim = cupRim(glass, GLASS_X, GLASS_Y, GLASS_S), top = rim.y - 110, bottom = GLASS_Y + 16;
  const PZ = Math.min(1, ph / (bottom - top)), PX = GLASS_X - pw / 2 / PZ, PY = bottom - ph / PZ, u = 1 / PZ;
  // the still background: the stage through the camera, grained and vignetted once (grain over moving parts
  // bloats a GIF)
  const bg = createCanvas(pw, ph), bgc = bg.getContext('2d');
  bgc.setTransform(PZ, 0, 0, PZ, -PX * PZ, -PY * PZ);
  bgc.drawImage(await stage(order.patron), 0, 0);
  bgc.setTransform(1, 0, 0, 1, 0, 0);
  grainAndVignette(bgc, pw, ph, grain(pw, ph, 33, 70), { grainAlpha: 0.5, inner: 150, outer: 360, dark: 0.5 });

  const f0 = before.pours.length / cap, f1 = after.pours.length / cap, color = INGREDIENT[key].color;
  const DROPS = 7, GAP = 2, FALL = 6, SETTLE = 7;
  const spawn = (k) => k * GAP, land = (k) => spawn(k) + FALL;
  const N = land(DROPS - 1) + SETTLE;
  const level = (f) => GLASS_Y + surfaceAt(glass, f).y * GLASS_S;
  const skyY = PY - 30 * u; // the drops start just above the frame
  const dropX = (k) => GLASS_X + [0, -9, 6, -3, 10, -7, 3][k % 7] * GLASS_S; // a little scatter round the middle
  const r = 9 * u;
  const light = lighter(color, 0.5);

  const frame = (i) => {
    const c = createCanvas(pw, ph), g = c.getContext('2d');
    g.drawImage(bg, 0, 0);
    g.setTransform(PZ, 0, 0, PZ, -PX * PZ, -PY * PZ);
    // how full: each drop adds its share over the two frames after it lands
    let share = 0;
    for (let k = 0; k < DROPS; k++) share += clamp((i - land(k) + 1) / 2);
    share /= DROPS;
    const f = f0 + (f1 - f0) * share;
    const drawGlass = () => {
      if (cup.glass && share > 0 && share < 1) {
        drawCup(g, glass, GLASS_X, GLASS_Y, GLASS_S, contents(before, undefined, i));
        // the poured drink, showing up to the rising surface
        const sf = surfaceAt(glass, f), sy = GLASS_Y + sf.y * GLASS_S, sw = sf.w * GLASS_S;
        g.save();
        g.beginPath();
        g.moveTo(GLASS_X - 400, sy);
        for (const [px, py] of ellipsePts(GLASS_X, sy, sw, sw * 0.25, PI, 0, 24)) g.lineTo(px, py);
        g.lineTo(GLASS_X + 400, sy);
        g.lineTo(GLASS_X + 400, GLASS_Y + 40);
        g.lineTo(GLASS_X - 400, GLASS_Y + 40);
        g.closePath();
        g.clip();
        // ...and only above the old surface, so the old drink isn't drawn twice (a see-through layer would brighten)
        const s0 = surfaceAt(glass, f0), s0y = GLASS_Y + s0.y * GLASS_S;
        g.beginPath();
        g.rect(GLASS_X - 400, sy - 400, 800, s0y - (sy - 400));
        for (const [px, py] of ellipsePts(GLASS_X, s0y, s0.w * GLASS_S, s0.w * GLASS_S * 0.25, PI, 0, 24).reverse()) g.lineTo(px, py);
        g.clip();
        drawCup(g, glass, GLASS_X, GLASS_Y, GLASS_S, { ...contents(after), ice: 0, lit: false });
        g.restore();
        trace(g, wobble(ellipsePts(GLASS_X, sy, sw, sw * 0.25, 0, 2 * PI, 30), 400 + i, 0.4, true), true);
        g.fillStyle = lighter(color, 0.22);
        g.globalAlpha = key === 'soda' || key === 'tonic' ? 0.5 : 1;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = darker(color, 0.4);
        g.lineWidth = 1.1;
        g.stroke();
      } else drawCup(g, glass, GLASS_X, GLASS_Y, GLASS_S, contents(share ? after : before, cup.glass ? undefined : f, i));
    };
    drawGlass();
    if (after.garnish) {
      garnishIn(g, share ? after : before);
      if (cup.glass) frontOver(g, glass, drawGlass);
    }
    const surfY = level(f);
    // the drops, falling faster as they go and pulling longer
    for (let k = 0; k < DROPS; k++) {
      if (i < spawn(k) || i >= land(k)) continue;
      const t = (i - spawn(k)) / FALL;
      drop(g, dropX(k), skyY + (surfY - r - skyY) * t * t, r, color, 1 + t * 0.7, u);
    }
    // a splash where each one lands: a small crown thrown up, a droplet off its top
    for (let k = 0; k < DROPS; k++) {
      const p = i - land(k);
      if (p < 0 || p > 2) continue;
      const sx = dropX(k), cw = r * (1.2 + p * 0.5), hgt = r * (1.6 - p * 0.45);
      const crown = [[sx - cw, surfY + u], [sx - cw * 0.55, surfY - hgt], [sx - cw * 0.2, surfY - 1.5 * u], [sx, surfY - hgt * 1.3], [sx + cw * 0.2, surfY - 1.5 * u], [sx + cw * 0.55, surfY - hgt], [sx + cw, surfY + u]];
      fill(g, crown, light);
      ink(g, crown, 600 + k * 3 + p, 1.3 * u, INK, true, 0.15);
      if (p < 2) {
        const d = ellipsePts(sx + (k % 2 ? 4 : -4) * u, surfY - hgt * 1.3 - (5 + p * 6) * u, 2.2 * u, 2.8 * u, 0, 2 * PI, 10);
        fill(g, d, light);
        ink(g, d, 610 + k, 1.1 * u, INK, true, 0.1);
      }
    }
    // the settle: rings spreading out on the surface after the last drop
    if (i >= land(DROPS - 1)) {
      const t = (i - land(DROPS - 1)) / SETTLE, s = surfaceAt(glass, f1), sw = s.w * GLASS_S;
      g.save();
      trace(g, ellipsePts(GLASS_X, level(f1), sw, sw * 0.25, 0, 2 * PI, 30), true);
      g.clip();
      for (const k of [0.3, 0.65]) {
        const rr = sw * clamp(t + k * 0.5, 0, 0.9);
        g.globalAlpha = clamp(1 - t) * 0.8;
        ink(g, ellipsePts(GLASS_X, level(f1), rr, rr * 0.25, 0, 2 * PI, 30), 700 + i, 1.3, light, true, 0.3);
      }
      g.restore();
      g.globalAlpha = 1;
    }
    if (!cup.glass) frontOver(g, glass, drawGlass); // the drops go down behind the mug's near lip
    return g.getImageData(0, 0, pw, ph).data;
  };
  const frames = Array.from({ length: N }, (_, i) => ({ rgba: () => frame(i), delay: i === N - 1 ? 1500 : 55 }));
  return encodeGif(frames, pw, ph, { dither: true, picks: [0, Math.floor(N / 3), Math.floor((2 * N) / 3), N - 1] });
}

module.exports = { renderMix, renderPour };
