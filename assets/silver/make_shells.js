// Draws Silver's 128 px emojis in the style of the in-game ability icons:
// flat, sharp, one colour on transparent.
// They are white, and the hearts are outlines. A lost heart is dim grey and cracked.
// Run: node assets/silver/make_shells.js
// It writes shell_live, a solid shell; shell_blank, a hollow hull; charge, an outline heart;
// and charge_lost, a dim cracked outline heart.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');

const EMOJI_SIZE = 128;
const WHITE = '#ffffff';
const DIM_GREY = '#6b6f76';
const HULL_OUTLINE = [[-18, -42], [-10, -54], [10, -54], [18, -42], [18, 20], [-18, 20]];
const HEART_OUTLINE = [
  [64, 114], [10, 60], [10, 36], [28, 16], [52, 16],
  [64, 30], [76, 16], [100, 16], [118, 36], [118, 60],
];

// Starts a closed path through the points. The caller fills or strokes it.
const tracePolygon = (context, points) => {
  context.beginPath();
  points.forEach(([x, y], pointIndex) => (
    pointIndex ? context.lineTo(x, y) : context.moveTo(x, y)
  ));
  context.closePath();
};

// Fills the polygon with the colour, or strokes a 9 px outline of it when isHollow is true.
const paintPolygon = (context, points, isHollow, color) => {
  tracePolygon(context, points);
  if (isHollow) {
    context.lineJoin = 'miter';
    context.lineWidth = 9;
    context.strokeStyle = color;
    context.stroke();
    return;
  }
  context.fillStyle = color;
  context.fill();
};

// Erases a rectangle back to transparent, then goes back to drawing normally.
const eraseRectangle = (context, x, y, width, height) => {
  context.globalCompositeOperation = 'destination-out';
  context.fillRect(x, y, width, height);
  context.globalCompositeOperation = 'source-over';
};

// Erases a jagged 8 px crack down the heart.
const eraseCrack = (context) => {
  context.globalCompositeOperation = 'destination-out';
  context.strokeStyle = '#000';
  context.lineWidth = 8;
  context.lineJoin = 'miter';
  context.beginPath();
  context.moveTo(64, 26);
  context.lineTo(52, 56);
  context.lineTo(74, 72);
  context.lineTo(60, 108);
  context.stroke();
};

// A white shell lying at 45 degrees: a solid one for live, a hollow hull for blank.
function drawShell(isHollow) {
  const canvas = createCanvas(EMOJI_SIZE, EMOJI_SIZE);
  const context = canvas.getContext('2d');
  context.translate(64, 64);
  context.rotate(Math.PI / 4);
  paintPolygon(context, HULL_OUTLINE, isHollow, WHITE);
  paintPolygon(context, [[-18, 27], [18, 27], [18, 43], [-18, 43]], false, WHITE); // base
  paintPolygon(context, [[-25, 47], [25, 47], [25, 57], [-25, 57]], false, WHITE); // rim
  if (!isHollow) eraseRectangle(context, -20, -37, 40, 4); // crimp line
  eraseRectangle(context, -30, 21, 60, 5); // gap between hull and base
  eraseRectangle(context, -30, 43.5, 60, 3); // gap between base and rim
  return canvas;
}

// An outline heart in the colour, cracked for a lost charge.
function drawHeart(color, isCracked) {
  const canvas = createCanvas(EMOJI_SIZE, EMOJI_SIZE);
  const context = canvas.getContext('2d');
  paintPolygon(context, HEART_OUTLINE, true, color);
  if (isCracked) eraseCrack(context);
  return canvas;
}

const EMOJIS = {
  shell_live:  drawShell(false),
  shell_blank: drawShell(true),
  charge:      drawHeart(WHITE, false),
  charge_lost: drawHeart(DIM_GREY, true),
};
for (const [emojiName, canvas] of Object.entries(EMOJIS)) {
  fs.writeFileSync(path.join(__dirname, `${emojiName}.png`), canvas.toBuffer('image/png'));
}
