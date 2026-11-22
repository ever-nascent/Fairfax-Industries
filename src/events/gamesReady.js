// Event handler: clientReady.
// On startup, then every 30 s: call off games nobody has clicked for 5 minutes and give the bets back.
// Also looks up Bebop's :sticky_bomb:, Yamato's stance and Silver's :shell_live: / :shell_blank: emojis in the server.
// Powder Keg games left from before a restart lost their fuse timer, so they're all called off at startup.

const { expireGames } = require('../utils/games/casino');
const { ourGuild } = require('../utils/guild');
const GAME_NAMES = [
  'doorman',
  'blackjack',
  'sinclair',
  'paradox',
  'bebop',
  'holliday',
  'yamato',
  'silver',
  'rem',
  'pocket',
  'paige',
  'abrams',
  'solomon',
];
const gameModules = GAME_NAMES.map((name) => require(`../utils/games/${name}`));
const bebop = require('../utils/games/bebop');
const yamato = require('../utils/games/yamato');
const silver = require('../utils/games/silver');
const holliday = require('../utils/games/holliday');
const rem = require('../utils/games/rem');
const abrams = require('../utils/games/abrams');

const CHECK_MS = 30_000;

// Looks up each game's emojis in the server. One that fails is logged and the rest still load.
function loadGameEmojis(guild) {
  const emojiLoaders = [
    ['Sticky bomb',   bebop.loadBombEmoji],
    ['Stance',        yamato.loadStanceEmojis],
    ['Shell',         silver.loadShellEmojis],
    ['Remling',       rem.loadRemlingEmojis],
    ['Hero (Abrams)', abrams.loadHeroEmojis],
  ];
  for (const [emojiKind, loadEmojis] of emojiLoaders) {
    try {
      loadEmojis(guild);
    } catch (error) {
      console.error(`[games] ${emojiKind} emoji:`, error.message);
    }
  }
}

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const guild = ourGuild(client);
    if (guild) loadGameEmojis(guild);
    await expireGames(client, [holliday, rem], Infinity)
      .catch((error) => console.error('[games] Powder Keg / Remling Race cleanup failed:', error));
    const expireIdleGames = () => expireGames(client, gameModules)
      .catch((error) => console.error('[games] Timeout check failed:', error));
    expireIdleGames();
    setInterval(expireIdleGames, CHECK_MS);
  },
};
