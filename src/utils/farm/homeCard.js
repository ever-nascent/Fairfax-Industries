// The picture on the /farm base home screen: every target as a tile (picture, name, Ready or time left,
// payout), then this hour's bridge
// buff and the day's Golden Statue buffs along the bottom. Same look as the roam card (roamCard.js).
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');
const { ASSETS, loadSouls, drawSouls, halftone, grain, grainAndVignette, jpeg } = require('../art');
const { BRIDGE, dailyBuffs, bridgeNow } = require('./buffs');
const { BRIDGE_COLOR, SOULS, FONT, image, panel, contain, label, FARM } = require('./roamCard');
const { fmt } = require('../format');

const CARD_WIDTH = 800;
const CARD_HEIGHT = 570;
const PAD = 32;
const READY = '#7dffb3';
const LANE_COLOR = { york: '#f5c84c', broadway: '#5b9bff', park: '#5fe08a' }; // Yellow, Blue, Green
// picture of each tile; `scene` pictures have their own background, so they fill a rounded window instead of
// floating on the tile
const ART = {
  'small-camp': 'haunts/crabbage_pot_small', 'medium-camp': 'haunts/gutter_ghoul_medium',
  'large-camp': 'haunts/crabbage_pot_large',
  // the Patron's face, the picture from the #roles menu
  guardian: 'icons/guardian', walker: 'icons/walker', 'mid-boss': 'icons/mid-boss',
  roam: 'icons/golden-statue', siege: '../patrons/archmother',
};
const SCENE = new Set(['guardian', 'walker']);
const ORDER = ['small-camp', 'medium-camp', 'large-camp', 'guardian', 'walker', 'mid-boss', 'roam', 'siege'];
const NAME = {
  'small-camp': 'Tier 1 Camp', 'medium-camp': 'Tier 2 Camp', 'large-camp': 'Tier 3 Camp',
  guardian: 'Guardian', walker: 'Walker',
  'mid-boss': 'Mid-Boss', roam: 'Roam', siege: 'Base Siege',
};

let texture;

// tiles: [{ key, left: ms of cooldown left, timeLeft, pay: souls | null, rejuv: true when it also drops a
// Rejuv, extra: text instead of pay,
// ready / text: (optional) override "is it lit" and the bottom-left words, pips: [{ lane, on }] one dot per
// lane (Guardian, Walker) }]; heldBridge: the hero's held bridge buff keys;
// now: ms. Returns a PNG.
async function homeCard({ tiles, heldBridge = [], now = Date.now(), day }) {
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
  const souls = await loadSouls();

  const tileW = 172, gap = 16, tileH = 176, rowGap = 14, top = 40;
  label(context, 'Where to send your hero', PAD, 28);
  for (const [index, key] of ORDER.entries()) {
    const tile = tiles.find((candidate) => candidate.key === key);
    const x = PAD + (index % 4) * (tileW + gap);
    const y = top + Math.floor(index / 4) * (tileH + rowGap);
    const ready = tile.ready ?? tile.left <= 0;
    panel(
      context,
      x,
      y,
      tileW,
      tileH,
      ready ? { fill: 'rgba(125,255,179,0.06)', stroke: 'rgba(125,255,179,0.4)' } : {},
    );
    const pic = await image(`${path.join(FARM, ART[key])}.png`);
    // a soft light behind the picture, so dark art (the Patron) doesn't vanish into the tile
    const glow = context.createRadialGradient(x + tileW / 2, y + 60, 4, x + tileW / 2, y + 60, 70);
    glow.addColorStop(0, ready ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.10)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = glow;
    context.fillRect(x + 4, y + 4, tileW - 8, 112);
    context.save();
    context.globalAlpha = ready ? 1 : 0.4;
    if (SCENE.has(key)) {
      context.beginPath();
      context.roundRect(x + 12, y + 12, tileW - 24, 92, 10);
      context.clip();
      const scale = Math.max((tileW - 24) / pic.width, 92 / pic.height);
      context.drawImage(
        pic,
        x + 12 + (tileW - 24 - pic.width * scale) / 2,
        y + 12 + (92 - pic.height * scale) / 2,
        pic.width * scale,
        pic.height * scale,
      );
    } else {
      contain(context, pic, x + 14, y + 10, tileW - 28, 96);
    }
    context.restore();
    context.textAlign = 'center';
    context.font = FONT(17);
    context.fillStyle = ready ? '#fff' : 'rgba(255,255,255,0.55)';
    context.fillText(NAME[key], x + tileW / 2, y + 128);
    context.textAlign = 'left';
    // bottom line: Ready / time left on the left, the payout on the right
    context.font = FONT(15);
    context.fillStyle = ready ? READY : 'rgba(255,255,255,0.45)';
    context.fillText(tile.text ?? (ready ? 'Ready' : tile.timeLeft), x + 14, y + 156);
    // a dot per lane in its colour: filled = can be fought now, a ring = down or locked
    for (const [laneNumber, pip] of (tile.pips ?? []).entries()) {
      const [px, py] = [x + 22 + laneNumber * 18, y + 22];
      context.beginPath();
      context.arc(px, py, 6, 0, Math.PI * 2);
      context.fillStyle = 'rgba(0,0,0,0.55)';
      context.fill();
      context.beginPath();
      context.arc(px, py, pip.on ? 5 : 4, 0, Math.PI * 2);
      if (pip.on) { context.fillStyle = LANE_COLOR[pip.lane]; context.fill(); } else {
        context.strokeStyle = LANE_COLOR[pip.lane];
        context.globalAlpha = 0.6;
        context.lineWidth = 1.5;
        context.stroke();
        context.globalAlpha = 1;
      }
    }
    context.font = FONT(15);
    context.textAlign = 'right';
    if (tile.pay != null) {
      const text = fmt(tile.pay);
      let right = x + tileW - 14;
      if (tile.rejuv) { // a Rejuv drop (the Mid-Boss) goes at the far right, the souls just left of it
        context.drawImage(await image(path.join(ASSETS, 'shop', 'art', 'rejuv.png')), right - 22, y + 140, 22, 22);
        right -= 28;
      }
      context.font = FONT(16);
      context.fillStyle = SOULS;
      context.fillText(text, right, y + 156);
      drawSouls(context, souls, right - context.measureText(text).width - 16, y + 142, 18);
    } else {
      context.font = FONT(11);
      context.fillStyle = 'rgba(255,255,255,0.6)';
      context.fillText(tile.extra, x + tileW - 14, y + 156);
    }
    context.textAlign = 'left';
  }

  // ---- bottom band: this hour's bridge buff, and the Golden Statue buffs today ----
  const by = top + 2 * tileH + rowGap + 34;
  const bh = 88;
  const key = bridgeNow(now);
  const color = BRIDGE_COLOR[key];
  const lw = 372;
  panel(context, PAD, by, lw, bh);
  label(context, 'Bridge Buff This Hour', PAD, by - 8);
  contain(context, await image(path.join(FARM, 'bridge', `${key}.png`)), PAD + 12, by + 10, 68, 68);
  context.font = FONT(22);
  context.fillStyle = color;
  context.fillText(BRIDGE[key].name, PAD + 92, by + 36);
  context.font = FONT(14);
  context.fillStyle = 'rgba(255,255,255,0.6)';
  const mins = 60 - new Date(now).getUTCMinutes();
  context.fillText(`Changes in ${mins}m`, PAD + 92, by + 58);
  if (heldBridge.length) {
    context.fillStyle = READY;
    context.fillText(`You hold: ${heldBridge.map((scale) => BRIDGE[scale].name).join(', ')}`, PAD + 92, by + 77);
  }

  const rx = PAD + lw + 16;
  const rw = CARD_WIDTH - PAD - rx;
  panel(context, rx, by, rw, bh);
  label(context, 'Statue Buffs Today', rx, by - 8);
  const buffs = dailyBuffs(day);
  const size = 64;
  const startX = rx + (rw - (buffs.length * size + (buffs.length - 1) * 10)) / 2;
  for (const [index, scale] of buffs.entries()) contain(
    context,
    await image(path.join(FARM, 'buffs', `${scale}.png`)),
    startX + index * (size + 10),
    by + 12,
    size,
    size,
  );

  texture ??= grain(CARD_WIDTH, CARD_HEIGHT, 91, 90);
  grainAndVignette(context, CARD_WIDTH, CARD_HEIGHT, texture, { grainAlpha: 0.35, inner: 260, outer: 560, dark: 0.55 });
  return jpeg(canvas);
}

module.exports = { homeCard };
