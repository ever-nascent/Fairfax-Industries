// Find Mate's Submit Answer button and its pop-up, where the player types a move in chess notation.
// Easy / Medium / Hard and Give Up are in components/games.js with the other games' buttons.
// The game: utils/games/solomon.js.
const { MessageFlags } = require('discord.js');
const solomon = require('../utils/games/solomon');

// True when the button or pop-up is Find Mate's Submit Answer, by its custom id prefix.
const hasSubmitId = (interaction) => interaction.customId.startsWith(`${solomon.SUBMIT_ID}:`);

module.exports = [
  {
    name: 'find-mate',
    label: 'Submit Answer button',
    matches: (interaction) => interaction.isButton() && hasSubmitId(interaction),
    // Opens the pop-up, unless the puzzle is not this member's or is over.
    async execute(interaction) {
      const [, gameId] = interaction.customId.split(':');
      const submitError = await solomon.submitError(gameId, interaction.user.id);
      if (submitError) {
        return interaction.reply({ content: submitError, flags: MessageFlags.Ephemeral });
      }
      return interaction.showModal(solomon.submitModal(gameId));
    },
  },
  {
    name: 'find-mate',
    label: 'Submit Answer pop-up',
    matches: (interaction) => interaction.isModalSubmit() && hasSubmitId(interaction),
    // The typed move: the board is redrawn, so Discord is answered first, since it only gives
    // 3 seconds.
    async execute(interaction) {
      await interaction.deferUpdate();
      const [, gameId] = interaction.customId.split(':');
      const typedMove = interaction.fields.getTextInputValue('move');
      const outcome = await solomon.submit(gameId, interaction.user.id, typedMove);
      if (!outcome) return null; // a stale click
      if (outcome.error) {
        return interaction.followUp({ content: outcome.error, flags: MessageFlags.Ephemeral });
      }
      // attachments: [] drops the old board picture
      return interaction.editReply({ ...outcome, attachments: [] });
    },
  },
];
