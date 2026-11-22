// The heroes, the stage that stays still while a drink is built, and the glass.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS, halftone } = require('../../art');
const { heroArt } = require('../../heroes');
const { CUPS, drawCup, cupRim } = require('../infernusCups');
const { drawGarnish } = require('../infernusGarnish');
const {
  GLASS, GLASS_S, GLASS_X, GLASS_Y, H, ICE_LEVEL, INGREDIENT, INK, PI, W, clamp, ease, ellipsePts, fill, ink,
  lighter, loadLabelArt, rgb, rgbOf,
} = require('./bottles');
const { backBar, beam, counter, pendant, sconce, wall } = require('./bar');

// ---- the heroes ----------------------------------------------------------------------------------------------------
// Head-and-chest crops of the full-body renders ([x, y, w, h] in the 1440 px tall file), flipped to face into the bar.
// head: where the face is in the file, so every Patron's face lands on the same spot at the bar.
// key: the hero's own colour, the top of the duotone ramp their render is mapped onto.
const CROPS = {
  infernus: { box: [960, 20, 794, 860], key: '#d9682b' },
  bebop: { box: [600, 10, 800, 800], head: [990, 150], key: '#b0603a' },
  rem: { box: [300, 150, 760, 760], head: [648, 360], flip: true, key: '#c27aa8' },
  vindicta: { box: [580, 80, 720, 720], head: [935, 240], flip: true, key: '#a8586e' },
  mo_krill: { box: [380, 0, 1000, 1000], head: [880, 400], flip: true, key: '#c79a3a' },
  paige: { box: [120, 60, 720, 720], head: [455, 264], key: '#6aa7a8' },
  lady_geist: { box: [560, 120, 760, 760], head: [935, 360], key: '#b04a5a' },
  holliday: { box: [160, 80, 620, 620], head: [478, 273], flip: true, key: '#c47a3a' },
  abrams: { box: [360, 60, 760, 760], head: [720, 240], flip: true, key: '#b0603a' },
};
const PATRON_HEAD = [404, 208], PATRON_H = 450;
const RAMP = ['#141c1e', '#2f4441', '#6b5a48'];
// The Deadlock card look for a 3D render: its light mapped onto a four-stop duotone ramp (teal shadows up to the hero's
// own colour) in soft-edged steps; the brightest parts and glowing eyes or embers keep their own colour.
function duotone(g, w, h, key) {
  const stops = [...RAMP, key].map(rgbOf), img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], gr = d[i + 1], b = d[i + 2], mx = Math.max(r, gr, b) / 255, mn = Math.min(r, gr, b) / 255;
    const l = (0.3 * r + 0.59 * gr + 0.11 * b) / 255, sat = mx ? (mx - mn) / mx : 0;
    const keep = Math.max(clamp((l - 0.8) / 0.1), clamp((sat - 0.5) / 0.15) * clamp((mx - 0.72) / 0.1));
    const q = clamp((l - 0.03) / 0.62) * 3, k = Math.min(2, Math.floor(q)), f = q - k, t = ease(clamp((f - 0.3) / 0.4));
    const A = stops[k], B = stops[k + 1];
    for (let c = 0; c < 3; c++) d[i + c] = (A[c] + (B[c] - A[c]) * t) * (1 - keep) + d[i + c] * keep;
  }
  g.putImageData(img, 0, 0);
}
const figures = new Map();
// The crop at height h: its edges faded into the bar, then toned (the Patron dimmed, Infernus lit warm from the lamps).
async function figure(slug, h, tone) {
  const id = `${slug}:${h}:${tone}`;
  if (figures.has(id)) return figures.get(id);
  // a cutout (the hero cut out of their card art, assets/heroes/cutouts) is drawn whole; otherwise the card
  // art is cropped
  const cutFile = path.join(ASSETS, 'heroes', 'cutouts', `${slug}.png`), cutout = fs.existsSync(cutFile);
  const file = cutout ? cutFile : path.join(ASSETS, 'heroes', 'full body', `${slug}.png`);
  const img = fs.existsSync(file) ? await loadImage(file) : (await heroArt(slug, 'portrait')).image;
  const crop = cutout ? { ...CROPS[slug], box: [0, 0, img.width, img.height] }
    : CROPS[slug] && fs.existsSync(file) ? CROPS[slug] : { box: [0, 0, img.width, Math.min(img.height, img.width)] };
  const [sx, sy, sw, sh] = crop.box, w = Math.round((h * sw) / sh);
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.save();
  if (crop.flip) { g.translate(w, 0); g.scale(-1, 1); }
  g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  g.restore();
  // a cutout keeps half its own colour through the duotone, so the hero reads whole and in their own clothes
  const own = cutout && createCanvas(w, h);
  if (own) own.getContext('2d').drawImage(c, 0, 0);
  duotone(g, w, h, crop.key ?? CROPS.bebop.key);
  if (own) { g.globalAlpha = 0.55; g.drawImage(own, 0, 0); g.globalAlpha = 1; }
  // the render's own painted backdrop is pulled toward the bar's teal, darkest away from the hero; halftone dots on the
  // side away from the lamp
  g.globalCompositeOperation = 'source-atop';
  const away = tone === 'patron' ? (u) => clamp(0.6 - u) : (u) => clamp(u - 0.4);
  if (!cutout) halftone(g, 0, 0, w, h, 6, (u) => away(u) * 0.6, 'rgba(10,14,15,0.5)');
  if (tone === 'patron') {
    g.fillStyle = 'rgba(14,22,24,0.12)';
    g.fillRect(0, 0, w, h);
    const back = g.createLinearGradient(0, 0, w, 0);
    back.addColorStop(0, 'rgba(14,22,24,0.32)');
    back.addColorStop(0.6, 'rgba(14,22,24,0)');
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
  } else {
    const warm = g.createRadialGradient(w * 0.15, h * 0.1, 10, w * 0.15, h * 0.1, w * 1.1);
    warm.addColorStop(0, 'rgba(240,130,50,0.12)');
    warm.addColorStop(1, 'rgba(240,130,50,0)');
    g.fillStyle = warm;
    g.fillRect(0, 0, w, h);
    const back = g.createLinearGradient(w, 0, 0, 0);
    back.addColorStop(0, 'rgba(14,22,24,0.45)');
    back.addColorStop(0.4, 'rgba(14,22,24,0)');
    g.fillStyle = cutout ? 'rgba(0,0,0,0)' : back;
    g.fillRect(0, 0, w, h);
  }
  // fade the edges: toward the scene's middle the most
  g.globalCompositeOperation = 'destination-in';
  const fades = tone === 'patron'
    ? [[0, 0, w, 0, [[0, 0], [0.12, 1], [0.6, 1], [0.92, 0]]], [0, 0, 0, h, [[0, 0], [0.08, 1], [1, 1]]]]
    : [[0, 0, w, 0, [[0, 0], [0.32, 1], [1, 1]]], [0, 0, 0, h, [[0, 0], [0.06, 1], [1, 1]]]];
  for (const [x0, y0, x1, y1, stops] of cutout ? [] : fades) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([at, a]) => gr.addColorStop(at, `rgba(0,0,0,${a})`));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }
  g.globalCompositeOperation = 'source-over';
  const [hx, hy] = crop.head ?? [sx + sw / 2, sy + sh * 0.2], k = h / sh;
  c.head = [crop.flip ? w - (hx - sx) * k : (hx - sx) * k, (hy - sy) * k];
  figures.set(id, c);
  return c;
}
// ---- the stage: everything that doesn't change while a drink is built (cached per Patron) --------------------------

const stages = new Map();
async function stage(patron, without = null) {
  const id = `${patron}:${without}`;
  if (stages.has(id)) return stages.get(id);
  const c = createCanvas(W, H), g = c.getContext('2d');
  await loadLabelArt();
  wall(g, []); // ponytail: graffiti scrapped for now (hardly visible behind the UI); wallArt(patron) brings it back
  sconce(g, 262, 120, 180);
  sconce(g, 938, 120, 190);
  backBar(g, without);
  pendant(g);
  const inf = await figure('infernus', 420, 'host');
  g.drawImage(inf, 640, 156);
  const pat = await figure(patron, PATRON_H, 'patron');
  g.drawImage(pat, PATRON_HEAD[0] - pat.head[0], PATRON_HEAD[1] - pat.head[1]);
  // a pool of shadow behind where the glass stands, so it never sits on a busy edge of the figures
  const pool = g.createRadialGradient(GLASS_X, GLASS_Y - 150, 0, GLASS_X, GLASS_Y - 150, 170);
  pool.addColorStop(0, 'rgba(10,14,15,0.5)');
  pool.addColorStop(1, 'rgba(10,14,15,0)');
  g.fillStyle = pool;
  g.fillRect(GLASS_X - 170, GLASS_Y - 320, 340, 340);
  beam(g);
  counter(g);
  // the coaster the glass stands on
  const co = ellipsePts(GLASS_X, GLASS_Y - 2, 104, 18);
  fill(g, ellipsePts(GLASS_X + 4, GLASS_Y + 2, 106, 19), 'rgba(0,0,0,0.35)');
  fill(g, co, '#b9a37f');
  fill(g, ellipsePts(GLASS_X, GLASS_Y - 2, 86, 14), '#a68f6a');
  ink(g, ellipsePts(GLASS_X, GLASS_Y - 2, 86, 14), 90, 1, 'rgba(122,38,32,0.6)', true, 0.3);
  ink(g, co, 91, 1.6, INK, true, 0.5);
  stages.set(id, c);
  return c;
}
// ---- the glass ----------------------------------------------------------------------------------------------------

// Stirred, the layers blend into one colour (their average).
const blend = (colors) => '#' + [0, 1, 2].map((i) => Math.round(colors.reduce((a, c) => a + rgb(c)[i], 0) / colors.length).toString(16).padStart(2, '0')).join('');
const contents = (drink, fillOverride, flicker = 0) => {
  const cap = GLASS[drink.glass]?.pours ?? 1, colors = drink.pours.map((k) => INGREDIENT[k].color);
  const layers = drink.stirred && colors.length ? [blend(colors)] : colors;
  return { layers, fill: fillOverride ?? drink.pours.length / cap, ice: ICE_LEVEL[drink.ice] ?? 0, lit: !!drink.lit, flicker };
};
// Draws `fn` (the glass again) only below the near side of the glass's rim, so whatever was drawn since (a garnish's
// pick, the pour's stream) goes down behind the near rim into the drink.
function frontOver(g, key, fn) {
  const rim = cupRim(key, GLASS_X, GLASS_Y, GLASS_S), rx = rim.w / 2, ry = rx * 0.25;
  g.save();
  g.beginPath();
  g.moveTo(GLASS_X - 400, rim.y);
  for (let i = 0; i <= 32; i++) { const a = PI - (PI * i) / 32; g.lineTo(GLASS_X + rx * Math.cos(a), rim.y + ry * Math.sin(a)); }
  g.lineTo(GLASS_X + 400, rim.y);
  g.lineTo(GLASS_X + 400, GLASS_Y + 60);
  g.lineTo(GLASS_X - 400, GLASS_Y + 60);
  g.closePath();
  g.clip();
  fn();
  g.restore();
}
// The garnish on the far side of the rim, its pick going into the drink with a little ring where it goes in.
function garnishIn(g, drink) {
  const rim = cupRim(drink.glass, GLASS_X, GLASS_Y, GLASS_S), gx = rim.x + rim.w * 0.3, gy = rim.y + 8;
  drawGarnish(g, drink.garnish, gx, gy, 82);
  if (drink.pours.length) ink(g, ellipsePts(gx - 1, gy + 2, 8, 2.2, 0, PI, 12), 95, 1.2, lighter(INGREDIENT[drink.pours.at(-1)].color, 0.5), false, 0.2);
}
function glassOnCounter(g, drink) {
  if (!drink.glass) return;
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath();
  g.ellipse(GLASS_X + 8, GLASS_Y + 1, CUPS[drink.glass].w * GLASS_S * 0.46, 9, 0, 0, 2 * PI);
  g.fill();
  const draw = () => drawCup(g, drink.glass, GLASS_X, GLASS_Y, GLASS_S, contents(drink));
  draw();
  if (drink.garnish) {
    garnishIn(g, drink);
    frontOver(g, drink.glass, draw);
  }
}

module.exports = { stage, contents, frontOver, garnishIn, glassOnCounter };
