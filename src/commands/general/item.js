// /item name:<name>: what any shop item does, its in-game price, what it is built from and upgrades into,
// with Enhanced and Corrupted buttons.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// `autocomplete` fills the item list as they type.
// Search and the embed: utils/farm/itemInfo.js; the buttons: components/item.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { choices, resolve, itemView } = require('../../utils/farm/itemInfo');
const { privateReply } = require('../../utils/embeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('item')
    .setDescription('Look up any Deadlock shop item: what it does, its cost and what it upgrades into.')
    .addStringOption((option) => option
      .setName('name')
      .setDescription('Start Typing An Item Name')
      .setRequired(true)
      .setAutocomplete(true)),
  // Answered within Discord's 3 seconds: the search is in memory, no waiting on anything.
  autocomplete: (interaction) => interaction.respond(choices(interaction.options.getFocused())),
  // Posts the item's details publicly, or tells the member privately that no item matched.
  async execute(interaction) {
    const typedName = interaction.options.getString('name', true);
    const card = resolve(typedName);
    if (!card) {
      return privateReply(
        interaction,
        `No item matches "${typedName.slice(0, 60)}". Start typing and pick one from the list.`,
      );
    }
    await interaction.deferReply(); // a picture not saved yet is downloaded first
    return interaction.editReply(await itemView(card, 'details', interaction.user.id));
  },
};
