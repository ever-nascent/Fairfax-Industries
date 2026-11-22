// /jackpot's Buy dropdown.
// Dropdown routes: each route has `matches` and `execute`. `matches` says by the customId prefix
// whether a click is the route's own. components/index.js lists every route file.
// The rules: utils/economy/jackpot.js; the screen: commands/xp/jackpot.js.
const { MessageFlags } = require('discord.js');
const { BUY_ID, jackpotView, receipt } = require('../commands/xp/jackpot');
const { buyTickets } = require('../utils/economy/jackpot');
const { replyEmbed } = require('../utils/embeds');

module.exports = [
  {
    name: 'jackpot',
    label: 'Jackpot buy',
    matches: (interaction) =>
      interaction.isStringSelectMenu() && interaction.customId.startsWith(`${BUY_ID}:`),
    // Buys the Tickets, redraws the screen, then tells the buyer privately.
    async execute(interaction) {
      const [, ownerId] = interaction.customId.split(':');
      if (interaction.user.id !== ownerId) {
        return interaction.reply({
          content: 'Open your own with `/jackpot`.',
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.deferUpdate();
      const ticketCount = Number(interaction.values[0]);
      const purchase = await buyTickets(interaction.guildId, ownerId, ticketCount);
      await interaction.editReply(await jackpotView(interaction.member));
      return interaction.followUp({
        embeds: [replyEmbed(receipt(purchase))],
        flags: MessageFlags.Ephemeral,
      });
    },
  },
];
