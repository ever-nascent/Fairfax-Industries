// The picture on the /farm jungle roam result: everything the hero picked up as one card, drawn in the
// Deadlock comic look (halftone, grain,
// vignette; see art.js). Top: the four finds (all shown, what wasn't found is dimmed). Bottom left: the
// permanent buffs gained. Bottom
// right: this hour's bridge buff (lit when found). Bottom strip: the souls.
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS, loadSouls, drawSouls, halftone, grain, grainAndVignette, jpeg } = require('../art');
const { FINDS } = require('./roam');
const { BRIDGE } = require('./buffs');
const { fmt } = require('../format');

const CARD_WIDTH = 800;
const CARD_HEIGHT = 500;
const PAD = 32;
const FARM = path.join(ASSETS, 'farm');
// transparent pictures: cutouts/ are hand-cut from the wiki's screenshots (make_cutouts.js), the statue is
// the owl statue he supplied
const ICON = {
  crate: 'cutouts/crate',
  toughCrate: 'cutouts/tough-crate',
  statue: 'icons/golden-statue',
  sinner: 'cutouts/sinners-sacrifice',
};
const GOLD = '#f5c542';
const SOULS = '#abffe3';
// one colour per bridge buff, also the embed colour when one is found
const BRIDGE_COLOR = { casting: '#b07cff', gun: '#ff9f43', movement: '#4db8ff', survival: '#5be07f' };
const FONT = (px) => `${px}px Radiance`; // Retail draws an apostrophe as the souls glyph

const cache = new Map();
const image = async (file) => cache.get(file) ?? cache.set(file, await loadImage(file)).get(file);
let texture;

function panel(context, x, y, width, height, {
  fill = 'rgba(255,255,255,0.05)',
  stroke = 'rgba(255,255,255,0.12)',
  glow,
} = {}) {
  context.save();
  if (glow) { context.shadowColor = glow; context.shadowBlur = 28; }
  context.beginPath();
  context.roundRect(x, y, width, height, 14);
  context.fillStyle = fill;
  context.fill();
  context.restore();
  context.lineWidth = glow ? 2.5 : 1.5;
  context.strokeStyle = glow ?? stroke;
  context.beginPath();
  context.roundRect(x, y, width, height, 14);
  context.stroke();
}

// Draws `img` inside the box without stretching it.
function contain(context, img, x, y, width, height) {
  const scale = Math.min(width / img.width, height / img.height);
  context.drawImage(
    img,
    x + (width - img.width * scale) / 2,
    y + (height - img.height * scale) / 2,
    img.width * scale,
    img.height * scale,
  );
}

function label(context, text, x, y) {
  context.font = FONT(17);
  context.fillStyle = 'rgba(255,255,255,0.55)';
  context.textAlign = 'left';
  context.fillText(text.toUpperCase().split('').join(' '), x, y);
}

function badge(context, number, x, y) {
  context.font = '30px Radiance';
  context.textAlign = 'right';
  context.lineWidth = 6;
  context.strokeStyle = '#0b0d10';
  context.fillStyle = '#fff';
  context.strokeText(`x${number}`, x, y);
  context.fillText(`x${number}`, x, y);
  context.textAlign = 'left';
}

const LIT = { fill: 'rgba(245,197,66,0.08)', stroke: 'rgba(245,197,66,0.45)' };

// haul: the result of a roam (roam.js, plus bridge / bridgeNow / souls); gained: { buff key: count }. Returns a PNG.
async function roamCard(haul, gained) {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = canvas.getContext('2d');

  const bg = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bg.addColorStop(0, '#10181b');
  bg.addColorStop(1, '#0a0c10');
  context.fillStyle = bg;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  halftone(
    context,
    0,
    0,
    CARD_WIDTH,
    CARD_HEIGHT,
    14,
    (across, down) => Math.max(0, across * 0.9 + (1 - down) * 0.5 - 0.75) * 0.9,
    'rgba(171,255,227,0.10)',
  );

  // ---- finds ----
  label(context, 'Found', PAD, 42);
  // the count has its own strip at the top of the tile, so it never covers a picture
  const tileW = 172, gap = 16, tileY = 56, tileH = 226;
  for (const [index, find] of FINDS.entries()) {
    const number = haul.finds[find.key];
    const x = PAD + index * (tileW + gap);
    panel(context, x, tileY, tileW, tileH, number ? LIT : {});
    context.globalAlpha = number ? 1 : 0.22;
    const pic = await image(`${path.join(FARM, ICON[find.key])}.png`);
    // tall pictures (statue, machine) use the whole tile height, they are narrow so the count still has room
    const tall = pic.height / pic.width > 1.4;
    contain(context, pic, x + 14, tileY + (tall ? 10 : 40), tileW - 28, tall ? tileH - 46 : 140);
    context.globalAlpha = 1;
    context.font = FONT(15);
    context.textAlign = 'center';
    context.fillStyle = number ? '#fff' : 'rgba(255,255,255,0.35)';
    context.fillText(find.name, x + tileW / 2, tileY + tileH - 16);
    context.textAlign = 'left';
    if (number) badge(context, number, x + tileW - 14, tileY + 32);
  }

  // ---- buffs gained ----
  const rowY = 334;
  label(context, 'Buffs', PAD, rowY - 14);
  const keys = Object.keys(gained);
  const buffW = 104; // the picture on the left, the count in the strip on the right
  const buffsW = 4 * buffW + 3 * 8;
  if (!keys.length) {
    panel(context, PAD, rowY, buffsW, 84);
    context.font = FONT(16);
    context.fillStyle = 'rgba(255,255,255,0.35)';
    context.textAlign = 'center';
    context.fillText('None this time', PAD + buffsW / 2, rowY + 48);
    context.textAlign = 'left';
  }
  for (const [index, key] of keys.entries()) {
    const x = PAD + index * (buffW + 8);
    panel(context, x, rowY, buffW, 84, LIT);
    contain(context, await image(path.join(FARM, 'buffs', `${key}.png`)), x + 6, rowY + 6, 72, 72);
    if (gained[key] > 1) badge(context, gained[key], x + buffW - 8, rowY + 50);
  }

  // ---- bridge buff ----
  const bx = PAD + buffsW + 28;
  const bw = CARD_WIDTH - PAD - bx;
  label(context, 'Bridge Buff', bx, rowY - 14);
  const found = haul.bridge;
  const key = found ?? haul.bridgeNow;
  const color = BRIDGE_COLOR[key];
  panel(context, bx, rowY, bw, 84, found ? { fill: 'rgba(255,255,255,0.07)', glow: color } : {});
  context.globalAlpha = found ? 1 : 0.28;
  contain(context, await image(path.join(FARM, 'bridge', `${key}.png`)), bx + 10, rowY + 8, 68, 68);
  context.globalAlpha = 1;
  context.font = FONT(22);
  context.fillStyle = found ? color : 'rgba(255,255,255,0.4)';
  context.fillText(BRIDGE[key].name, bx + 92, rowY + (found ? 36 : 42));
  context.font = FONT(14);
  context.fillStyle = found ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.35)';
  context.fillText(found ? 'Found. Used next fight' : 'On the map this hour', bx + 92, rowY + 62);

  // ---- souls ----
  const sy = 446;
  context.fillStyle = 'rgba(255,255,255,0.08)';
  context.fillRect(PAD, sy - 8, CARD_WIDTH - 2 * PAD, 1.5);
  drawSouls(context, await loadSouls(), PAD + 2, sy + 4, 38);
  context.font = '36px Radiance';
  context.fillStyle = haul.souls ? SOULS : 'rgba(255,255,255,0.35)';
  context.fillText(`+${fmt(haul.souls)}`, PAD + 38, sy + 38);
  context.font = FONT(16);
  context.fillStyle = 'rgba(255,255,255,0.5)';
  context.textAlign = 'right';
  context.fillText('SOULS EARNED', CARD_WIDTH - PAD, sy + 36);
  context.textAlign = 'left';

  texture ??= grain(CARD_WIDTH, CARD_HEIGHT, 77, 90);
  grainAndVignette(context, CARD_WIDTH, CARD_HEIGHT, texture, { grainAlpha: 0.35, inner: 260, outer: 560, dark: 0.55 });
  return jpeg(canvas);
}

module.exports = { roamCard, BRIDGE_COLOR, GOLD, SOULS, FONT, image, panel, contain, label, badge, FARM };
