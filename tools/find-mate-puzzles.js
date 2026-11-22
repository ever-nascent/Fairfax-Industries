// Looks for Find Mate puzzles: random small positions where White has exactly one way to mate in the chosen number of moves.
// Run: node tools/find-mate-puzzles.js <mate in 1, 2 or 3> <how many to find> [seed]. Prints one FEN per line.
// Copy the ones you like into src/utils/games/solomonPuzzles.js. test/solomon.test.js checks every puzzle there again.
const chess = require('../src/utils/games/chess');

const [mateIn = 2, wanted = 5, seed = Date.now()] = process.argv.slice(2).map(Number);
let randomState = seed % 2147483647 || 1;
const random = () => {
  randomState = (randomState * 48271) % 2147483647;
  return randomState / 2147483647;
};
const pick = (letters) => letters[Math.floor(random() * letters.length)];

const WHITE_EXTRAS = ['Q', 'R', 'R', 'B', 'N', 'P', 'P'];
const BLACK_EXTRAS = ['p', 'p', 'p', 'r', 'b', 'n', 'q'];

// A random position with both kings, White to move, or null when the pieces landed on top of each other or Black is in check.
function randomPosition() {
  const board = Array(64).fill('.');
  const free = () => Math.floor(random() * 64);
  const place = (letter) => {
    const square = free();
    const isPawn = letter.toUpperCase() === 'P';
    if (board[square] !== '.' || (isPawn && (chess.rowOf(square) === 0 || chess.rowOf(square) === 7))) return false;
    board[square] = letter;
    return true;
  };
  const pieces = ['K', 'k'];
  for (let count = 0; count < 2 + Math.floor(random() * 2); count++) pieces.push(pick(WHITE_EXTRAS));
  for (let count = 0; count < 2 + Math.floor(random() * 3); count++) pieces.push(pick(BLACK_EXTRAS));
  if (!pieces.every(place)) return null;
  const state = { board, turn: 'w', castling: '', ep: null };
  const blackToMove = { ...state, turn: 'b' };
  return chess.inCheck(blackToMove) ? null : state;
}

const found = [];
while (found.length < wanted) {
  const state = randomPosition();
  if (!state || chess.legalMoves(state).length < 4) continue;
  if (chess.mateDepth(state, mateIn) !== mateIn) continue;
  if (chess.mateMoves(state, mateIn).length !== 1) continue;
  found.push(chess.toFen(state));
  console.log(chess.toFen(state));
}
