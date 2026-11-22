// /export-chat [channel] (Manage Messages): saves a whole channel as one HTML file,
// sent privately to the moderator who asked. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// The export itself: utils/server/chatExport.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  AttachmentBuilder,
  MessageFlags,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const { fmt } = require('../../utils/format');
const { exportChannel } = require('../../utils/server/chatExport');

const READ_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];

// Whether `member` can see the channel and read its history.
const canRead = (channel, member) => channel.permissionsFor(member)?.has(READ_PERMISSIONS);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('export-chat')
    .setDescription('Staff: save a whole channel as an HTML file.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('The channel to export. Leave empty for this one.'),
    ),

  // Checks both the moderator and the bot can read the channel, then sends the file privately.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageMessages))) return;
    const channel = interaction.options.getChannel('channel') ?? interaction.channel;
    if (!channel?.messages) {
      return privateReply(interaction, `${channel} has no messages to export.`);
    }
    // A moderator can only export a channel they can read themselves.
    if (!canRead(channel, interaction.member)) {
      return privateReply(interaction, `You can't read ${channel}.`);
    }
    if (!canRead(channel, interaction.guild.members.me)) {
      return privateReply(interaction, `I can't read ${channel}.`);
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { html, count: messageCount, cut: isCut } = await exportChannel(
      channel,
      interaction.user.username,
    );
    const today = new Date().toISOString().slice(0, 10);
    const file = new AttachmentBuilder(Buffer.from(html), {
      name: `${channel.name}-${today}.html`,
    });
    const cutNote = isCut
      ? ' The channel was too long for one file. This holds the newest messages.'
      : '';
    const text = `Exported **${fmt(messageCount)}** messages from ${channel}.${cutNote}`;
    return interaction.editReply({ embeds: [replyEmbed(text)], files: [file] });
  },
};
