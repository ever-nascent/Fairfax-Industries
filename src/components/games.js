// Buttons of the soul-betting games. The shared handling is in utils/games/casino.js.
// Each game's buttons carry the game id, then what was pressed.
const { gameButtons } = require('../utils/games/casino');
const doorman = require('../utils/games/doorman');
const blackjack = require('../utils/games/blackjack');
const sinclair = require('../utils/games/sinclair');
const paradox = require('../utils/games/paradox');
const bebop = require('../utils/games/bebop');
const pocket = require('../utils/games/pocket');
const holliday = require('../utils/games/holliday');
const yamato = require('../utils/games/yamato');
const silver = require('../utils/games/silver');
const rem = require('../utils/games/rem');
const paige = require('../utils/games/paige');
const abrams = require('../utils/games/abrams');
const solomon = require('../utils/games/solomon');

// The `play` for a game whose buttons all go to its `move`, with what was pressed as the action.
const playMove = (game) => (gameId, userId, [action]) => game.move(gameId, userId, action);

module.exports = [
  // Room 1-3 to pick one, then Stay / Switch
  ...gameButtons('guess-the-door', doorman, {
    play: (gameId, userId, [action, room]) =>
      action === 'pick'
        ? doorman.pickRoom(gameId, userId, Number(room))
        : doorman.finishGame(gameId, userId, action),
  }),
  // Hit / Stand / Double Down / Split
  ...gameButtons('blackjack', blackjack, { play: playMove(blackjack) }),
  // Hat 1-3
  ...gameButtons('rabbit-in-the-hat', sinclair, {
    play: (gameId, userId, [hat]) => sinclair.pickHat(gameId, userId, Number(hat)),
    slow: true,
  }),
  // Higher / Lower / Spin Again / Cash Out
  ...gameButtons('borrowed-time', paradox, { play: playMove(paradox), slow: true }),
  // Tile 0-19 / Cash Out
  ...gameButtons('bebops-bombs', bebop, { play: playMove(bebop) }),
  ...gameButtons('deal-or-no-deal', pocket, { play: playMove(pocket) }),
  // Cash Out
  ...gameButtons('powder-keg', holliday, {
    play: (gameId, userId) => holliday.cashOut(gameId, userId),
    slow: true,
  }),
  // Accept / Decline a challenge, then Power Slash / Flying Strike / Crimson Slash
  ...gameButtons('duel-of-stances', yamato, { play: yamato.play }),
  // Accept / Decline a challenge, then Shoot the other player / Shoot Yourself
  ...gameButtons('shotgun-roulette', silver, { play: silver.move }),
  // Remling 1-5
  ...gameButtons('remling-race', rem, {
    play: (gameId, userId, [lane]) => rem.pick(gameId, userId, Number(lane)),
    menu: true, // a dropdown of the 5 Remlings
  }),
  // Play Again. The letter dropdowns, Solve It and its pop-up are in components/paige.js.
  ...gameButtons('dont-wake-the-bookwyrm', paige, { play: () => null, slow: true }),
  // Accept / Decline a challenge, the secret-hero and question dropdowns, Accuse... / Back,
  // and the accusation dropdowns
  ...gameButtons('abrams-interrogation', abrams, { play: abrams.play, slow: true, menu: true }),
  // Easy / Medium / Hard, then Give Up. Submit Answer and its pop-up are in components/mate.js.
  ...gameButtons('find-mate', solomon, {
    play: (gameId, userId, [action, difficulty]) => (
      action === 'pick' ? solomon.pick(gameId, userId, difficulty) : solomon.giveUp(gameId, userId)
    ),
    slow: true,
  }),
];
