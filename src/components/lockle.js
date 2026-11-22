// /lockle's guess dropdowns.
// Button / dropdown / pop-up routes: each route has `matches` and `execute`. `matches` says whether
// a click is the route's own, usually by the customId prefix.
// components/index.js lists every route file.
const { MessageFlags } = require('discord.js');
const { guess, view, GUESS_ID, AGAIN_ID } = require('../utils/games/lockle');
const { runGame } = require('../commands/games/lockle');

// /lockle's hero dropdowns: a pick is a guess. Only the runner's picks count.
async function onGuess(interaction) {
  // answer Discord first: it gives 3 seconds, and a busy bot, like one that just started,
  // can miss that
  await interaction.deferUpdate();
  const [, gameId] = interaction.customId.split(':');
  const guessOutcome = await guess(gameId, interaction.user.id, interaction.values[0]);
  if (guessOutcome.reply) {
    return interaction.followUp({ content: guessOutcome.reply, flags: MessageFlags.Ephemeral });
  }
  const gameView = await view(guessOutcome.game, interaction.guild);
  return interaction.editReply({ ...gameView, attachments: [] });
}

module.exports = [
  {
    name: 'lockle',
    label: 'Guess dropdown',
    matches: (interaction) =>
      interaction.isStringSelectMenu() && interaction.customId.startsWith(`${GUESS_ID}:`),
    execute: onGuess,
  },
  {
    name: 'lockle',
    label: 'Play Again button',
    matches: (interaction) => interaction.isButton() && interaction.customId === AGAIN_ID,
    execute: runGame,
  },
];
