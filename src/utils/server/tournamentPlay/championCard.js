// The champion banner posted when a tournament ends: the tournament, the word CHAMPIONS, the winning team and
// its players, in gold on a dark card.
const { createCanvas } = require('@napi-rs/canvas');
require('../../art'); // registers the Retail font
const { TEXT_FONT } = require('../../economy/rankCard');

const CARD_WIDTH = 920;
const CARD_HEIGHT = 340;
const CENTER_X = CARD_WIDTH / 2;
const CENTER_Y = CARD_HEIGHT / 2;
const TEXT_MAX_WIDTH = CARD_WIDTH - 120;
const RAY_COUNT = 24;
const GOLD = '#f1c40f';
const NAME_FONT_SIZES = [52, 44, 36, 30, 24];
const PLAYERS_FONT_SIZES = [22, 19, 16, 14];

// A soft gold glow in the middle with rays fanning out from it.
function drawBackdrop(context) {
  context.fillStyle = '#141518';
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const glow = context.createRadialGradient(CENTER_X, CENTER_Y, 20, CENTER_X, CENTER_Y, 460);
  glow.addColorStop(0, 'rgba(241, 196, 15, 0.30)');
  glow.addColorStop(1, 'rgba(241, 196, 15, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  context.save();
  context.translate(CENTER_X, CENTER_Y);
  context.fillStyle = 'rgba(241, 196, 15, 0.05)';
  for (let rayIndex = 0; rayIndex < RAY_COUNT; rayIndex++) {
    context.rotate((Math.PI * 2) / RAY_COUNT);
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(700, -26);
    context.lineTo(700, 26);
    context.fill();
  }
  context.restore();
}

// The double gold frame.
function drawFrame(context) {
  context.strokeStyle = GOLD;
  context.lineWidth = 3;
  context.strokeRect(14, 14, CARD_WIDTH - 28, CARD_HEIGHT - 28);
  context.lineWidth = 1;
  context.strokeRect(22, 22, CARD_WIDTH - 44, CARD_HEIGHT - 44);
}

// Sets the largest font from `sizes` that keeps `text` inside the card's text width. The smallest is the
// fallback, so a very long text is cut off by the card edge instead of shrinking forever.
function fitFont(context, text, sizes, fontOf) {
  const fittingSize = sizes.find((size) => {
    context.font = fontOf(size);
    return context.measureText(text).width <= TEXT_MAX_WIDTH;
  }) ?? sizes.at(-1);
  context.font = fontOf(fittingSize);
}

// The champion banner as PNG bytes. `playerNames` are display names, not mentions.
function renderChampionCard(tournamentName, teamName, playerNames) {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = canvas.getContext('2d');
  drawBackdrop(context);
  drawFrame(context);
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  context.fillStyle = '#fcf0da';
  fitFont(context, tournamentName.toUpperCase(), [22, 18, 15], (size) => `${size}px Retail`);
  context.fillText(tournamentName.toUpperCase(), CENTER_X, 62);

  context.fillStyle = GOLD;
  context.font = '58px Retail';
  context.fillText('CHAMPIONS', CENTER_X, 118);
  context.fillRect(CENTER_X - 200, 156, 400, 2);

  context.fillStyle = '#ffffff';
  fitFont(context, teamName, NAME_FONT_SIZES, (size) => `bold ${size}px ${TEXT_FONT}`);
  context.fillText(teamName, CENTER_X, 212);

  const playersLine = playerNames.join('  ·  ');
  context.fillStyle = '#c9ccd2';
  fitFont(context, playersLine, PLAYERS_FONT_SIZES, (size) => `${size}px ${TEXT_FONT}`);
  context.fillText(playersLine, CENTER_X, 272);
  return canvas.toBuffer('image/png');
}

module.exports = { renderChampionCard };
