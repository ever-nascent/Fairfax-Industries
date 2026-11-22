// Cuts the 12 chess pieces out of a screenshot of a starting-position board into assets/chess/<side><letter>.png
// (side w or b, letter p r n b q k) with a see-through background.
// Run: node tools/chess-pieces.js <screenshot.png>. The board must start at BOARD_X, BOARD_Y with 84 px squares.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const BOARD_X = 18;
const BOARD_Y = 5;
const SQUARE = 84;
const INSET = 2; // pixels cut off every side of a square, where the board's grid lines and rounded corners are
const EDGE_CLEAR = 3; // pixels wiped along every edge of a cut-out, where board shading and neighbours leak in
const PIECE_SIZE = SQUARE - INSET * 2;
const BACKGROUND_TOLERANCE = 28; // how far a pixel may be from the square's colour and still count as background
const FRINGE_BRIGHTNESS = 110; // an edge pixel brighter than this is a blend with the cream square, not outline
const FRINGE_PASSES = 3; // the fringe is at most this many pixels wide
const OUT = path.join(__dirname, '..', 'assets', 'chess');

// Where each piece stands in the screenshot: [file, rank row from the top]. White is shown with its own square.
const SPOTS = {
  br: [0, 0], bn: [1, 0], bb: [2, 0], bq: [3, 0], bk: [4, 0], bp: [0, 1],
  wr: [0, 7], wb: [2, 7], wq: [3, 7], wk: [4, 7], wn: [2, 5], wp: [0, 6],
};

const distance = (data, at, color) => Math.max(...[0, 1, 2].map((channel) => Math.abs(data[at + channel] - color[channel])));

// Makes every pixel connected to the square's edge and close to the square colour see-through.
function clearBackground(image) {
  const { data, width, height } = image;
  const colorAt = 3 * (width + 1) * 4; // a pixel just inside the corner
  const color = [data[colorAt], data[colorAt + 1], data[colorAt + 2]];
  const queue = [];
  const seen = new Uint8Array(width * height);
  const visit = (x, y) => {
    const place = y * width + x;
    if (seen[place] || distance(data, place * 4, color) > BACKGROUND_TOLERANCE) return;
    seen[place] = 1;
    queue.push(place);
  };
  for (let x = 0; x < width; x++) { visit(x, 0); visit(x, height - 1); }
  for (let y = 0; y < height; y++) { visit(0, y); visit(width - 1, y); }
  while (queue.length) {
    const place = queue.pop();
    const x = place % width;
    const y = Math.floor(place / width);
    data[place * 4 + 3] = 0;
    if (x > 0) visit(x - 1, y);
    if (x < width - 1) visit(x + 1, y);
    if (y > 0) visit(x, y - 1);
    if (y < height - 1) visit(x, y + 1);
  }
  wipeEdges(image);
  return trimFringe(image);
}

// Makes the light pixels along the piece's outer edge see-through. They are the outline blended with the square the
// piece was cut from, and show as a pale halo on a green square. The dark outline itself stops the trimming.
function trimFringe(image) {
  const { data, width, height } = image;
  const isClear = (x, y) => x < 0 || y < 0 || x >= width || y >= height || data[(y * width + x) * 4 + 3] === 0;
  const touchesClear = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([stepX, stepY]) => isClear(x + stepX, y + stepY));
  const brightnessAt = (at) => (data[at] + data[at + 1] + data[at + 2]) / 3;
  for (let pass = 0; pass < FRINGE_PASSES; pass++) {
    const fringe = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (data[at + 3] !== 0 && touchesClear(x, y) && brightnessAt(at) > FRINGE_BRIGHTNESS) fringe.push(at);
      }
    }
    fringe.forEach((at) => { data[at + 3] = 0; });
  }
  return image;
}

// Clears EDGE_CLEAR pixels along every side of the picture.
function wipeEdges({ data, width, height }) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isEdge = Math.min(x, y, width - 1 - x, height - 1 - y) < EDGE_CLEAR;
      if (isEdge) data[(y * width + x) * 4 + 3] = 0;
    }
  }
}

async function main() {
  const screenshot = await loadImage(process.argv[2]);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, [file, row]] of Object.entries(SPOTS)) {
    const canvas = createCanvas(PIECE_SIZE, PIECE_SIZE);
    const context = canvas.getContext('2d');
    const left = BOARD_X + file * SQUARE + INSET;
    const top = BOARD_Y + row * SQUARE + INSET;
    context.drawImage(screenshot, left, top, PIECE_SIZE, PIECE_SIZE, 0, 0, PIECE_SIZE, PIECE_SIZE);
    context.putImageData(clearBackground(context.getImageData(0, 0, PIECE_SIZE, PIECE_SIZE)), 0, 0);
    fs.writeFileSync(path.join(OUT, `${name}.png`), canvas.toBuffer('image/png'));
  }
  console.log(`Wrote ${Object.keys(SPOTS).length} pieces to ${OUT}`);
}

if (require.main === module) main();

module.exports = { trimFringe };
