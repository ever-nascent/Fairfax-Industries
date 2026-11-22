// /hideout-config (staff): the category Hideouts are made in. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// Hideouts themselves: utils/shop/hideout.js.
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply } = require('../../utils/embeds');
const { setCategory, removeHideout } = require('../../utils/shop/hideout');

// /hideout-config remove: deletes a member's Hideout for good, with no refund.
async function removeMemberHideout(interaction) {
  const member = interaction.options.getUser('member');
  const isRemoved = await removeHideout(interaction.guild, member.id);
  return privateReply(
    interaction,
    isRemoved
      ? `Removed ${member}'s Hideout. No Souls were refunded.`
      : `${member} doesn't have a Hideout.`,
  );
}

// /hideout-config category: new Hideouts go in this category, and existing ones move there.
async function setHideoutCategory(interaction) {
  const category = interaction.options.getChannel('category');
  await setCategory(interaction.guild, category);
  return privateReply(interaction, `Hideouts now go under the **${category.name}** category.`);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('hideout-config')
    .setDescription('Staff: manage Hideouts.')
    // Hidden from members without Manage Channels. `execute` checks it again.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('category')
        .setDescription('Category Hideouts are made in. Existing ones move there too.')
        .addChannelOption((option) =>
          option
            .setName('category')
            .setDescription('Category')
            .addChannelTypes(ChannelType.GuildCategory)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('remove')
        .setDescription("Delete a member's Hideout for good, with no refund. Deleting its channels by hand remakes them.")
        .addUserOption((option) =>
          option.setName('member').setDescription('Whose Hideout').setRequired(true),
        ),
    ),

  // `remove` deletes a member's Hideout. Anything else sets the category.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageChannels))) return;
    if (interaction.options.getSubcommand() === 'remove') return removeMemberHideout(interaction);
    return setHideoutCategory(interaction);
  },
};
