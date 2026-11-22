// The item shop picture (/farm base dropdown "Item Shop", or Item Shop on the hero screen), drawn like the
// in-game shop: the game's own
// tab art (Weapon "Fairfax", Vitality "MPS", Spirit "Curiosity Catalog") with its four tier boxes, the items
// as the game's shop cards (card back per
// kind and tier, the item's shop picture, its name, ACTIVE / IMBUE tags), the tier prices on the dark plates,
// and the three tabs down the left side.
// On top of the game's look: what the member owns, can upgrade, or can't afford. The Broker and Sell tabs
// have no art in the game, so they are drawn
// as one dark page of cards with a price under each. Art: assets/farm/shop (the game's, from
// deadlock-api.com's asset bucket, see assets/CREDITS.txt)
// and the item pictures (itemArt.js). Layout numbers are measured on the art (912 px wide copies), and match
// deadlock-ui's shop panel grid.
const path = require('node:path');
const fs = require('node:fs');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const { ASSETS, jpeg } = require('../art'); // (also registers the Retail font)
const { image } = require('./roamCard');
const { itemByName } = require('./stats');
const { itemFile, CORRUPTED_FRAME } = require('./itemArt');
const { fmt } = require('../format');

const DIR = path.join(ASSETS, 'farm', 'shop');
// The script lettering of the shop's name on the background. Windows' Gabriola for now; a font file in
// assets/fonts is the real
// home (the VPS has no Windows fonts), the first one found wins and a missing font falls back to the plain
// bold lettering.
const SCRIPT_FILES = [
  path.join(ASSETS, 'fonts', 'script.ttf'),
  path.join(ASSETS, 'fonts', 'script.otf'),
  'C:/Windows/Fonts/Gabriola.ttf',
];
const scriptFile = SCRIPT_FILES.find((candidate) => fs.existsSync(candidate));
if (scriptFile) GlobalFonts.registerFromPath(scriptFile, 'ShopScript');
const SCRIPT = scriptFile ? 'ShopScript' : 'sans-serif';
const ART_SCALE = 1.5; // the art is measured at 912 px wide; drawn at 1368
const BG_W = 912 * ART_SCALE, BG_H = 809 * ART_SCALE;
const TABS_W = 96; // the tab strip left of the page
const PAGE_WIDTH = TABS_W + BG_W;
const RETAIL = (px) => `${px}px Retail`;
// Retail draws some punctuation (- ' : /) as a souls glyph, so anything but letters, digits, spaces and
// commas is drawn in a plain bold font.
const runs = (text) => text.match(/[A-Za-z0-9 ,]+|[^A-Za-z0-9 ,]+/g) ?? [];
const fontFor = (run, px) => (/^[A-Za-z0-9 ,]+$/.test(run) ? RETAIL(px) : `bold ${Math.round(px * 0.9)}px sans-serif`);
function measure(context, text, px) {
  return runs(text).reduce((total, run) => {
    context.font = fontFor(run, px);
    return total + context.measureText(run).width;
  }, 0);
}
// Writes `text` in Retail at (x, y), centred when `center`.
function write(context, text, x, y, px, center = true) {
  let at = center ? x - measure(context, text, px) / 2 : x;
  context.textAlign = 'left';
  for (const run of runs(text)) {
    context.font = fontFor(run, px);
    context.fillText(run, at, y);
    at += context.measureText(run).width;
  }
}
const TAB_COLOR = { weapon: '#e4b20c', vitality: '#a5ce3c', spirit: '#b866de' };
// a tier 4 card's name, on its dark back
const NAME_DARK = { weapon: '#e4c5a1', vitality: '#c2e7cd', spirit: '#e3d4f2' };
const PRICE = 'rgb(107,166,128)';
const TIER_PRICE = { 1: 800, 2: 1600, 3: 3200, 4: 6400 };
const CORRUPTED = '#b44dff';
// Each tier's box [x0, y0, x1, y1], its price plate's centre, and the cards per row (deadlock-ui's grid).
// Vitality and Spirit share one layout.
const LAYOUT = {
  weapon: {
    1: { box: [30, 120, 410, 392], plate: [61, 140], cols: 5 }, 2: { box: [428, 18, 882, 392], plate: [
      470,
      31,
    ], cols: 6 },
    3: { box: [25, 420, 555, 790], plate: [77, 430], cols: 7 }, 4: { box: [567, 420, 885, 790], plate: [
      628,
      423,
    ], cols: 4 },
  },
  other: {
    1: { box: [33, 122, 415, 392], plate: [62, 141], cols: 5 }, 2: { box: [432, 18, 886, 395], plate: [
      469,
      32,
    ], cols: 6 },
    3: { box: [30, 420, 420, 790], plate: [76, 427], cols: 5 }, 4: { box: [430, 420, 888, 792], plate: [
      478,
      422,
    ], cols: 6 },
  },
};
const ASPECT = 128 / 82; // a shop card's height over its width

// The ribbon: across the middle of a card, a dark one reading OWNED on the greyed cards you have, a solid one
// in the tab's colour
// reading UPGRADE on the glowing ones, with a diamond at each end. `size` is half a card's width; a small one
// (the legend's) has no word.
function badge(context, cx, cy, size, color, label = 'OWNED') {
  const solid = label === 'UPGRADE' || label === 'CORRUPT', width = size
    * (solid || label === 'CORRUPTED' ? 1.9 : 1.6), height = size * 0.36, notch = height * 0.35;
  const ink = '#1a140e';
  context.save();
  context.lineJoin = 'miter';
  context.fillStyle = solid ? color : 'rgba(20,15,10,0.9)';
  context.beginPath();
  context.moveTo(cx - width / 2, cy - height / 2);
  context.lineTo(cx + width / 2, cy - height / 2);
  context.lineTo(cx + width / 2 - notch, cy);
  context.lineTo(cx + width / 2, cy + height / 2);
  context.lineTo(cx - width / 2, cy + height / 2);
  context.lineTo(cx - width / 2 + notch, cy);
  context.closePath();
  if (solid) { context.shadowColor = color; context.shadowBlur = size * 0.2; }
  context.fill();
  context.shadowBlur = 0;
  context.strokeStyle = solid ? ink : color; context.lineWidth = Math.max(1.5, size * 0.035); context.stroke();
  context.fillStyle = solid ? ink : color;
  for (const side of [-1, 1]) {
    context.save();
    context.translate(cx + side * (width / 2 - height * 0.62), cy);
    context.rotate(Math.PI / 4);
    context.fillRect(-height * 0.1, -height * 0.1, height * 0.2, height * 0.2);
    context.restore();
  }
  if (height >= 20) write(context, label, cx, cy + height * 0.22, Math.round(height * 0.62));
  context.restore();
}

// One shop card at (x, y), `w` wide: the game's card back and picture and name, then our marks. state: {
// owned, inside, upgrade, poor, corrupted, picked, glow, ribbon, note }.
async function card(context, name, x, y, width, state = {}) {
  const canvas = itemByName(name);
  const kind = { Weapon: 'weapon', Armor: 'vitality', Tech: 'spirit' }[canvas.Slot];
  const tier = Math.min(4, canvas.Tier);
  const height = width * ASPECT;
  context.save();
  if (state.poor && !state.picked) context.globalAlpha = 0.45;
  // the game makes an upgradeable item glow: a soft light around the card in its tab's colour, no label
  const glowing = (color) => {
    context.save();
    context.shadowColor = color;
    context.shadowBlur = width * 0.26;
    context.fillStyle = '#1a140e';
    for (let index = 0; index < 3; index++) {
      context.beginPath();
      context.roundRect(x, y, width, height, 5);
      context.fill();
    }
    context.restore();
  };
  // the light round a card that can be acted on
  const lit = state.glow ?? (state.upgrade && !state.owned ? TAB_COLOR[kind] : null);
  if (lit) glowing(lit);
  context.beginPath();
  context.roundRect(x, y, width, height, 5);
  context.clip();
  const back = await image(path.join(DIR, `card_${kind}_t${tier}.png`));
  const scale = Math.max(width / back.width, height / back.height); // object-fit: cover
  context.drawImage(
    back,
    x + (width - back.width * scale) / 2,
    y + (height - back.height * scale) / 2,
    back.width * scale,
    back.height * scale,
  );
  try {
    context.drawImage(await image(itemFile(name)), x, y, width, width);
  } catch { /* no picture: the name says what it is */ }
  // the game's corrupted frame over the picture
  if (state.corrupted || state.ribbon === 'CORRUPTED') context.drawImage(
    await image(CORRUPTED_FRAME),
    x,
    y,
    width,
    width,
  );
  // the name, in the bottom 36%, dark on light backs and light on the dark tier 4 back
  context.fillStyle = tier >= 4 ? NAME_DARK[kind] : '#1a1510';
  const words = name.split(' ');
  let px = Math.round(width * (name.length > 24 ? 0.135 : name.length > 19 ? 0.15 : name.length > 14 ? 0.16 : 0.175));
  const lines = measure(context, name, px) > width * 0.9 && words.length > 1
    ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')]
    : [name];
  while (px > 8 && lines.some((line) => measure(context, line, px) > width * 0.94)) px--;
  const mid = y + width + (height - width) / 2;
  lines.forEach((line, index) => write(
    context,
    line,
    x + width / 2,
    mid + px * 0.35 + (index - (lines.length - 1) / 2) * px * 0.95,
    px,
  ));
  context.textAlign = 'center';
  // ACTIVE / IMBUE, where the game puts them (just above the name)
  const tag = (text, bg, fg, full) => {
    context.font = `bold ${Math.round(width * 0.11)}px sans-serif`;
    const tw = full ? width : Math.max(width * 0.6, context.measureText(text).width + 8);
    const th = width * 0.15;
    context.fillStyle = bg;
    context.beginPath(); context.roundRect(x + (width - tw) / 2, y + width - th, tw, th, 2); context.fill();
    context.fillStyle = fg;
    context.fillText(text, x + width / 2, y + width - th * 0.25);
  };
  if (canvas.IsImbue) tag('IMBUE', '#5a3a8a', '#d4b8f0', true);
  else if (canvas.Activation !== 'Passive') tag('ACTIVE', '#181818', 'rgba(255,239,215,0.9)');
  if (state.owned || state.inside) { // already yours: drained of colour and darkened
    context.globalCompositeOperation = 'saturation';
    context.fillStyle = 'rgb(128,128,128)';
    context.fillRect(x, y, width, height);
    context.globalCompositeOperation = 'source-over';
    context.fillStyle = 'rgba(16,12,9,0.38)';
    context.fillRect(x, y, width, height);
  }
  context.restore();
  // our marks: an OWNED ribbon on what you own (on top of the greying), the rim of an upgrade, the tag of a
  // corrupted card
  if (state.owned) badge(context, x + width / 2, y + width * 0.46, width / 2, TAB_COLOR[kind], 'OWNED');
  if (lit) { // a thin light rim on the glowing card, and its ribbon
    context.lineWidth = 2;
    context.strokeStyle = lit;
    context.beginPath(); context.roundRect(x + 1, y + 1, width - 2, height - 2, 5); context.stroke();
    badge(context, x + width / 2, y + width * 0.46, width / 2, lit, state.ribbon ?? 'UPGRADE');
  }
  if (state.corrupted) {
    context.font = `bold ${Math.round(width * 0.11)}px sans-serif`;
    const tw = context.measureText('CORRUPTED').width + 10;
    context.fillStyle = CORRUPTED;
    context.beginPath(); context.roundRect(x + (width - tw) / 2, y - width * 0.07, tw, width * 0.15, 3); context.fill();
    context.fillStyle = '#111';
    context.textAlign = 'center';
    context.fillText('CORRUPTED', x + width / 2, y + width * 0.045);
  }
  if (state.note) { // under the card (Broker and Sell pages): a price or a drawback
    context.fillStyle = state.noteColor ?? PRICE;
    const px = Math.round(width * 0.17);
    const lines = [];
    for (const para of state.note.split('\n')) { // wrapped to the card's width (a drawback can be long)
      let line = '';
      for (const word of para.split(' ')) {
        if (line && measure(context, `${line} ${word}`, px) > width * 1.15) {
          lines.push(line);
          line = word;
        } else line = line ? `${line} ${word}` : word;
      }
      lines.push(line);
    }
    lines
      .slice(0, 3)
      .forEach((line, index) => write(
        context,
        line,
        x + width / 2,
        y + height + width * 0.2 + index * width * 0.19,
        px,
      ));
  }
  return height;
}

// The price on a tier's plate, tilted like the game's, with the souls glyph.
async function price(context, amount, cx, cy, px, local = false) {
  const glyph = await image(path.join(DIR, 'price_souls.png'));
  context.save();
  context.translate(cx, cy);
  if (!local) context.rotate((-5 * Math.PI) / 180);
  context.font = RETAIL(px);
  const text = fmt(amount);
  const gw = px * 0.78 * (glyph.width / glyph.height);
  const tw = gw + px * 0.25 + context.measureText(text).width;
  context.shadowColor = 'rgba(0,0,0,0.7)';
  context.shadowBlur = 3;
  context.drawImage(glyph, -tw / 2, -px * 0.62, gw, px * 0.78);
  context.fillStyle = PRICE;
  context.textAlign = 'left';
  context.fillText(text, -tw / 2 + gw + px * 0.25, px * 0.3);
  context.restore();
}

// The three tabs down the left, the open one long, in the game's colours with its icons.
async function tabs(context, open) {
  const shape = await image(path.join(DIR, 'tab_shape.png'));
  const edge = await image(path.join(DIR, 'tab_edge.png'));
  let y = 16;
  for (const kind of ['weapon', 'vitality', 'spirit']) {
    const height = kind === open ? 210 : 88;
    const width = TABS_W - 8;
    const tileCanvas = createCanvas(width, height);
    const tg = tileCanvas.getContext('2d');
    tg.drawImage(shape, 0, 0, width, Math.max(height, (shape.height * width) / shape.width));
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = TAB_COLOR[kind];
    tg.fillRect(0, 0, width, height);
    tg.globalCompositeOperation = 'source-over';
    tg.globalAlpha = 0.6;
    tg.drawImage(edge, 0, height - (edge.height * width) / edge.width, width, (edge.height * width) / edge.width);
    context.save();
    if (kind !== open) context.globalAlpha = 0.75;
    context.drawImage(tileCanvas, 8, y);
    context.drawImage(
      await image(path.join(DIR, `tab_icon_${kind}.png`)),
      8 + (width - 66) / 2 - 4,
      y + (height - 66) / 2,
      66,
      66,
    );
    context.restore();
    y += height + 10;
  }
}

// The page header (its parts have to interact): one band cut into three zones by slanted dividers that catch
// the tier's light,
// each zone tinted differently and all sitting on the same lit bottom edge: the tier (title, pips strung on a
// line), the kind on show (icon, name, how
// many are yours) and the price. Even tiers run the other way round. The game's own "TIER n" title sits under
// it, so ours replaces it.
// The whole header is in the tab's colour; each tier is a shade of it, Tier 1 the palest and Tier 4 the full
// colour, and the bottom
// edge gets one more line per tier.
const PALE = { 1: 0.6, 2: 0.38, 3: 0.16, 4: 0 }; // how much white each tier's shade has
const shade = (hex, white) =>
  '#'
    + [1, 3, 5]
      .map((index) => Math
        .round(parseInt(hex.slice(index, index + 2), 16) * (1 - white) + 255 * white)
        .toString(16).padStart(2, '0'))
      .join('');
// The band itself: three zones (left, middle, right) cut by slanted dividers, a lit bottom edge with `lines`
// lines, and whatever each zone draws
// (spec.left / mid / right: async (g, x, width) => draws from x). `order` is the zone order; the left and
// right zones are tinted, the middle is dark.
async function band(context, {
  accent,
  glow,
  lines,
  flip = false,
  widths = { left: 310, mid: 540 },
  left,
  mid,
  right,
}) {
  const x0 = TABS_W, pageRight = x0 + BG_W, pageHeight = 128, SK = 22;
  const order = flip ? ['right', 'mid', 'left'] : ['left', 'mid', 'right'];
  const edges = [x0]; // where each zone starts; the last one runs to the right end
  for (const side of order.slice(0, 2)) edges.push(edges.at(-1)
    + (side === 'right' ? widths.right ?? 440 : widths[side]));
  edges.push(pageRight);
  const zone = (index) => { // a zone's slanted outline
    const edgeStart = edges[index], edgeEnd = edges[index + 1];
    context.beginPath();
    context.moveTo(index ? edgeStart + SK : edgeStart, 0);
    context.lineTo(index < 2 ? edgeEnd + SK : edgeEnd, 0);
    context.lineTo(index < 2 ? edgeEnd - SK : edgeEnd, pageHeight);
    context.lineTo(index ? edgeStart - SK : edgeStart, pageHeight);
    context.closePath();
  };
  const tint = { left: glow, mid: null, right: accent };
  for (const [index, side] of order.entries()) {
    zone(index);
    context.fillStyle = 'rgba(14,11,9,0.93)';
    context.fill();
    if (tint[side]) { // the outer zones are lit from the bottom in their colour
      const lit = context.createLinearGradient(0, pageHeight, 0, 0);
      lit.addColorStop(0, tint[side] + '55');
      lit.addColorStop(1, tint[side] + '00');
      zone(index); context.fillStyle = lit; context.fill();
    }
  }
  for (const index of [1, 2]) { // the dividers catch the light
    context.save();
    context.shadowColor = glow; context.shadowBlur = 8;
    context.strokeStyle = glow; context.lineWidth = 3;
    context.beginPath();
    context.moveTo(edges[index] + SK, 0);
    context.lineTo(edges[index] - SK, pageHeight);
    context.stroke();
    context.restore();
  }
  // the bottom edge: the accent colour, one more line per step, running under all three zones
  context.save();
  context.shadowColor = glow;
  context.shadowBlur = lines >= 4 ? 22 : lines * 4;
  context.fillStyle = accent;
  context.fillRect(x0, pageHeight - 6, BG_W, 6);
  context.fillStyle = glow;
  for (let index = 0; index < lines - 1; index++) context.fillRect(x0, pageHeight - 12 - index * 6, BG_W, 2);
  context.restore();
  const draw = { left, mid, right };
  for (const [index, side] of order.entries()) {
    const zx = edges[index] + (index ? SK : 0), zw = edges[index + 1] - edges[index];
    await draw[side](context, zx + (index ? 26 : 36), zw);
  }
}

// The shop's header: the tier (title, pips strung on a line), the kind on show (icon, name, how many are
// yours) and the price, in the tab's colour.
async function header(context, kind, tier, counts) {
  const accent = TAB_COLOR[kind], glow = shade(accent, PALE[tier]);
  await band(context, {
    accent, glow, lines: tier, flip: tier % 2 === 0,
    async left(stripContext, tx) {
      stripContext.fillStyle = glow;
      write(stripContext, `TIER ${tier}`, tx, 66, 60, false);
      stripContext.strokeStyle = glow; stripContext.globalAlpha = 0.5; stripContext.lineWidth = 2;
      stripContext.beginPath();
      stripContext.moveTo(tx, 94);
      stripContext.lineTo(tx + 3 * 32 + 60, 94);
      stripContext.stroke();
      stripContext.globalAlpha = 1;
      for (let index = 0; index < 4; index++) {
        stripContext.save();
        stripContext.translate(tx + 10 + index * 32, 94);
        stripContext.rotate(Math.PI / 4);
        stripContext.beginPath(); stripContext.rect(-8, -8, 16, 16);
        if (index < tier) {
          stripContext.shadowColor = glow;
          stripContext.shadowBlur = 10;
          stripContext.fillStyle = glow;
          stripContext.fill();
        } else {
          stripContext.fillStyle = '#16120f';
          stripContext.fill();
          stripContext.lineWidth = 2;
          stripContext.strokeStyle = 'rgba(255,255,255,0.45)';
          stripContext.stroke();
        }
        stripContext.restore();
      }
    },
    async mid(stripContext, kx) {
      const ico = createCanvas(64, 64);
      const ig = ico.getContext('2d');
      ig.drawImage(await image(path.join(DIR, `tab_icon_${kind}.png`)), 0, 0, 64, 64);
      ig.globalCompositeOperation = 'source-in';
      ig.fillStyle = accent;
      ig.fillRect(0, 0, 64, 64);
      stripContext.drawImage(ico, kx, 8, 60, 60);
      stripContext.fillStyle = accent;
      write(stripContext, `${kind.toUpperCase()} ITEMS`, kx + 76, 56, 52, false);
      stripContext.fillStyle = 'rgba(230,220,205,0.85)';
      write(stripContext, `${counts.count} Items, ${counts.owned} Owned`, kx + 2, 98, 28, false);
    },
    async right(stripContext, rx, zw) { // what every item on the page costs
      const px = rx - 26 + (zw - 280) / 2;
      stripContext.fillStyle = 'rgba(230,220,205,0.8)';
      write(stripContext, 'EACH ITEM', px, 40, 26, false);
      await price(stripContext, TIER_PRICE[tier], px + 120, 88, 56, true);
    },
  });
}

// Faint stamps behind the cards (wording and Deadlock symbols in the background): the tab's own name big
// across the page,
// the shop's name, and scattered symbols from the game's UI (the tab's icon, the souls glyph, map icons), all
// in one flat ink. Placed from the
// kind and tier so every page differs but never changes between draws. Dark ink on the light tiers, light ink
// on the dark ones.
const BACKDROP = false; // off for now; set true to bring the words and symbols back
const BRAND = { weapon: 'FAIRFAX', vitality: 'MPS', spirit: 'CURIOSITY CATALOG' };
// the icons with see-through backgrounds (a crate's is a solid square)
const STAMPS = [
  'walker',
  'shrine',
  'guardian',
  'patron',
  'mid-boss',
  'base-guardian',
  'golden-statue',
  'trooper',
  'trooper-melee',
  'unlock-token',
  'patron-weakened',
];
async function backdrop(context, kind, tier) {
  // dark ink on a light page, light ink on a dark one
  const px = context.getImageData(TABS_W + 100, 160, BG_W - 200, PAGE_H - 260).data;
  let lum = 0;
  for (let index = 0; index < px.length; index += 4 * 97) lum += (0.3 * px[index]
    + 0.59 * px[index + 1]
    + 0.11 * px[index + 2]) / 255;
  const ink = lum / (px.length / (4 * 97)) > 0.33 ? '30,18,6' : '255,245,230';
  let seed = ['weapon', 'vitality', 'spirit'].indexOf(kind) * 7 + tier * 13 + 5;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const stamp = async (file, cx, cy, size, angle, alpha) => { // one picture as a flat silhouette
    const img = await image(file);
    const tile = createCanvas(size, size);
    const tg = tile.getContext('2d');
    const scale = Math.min(size / img.width, size / img.height);
    tg.drawImage(
      img,
      (size - img.width * scale) / 2,
      (size - img.height * scale) / 2,
      img.width * scale,
      img.height * scale,
    );
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = `rgba(${ink},${alpha})`;
    tg.fillRect(0, 0, size, size);
    context.save();
    context.translate(cx, cy);
    context.rotate(angle);
    context.drawImage(tile, -size / 2, -size / 2);
    context.restore();
  };
  const words = (text, cx, cy, px, angle, alpha) => {
    context.save();
    context.translate(cx, cy);
    context.rotate(angle);
    context.fillStyle = `rgba(${ink},${alpha})`;
    write(context, text, 0, 0, px);
    context.restore();
  };
  const side = (text, cx, max, alpha) => { // a word running up a side margin, as big as fits
    let px = 150;
    while (px > 24 && measure(context, text, px) > max) px -= 2;
    words(text, cx, 560, px, -Math.PI / 2, alpha);
  };
  side(BRAND[kind], TABS_W + 62, 700, 0.2);
  { // the shop's name in script, running up the right margin as big as fits
    let px = 170;
    context.font = `${px}px ${SCRIPT}`;
    while (px > 30
      && (context.font = `${px}px ${SCRIPT}`, context.measureText('The Curiosity Shop').width) > 560) px -= 2;
    context.save();
    context.translate(TABS_W + BG_W - 52, 430);
    context.rotate(-Math.PI / 2);
    context.fillStyle = `rgba(${ink},0.3)`;
    context.textAlign = 'center';
    context.fillText('The Curiosity Shop', 0, 0);
    context.restore();
  }
  // a few stamps, one per cell of a wide even grid, each nudged a little off-centre: spread out, not crowded
  const COLS = 4, ROWS = 3, area = { x: TABS_W + 30, y: 140, w: BG_W - 60, h: PAGE_H - 170 };
  for (let slotNumber = 0; slotNumber < COLS * ROWS; slotNumber++) {
    const [cx, cy] = [slotNumber % COLS, Math.floor(slotNumber / COLS)];
    const glyph = slotNumber % 4 === 0
      ? path.join(DIR, 'price_souls.png')
      : path.join(ASSETS, 'farm', 'icons', `${STAMPS[Math.floor(rnd() * STAMPS.length)]}.png`);
    await stamp(
      glyph,
      area.x + (cx + 0.5 + (rnd() - 0.5) * 0.4) * (area.w / COLS),
      area.y + (cy + 0.5 + (rnd() - 0.5) * 0.4) * (area.h / ROWS),
      72 + rnd() * 40,
      (rnd() - 0.5) * 1.2,
      0.17,
    );
  }
}

// A kind's tab, one tier at a time (the whole page was too small to read): that tier's box of the game's tab
// art, filling the page,
// its price plate, and its items as big shop cards. view: { kind, tier, names: [that kind's items],
// state(name) -> card state }.
const PAGE_H = 980;
async function shopTab({ kind, tier, names, state }) {
  const canvas = createCanvas(PAGE_WIDTH, PAGE_H);
  const context = canvas.getContext('2d');
  context.fillStyle = '#16120f';
  context.fillRect(0, 0, PAGE_WIDTH, PAGE_H);
  await tabs(context, kind);
  // the tier's own box of the art (the art is 1825 px wide, the boxes are measured at 912), cropped to fill the page
  const art = await image(path.join(DIR, `bg_${kind}.webp`));
  const [x0, y0, x1, y1] = LAYOUT[kind === 'weapon' ? 'weapon' : 'other'][tier].box.map((coordinate) => (coordinate
    * art.width) / 912);
  const bw = x1 - x0;
  // the art prints its own "TIER 1" at the top of the box (our price plate would half-cover it), so start below it
  const below = (offset) => offset + 100 / Math.max(BG_W / bw, PAGE_H / (y1 - offset));
  const y0b = below(y0), bh = y1 - y0b;
  const scale = Math.max(BG_W / bw, PAGE_H / bh);
  const sw = BG_W / scale, sh = PAGE_H / scale;
  context.drawImage(art, x0 + (bw - sw) / 2, y0b + (bh - sh) / 2, sw, sh, TABS_W, 0, BG_W, PAGE_H);
  if (BACKDROP) await backdrop(context, kind, tier);
  const onShow = names.filter((itemName) => Math.min(4, itemByName(itemName).Tier) === tier);
  await header(
    context,
    kind,
    tier,
    { count: onShow.length, owned: onShow.filter((itemName) => state(itemName).owned).length },
  );
  // the cards, as big as fit
  const shownNames = names.filter((itemName) => Math.min(4, itemByName(itemName).Tier) === tier);
  // wide side margins, so a full tier doesn't run edge to edge
  const area = { x: TABS_W + 150, y: 150, w: BG_W - 300, h: PAGE_H - 190 };
  const gap = 16;
  let best = { w: 0, cols: 1 };
  for (let cols = 1; cols <= shownNames.length; cols++) {
    const rows = Math.ceil(shownNames.length / cols);
    const width = Math.min((area.w - gap * (cols - 1)) / cols, (area.h - gap * (rows - 1)) / rows / ASPECT, 200);
    if (width > best.w) best = { w: width, cols };
  }
  const { w: bestWidth, cols } = best;
  const rows = Math.ceil(shownNames.length / cols);
  const left = area.x + (area.w - (cols * bestWidth + (cols - 1) * gap)) / 2;
  const top = area.y + (area.h - (rows * bestWidth * ASPECT + (rows - 1) * gap)) / 2;
  for (const [index, name] of shownNames.entries()) await card(
    context,
    name,
    left + (index % cols) * (bestWidth + gap),
    top + Math.floor(index / cols) * (bestWidth * ASPECT + gap),
    bestWidth,
    state(name),
  );
  return jpeg(canvas);
}

// The Broker page, drawn from a picture of his shop: black street, a rose-lit interior, the pink neon OPEN
// sign, his fedora silhouette
// and the green eye on the counter. The same header band as the shop, in neon pink with the eye as its mark;
// the sign says OPEN or CLOSED with the
// time left, and the items he can corrupt are lit pink with a CORRUPT ribbon and their price under them.
// view: { open, timer: 'time left or until he opens', cards: [{ name, state }], empty }.
const BROKER = '#ff4f8b';
const EYE = '#4dffb6';
// The Broker's sigil, copied from the one glowing on his counter: an almond eye inside a second almond, a
// ringed iris and a pupil, a dot at each
// corner, a pair of rays with a bar across them above and below, and specks around it. One colour, round ends.
function emblem(context, cx, cy, size, color, alpha = 1) {
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = color; context.fillStyle = color;
  context.lineWidth = Math.max(1.6, size * 0.032); context.lineCap = 'round'; context.lineJoin = 'round';
  const almond = (half, bulge) => {
    context.beginPath();
    context.moveTo(cx - half, cy);
    context.quadraticCurveTo(cx, cy - bulge, cx + half, cy);
    context.quadraticCurveTo(cx, cy + bulge, cx - half, cy);
    context.closePath();
    context.stroke();
  };
  const line = (x1, y1, x2, y2) => {
    context.beginPath();
    context.moveTo(cx + x1 * size, cy + y1 * size);
    context.lineTo(cx + x2 * size, cy + y2 * size);
    context.stroke();
  };
  const dot = (x, y, radius) => {
    context.beginPath();
    context.arc(cx + x * size, cy + y * size, radius * size, 0, Math.PI * 2);
    context.fill();
  };
  almond(size * 0.5, size * 0.42);
  almond(size * 0.39, size * 0.3);
  context.beginPath(); context.arc(cx, cy, size * 0.135, 0, Math.PI * 2); context.stroke();
  dot(0, 0, 0.042);
  dot(-0.5, 0, 0.032); dot(0.5, 0, 0.032);
  for (const sign of [-1, 1]) { // above and below: two rays leaning together, and a bar across them
    line(-0.05, sign * 0.36, -0.17, sign * 0.17);
    line(0.05, sign * 0.36, 0.17, sign * 0.17);
    line(-0.34, sign * 0.275, 0.34, sign * 0.275);
  }
  if (size >= 120) for (const [x, y, radius] of [
    [-0.42, -0.22, 0.022],
    [-0.24, -0.34, 0.014],
    [0.24, -0.34, 0.014],
    [0.43, -0.2, 0.022],
    [-0.44, 0.24, 0.016],
    [-0.3, 0.2, 0.014],
    [0.36, 0.2, 0.014],
    [0.44, 0.3, 0.016],
    [-0.36, -0.36, 0.01],
    [0.36, -0.37, 0.01],
  ]) dot(x, y, radius);
  context.restore();
}

// The Broker's icon (a redraw of the reference picture; placeholder art): the thumbnail of every Broker
// screen, the farm's Broker tab and Descend's stall. Cream on see-through, 256 px, kept as a PNG.
let brokerIconPng;
function brokerIcon() {
  if (brokerIconPng) return brokerIconPng;
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const CREAM = '#f1e7d3';
  context.fillStyle = CREAM; context.strokeStyle = CREAM; context.lineCap = 'round'; context.lineJoin = 'round';
  context.beginPath(); // the crown, pinched at the top
  context.moveTo(74, 118);
  context.bezierCurveTo(72, 70, 88, 40, 116, 42);
  context.quadraticCurveTo(128, 54, 140, 42);
  context.bezierCurveTo(168, 40, 184, 70, 182, 118);
  context.closePath(); context.fill();
  context.beginPath(); context.ellipse(128, 120, 104, 15, 0, 0, Math.PI * 2); context.fill(); // the brim
  context.globalCompositeOperation = 'destination-out'; // the hat band, cut out of the crown
  context.fillRect(70, 99, 116, 9);
  context.globalCompositeOperation = 'source-over';
  context.lineWidth = 9; // round glasses, a bridge between and an arm to each side
  for (const x of [92, 164]) { context.beginPath(); context.arc(x, 186, 30, 0, Math.PI * 2); context.stroke(); }
  context.beginPath(); context.moveTo(122, 182); context.quadraticCurveTo(128, 174, 134, 182); context.stroke();
  context.lineWidth = 6;
  context.beginPath();
  context.moveTo(62, 180);
  context.lineTo(38, 170);
  context.moveTo(194, 180);
  context.lineTo(218, 170);
  context.stroke();
  brokerIconPng = canvas.toBuffer('image/png');
  return brokerIconPng;
}

// The Broker's shop, drawn after the picture of it: the rose-lit room, the Broker as a dark figure against it
// (pinched fedora, pale
// eyes, a broad coat), his counter with the glowing sigil on its front, a dripping candle, a stack of books
// and a bottle. (x, y) is the top left and
// `u` the scene's width; it is 1.85 u tall.
function brokerScene(context, x, y, unitSize) {
  const toX = (amount) => x + amount * unitSize, toY = (amount) => y + amount * unitSize;
  const SHADE = '#3a0f22'; // the figure and what stands on the counter: dark maroon, as lit from behind
  context.save();
  context.beginPath(); context.roundRect(x, y, unitSize, unitSize * 1.85, unitSize * 0.03); context.clip();
  // the room
  const wall = context.createLinearGradient(0, y, 0, toY(1.85));
  wall.addColorStop(0, '#8a3a5c'); wall.addColorStop(0.45, '#a3466c'); wall.addColorStop(1, '#6b2944');
  context.fillStyle = wall; context.fillRect(x, y, unitSize, unitSize * 1.85);
  // a shelf's pale side on the left
  context.fillStyle = 'rgba(255,255,255,0.05)'; context.fillRect(toX(0), toY(0), unitSize * 0.2, unitSize * 1.2);
  // a poster behind him
  context.fillStyle = 'rgba(255,255,255,0.045)';
  context.fillRect(toX(0.36), toY(0.02), unitSize * 0.36, unitSize * 0.26);
  // the door frame on the right
  context.fillStyle = 'rgba(255,150,120,0.22)'; context.fillRect(toX(0.86), toY(0), unitSize * 0.035, unitSize * 1.1);
  context.fillStyle = 'rgba(255,150,120,0.1)'; context.fillRect(toX(0.9), toY(0), unitSize * 0.1, unitSize * 1.1);
  const haze = context.createRadialGradient(toX(0.5), toY(0.5), 0, toX(0.5), toY(0.5), unitSize * 0.75);
  haze.addColorStop(0, 'rgba(255,150,190,0.3)'); haze.addColorStop(1, 'rgba(255,150,190,0)');
  context.fillStyle = haze; context.fillRect(x, y, unitSize, unitSize * 1.85);
  // the Broker
  context.fillStyle = SHADE;
  context.beginPath(); // coat: sloping shoulders, slim, arms at his sides
  context.moveTo(toX(0.455), toY(0.425));
  context.bezierCurveTo(toX(0.42), toY(0.44), toX(0.375), toY(0.465), toX(0.36), toY(0.52));
  context.bezierCurveTo(toX(0.338), toY(0.6), toX(0.325), toY(0.74), toX(0.33), toY(1.02));
  context.lineTo(toX(0.672), toY(1.02));
  context.bezierCurveTo(toX(0.678), toY(0.74), toX(0.662), toY(0.6), toX(0.64), toY(0.52));
  context.bezierCurveTo(toX(0.625), toY(0.465), toX(0.575), toY(0.44), toX(0.54), toY(0.425));
  context.closePath(); context.fill();
  context.fillRect(toX(0.468), toY(0.385), unitSize * 0.058, unitSize * 0.06); // neck
  // head
  context.beginPath();
  context.ellipse(toX(0.497), toY(0.345), unitSize * 0.054, unitSize * 0.062, 0, 0, Math.PI * 2);
  context.fill();
  context.save(); // the hat sits at a slant, tipped down to one side
  context.translate(toX(0.497), toY(0.3)); context.rotate(-0.2); context.translate(-toX(0.497), -toY(0.3));
  context.beginPath(); // its crown, pinched at the top
  context.moveTo(toX(0.432), toY(0.298));
  context.bezierCurveTo(toX(0.43), toY(0.25), toX(0.445), toY(0.232), toX(0.47), toY(0.232));
  context.quadraticCurveTo(toX(0.497), toY(0.246), toX(0.524), toY(0.232));
  context.bezierCurveTo(toX(0.55), toY(0.232), toX(0.566), toY(0.25), toX(0.564), toY(0.298));
  context.closePath(); context.fill();
  context.beginPath(); // the brim, dipping at the front and lifting at the sides
  context.moveTo(toX(0.385), toY(0.318));
  context.quadraticCurveTo(toX(0.4), toY(0.288), toX(0.44), toY(0.29));
  context.lineTo(toX(0.556), toY(0.29));
  context.quadraticCurveTo(toX(0.596), toY(0.288), toX(0.612), toY(0.31));
  context.quadraticCurveTo(toX(0.5), toY(0.338), toX(0.385), toY(0.318));
  context.closePath(); context.fill();
  context.restore();
  context.fillStyle = '#e2b3c6'; // his eyes, pale under the brim
  for (const ex of [0.477, 0.517]) {
    context.beginPath();
    context.arc(toX(ex), toY(0.338), unitSize * 0.0075, 0, Math.PI * 2);
    context.fill();
  }
  // on the counter, behind its front edge: a bottle, an open book, a stack of books, the candle
  context.fillStyle = SHADE;
  context.beginPath();
  context.roundRect(toX(0.185), toY(0.79), unitSize * 0.085, unitSize * 0.24, unitSize * 0.02);
  context.fill();
  context.fillRect(toX(0.21), toY(0.755), unitSize * 0.035, unitSize * 0.05);
  context.fillStyle = '#4a3238';
  // the open book
  context.beginPath();
  context.moveTo(toX(0.24), toY(1.035));
  context.lineTo(toX(0.4), toY(1.0));
  context.lineTo(toX(0.42), toY(1.0));
  context.lineTo(toX(0.6), toY(1.035));
  context.closePath();
  context.fill();
  context.fillStyle = '#3b2a2c';
  context.fillRect(toX(0.66), toY(0.735), unitSize * 0.2, unitSize * 0.3);
  context.fillStyle = '#5b4640';
  for (const by of [0.735, 0.835, 0.935]) context.fillRect(toX(0.66), toY(by), unitSize * 0.2, unitSize * 0.012);
  // the counter: its top in perspective, its grey front
  context.fillStyle = '#4f3f40';
  context.beginPath();
  context.moveTo(toX(0.2), toY(1.03));
  context.lineTo(toX(0.88), toY(1.03));
  context.lineTo(toX(0.97), toY(1.21));
  context.lineTo(toX(0.06), toY(1.21));
  context.closePath();
  context.fill();
  const front = context.createLinearGradient(0, toY(1.21), 0, toY(1.85));
  front.addColorStop(0, '#6f6460'); front.addColorStop(1, '#55494a');
  context.fillStyle = front; context.fillRect(toX(0.06), toY(1.21), unitSize * 0.91, unitSize * 0.64);
  // the side in shadow
  context.fillStyle = 'rgba(0,0,0,0.25)'; context.fillRect(toX(0), toY(1.21), unitSize * 0.06, unitSize * 0.64);
  context.fillStyle = 'rgba(255,255,255,0.06)';
  context.fillRect(toX(0.06), toY(1.21), unitSize * 0.91, unitSize * 0.012);
  // the candle: tall, cream, with wax run down the counter's edge, and its flame
  context.fillStyle = '#e9ddb0';
  context.beginPath();
  context.moveTo(toX(0.64), toY(0.72)); context.lineTo(toX(0.662), toY(0.675)); context.lineTo(toX(0.7), toY(0.72));
  context.lineTo(toX(0.71), toY(1.06));
  context.quadraticCurveTo(toX(0.735), toY(1.12), toX(0.725), toY(1.2));
  context.lineTo(toX(0.71), toY(1.2));
  context.quadraticCurveTo(toX(0.7), toY(1.1), toX(0.668), toY(1.085));
  context.quadraticCurveTo(toX(0.635), toY(1.07), toX(0.632), toY(1.03));
  context.closePath(); context.fill();
  context.fillStyle = 'rgba(0,0,0,0.12)'; context.fillRect(toX(0.685), toY(0.72), unitSize * 0.02, unitSize * 0.34);
  context.save(); context.shadowColor = '#ffd98a'; context.shadowBlur = unitSize * 0.09; context.fillStyle = '#fff2c4';
  context.beginPath();
  context.moveTo(toX(0.662), toY(0.6));
  context.quadraticCurveTo(toX(0.69), toY(0.66), toX(0.662), toY(0.682));
  context.quadraticCurveTo(toX(0.636), toY(0.66), toX(0.662), toY(0.6));
  context.fill();
  context.restore();
  // the sigil on the counter's front, glowing
  context.save();
  context.shadowColor = EYE;
  context.shadowBlur = unitSize * 0.06;
  emblem(context, toX(0.515), toY(1.5), unitSize * 0.72, '#74e0b9');
  context.restore();
  context.restore();
  // the doorway's edge: a thin line of the sign's light
  context.save();
  context.shadowColor = BROKER;
  context.shadowBlur = 18;
  context.strokeStyle = 'rgba(255,120,165,0.9)';
  context.lineWidth = 3;
  context.beginPath();
  context.roundRect(x, y, unitSize, unitSize * 1.85, unitSize * 0.03);
  context.stroke();
  context.restore();
}

async function brokerPage({ open, timer, cards, empty }) {
  const DOOR = 400; // the left of the page is his doorway; the cards stay to the right of it
  // (rows of 5 at most, split evenly)
  const rows = Math.max(1, Math.ceil(cards.length / 5)), cols = Math.max(1, Math.ceil(cards.length / rows)), gap = 24;
  const width = Math.min(200, (BG_W - DOOR - 60 - gap * (cols - 1)) / cols);
  const rowH = width * ASPECT + width * 0.8 + gap;
  const pageHeight = Math.max(820, 190 + rows * rowH + 80);
  const canvas = createCanvas(PAGE_WIDTH, pageHeight);
  const context = canvas.getContext('2d');
  const cx = TABS_W + DOOR + (BG_W - DOOR) / 2; // the middle of the shop floor, right of the doorway
  context.fillStyle = '#0b0408';
  context.fillRect(0, 0, PAGE_WIDTH, pageHeight);
  // the rose light of the room, from low in the middle, and the roll-up shutter's faint slats
  const room = context.createRadialGradient(cx, pageHeight * 0.78, 0, cx, pageHeight * 0.78, pageHeight * 0.95);
  room.addColorStop(0, 'rgba(255,63,122,0.34)');
  room.addColorStop(0.6, 'rgba(120,20,60,0.14)');
  room.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = room;
  context.fillRect(TABS_W, 0, BG_W, pageHeight);
  context.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 134; y < pageHeight; y += 18) context.fillRect(TABS_W, y, BG_W, 6);
  context.strokeStyle = 'rgba(255,120,150,0.12)'; context.lineWidth = 3; // the rug under the counter
  for (const scale of [1, 0.78]) {
    context.beginPath();
    context.ellipse(cx, pageHeight - 110, 420 * scale, 80 * scale, 0, 0, Math.PI * 2);
    context.stroke();
  }
  // his shop, in the doorway on the left, as big as the page allows
  const unitSize = Math.min(340, (pageHeight - 190) / 1.85);
  brokerScene(context, TABS_W + 30 + (340 - unitSize) / 2, 160 + (pageHeight - 190 - unitSize * 1.85) / 2, unitSize);
  await band(context, {
    accent: BROKER, glow: shade(BROKER, 0.2), lines: 4,
    async left(stripContext, x) {
      stripContext.fillStyle = shade(BROKER, 0.2);
      write(stripContext, 'BROKER', x, 66, 60, false);
      stripContext.fillStyle = 'rgba(230,220,205,0.85)';
      write(stripContext, 'Corrupted Wares', x, 98, 28, false);
    },
    async mid(stripContext, x) {
      stripContext.save();
      stripContext.shadowColor = EYE;
      stripContext.shadowBlur = 12;
      emblem(stripContext, x + 36, 40, 68, EYE);
      stripContext.restore();
      stripContext.fillStyle = BROKER;
      write(stripContext, 'CORRUPT AN ITEM', x + 86, 54, 42, false);
      stripContext.fillStyle = 'rgba(230,220,205,0.85)';
      write(stripContext, 'One per Hero, for Its Price Again', x + 4, 98, 26, false);
    },
    async right(stripContext, x, zw) { // the neon sign, and the time left
      const mid = x - 26 + zw / 2;
      stripContext.save();
      stripContext.font = '84px Retail';
      stripContext.textAlign = 'center';
      if (open) {
        stripContext.shadowColor = BROKER;
        stripContext.shadowBlur = 28;
        stripContext.fillStyle = BROKER;
        stripContext.fillText('OPEN', mid, 64);
        stripContext.shadowBlur = 8; stripContext.fillStyle = '#ffd9e6'; stripContext.fillText('OPEN', mid, 64);
      } else {
        stripContext.font = '66px Retail'; stripContext.fillStyle = '#7d3b52'; stripContext.fillText('CLOSED', mid, 64);
      }
      stripContext.restore();
      stripContext.fillStyle = 'rgba(230,220,205,0.9)';
      write(stripContext, open ? `Closes in ${timer}` : `Opens in ${timer}`, mid, 96, 26);
    },
  });
  if (!cards.length) {
    context.fillStyle = 'rgba(230,220,205,0.85)';
    write(context, empty, cx, 330, 36);
  }
  const left = cx - (cols * width + (cols - 1) * gap) / 2;
  for (const [index, { name, state }] of cards.entries()) await card(
    context,
    name,
    left + (index % cols) * (width + gap),
    190 + Math.floor(index / cols) * rowH,
    width,
    state,
  );
  return jpeg(canvas);
}

// The Broker and Sell tabs: one dark page with a title, a line under it, and cards with a note under each.
// cards: [{ name, state }].
async function listPage({ title, line, accent, cards, empty }) {
  const cols = 7, width = 150, gap = 26, rowH = width * ASPECT + 70;
  const rows = Math.max(1, Math.ceil(cards.length / cols));
  const pageHeight = 170 + rows * rowH + 30;
  const canvas = createCanvas(PAGE_WIDTH, pageHeight);
  const context = canvas.getContext('2d');
  context.fillStyle = '#16120f';
  context.fillRect(0, 0, PAGE_WIDTH, pageHeight);
  context.fillStyle = '#1d1719';
  context.beginPath(); context.roundRect(20, 20, PAGE_WIDTH - 40, pageHeight - 40, 10); context.fill();
  context.lineWidth = 3; context.strokeStyle = accent; context.stroke();
  context.fillStyle = accent;
  write(context, title, 60, 104, 64, false);
  context.fillStyle = '#d8cfc4';
  write(context, line, 60, 146, 30, false);
  if (!cards.length) {
    context.fillStyle = '#8f867b';
    write(context, empty, 60, 230, 30, false);
  }
  const left = (PAGE_WIDTH - (cols * width + (cols - 1) * gap)) / 2;
  for (const [index, { name, state }] of cards.entries()) await card(
    context,
    name,
    left + (index % cols) * (width + gap),
    200 + Math.floor(index / cols) * rowH,
    width,
    state,
  );
  return jpeg(canvas);
}

module.exports = { shopTab, listPage, brokerPage, brokerIcon, BROKER, CORRUPTED, TIER_PRICE, write, measure };
