// A giveaway's Enter button.
// Button routes: each route has `matches` and `execute`. `matches` says by the customId whether
// a click is the route's own. components/index.js lists every route file.
// The rules: utils/server/giveaways.js.
const { MessageFlags } = require('discord.js');
const { ENTER_ID, toggle, view } = require('../utils/server/giveaways');

// What the member is told, by what pressing Enter did.
const STATE_REPLIES = {
  joined: "You're in. Press Enter again to leave.",
  left:   "You're out.",
  ended:  'That giveaway is over.',
  gone:   'I have no record of that giveaway.',
};

module.exports = [
  {
    name: 'giveaways',
    label: 'Giveaway enter',
    matches: (interaction) => interaction.isButton() && interaction.customId === ENTER_ID,
    async execute(interaction) {
      const { state, rec: giveaway } = await toggle(interaction.message.id, interaction.user.id);
      const privateAnswer = { content: STATE_REPLIES[state], flags: MessageFlags.Ephemeral };
      if (state !== 'joined' && state !== 'left') return interaction.reply(privateAnswer);
      await interaction.update(view(giveaway)); // refreshes the Entries count
      return interaction.followUp(privateAnswer);
    },
  },
];
