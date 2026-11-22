// Don't Wake the Bookwyrm's letter dropdowns, Solve It button and pop-up.
// Button / dropdown / pop-up routes: each route has `matches` and `execute`. `matches` says whether
// a click is the route's own, usually by the customId prefix.
// components/index.js lists every route file.
// The game: utils/games/paige.js.
const { MessageFlags } = require('discord.js');
const paige = require('../utils/games/paige');

// Don't Wake the Bookwyrm's controls. Play Again is in components/games.js with the other games'.
// The picture takes a moment to draw, so each answers Discord first, since it only gives 3 seconds,
// and edits the message after.
const showMoveOutcome = async (interaction, outcome) => {
  if (!outcome) return null; // a stale click
  if (outcome.error) {
    return interaction.followUp({ content: outcome.error, flags: MessageFlags.Ephemeral });
  }
  // attachments: [] drops the old pictures
  return interaction.editReply({ ...outcome, attachments: [] });
};

module.exports = [
  {
    name: 'dont-wake-the-bookwyrm',
    label: 'Letter dropdown',
    matches: (interaction) =>
      interaction.isStringSelectMenu() && interaction.customId.startsWith(`${paige.BUTTON_ID}:`),
    async execute(interaction) {
      await interaction.deferUpdate();
      const [, gameId] = interaction.customId.split(':');
      const outcome = await paige.guess(gameId, interaction.user.id, interaction.values[0]);
      return showMoveOutcome(interaction, outcome);
    },
  },
  {
    name: 'dont-wake-the-bookwyrm',
    label: 'Solve It button',
    matches: (interaction) =>
      interaction.isButton() && interaction.customId.startsWith(`${paige.SOLVE_ID}:`),
    async execute(interaction) {
      const [, gameId] = interaction.customId.split(':');
      const error = await paige.solveError(gameId, interaction.user.id);
      if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
      return interaction.showModal(paige.solveModal(gameId));
    },
  },
  {
    name: 'dont-wake-the-bookwyrm',
    label: 'Solve It pop-up',
    matches: (interaction) =>
      interaction.isModalSubmit() && interaction.customId.startsWith(`${paige.SOLVE_ID}:`),
    async execute(interaction) {
      await interaction.deferUpdate();
      const [, gameId] = interaction.customId.split(':');
      const answer = interaction.fields.getTextInputValue('answer');
      const outcome = await paige.solve(gameId, interaction.user.id, answer);
      return showMoveOutcome(interaction, outcome);
    },
  },
];
