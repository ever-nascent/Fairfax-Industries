// Find Mate, Solomon's game: a chess puzzle where the side to move can force checkmate. Pick a difficulty (Easy is mate in 1,
// Medium mate in 2, Hard mate in 3), press Submit Answer and type a legal move in chess notation. On a longer puzzle a
// right move is answered by the defender's best reply and the puzzle goes on. A move that is legal but does not force mate
// costs one of the 3 attempts. A move that is not legal, or not readable as chess notation, costs nothing.
// The rules of chess are in chess.js, the puzzles in solomonPuzzles.js and the picture in solomonBoard.js.
const path = require('node:path');
const { ActionRowBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { getStore } = require('../../storage');
const { pickRandom } = require('../random');
const { ASSETS } = require('../art');
const chess = require('./chess');
const { PUZZLES } = require('./solomonPuzzles');
const { renderBoard } = require('./solomonBoard');
const {
  GREEN, RED, staked, plainTimeout, resultFields, playAgainButton, gameMessage, forGame,
} = require('./casino');

const ART = path.join(ASSETS, 'solomon'); // deadlock.wiki, see assets/CREDITS.txt
const HOST = { color: 0xc9a24b, name: "Solomon's Find Mate", icon: path.join(ART, 'icon.png'), art: ART, prefix: 'solomon' };

const BUTTON_ID = 'mate'; // custom id: mate:<game id>:<pick|giveup>[:<difficulty>]
const SUBMIT_ID = 'mate_submit'; // custom id: mate_submit:<game id> (the Submit Answer button and its pop-up)
const AGAIN_ID = 'mate_again'; // custom id: mate_again:<bet>:<player id>
const { pay, openGame } = forGame(BUTTON_ID); // souls go through these, tagged for the ledger

const ATTEMPTS = 3;
// What a solved puzzle pays as a multiple of the bet. A longer mate is harder to find, so it pays more.
// Not simulated: how often a player solves each difficulty depends on how well they play chess.
const DIFFICULTIES = {
  easy:   { label: 'Easy',   mateIn: 1, payout: 1.2 },
  medium: { label: 'Medium', mateIn: 2, payout: 1.6 },
  hard:   { label: 'Hard',   mateIn: 3, payout: 2.2 },
};
const winnings = (bet, difficulty) => Math.floor(bet * DIFFICULTIES[difficulty].payout);

const START_LINES = [
  'Take a seat. Every mate begins with a single check.',
  'A calm mind sees what a hurried one misses.',
  'The pieces are set. The rest is up to you.',
];
const PUZZLE_LINES = [
  'Mate is a matter of patience. Take your time.',
  'Look at every check before you choose one.',
  'The king always has fewer squares than it seems.',
];
const WIN_LINES = [
  'Well found. The king has nowhere left to go.',
  'Checkmate. Patience is its own reward.',
  'A fine finish. You saw it before the board did.',
];
const LOSE_LINES = [
  'The king lives to see another day. Study the board and return.',
  'A near miss. The answer was there all along.',
  'Not today. Even a lost game teaches something.',
];
const TIMEOUT_LINES = [
  'The board grows cold. Your Souls are returned.',
  'You left the puzzle unfinished, so I put the pieces away. Your Souls are back.',
  'No move was made. Your Souls are back.',
];
const FORFEIT_LINES = [
  'You left the puzzle unfinished. The Souls stay with the house.',
  'An unfinished puzzle is a lost one. The Souls stay with the house.',
];

// Games in progress. key: game id
// { userId, name, bet, phase: 'pick' | 'play', difficulty, fen, movesLeft, attempts, lastMove: [from, to] | null,
//   done, won, balance, gaveUp, forfeit, version }
const games = () => getStore('mateGames');

const sideName = (state) => (state.turn === 'w' ? 'White' : 'Black');
const say = (lines) => `"${pickRandom(lines)}"`;

// ---- rules ----------------------------------------------------------------------------------------------------------

// The game once a puzzle of `difficulty` is chosen.
function startPuzzle(game, difficulty, fen = pickRandom(PUZZLES[difficulty])) {
  return {
    ...game, phase: 'play', difficulty, fen, movesLeft: DIFFICULTIES[difficulty].mateIn,
    attempts: ATTEMPTS, lastMove: null, version: game.version + 1,
  };
}

// What a typed move does to a game in play. Returns { error } for text that is no legal move (nothing is lost), or
// { game, note }: the game after the move, and a line about what happened.
function judgeMove(game, typedMove) {
  const state = chess.parseFen(game.fen);
  const move = chess.parseSan(state, typedMove);
  if (!move) return { error: 'That is not a legal move here. Write it in chess notation, like **Nf3** or **Qxf7**.' };
  const next = chess.applyMove(state, move);
  const moveText = chess.sanOf(state, move);
  const played = { ...game, version: game.version + 1, lastMove: [move.from, move.to] };
  if (chess.isCheckmate(next)) {
    return { game: { ...played, fen: chess.toFen(next), done: true, won: true }, note: null };
  }
  if (game.movesLeft > 1 && chess.isMatedWithin(next, game.movesLeft)) return answerRightMove(played, next, moveText);
  const attempts = game.attempts - 1;
  const note = `**${moveText}** does not lead to mate.`;
  return { game: { ...played, fen: game.fen, lastMove: game.lastMove, attempts, done: attempts === 0, won: false }, note };
}

// A right first move on a longer puzzle: the defender plays its best reply and the puzzle goes on one move shorter.
function answerRightMove(played, next, moveText) {
  const reply = chess.bestDefence(next, played.movesLeft);
  const replyText = chess.sanOf(next, reply);
  const note = `**${moveText}** was right. ${sideName(next)} played **${replyText}**.`;
  const afterReply = chess.applyMove(next, reply);
  const game = { ...played, fen: chess.toFen(afterReply), lastMove: [reply.from, reply.to], movesLeft: played.movesLeft - 1 };
  return { game, note };
}

// The first move of a mate the player can still find, in chess notation. For showing the answer once the game is over.
function answerOf(game) {
  const state = chess.parseFen(game.fen);
  const [mateMove] = chess.mateMoves(state, game.movesLeft);
  return mateMove ? chess.sanOf(state, mateMove) : '-';
}

const prizeOf = (game) => (game.won ? winnings(game.bet, game.difficulty) : 0);

// ---- messages -------------------------------------------------------------------------------------------------------

const pickView = (id, game) => gameMessage(HOST, {
  lines: ['Pick a difficulty.'],
  fields: [
    ...Object.values(DIFFICULTIES).map((tier) => [tier.label, `Mate in **${tier.mateIn}**`]),
    ['Bet', game.bet],
  ],
  buttons: Object.entries(DIFFICULTIES).map(([key, tier]) => [
    `${BUTTON_ID}:${id}:pick:${key}`, `${tier.label}: ${tier.payout}x`, ButtonStyle.Secondary,
  ]),
  footer: say(START_LINES),
});

const boardImage = async (id, game) => ({
  name: `mate_${id}_${game.version}_${Date.now()}.png`,
  data: await renderBoard(chess.parseFen(game.fen), game.lastMove),
});

// The puzzle in play. `note`: what the last move did, shown above the instructions.
async function puzzleView(id, game, note = null) {
  const state = chess.parseFen(game.fen);
  const lines = [
    ...(note ? [note, ''] : []),
    `${sideName(state)} to Move.`,
    `Mate in **${game.movesLeft}**`,
    '',
    'Press "Submit Answer" and enter your move in Chess Notation.',
  ];
  return gameMessage(HOST, {
    lines,
    image: await boardImage(id, game),
    fields: [
      ['Difficulty', DIFFICULTIES[game.difficulty].label],
      ['Attempts Left', `**${game.attempts}** of **${ATTEMPTS}**`],
      ['Win Pays', winnings(game.bet, game.difficulty)],
      ['Bet', game.bet],
    ],
    buttons: [
      [`${SUBMIT_ID}:${id}`, 'Submit Answer', ButtonStyle.Success],
      [`${BUTTON_ID}:${id}:giveup`, 'Give Up', ButtonStyle.Secondary],
    ],
    footer: say(PUZZLE_LINES),
  });
}

// The finished game: the board as it ended, the answer and the money.
async function resultView(id, game) {
  const lines = game.won
    ? ['**Checkmate.**']
    : [`**${game.gaveUp ? 'You gave up.' : 'You did not find the mate.'}**`];
  const lostLines = game.forfeit ? FORFEIT_LINES : LOSE_LINES;
  return gameMessage(HOST, {
    lines,
    image: await boardImage(id, game),
    fields: [
      ['Difficulty', DIFFICULTIES[game.difficulty].label],
      ...(game.won ? [] : [['Answer', answerOf(game)]]),
      ...resultFields(game.bet, prizeOf(game), game.balance),
    ],
    buttons: [playAgainButton(AGAIN_ID, game.bet, game.userId)],
    footer: say(game.won ? WIN_LINES : lostLines),
    mood: game.won ? 'gloat' : 'injured', // his picture follows the player: happy on a win, hurt on a loss
    color: game.won ? GREEN : RED,
  });
}

// ---- playing --------------------------------------------------------------------------------------------------------

// Takes the bet and opens a game on the difficulty screen. Returns a message payload, or { error }.
async function startGame(user, name, bet) {
  const { error, id, game } = await openGame(games(), user.id, bet, () => ({
    userId: user.id, name, bet, phase: 'pick', difficulty: null, fen: null, movesLeft: 0, attempts: 0,
    lastMove: null, done: false, won: false, version: 0,
  }));
  return error ? { error } : pickView(id, game);
}

// The player's game, { stale: true } when it is gone, or { error } when it is someone else's.
async function mine(id, userId) {
  const game = await games().get(id);
  if (!game) return { stale: true };
  if (game.userId !== userId) return { error: `That's ${game.name}'s puzzle. Start your own with \`/mini-game\`.` };
  return { game };
}

// Pays out a game that just ended, deletes it, and returns its result message.
async function finishGame(id, game) {
  const user = await pay(game.userId, prizeOf(game));
  await games().delete(id);
  return resultView(id, { ...game, balance: user.souls });
}

// Runs `change(game)` on the player's game inside the store's lock, so a double click can't play twice.
// `change` returns { game, note }, { error } or {} when nothing should change. Returns the new message, { error } (only the clicker sees it) or null
// for a stale click.
async function play(id, userId, change) {
  const found = await mine(id, userId);
  if (found.error) return found;
  if (found.stale) return null;
  let outcome = null;
  await games().update(id, (game) => {
    if (!game || game.done) return game;
    outcome = change(game);
    return outcome.game ? { ...outcome.game, at: Date.now() } : game;
  });
  if (!outcome || (!outcome.error && !outcome.game)) return null; // nothing changed, a stale click
  if (outcome.error) return outcome;
  if (outcome.game.done) return finishGame(id, outcome.game);
  return puzzleView(id, outcome.game, outcome.note);
}

// A difficulty picked on the first screen.
const pick = (id, userId, difficulty) => play(id, userId, (game) => (
  game.phase === 'pick' && Object.hasOwn(DIFFICULTIES, difficulty) ? { game: startPuzzle(game, difficulty) } : {}
));

// A move typed into the Submit Answer pop-up.
const submit = (id, userId, typedMove) => play(id, userId, (game) => (
  game.phase === 'play' ? judgeMove(game, typedMove) : {}
));

const giveUp = (id, userId) => play(id, userId, (game) => (
  game.phase === 'play' ? { game: { ...game, done: true, won: false, gaveUp: true, version: game.version + 1 } } : {}
));

// The Submit Answer button: an error message, or null when the pop-up can open.
async function submitError(id, userId) {
  const found = await mine(id, userId);
  if (found.error) return found.error;
  if (found.stale || found.game.phase !== 'play') return 'That puzzle is finished. Start a new one with `/mini-game`.';
  return null;
}

const submitModal = (id) => new ModalBuilder()
  .setCustomId(`${SUBMIT_ID}:${id}`)
  .setTitle('Submit Your Move')
  .addComponents(new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId('move')
      .setLabel('Move in Chess Notation')
      .setPlaceholder('Example: Nf3')
      .setStyle(TextInputStyle.Short)
      .setMaxLength(12)
      .setRequired(true),
  ));

// Time ran out (casino.js expireGames). Once a puzzle is chosen the player walked away from it, so it is lost; on the
// difficulty screen nothing was shown yet, so the bet goes back.
function finishOnTimeout(id, game) {
  if (game.phase === 'pick') return null;
  const lost = { ...game, done: true, won: false, forfeit: true };
  return { pays: [[game.userId, 0]], view: (balance) => resultView(id, { ...lost, balance }) };
}

const timeoutView = plainTimeout(HOST, TIMEOUT_LINES, AGAIN_ID);

module.exports = {
  games, staked, timeoutView, finishOnTimeout, startGame, pick, submit, giveUp, submitError, submitModal,
  judgeMove, startPuzzle, answerOf, winnings, DIFFICULTIES, ATTEMPTS, BUTTON_ID, SUBMIT_ID, AGAIN_ID,
};
