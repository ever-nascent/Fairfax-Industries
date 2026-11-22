// /lockle daily|practice: guess the hero from a real ranked build.
// A slash command. `data` is what Discord shows: name, description, options.
// `execute` runs when someone uses it.
// Game logic and picture: utils/games/lockle.js; the guess dropdowns: components/lockle.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startPractice, startDaily, view } = require('../../utils/games/lockle');

const START_FAILED_MESSAGE = "Couldn't get a build from the match data right now. Try again in a bit.";

// Starts a game: a private Daily or a public Practice. Also used by the Play Again button.
async function runGame(interaction) {
  const isDaily = interaction.isChatInputCommand()
    && interaction.options.getSubcommand() === 'daily';
  await interaction.deferReply(isDaily ? { flags: MessageFlags.Ephemeral } : {});
  try {
    const startGame = isDaily ? startDaily : startPractice;
    const game = await startGame(interaction.user.id);
    return interaction.editReply(await view(game, interaction.guild));
  } catch (error) {
    console.error('[lockle] Failed to start a game:', error.message);
    return interaction.editReply({ content: START_FAILED_MESSAGE });
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lockle')
    .setDescription('Guess the hero from a real high-rank build.')
    .addSubcommand((subcommand) => subcommand
      .setName('daily')
      .setDescription("Today's randomized lockle build!"))
    .addSubcommand((subcommand) => subcommand
      .setName('practice')
      .setDescription('A random build picked from a wide selection of games!')),
  execute: runGame,
  runGame,
};
