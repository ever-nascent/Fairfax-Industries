// Draws the /rank card: the in-game level flask, name, level, souls and a big XP bar.
// Flask colours and shape were sampled/traced from a Deadlock screenshot; fonts are the game's
// Retail and Radiance, from deadlock.wiki.
const { createCanvas } = require('@napi-rs/canvas');
const { loadSouls } = require('../art'); // also registers the Radiance + Retail fonts
const { fmt } = require('../format');
// Names can hold characters the game fonts lack; fall back to system fonts for those.
// Windows fonts first, since the bot runs on Windows, then common Linux ones in case it moves
// to a Linux host.
const TEXT_FONT = [
  'Radiance',
  '"Segoe UI"', '"Yu Gothic"', '"Malgun Gothic"', '"Segoe UI Emoji"', '"Segoe UI Symbol"',
  '"Noto Sans"', '"Noto Sans CJK JP"', '"Noto Sans CJK KR"', '"WenQuanYi Zen Hei"',
  '"Noto Color Emoji"', '"DejaVu Sans"',
  'sans-serif',
].join(', ');

const CARD_WIDTH = 1000;
const CARD_HEIGHT = 300;
const COLORS = {
  bg: '#131a18',
  outline: '#0b1403',
  empty: '#2b2b2b',
  liquid: '#6aa98a',
  digit: '#fcf0da',
  glow: '#21392c',
  souls: '#abffe3', // colour of the in-game souls icon
  text: '#fcf0da',
  muted: '#8fa39b',
};
const MEDAL = ['#e8c267', '#c9d1d4', '#c98a5a']; // gold, silver, bronze
const LEADERBOARD_HEADER_HEIGHT = 130;
const LEADERBOARD_ROW_HEIGHT = 84;

// Flask neck, in units of the outer radius, with the centre at 0,0. NECK is the outer edge of
// the black outline; NECK_IN is where the grey starts. NECK_IN opens into the body, like in-game.
const NECK = [[-1.184, -0.702], [-0.592, -1.217], [-0.372, -1.054], [-0.372, -0.507], [-1.034, -0.507]];
const NECK_IN = [
  [-1.034, -0.673], [-0.596, -1.049], [-0.563, -0.948], [-0.462, -0.758],
  [0, 0], [-0.765, -0.489], [-0.865, -0.646],
];

// Starts a new path shaped like the flask: a circle of `bodyRadius` plus the neck points,
// which are scaled by `outerRadius` so the inner and outer neck line up.
function traceFlaskPath(context, x, y, bodyRadius, outerRadius, neckPoints) {
  context.beginPath();
  context.arc(x, y, bodyRadius, 0, Math.PI * 2);
  context.moveTo(x + neckPoints[0][0] * outerRadius, y + neckPoints[0][1] * outerRadius);
  for (const [unitX, unitY] of neckPoints.slice(1)) {
    context.lineTo(x + unitX * outerRadius, y + unitY * outerRadius);
  }
  context.closePath();
}

// The black outline and the empty grey inside.
function drawFlaskShell(context, x, y, radius, outlineThickness) {
  traceFlaskPath(context, x, y, radius, radius, NECK);
  context.fillStyle = context.strokeStyle = COLORS.outline;
  context.fill();
  context.lineWidth = 0.05 * radius;
  context.lineJoin = 'round';
  context.stroke();
  traceFlaskPath(context, x, y, radius - outlineThickness, radius, NECK_IN);
  context.fillStyle = COLORS.empty;
  context.fill();
}

// Liquid: a flat line rising from the bottom of the body to the top of the spout.
function drawFlaskLiquid(context, x, y, radius, outlineThickness, fill, liquidColor) {
  context.save();
  traceFlaskPath(context, x, y, radius - outlineThickness, radius, NECK_IN);
  context.clip();
  context.fillStyle = liquidColor;
  const bottom = y + radius - outlineThickness;
  const top = y - 1.049 * radius; // highest point of NECK_IN
  context.fillRect(x - 2 * radius, bottom - (bottom - top) * fill, 4 * radius, 4 * radius);
  context.restore();
}

// Level number: cream, with a dark soft glow behind it. Sized to the in-game proportions.
// The glow is drawn three times over to make it stronger.
function drawLevelNumber(context, x, y, radius, level, glowColor) {
  const levelText = String(level);
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.font = '100px Retail';
  const probeMetrics = context.measureText(levelText);
  const probeHeight = probeMetrics.actualBoundingBoxAscent + probeMetrics.actualBoundingBoxDescent;
  const fontSize = 100 * Math.min((0.73 * radius) / probeHeight, (1.25 * radius) / probeMetrics.width);
  context.font = `${fontSize}px Retail`;
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = context.measureText(levelText);
  const centerToBaseline = (actualBoundingBoxAscent - actualBoundingBoxDescent) / 2;
  const baseline = y + 0.03 * radius + centerToBaseline;
  context.save();
  context.shadowColor = glowColor;
  context.shadowBlur = 0.3 * radius;
  context.fillStyle = glowColor;
  for (let glowPass = 0; glowPass < 3; glowPass++) context.fillText(levelText, x, baseline);
  context.restore();
  context.fillStyle = COLORS.digit;
  context.fillText(levelText, x, baseline);
}

// Draws the in-game level flask centred on x, y, `radius` being its outer radius.
// `fill` 0..1 = how far the liquid is up the flask: XP progress into the current level.
// The last argument, { liquid, glow }, swaps the liquid and glow colours for hero cards.
function drawFlask(context, x, y, radius, level, fill, { liquid = COLORS.liquid, glow = COLORS.glow } = {}) {
  const outlineThickness = 0.135 * radius;
  drawFlaskShell(context, x, y, radius, outlineThickness);
  drawFlaskLiquid(context, x, y, radius, outlineThickness, fill, liquid);
  drawLevelNumber(context, x, y, radius, level, glow);
}

// Shrinks `text` with an ellipsis until it fits `maxWidth` in the current font.
function fit(context, text, maxWidth) {
  if (context.measureText(text).width <= maxWidth) return text;
  const characters = [...text];
  while (characters.length > 1 && context.measureText(characters.join('') + '…').width > maxWidth) {
    characters.pop();
  }
  return characters.join('') + '…';
}

// '#rrggbb' to its [red, green, blue] channels, 0 to 255.
const hexToRgb = (hexColor) => [1, 3, 5].map((start) => parseInt(hexColor.slice(start, start + 2), 16));

// Blends `fromColor` towards `toColor` by `amount`, 0 to 1. Both are '#rrggbb'.
// Returns an 'rgb(r,g,b)' string.
function mixColors(fromColor, toColor, amount) {
  const toChannels = hexToRgb(toColor);
  const blended = hexToRgb(fromColor).map(
    (channel, channelIndex) => Math.round(channel + (toChannels[channelIndex] - channel) * amount),
  );
  return `rgb(${blended.join(',')})`;
}

// Clips the canvas to a rounded card `height` tall and fills it with `color`.
function fillCardBackground(context, height, color) {
  context.beginPath();
  context.roundRect(0, 0, CARD_WIDTH, height, 24);
  context.clip();
  context.fillStyle = color;
  context.fillRect(0, 0, CARD_WIDTH, height);
}

// Big faded souls mark, `width` wide with its top left corner at x, y.
function drawFadedSoulsMark(context, soulsIcon, x, y, width) {
  context.globalAlpha = 0.06;
  context.drawImage(soulsIcon, x, y, width, width * (soulsIcon.height / soulsIcon.width));
  context.globalAlpha = 1;
}

// Hero art on the right, fading out towards the text on the left and the XP bar below.
// A full render fills the card's height; a chat icon sits smaller. The icon is a stand-in until
// renders are downloaded.
function drawHeroArt(context, { image, isRender }) {
  const layer = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const layerContext = layer.getContext('2d');
  const artHeight = isRender ? CARD_HEIGHT * 1.15 : 190;
  const artWidth = artHeight * (image.width / image.height);
  const artX = isRender ? CARD_WIDTH - artWidth - 10 : CARD_WIDTH - artWidth - 70;
  layerContext.drawImage(image, artX, isRender ? 0 : 18, artWidth, artHeight);
  layerContext.globalCompositeOperation = 'destination-in';
  const fadeStart = Math.max(artX, 560);
  const sideFade = layerContext.createLinearGradient(fadeStart, 0, fadeStart + 140, 0);
  sideFade.addColorStop(0, 'rgba(0,0,0,0)');
  sideFade.addColorStop(1, 'rgba(0,0,0,1)');
  layerContext.fillStyle = sideFade;
  layerContext.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const bottomFade = layerContext.createLinearGradient(0, 190, 0, CARD_HEIGHT);
  bottomFade.addColorStop(0, 'rgba(0,0,0,1)');
  bottomFade.addColorStop(1, 'rgba(0,0,0,0.35)');
  layerContext.fillStyle = bottomFade;
  layerContext.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  context.drawImage(layer, 0, 0);
}

// Soft glow of the hero's colour behind the art, then the art.
function drawHeroBackdrop(context, hero, accent) {
  const glow = context.createRadialGradient(CARD_WIDTH - 170, 110, 20, CARD_WIDTH - 170, 110, 420);
  glow.addColorStop(0, mixColors(COLORS.bg, accent, 0.35));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawHeroArt(context, hero);
}

// The member's name, and under it their level and their rank when they have one.
function drawNameAndLevel(context, { name, level, position }, levelColor) {
  context.textAlign = 'left';
  context.fillStyle = COLORS.text;
  context.font = `46px ${TEXT_FONT}`;
  context.fillText(fit(context, name, 480), 225, 100);
  context.fillStyle = levelColor;
  context.font = `26px ${TEXT_FONT}`;
  context.fillText(`LEVEL ${level}${position ? `  ·  RANK #${fmt(position)}` : ''}`, 227, 138);
}

// Souls, laid out like the in-game "$0 ITEM VALUE".
function drawSoulsLine(context, soulsIcon, souls) {
  const soulsAmount = fmt(souls);
  context.drawImage(soulsIcon, 227, 160, 22, 38);
  context.fillStyle = COLORS.souls;
  context.font = '40px Retail';
  context.fillText(soulsAmount, 257, 195);
  const soulsWidth = context.measureText(soulsAmount).width;
  context.font = '20px Retail';
  context.fillText('SOULS', 265 + soulsWidth, 194);
}

// The XP bar along the bottom: a dark track filled `fill` of the way, 0 to 1, in `color`,
// with `labelText` on the right.
function drawXpBar(context, fill, color, labelText) {
  const barX = 40;
  const barY = 225;
  const barWidth = CARD_WIDTH - 80;
  const barHeight = 34;
  context.fillStyle = 'rgba(10,14,13,0.85)';
  context.beginPath();
  context.roundRect(barX, barY, barWidth, barHeight, barHeight / 2);
  context.fill();
  if (fill > 0) {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(
      barX + 4,
      barY + 4,
      Math.max(barHeight - 8, (barWidth - 8) * fill),
      barHeight - 8,
      (barHeight - 8) / 2,
    );
    context.fill();
  }
  context.fillStyle = COLORS.text;
  context.font = `20px ${TEXT_FONT}`;
  context.textAlign = 'right';
  context.fillText(labelText, barX + barWidth - 16, barY + 24);
}

// Draws a member's /rank card and returns it as a PNG buffer. `into` is their XP into this level
// and `need` is the XP this level takes. `position` is optional: their rank among members by XP.
// `hero` is optional too: { image, isRender, color }, from heroes.heroArt, turns it into that
// hero's card, with the hero's art and their colour on the XP bar, flask liquid, background tint
// and text accents.
async function renderRankCard({ name, level, into, need, souls, maxLevel, hero, position }) {
  const soulsIcon = await loadSouls();
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = canvas.getContext('2d');
  const accent = hero?.color ?? COLORS.liquid;
  const flaskColors = hero ? { liquid: accent, glow: mixColors(accent, '#000000', 0.75) } : {};
  const isMaxLevel = level >= maxLevel;
  const xpFill = isMaxLevel ? 1 : into / need;

  fillCardBackground(context, CARD_HEIGHT, hero ? mixColors(COLORS.bg, accent, 0.1) : COLORS.bg);
  if (hero) drawHeroBackdrop(context, hero, accent);
  else drawFadedSoulsMark(context, soulsIcon, CARD_WIDTH - 230, 25, 145);
  drawFlask(context, 130, 142, 80, level, xpFill, flaskColors);
  const levelColor = hero ? mixColors(accent, '#ffffff', 0.25) : COLORS.muted;
  drawNameAndLevel(context, { name, level, position }, levelColor);
  drawSoulsLine(context, soulsIcon, souls);
  drawXpBar(context, xpFill, accent, isMaxLevel ? 'MAX LEVEL' : `${fmt(into)} / ${fmt(need)} XP`);

  return canvas.toBuffer('image/png');
}

// The leaderboard's title, and under it the server name and what the board ranks by.
function drawLeaderboardTitle(context, serverName, rowCount, rankedBy) {
  context.textAlign = 'left';
  context.fillStyle = COLORS.text;
  context.font = `52px ${TEXT_FONT}`;
  context.fillText(rankedBy === 'xp' ? 'XP LEADERBOARD' : 'SOULS LEADERBOARD', 40, 72);
  context.fillStyle = COLORS.muted;
  context.font = `22px ${TEXT_FONT}`;
  const subtitle = `${serverName.toUpperCase()}  ·  TOP ${rowCount} BY ${rankedBy.toUpperCase()}`;
  context.fillText(fit(context, subtitle, CARD_WIDTH - 300), 42, 106);
}

// A row's striped background, with a medal-coloured edge on the left for the top three.
function drawRowBackground(context, rowTop, rowIndex) {
  context.fillStyle = rowIndex % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.05)';
  context.beginPath();
  context.roundRect(24, rowTop + 4, CARD_WIDTH - 48, LEADERBOARD_ROW_HEIGHT - 8, 12);
  context.fill();
  if (rowIndex >= 3) return;
  context.fillStyle = MEDAL[rowIndex];
  context.beginPath();
  context.roundRect(24, rowTop + 4, 6, LEADERBOARD_ROW_HEIGHT - 8, [12, 0, 0, 12]);
  context.fill();
}

// The ranked value on the right, like the in-game "$0 ITEM VALUE".
// A souls board puts the souls icon in front.
function drawRankedAmount(context, soulsIcon, row, rowMiddle, rankedBy) {
  const isXpBoard = rankedBy === 'xp';
  const unitLabel = isXpBoard ? 'XP' : 'SOULS';
  const amountText = fmt(isXpBoard ? row.xp : row.souls);
  context.textAlign = 'right';
  context.fillStyle = COLORS.souls;
  context.font = '20px Retail';
  const unitWidth = context.measureText(unitLabel).width;
  context.fillText(unitLabel, CARD_WIDTH - 56, rowMiddle + 12);
  context.font = '36px Retail';
  const amountWidth = context.measureText(amountText).width;
  context.fillText(amountText, CARD_WIDTH - 64 - unitWidth, rowMiddle + 12);
  if (!isXpBoard) {
    context.drawImage(soulsIcon, CARD_WIDTH - 64 - unitWidth - amountWidth - 28, rowMiddle - 16, 18, 32);
  }
}

// One leaderboard row: its place number, flask, name, level and the ranked XP or souls.
function drawLeaderboardRow(context, soulsIcon, row, rowIndex, rankedBy) {
  const rowTop = LEADERBOARD_HEADER_HEIGHT + rowIndex * LEADERBOARD_ROW_HEIGHT;
  const rowMiddle = rowTop + LEADERBOARD_ROW_HEIGHT / 2;
  drawRowBackground(context, rowTop, rowIndex);

  context.textAlign = 'center';
  context.fillStyle = rowIndex < 3 ? MEDAL[rowIndex] : COLORS.muted;
  context.font = '40px Retail';
  context.fillText(String(rowIndex + 1), 78, rowMiddle + 14);

  drawFlask(context, 150, rowMiddle + 4, 27, row.level, row.fill);

  context.textAlign = 'left';
  context.fillStyle = COLORS.text;
  context.font = `32px ${TEXT_FONT}`;
  context.fillText(fit(context, row.name, 440), 200, rowMiddle + 2);
  context.fillStyle = COLORS.muted;
  context.font = `18px ${TEXT_FONT}`;
  context.fillText(`LEVEL ${row.level}`, 202, rowMiddle + 26);

  drawRankedAmount(context, soulsIcon, row, rowMiddle, rankedBy);
}

// Leaderboard image in the same style, as a PNG buffer. rows: [{ name, level, fill, xp, souls }],
// best first, with fill from 0 to 1. `rankedBy` is 'xp' or 'souls'.
async function renderLeaderboard(serverName, rows, rankedBy = 'xp') {
  const soulsIcon = await loadSouls();
  const boardHeight = LEADERBOARD_HEADER_HEIGHT + rows.length * LEADERBOARD_ROW_HEIGHT + 24;
  const canvas = createCanvas(CARD_WIDTH, boardHeight);
  const context = canvas.getContext('2d');

  fillCardBackground(context, boardHeight, COLORS.bg);
  drawFadedSoulsMark(context, soulsIcon, CARD_WIDTH - 200, 12, 110);
  drawLeaderboardTitle(context, serverName, rows.length, rankedBy);
  rows.forEach((row, rowIndex) => drawLeaderboardRow(context, soulsIcon, row, rowIndex, rankedBy));

  return canvas.toBuffer('image/png');
}

// Embed colour as a number from a '#rrggbb' string. CARD_COLOR is a plain card's, the flask liquid;
// hero cards pass the hero's colour.
const cardColor = (hexColor) => parseInt(hexColor.slice(1), 16);
const CARD_COLOR = cardColor(COLORS.liquid);

module.exports = { renderRankCard, renderLeaderboard, drawFlask, fit, TEXT_FONT, CARD_COLOR, cardColor };
