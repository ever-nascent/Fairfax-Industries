// /farm-config cooldowns, for the bot owner only: turn farm cooldowns off for testing,
// for every server. They come back on after a restart.
// A slash command. `data` is what Discord shows: name, description, options.
// `execute` runs when someone uses it.
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { requireOwner } = require('../../utils/permissions');
const { privateReply } = require('../../utils/embeds');
const { setCooldowns } = require('../../utils/farm/play');

module.exports = {
  ownerOnly: true, // /help shows its page to the bot owner only
  data: new SlashCommandBuilder()
    .setName('farm-config')
    .setDescription('Bot owner: testing switches for Hero Farming.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) => subcommand
      .setName('cooldowns')
      .setDescription('Turn Hero Farming cooldowns off for testing. They come back on after a restart.')
      .addBooleanOption((option) => option
        .setName('on')
        .setDescription('True = normal cooldowns, false = no cooldowns')
        .setRequired(true))),

  // Switches cooldowns for every server until the next restart, then tells the owner privately.
  async execute(interaction) {
    if (!(await requireOwner(interaction))) return;
    const areCooldownsOn = interaction.options.getBoolean('on');
    setCooldowns(areCooldownsOn);
    return privateReply(
      interaction,
      areCooldownsOn
        ? 'Hero Farming cooldowns are **on**.'
        : 'Hero Farming cooldowns are **off**: every target is always Ready. They turn back on when the Bot restarts.',
    );
  },
};
