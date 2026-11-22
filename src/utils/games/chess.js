// A small chess rules engine for Solomon's Find Mate: reads and writes positions, makes the legal moves, writes and
// reads moves in chess notation (SAN, like Nf3 or Qxf7#), and checks whether a side can force checkmate.
// It knows no draws by repetition or the 50-move rule, which a mate puzzle never reaches.
// A position (state): { board: 64 letters, turn: 'w' | 'b', castling: 'KQkq' letters, ep: en passant square index | null }.
// The board runs from a8 (index 0) to h1 (index 63). White pieces are upper case, black lower case, '.' is empty.

const FILES = 'abcdefgh';
const KNIGHT_STEPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_LINES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_LINES = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const PROMOTIONS = ['Q', 'R', 'B', 'N'];

const fileOf = (square) => square % 8;
const rowOf = (square) => Math.floor(square / 8); // 0 is rank 8
const squareName = (square) => `${FILES[fileOf(square)]}${8 - rowOf(square)}`;
const squareIndex = (name) => (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]);
const isWhitePiece = (piece) => piece !== '.' && piece === piece.toUpperCase();
const sideOfPiece = (piece) => (isWhitePiece(piece) ? 'w' : 'b');
const opposite = (side) => (side === 'w' ? 'b' : 'w');
const isOn = (file, row) => file >= 0 && file < 8 && row >= 0 && row < 8;

// The position a FEN text describes. Only the first four fields are read.
function parseFen(fen) {
  const [placement, turn, castling = '-', ep = '-'] = fen.trim().split(/\s+/);
  const board = placement
    .split('/')
    .flatMap((row) => [...row].flatMap((letter) => (/\d/.test(letter) ? Array(Number(letter)).fill('.') : [letter])));
  return { board, turn, castling: castling === '-' ? '' : castling, ep: ep === '-' ? null : squareIndex(ep) };
}

// A position as FEN text, with the move counters left at 0 and 1.
function toFen(state) {
  const rows = [];
  for (let row = 0; row < 8; row++) {
    const letters = state.board.slice(row * 8, row * 8 + 8).join('');
    rows.push(letters.replace(/\.+/g, (blanks) => blanks.length));
  }
  const ep = state.ep === null ? '-' : squareName(state.ep);
  return `${rows.join('/')} ${state.turn} ${state.castling || '-'} ${ep} 0 1`;
}

// Is `square` attacked by a piece of side `bySide`?
function isAttacked(board, square, bySide) {
  const file = fileOf(square);
  const row = rowOf(square);
  const own = (letter) => (bySide === 'w' ? letter : letter.toLowerCase());
  const pieceAt = (stepFile, stepRow) => (isOn(stepFile, stepRow) ? board[stepRow * 8 + stepFile] : '.');
  const pawnRow = bySide === 'w' ? row + 1 : row - 1; // a white pawn attacks up the board, so it sits one row below
  if ([-1, 1].some((side) => pieceAt(file + side, pawnRow) === own('P'))) return true;
  if (KNIGHT_STEPS.some(([stepFile, stepRow]) => pieceAt(file + stepFile, row + stepRow) === own('N'))) return true;
  if (KING_STEPS.some(([stepFile, stepRow]) => pieceAt(file + stepFile, row + stepRow) === own('K'))) return true;
  const slidesFrom = (lines, sliders) => lines.some(([stepFile, stepRow]) => {
    let nextFile = file + stepFile;
    let nextRow = row + stepRow;
    while (isOn(nextFile, nextRow) && board[nextRow * 8 + nextFile] === '.') {
      nextFile += stepFile;
      nextRow += stepRow;
    }
    return isOn(nextFile, nextRow) && sliders.includes(board[nextRow * 8 + nextFile]);
  });
  return slidesFrom(ROOK_LINES, [own('R'), own('Q')]) || slidesFrom(BISHOP_LINES, [own('B'), own('Q')]);
}

const kingSquare = (board, side) => board.indexOf(side === 'w' ? 'K' : 'k');
const inCheck = (state) => isAttacked(state.board, kingSquare(state.board, state.turn), opposite(state.turn));

const makeMove = (state, from, to, extra = {}) => ({
  from, to, piece: state.board[from], captured: state.board[to], promotion: '', kind: 'normal', ...extra,
});

// Pawn moves of the pawn on `from`, promotions included.
function pawnMoves(state, from) {
  const side = sideOfPiece(state.board[from]);
  const forward = side === 'w' ? -1 : 1;
  const startRow = side === 'w' ? 6 : 1;
  const lastRow = side === 'w' ? 0 : 7;
  const file = fileOf(from);
  const row = rowOf(from);
  const moves = [];
  const add = (to, extra) => {
    if (rowOf(to) !== lastRow) return moves.push(makeMove(state, from, to, extra));
    return PROMOTIONS.forEach((promotion) => moves.push(makeMove(state, from, to, { ...extra, promotion })));
  };
  const ahead = (row + forward) * 8 + file;
  if (state.board[ahead] === '.') {
    add(ahead);
    const twoAhead = (row + 2 * forward) * 8 + file;
    if (row === startRow && state.board[twoAhead] === '.') moves.push(makeMove(state, from, twoAhead, { kind: 'double' }));
  }
  for (const side2 of [-1, 1]) {
    if (!isOn(file + side2, row + forward)) continue;
    const target = (row + forward) * 8 + file + side2;
    const targetPiece = state.board[target];
    if (targetPiece !== '.' && sideOfPiece(targetPiece) !== side) add(target);
    if (target === state.ep) moves.push(makeMove(state, from, target, { kind: 'ep', captured: side === 'w' ? 'p' : 'P' }));
  }
  return moves;
}

// Castling moves for `side`: the king and rook are home, the squares between are empty and the king crosses none that are attacked.
function castlingMoves(state, side) {
  const homeRow = side === 'w' ? 7 : 0;
  const king = homeRow * 8 + 4;
  const enemy = opposite(side);
  const letter = (rights) => (side === 'w' ? rights : rights.toLowerCase());
  if (state.board[king] !== letter('K') || isAttacked(state.board, king, enemy)) return [];
  const ways = [
    { right: 'K', kind: 'castleK', rook: homeRow * 8 + 7, empty: [5, 6], crossed: [5, 6], to: 6 },
    { right: 'Q', kind: 'castleQ', rook: homeRow * 8, empty: [1, 2, 3], crossed: [3, 2], to: 2 },
  ];
  return ways
    .filter((way) => state.castling.includes(letter(way.right)) && state.board[way.rook] === letter('R'))
    .filter((way) => way.empty.every((file) => state.board[homeRow * 8 + file] === '.'))
    .filter((way) => way.crossed.every((file) => !isAttacked(state.board, homeRow * 8 + file, enemy)))
    .map((way) => makeMove(state, king, homeRow * 8 + way.to, { kind: way.kind }));
}

// Every move of the side to move, before checking that its own king is safe.
function pseudoMoves(state) {
  const moves = [];
  state.board.forEach((piece, from) => {
    if (piece === '.' || sideOfPiece(piece) !== state.turn) return;
    const kind = piece.toUpperCase();
    if (kind === 'P') return moves.push(...pawnMoves(state, from));
    const file = fileOf(from);
    const row = rowOf(from);
    const canLand = (to) => state.board[to] === '.' || sideOfPiece(state.board[to]) !== state.turn;
    if (kind === 'N' || kind === 'K') {
      const steps = kind === 'N' ? KNIGHT_STEPS : KING_STEPS;
      steps.filter(([stepFile, stepRow]) => isOn(file + stepFile, row + stepRow))
        .map(([stepFile, stepRow]) => (row + stepRow) * 8 + file + stepFile)
        .filter(canLand)
        .forEach((to) => moves.push(makeMove(state, from, to)));
      return null;
    }
    const lines = kind === 'R' ? ROOK_LINES : kind === 'B' ? BISHOP_LINES : [...ROOK_LINES, ...BISHOP_LINES];
    for (const [stepFile, stepRow] of lines) {
      let nextFile = file + stepFile;
      let nextRow = row + stepRow;
      while (isOn(nextFile, nextRow) && canLand(nextRow * 8 + nextFile)) {
        const to = nextRow * 8 + nextFile;
        moves.push(makeMove(state, from, to));
        if (state.board[to] !== '.') break;
        nextFile += stepFile;
        nextRow += stepRow;
      }
    }
    return null;
  });
  return [...moves, ...castlingMoves(state, state.turn)];
}

// The position after `move`.
function applyMove(state, move) {
  const board = [...state.board];
  const side = state.turn;
  board[move.from] = '.';
  board[move.to] = move.promotion ? (side === 'w' ? move.promotion : move.promotion.toLowerCase()) : move.piece;
  if (move.kind === 'ep') board[rowOf(move.from) * 8 + fileOf(move.to)] = '.';
  if (move.kind === 'castleK') Object.assign(board, { [move.to - 1]: board[move.to + 1], [move.to + 1]: '.' });
  if (move.kind === 'castleQ') Object.assign(board, { [move.to + 1]: board[move.to - 2], [move.to - 2]: '.' });
  const lostRights = [];
  if (move.piece.toUpperCase() === 'K') lostRights.push(...(side === 'w' ? 'KQ' : 'kq'));
  const cornerRights = { 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };
  for (const square of [move.from, move.to]) if (cornerRights[square]) lostRights.push(cornerRights[square]);
  const castling = [...state.castling].filter((right) => !lostRights.includes(right)).join('');
  const ep = move.kind === 'double' ? (move.from + move.to) / 2 : null;
  return { board, turn: opposite(side), castling, ep };
}

// Every legal move of the side to move.
function legalMoves(state) {
  return pseudoMoves(state).filter((move) => {
    const next = applyMove(state, move);
    return !isAttacked(next.board, kingSquare(next.board, state.turn), next.turn);
  });
}

const isCheckmate = (state) => inCheck(state) && legalMoves(state).length === 0;

// ---- chess notation -------------------------------------------------------------------------------------------------

// `move` written in chess notation, for the position `state`. `legal` can be passed in when it is already known.
function sanOf(state, move, legal = legalMoves(state)) {
  const letter = move.piece.toUpperCase();
  const isCapture = move.captured !== '.';
  let text;
  if (move.kind === 'castleK') text = 'O-O';
  else if (move.kind === 'castleQ') text = 'O-O-O';
  else if (letter === 'P') {
    const promotion = move.promotion ? `=${move.promotion}` : '';
    text = `${isCapture ? `${FILES[fileOf(move.from)]}x` : ''}${squareName(move.to)}${promotion}`;
  } else {
    text = `${letter}${disambiguation(move, legal)}${isCapture ? 'x' : ''}${squareName(move.to)}`;
  }
  const next = applyMove(state, move);
  if (!inCheck(next)) return text;
  return `${text}${legalMoves(next).length ? '+' : '#'}`;
}

// The file, rank or square that tells apart two pieces of one kind that can reach the same square.
function disambiguation(move, legal) {
  const rivals = legal.filter((other) => other.from !== move.from && other.piece === move.piece && other.to === move.to);
  if (!rivals.length) return '';
  const sharesFile = rivals.some((other) => fileOf(other.from) === fileOf(move.from));
  const sharesRow = rivals.some((other) => rowOf(other.from) === rowOf(move.from));
  if (!sharesFile) return FILES[fileOf(move.from)];
  if (!sharesRow) return String(8 - rowOf(move.from));
  return squareName(move.from);
}

const withoutMarks = (text) => text.replace(/[+#!?\s]/g, '').replace(/0/g, 'O');
// A looser spelling for a second try: upper or lower case, and no x, = or dashes.
const loosely = (text) => withoutMarks(text).toLowerCase().replace(/[x=-]/g, '');

// The legal move a typed text means, or null when it is no legal move here, or fits more than one.
// The check marks are optional. A first try needs the exact spelling; a second try ignores case, x, = and dashes.
function parseSan(state, typed) {
  const legal = legalMoves(state);
  const writings = legal.map((move) => ({ move, san: sanOf(state, move, legal) }));
  const exact = writings.filter(({ san }) => withoutMarks(san) === withoutMarks(typed));
  if (exact.length === 1) return exact[0].move;
  const loose = writings.filter(({ san }) => loosely(san) === loosely(typed));
  return loose.length === 1 ? loose[0].move : null;
}

// ---- mate search ----------------------------------------------------------------------------------------------------

// The side to move in `state` is checkmated, or it can answer every reply with a mate within `moves` more of its own
// moves. `state` is the position right after the attacker's move; `moves` counts that move.
function isMatedWithin(state, moves) {
  const replies = legalMoves(state);
  if (!replies.length) return inCheck(state);
  if (moves <= 1) return false;
  return replies.every((reply) => canMateWithin(applyMove(state, reply), moves - 1));
}

// Can the side to move force checkmate within `moves` of its own moves?
const canMateWithin = (state, moves) => legalMoves(state).some((move) => isMatedWithin(applyMove(state, move), moves));

// How many moves the side to move needs to force mate, up to `limit`, or null when it cannot within that.
function mateDepth(state, limit) {
  for (let moves = 1; moves <= limit; moves++) if (canMateWithin(state, moves)) return moves;
  return null;
}

// Every first move that mates within `moves` moves.
const mateMoves = (state, moves) => legalMoves(state).filter((move) => isMatedWithin(applyMove(state, move), moves));

// The reply that holds out longest against a mate within `moves` moves: the defender's best try.
function bestDefence(state, moves) {
  const replies = legalMoves(state);
  const depthAfter = (reply) => mateDepth(applyMove(state, reply), moves - 1) ?? moves;
  return replies.reduce((best, reply) => (depthAfter(reply) > depthAfter(best) ? reply : best), replies[0]);
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

module.exports = {
  START_FEN, parseFen, toFen, legalMoves, applyMove, inCheck, isCheckmate, sanOf, parseSan,
  isMatedWithin, canMateWithin, mateDepth, mateMoves, bestDefence, squareName, squareIndex, fileOf, rowOf,
};
