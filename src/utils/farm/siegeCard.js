// The picture on the siege's details screen (a drawn card, not a wall of text): the three lanes with their
// Walkers (the siege
// only opens while all three are down), then the five stages in the order the hero fights them. Same look as
// the home card (homeCard.js).
const { createCanvas } = require('@napi-rs/canvas');
const { halftone, grain, grainAndVignette, jpeg } = require('../art');
const { FONT, image, panel, contain, label } = require('./roamCard');
const { fmt } = require('../format');

const CARD_WIDTH = 800;
const CARD_HEIGHT = 550;
const PAD = 32;
const READY = '#7dffb3';
const DIM = 'rgba(255,255,255,0.5)';
const TYPE = {
  bullet: { color: '#ffb35c', rgb: '255,179,92', text: 'Weapon Damage' },
  spirit: { color: '#c79bff', rgb: '199,155,255', text: 'Spirit Damage' },
  mixed: { color: '#ff9fc4', rgb: '255,159,196', text: 'Weapon + Spirit' },
  true: { color: '#ffffff', rgb: '255,255,255', text: 'Curse: True Damage' },
};

let texture;

// The colour of a picture, as 'r,g,b': the average of its pixels, the vivid ones counting most (so a grey
// statue with a glowing eye
// gives that glow, and a blue book gives blue), lifted so it reads as a light on the dark card. Kept per file.
const tints = new Map();
function tintOf(file, img) {
  if (!tints.has(file)) {
    const scale = Math.min(1, 96 / Math.max(img.width, img.height));
    const canvas = createCanvas(
      Math.max(1, Math.round(img.width * scale)),
      Math.max(1, Math.round(img.height * scale)),
    );
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
    const sum = [0, 0, 0];
    let weight = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, gr, blue, alpha] = [pixels[index], pixels[index + 1], pixels[index + 2], pixels[index + 3]];
      const pixelWeight = (alpha / 255) * (0.05 + ((Math.max(red, gr, blue) - Math.min(red, gr, blue)) / 255) ** 2);
      sum[0] += red * pixelWeight; sum[1] += gr * pixelWeight; sum[2] += blue * pixelWeight;
      weight += pixelWeight;
    }
    const avg = sum.map((channel) => channel / (weight || 1));
    const lift = 205 / Math.max(1, ...avg); // as bright as the lane and damage colours on the card
    tints.set(file, avg.map((channel) => Math.round(Math.min(255, channel * lift))).join(','));
  }
  return tints.get(file);
}

// Writes `text` no wider than `maxW`: the font shrinks from `px` until it fits (never under `min`), so
// nothing runs off its panel.
function fit(context, text, x, y, maxW, px, min = 10) {
  let size = px;
  context.font = FONT(size);
  while (size > min && context.measureText(text).width > maxW) context.font = FONT(--size);
  context.fillText(text, x, y, maxW);
}

// lanes: [{ name, icon (file), down: its Walker is down, back: how long it stays down ('20h 0m') | null }];
// stages: [{ name, icon (file), health, count (how many enemies), damageType, curses: it also blasts true
// damage and curses }]. Returns a PNG.
async function siegeCard({ lanes, stages }) {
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

  // ---- the lanes: a Walker per lane, all three must be down ----
  const fallen = lanes.filter((lane) => lane.down).length;
  const open = fallen === lanes.length;
  label(context, 'Walkers Down', PAD, 30);
  context.textAlign = 'right';
  context.font = FONT(19);
  context.fillStyle = open ? READY : 'rgba(255,255,255,0.75)';
  context.fillText(`${fallen} / ${lanes.length}`, CARD_WIDTH - PAD, 30);
  context.textAlign = 'left';
  const gap = 14;
  const lw = (CARD_WIDTH - PAD * 2 - gap * (lanes.length - 1)) / lanes.length;
  const lh = 98;
  for (const [index, lane] of lanes.entries()) {
    const x = PAD + index * (lw + gap);
    const y = 44;
    panel(context, x, y, lw, lh, lane.down ? { fill: 'rgba(125,255,179,0.07)', stroke: 'rgba(125,255,179,0.45)' } : {});
    const badge = await image(lane.icon);
    context.save();
    context.globalAlpha = lane.down ? 1 : 0.4;
    context.drawImage(badge, x + 16, y + (lh - 62) / 2, 62, 62);
    context.restore();
    const tx = x + 92;
    const tw = lw - 92 - 14; // the room left for words in this panel
    context.fillStyle = lane.down ? '#fff' : 'rgba(255,255,255,0.6)';
    fit(context, lane.name, tx, y + (lane.down ? 36 : 44), tw, 23);
    context.fillStyle = lane.down ? READY : DIM;
    fit(context, lane.down ? 'Walker Down' : 'Walker Standing', tx, y + (lane.down ? 58 : 68), tw, 16);
    if (lane.down && lane.back) {
      context.fillStyle = 'rgba(255,255,255,0.55)';
      fit(context, `Back in ${lane.back}`, tx, y + 79, tw, 14);
    }
  }

  // ---- the stages, in order, with an arrow from each to the next ----
  const top = 198;
  label(context, 'The Siege', PAD, top - 14);
  context.textAlign = 'right';
  context.font = FONT(15);
  context.fillStyle = open ? READY : DIM;
  context.fillText(open ? 'Open' : 'Locked Until All Three Walkers Are Down', CARD_WIDTH - PAD, top - 14);
  context.textAlign = 'left';
  const sgap = 22;
  const sw = (CARD_WIDTH - PAD * 2 - sgap * (stages.length - 1)) / stages.length;
  const sh = CARD_HEIGHT - top - 26;
  for (const [index, stage] of stages.entries()) {
    const x = PAD + index * (sw + sgap);
    const type = TYPE[stage.damageType];
    const pic = await image(stage.icon);
    // the tile's outline and the light behind the picture take the picture's own colour
    const tint = tintOf(stage.icon, pic);
    panel(context, x, top, sw, sh, { stroke: `rgba(${tint},${open ? 0.55 : 0.25})` });
    if (index > 0) { // the arrow between two stages
      context.strokeStyle = 'rgba(255,255,255,0.4)';
      context.lineWidth = 2.5;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      const ax = x - sgap / 2;
      const ay = top + 72;
      context.beginPath();
      context.moveTo(ax - 4, ay - 8);
      context.lineTo(ax + 4, ay);
      context.lineTo(ax - 4, ay + 8);
      context.stroke();
    }
    // the picture (his renders, their background cut off), on a light of its own colour
    const art = { x: x + 10, y: top + 10, w: sw - 20, h: 124 };
    context.save(); // an oval light that dies out inside the picture's window (no box edge showing)
    context.translate(x + sw / 2, art.y + art.h / 2);
    context.scale(art.w / art.h, 1);
    const glow = context.createRadialGradient(0, 0, 4, 0, 0, art.h / 2);
    glow.addColorStop(0, `rgba(${tint},${open ? 0.45 : 0.2})`);
    glow.addColorStop(1, `rgba(${tint},0)`);
    context.fillStyle = glow;
    context.fillRect(-art.h / 2, -art.h / 2, art.h, art.h);
    context.restore();
    context.save();
    context.globalAlpha = open ? 1 : 0.6;
    // one picture per enemy of the stage (the two Base Guardians stand side by side)
    for (let copy = 0; copy < stage.count; copy++) contain(
      context,
      pic,
      art.x + (copy * art.w) / stage.count,
      art.y + 4,
      art.w / stage.count,
      art.h - 6,
    );
    context.restore();
    // its place in the order, on a small disc
    context.beginPath();
    context.arc(x + 24, top + 24, 12, 0, Math.PI * 2);
    context.fillStyle = 'rgba(0,0,0,0.65)';
    context.fill();
    context.textAlign = 'center';
    context.fillStyle = '#fff';
    context.font = FONT(15);
    context.fillText(`${index + 1}`, x + 24, top + 29);
    // name (one or two lines), health, and the damage it deals in a pill
    const mid = x + sw / 2;
    const tw = sw - 16;
    context.fillStyle = open ? '#fff' : 'rgba(255,255,255,0.8)';
    const words = stage.name.split(' ');
    const lines = words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : [stage.name];
    lines.forEach((line, copy) => fit(
      context,
      line,
      mid,
      top + 162 + copy * 21 + (lines.length === 1 ? 10 : 0),
      tw,
      18,
    ));
    context.fillStyle = 'rgba(255,255,255,0.85)';
    fit(
      context,
      `${stage.count > 1 ? `${stage.count} x ` : ''}${fmt(Math.round(stage.health))}`,
      mid,
      top + 218,
      tw,
      19,
    );
    context.fillStyle = DIM;
    fit(context, 'Health', mid, top + 235, tw, 12);
    // the damage it deals, and the curse blast under it
    for (const [copy, kind] of [type, ...(stage.curses ? [TYPE.true] : [])].entries()) {
      context.font = FONT(12);
      const pw = Math.min(tw, context.measureText(kind.text).width + 20);
      context.beginPath();
      context.roundRect(mid - pw / 2, top + 248 + copy * 30, pw, 24, 12);
      context.fillStyle = `rgba(${kind.rgb},0.16)`;
      context.fill();
      context.fillStyle = kind.color;
      fit(context, kind.text, mid, top + 264 + copy * 30, pw - 12, 12);
    }
    context.textAlign = 'left';
  }

  texture ??= grain(CARD_WIDTH, CARD_HEIGHT, 91, 90);
  grainAndVignette(context, CARD_WIDTH, CARD_HEIGHT, texture, { grainAlpha: 0.35, inner: 280, outer: 600, dark: 0.5 });
  return jpeg(canvas);
}

module.exports = { siegeCard };
