// /trivia's answer buttons, dropdowns and pop-up. Button / dropdown / pop-up routes: each route has `matches`,
// which says whether a click is its own, usually by the customId prefix, and `execute`.
// components/index.js lists every route file.
const { MessageFlags } = require('discord.js');
const { guess, roundError, answerModal, BUTTON_ID, NEXT_ID, TYPE_ID } = require('../utils/games/trivia');
const { runRound } = require('../commands/games/trivia');

const replyPrivately = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

// Shows how a guess went: the private note `guess` sent back, or the round's new message.
function showGuessOutcome(interaction, guessOutcome) {
  if (guessOutcome.reply) return replyPrivately(interaction, guessOutcome.reply);
  // attachments: [] drops the old files so the new ones, with Dynamo's new face, replace them.
  return interaction.update({ ...guessOutcome.payload, attachments: [] });
}

// /trivia's answer buttons and item dropdown: only the runner can answer; their one guess ends the round.
async function handleAnswerChoice(interaction) {
  const [, roundId, buttonChoice] = interaction.customId.split(':');
  const choice = Number(interaction.isStringSelectMenu() ? interaction.values[0] : buttonChoice);
  const guessOutcome = await guess(roundId, interaction.user.id, choice, interaction.guild);
  return showGuessOutcome(interaction, guessOutcome);
}

// Type Your Answer: the button opens the pop-up, sending it answers.
async function handleTypedAnswer(interaction) {
  const roundId = interaction.customId.split(':')[1];
  if (interaction.isButton()) {
    const refusalText = roundError(roundId, interaction.user.id);
    if (refusalText) return replyPrivately(interaction, refusalText);
    return interaction.showModal(answerModal(roundId));
  }
  const typedAnswer = interaction.fields.getTextInputValue('answer');
  const guessOutcome = await guess(roundId, interaction.user.id, typedAnswer, interaction.guild);
  return showGuessOutcome(interaction, guessOutcome);
}

module.exports = [
  {
    name: 'trivia',
    label: 'Answer button',
    matches: (interaction) => (interaction.isButton() || interaction.isStringSelectMenu())
      && interaction.customId.startsWith(`${BUTTON_ID}:`),
    execute: handleAnswerChoice,
  },
  {
    name: 'trivia',
    label: 'Type Your Answer',
    matches: (interaction) => (interaction.isButton() || interaction.isModalSubmit())
      && interaction.customId.startsWith(`${TYPE_ID}:`),
    execute: handleTypedAnswer,
  },
  {
    name: 'trivia',
    label: 'Next Question button',
    matches: (interaction) => interaction.isButton() && interaction.customId.startsWith(NEXT_ID),
    execute: runRound,
  },
];
