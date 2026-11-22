// The chessboard picture for Solomon's Find Mate: green and cream squares, the cartoon pieces from assets/chess, and a
// yellow tint on the squares of the last move. White is always at the bottom.
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS } = require('../art');

const SQUARE = 64;
const SIZE = SQUARE * 8;
const LIGHT = '#ebecd0';
const DARK = '#739552';
const LAST_MOVE_TINT = 'rgba(255, 235, 59, 0.45)';
const FILES = 'abcdefgh';

let sprites = null;
// The 12 piece pictures by name: wp wr wn wb wq wk and bp br bn bb bq bk.
async function loadSprites() {
  if (sprites) return sprites;
  const names = ['w', 'b'].flatMap((side) => ['p', 'r', 'n', 'b', 'q', 'k'].map((kind) => `${side}${kind}`));
  const loaded = await Promise.all(names.map((name) => loadImage(path.join(ASSETS, 'chess', `${name}.png`))));
  sprites = Object.fromEntries(names.map((name, position) => [name, loaded[position]]));
  return sprites;
}

const spriteNameOf = (piece) => `${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toLowerCase()}`;

// Draws the rank number in a square's top-left corner and the file letter in its bottom-right, in the other colour.
function drawCoordinates(context, file, row, isLight) {
  context.font = 'bold 13px sans-serif';
  context.fillStyle = isLight ? DARK : LIGHT;
  if (file === 0) context.fillText(String(8 - row), file * SQUARE + 4, row * SQUARE + 15);
  if (row === 7) context.fillText(FILES[file], file * SQUARE + SQUARE - 12, row * SQUARE + SQUARE - 6);
}

// The position `state` (see chess.js) as a PNG buffer. `lastMove`: [from square, to square] to tint, or null.
async function renderBoard(state, lastMove = null) {
  const pieceImages = await loadSprites();
  const canvas = createCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d');
  context.beginPath();
  context.roundRect(0, 0, SIZE, SIZE, 8);
  context.clip();
  for (let row = 0; row < 8; row++) {
    for (let file = 0; file < 8; file++) {
      const isLight = (row + file) % 2 === 0;
      context.fillStyle = isLight ? LIGHT : DARK;
      context.fillRect(file * SQUARE, row * SQUARE, SQUARE, SQUARE);
      if (lastMove?.includes(row * 8 + file)) {
        context.fillStyle = LAST_MOVE_TINT;
        context.fillRect(file * SQUARE, row * SQUARE, SQUARE, SQUARE);
      }
      drawCoordinates(context, file, row, isLight);
    }
  }
  state.board.forEach((piece, square) => {
    if (piece === '.') return;
    const file = square % 8;
    const row = Math.floor(square / 8);
    context.drawImage(pieceImages[spriteNameOf(piece)], file * SQUARE, row * SQUARE, SQUARE, SQUARE);
  });
  return canvas.toBuffer('image/png');
}

module.exports = { renderBoard };
