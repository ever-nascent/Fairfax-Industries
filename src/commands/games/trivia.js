// /trivia mode:<Heroes|Items>: one question hosted by Dynamo, souls for a right answer.
// A slash command. `data` is what Discord shows: name, description, options.
// `execute` runs when someone uses it.
// Questions and payouts: utils/games/trivia.js; the answer buttons: components/trivia.js.
const { SlashCommandBuilder } = require('discord.js');
const { startRound } = require('../../utils/games/trivia');

// The round's mode: the slash command's option, or the part of the Next Question button's
// custom id after the colon.
// Undefined means any question.
const modeOf = (interaction) => (interaction.isChatInputCommand()
  ? interaction.options.getString('mode')
  : interaction.customId.split(':')[1]) || undefined;

// Starts a solo trivia round for whoever ran it, as a public message.
// Also used by the Next Question button, which carries the mode in its custom id.
async function runRound(interaction) {
  const mode = modeOf(interaction);
  // Called when time runs out without a guess: the round's message is edited to its ending.
  const showTimeUp = (endingPayload) => interaction.editReply({
    ...endingPayload,
    attachments: [],
  });
  const { payload } = await startRound(
    interaction.user.id,
    interaction.guild,
    showTimeUp,
    { mode },
  );
  return interaction.reply(payload);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('trivia')
    .setDescription('Deadlock trivia: one guess, get it right for Souls.')
    .addStringOption((option) => option
      .setName('mode')
      .setDescription('Leave empty for any question')
      .addChoices({ name: 'Heroes', value: 'heroes' }, { name: 'Items', value: 'items' })),
  execute: runRound,
  runRound,
};
