// Run: node --test. Find Mate (Solomon's chess puzzles): the chess rules, notation, the mate search, every puzzle, and a game
// from bet to payout. Throwaway data folder, never the live data/.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const { getStore } = require('../src/storage');
const { getUser } = require('../src/utils/economy/xp');
const { expireGames } = require('../src/utils/games/casino');
const chess = require('../src/utils/games/chess');
const solomon = require('../src/utils/games/solomon');
const { PUZZLES } = require('../src/utils/games/solomonPuzzles');
const { renderBoard } = require('../src/utils/games/solomonBoard');
const { findComponentRoute } = require('../src/components');

const BET = 1000;
const START = 100_000;
const MATE_IN = { easy: 1, medium: 2, hard: 3 };
const BACK_RANK = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
const fund = (id) => getStore('xp').set(id, { xp: 0, level: 0, souls: START });
const souls = async (id) => (await getUser(id)).souls;
const idOf = (payload) => payload.components[0].components[0].data.custom_id.split(':')[1];
const text = (payload) => payload.embeds[0].toJSON().description;
const field = (payload, name) => payload.embeds[0].toJSON().fields.find((entry) => entry.name === name)?.value;
const perft = (state, depth) => (depth === 0
  ? 1
  : chess.legalMoves(state).reduce((total, move) => total + perft(chess.applyMove(state, move), depth - 1), 0));

test('the rules: the move counts from the standard test positions are right', () => {
  const kiwipete = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const promotions = 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1';
  const enPassant = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
  assert.strictEqual(perft(chess.parseFen(chess.START_FEN), 3), 8902);
  assert.strictEqual(perft(chess.parseFen(kiwipete), 2), 2039, 'castling, captures and checks');
  assert.strictEqual(perft(chess.parseFen(promotions), 2), 264, 'promotions');
  assert.strictEqual(perft(chess.parseFen(enPassant), 3), 2812, 'en passant and pins');
});

test('a position goes to FEN text and back', () => {
  for (const fen of [chess.START_FEN, BACK_RANK]) {
    const state = chess.parseFen(fen);
    assert.deepStrictEqual(chess.parseFen(chess.toFen(state)), state);
  }
});

test('notation: the exact spelling, check marks optional, a looser second try, and no guessing between two moves', () => {
  const state = chess.parseFen(BACK_RANK);
  const written = (typed) => {
    const move = chess.parseSan(state, typed);
    return move && chess.sanOf(state, move);
  };
  assert.strictEqual(written('Rd8#'), 'Rd8#');
  assert.strictEqual(written('Rd8'), 'Rd8#', 'the # is optional');
  assert.strictEqual(written('rd8'), 'Rd8#', 'a lower case piece letter works when it is clear');
  assert.strictEqual(written('Rd9'), null);
  assert.strictEqual(written('Qd8'), null, 'a piece that is not there');
  assert.strictEqual(written('hello'), null);
  const kiwipete = chess.parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.strictEqual(chess.sanOf(kiwipete, chess.parseSan(kiwipete, '0-0')), 'O-O');
  assert.strictEqual(chess.sanOf(kiwipete, chess.parseSan(kiwipete, 'O-O-O')), 'O-O-O');
  const twoRooks = chess.parseFen('4k3/8/8/8/8/8/4K3/R6R w - - 0 1');
  assert.strictEqual(chess.parseSan(twoRooks, 'Rd1'), null, 'two rooks reach d1, so the file is needed');
  assert.strictEqual(chess.sanOf(twoRooks, chess.parseSan(twoRooks, 'Rad1')), 'Rad1', 'the file tells them apart');
});

test('the mate search: depth, every mating first move, and the defender holds out longest', () => {
  const back = chess.parseFen(BACK_RANK);
  assert.strictEqual(chess.mateDepth(back, 3), 1);
  assert.deepStrictEqual(chess.mateMoves(back, 1).map((move) => chess.sanOf(back, move)), ['Rd8#']);
  const hard = chess.parseFen(PUZZLES.hard[0]);
  const [first] = chess.mateMoves(hard, 3);
  const afterFirst = chess.applyMove(hard, first);
  const reply = chess.bestDefence(afterFirst, 3);
  assert.ok(chess.isMatedWithin(afterFirst, 3));
  assert.strictEqual(chess.mateDepth(chess.applyMove(afterFirst, reply), 2), 2, 'it picked the reply that needs 2 more moves');
});

test('every puzzle is a forced mate in exactly its number of moves, and the harder ones have one answer', () => {
  for (const [difficulty, fens] of Object.entries(PUZZLES)) {
    assert.ok(fens.length >= 6, `${difficulty} has a few puzzles to pick from`);
    assert.strictEqual(new Set(fens).size, fens.length, `${difficulty} has no repeats`);
    for (const fen of fens) {
      const state = chess.parseFen(fen);
      assert.strictEqual(chess.mateDepth(state, 3), MATE_IN[difficulty], `${difficulty}: ${fen}`);
      if (difficulty !== 'easy') assert.strictEqual(chess.mateMoves(state, MATE_IN[difficulty]).length, 1, fen);
    }
  }
});

test('judging a move: not legal costs nothing, a wrong move costs an attempt, mate wins, a right move answers back', () => {
  const game = solomon.startPuzzle(
    { userId: 'u', name: 'U', bet: BET, version: 0 }, 'medium', PUZZLES.medium[0],
  );
  assert.deepStrictEqual([game.movesLeft, game.attempts], [2, solomon.ATTEMPTS]);
  assert.ok(solomon.judgeMove(game, 'Qz9').error, 'not chess notation');
  assert.ok(solomon.judgeMove(game, 'Kd1').error, 'not a legal move here');
  const state = chess.parseFen(game.fen);
  const wrong = chess.legalMoves(state)
    .find((move) => !chess.mateMoves(state, 2).includes(move) && !chess.isCheckmate(chess.applyMove(state, move)));
  const missed = solomon.judgeMove(game, chess.sanOf(state, wrong));
  assert.deepStrictEqual([missed.game.attempts, missed.game.fen, missed.game.done], [2, game.fen, false]);
  assert.ok(missed.note.includes('does not lead to mate'));
  const [answer] = chess.mateMoves(state, 2);
  const right = solomon.judgeMove(game, chess.sanOf(state, answer));
  assert.deepStrictEqual([right.game.movesLeft, right.game.attempts, Boolean(right.game.done)], [1, 3, false]);
  assert.ok(right.note.includes('was right'));
  assert.ok(chess.canMateWithin(chess.parseFen(right.game.fen), 1), 'after the defender replies, one move mates');
  const easy = solomon.startPuzzle({ userId: 'u', name: 'U', bet: BET, version: 0 }, 'easy', BACK_RANK);
  const mate = solomon.judgeMove(easy, 'Rd8#');
  assert.deepStrictEqual([mate.game.done, mate.game.won], [true, true]);
  let losing = easy;
  for (const miss of ['Kh1', 'Kf1', 'Rd2']) losing = solomon.judgeMove(losing, miss).game;
  assert.deepStrictEqual([losing.done, losing.won, losing.attempts], [true, false, 0], 'the third wrong move ends it');
  assert.strictEqual(solomon.answerOf(easy), 'Rd8#');
});

test('the board picture is drawn', async () => {
  const picture = await renderBoard(chess.parseFen(BACK_RANK), [59, 3]);
  assert.deepStrictEqual([...picture.subarray(1, 4)], [0x50, 0x4e, 0x47], 'a PNG');
});

test('a game: bet taken, difficulty picked, a wrong move, mate pays once, only the owner can play', async () => {
  await fund('u1');
  const start = await solomon.startGame({ id: 'u1' }, 'U1', BET);
  const id = idOf(start);
  assert.strictEqual(await souls('u1'), START - BET);
  assert.strictEqual(start.components[0].components.length, 3, 'Easy, Medium and Hard');
  assert.ok((await solomon.pick(id, 'someone-else', 'easy')).error, 'only the owner');
  await getStore('mateGames').update(id, (game) => solomon.startPuzzle(game, 'easy', BACK_RANK));
  const puzzle = await solomon.submit(id, 'u1', 'Kh1');
  assert.ok(text(puzzle).includes('does not lead to mate'));
  assert.ok(text(puzzle).includes('White to Move.') && text(puzzle).includes('Mate in **1**'));
  assert.strictEqual(field(puzzle, 'Attempts Left'), '**2** of **3**');
  assert.ok((await solomon.submit(id, 'u1', 'Kz9')).error, 'a bad move costs nothing');
  assert.strictEqual((await getStore('mateGames').get(id)).attempts, 2);
  const won = await solomon.submit(id, 'u1', 'Rd8#');
  assert.ok(text(won).includes('Checkmate'));
  assert.strictEqual(await souls('u1'), START - BET + solomon.winnings(BET, 'easy'));
  assert.strictEqual(await solomon.submit(id, 'u1', 'Rd8#'), null, 'it pays only once');
  assert.strictEqual(await souls('u1'), START - BET + solomon.winnings(BET, 'easy'));
});

test('giving up loses the bet and shows the answer; the pop-up and button routes exist', async () => {
  await fund('u2');
  const id = idOf(await solomon.startGame({ id: 'u2' }, 'U2', BET));
  await getStore('mateGames').update(id, (game) => solomon.startPuzzle(game, 'easy', BACK_RANK));
  const gone = await solomon.giveUp(id, 'u2');
  assert.strictEqual(field(gone, 'Answer'), 'Rd8#');
  assert.strictEqual(await souls('u2'), START - BET);
  const route = (kind, customId) => findComponentRoute({
    customId,
    isButton: () => kind === 'button',
    isModalSubmit: () => kind === 'modal',
    isStringSelectMenu: () => false,
  });
  assert.strictEqual(route('button', `${solomon.SUBMIT_ID}:abc`)?.label, 'Submit Answer button');
  assert.strictEqual(route('modal', `${solomon.SUBMIT_ID}:abc`)?.label, 'Submit Answer pop-up');
  assert.strictEqual(solomon.submitModal('abc').toJSON().components[0].components[0].custom_id, 'move');
});

test('timeouts: on the difficulty screen the bet comes back, in a puzzle it is lost', async () => {
  await fund('u3');
  await fund('u4');
  const idle = idOf(await solomon.startGame({ id: 'u3' }, 'U3', BET));
  const playing = idOf(await solomon.startGame({ id: 'u4' }, 'U4', BET));
  await getStore('mateGames').update(playing, (game) => solomon.startPuzzle(game, 'easy', BACK_RANK));
  for (const gameId of [idle, playing]) await getStore('mateGames').update(gameId, (game) => ({ ...game, at: 0 }));
  await expireGames({ channels: { cache: new Map() } }, [solomon]);
  assert.strictEqual(await souls('u3'), START, 'refunded');
  assert.strictEqual(await souls('u4'), START - BET, 'a puzzle left unfinished is lost');
});
