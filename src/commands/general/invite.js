// /invite: a link to add The Shopkeeper to a server, as a button under a short embed.
// The link is built by discord.js from the bot's own client ID; the permissions asked for are `PERMISSIONS` below.
const {
  SlashCommandBuilder,
  OAuth2Scopes,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { replyEmbed } = require('../../utils/embeds');

// What the bot needs to work in another server. Discord only lets a bot grant a channel permission it has itself,
// so the voice ones cover what TempVoice and Hideouts hand their owners and guests.
const PERMISSIONS = [
  // messages and embeds
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.UseExternalEmojis,
  PermissionFlagsBits.AddReactions,
  // auto-mod, reaction roles, the shop's roles, tickets, tournaments, LFG and TempVoice channels
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  // thread tickets, TempVoice's Thread button
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.CreatePrivateThreads,
  PermissionFlagsBits.ManageThreads,
  // the audit log names who deleted a message
  PermissionFlagsBits.ViewAuditLog,
  // the audit log names the invite a member joined with and reads AutoMod rules. Both need Manage Server.
  PermissionFlagsBits.ManageGuild,
  // go-live @everyone alerts and /embed role pings; pinned tournament and Hideout panels
  PermissionFlagsBits.MentionEveryone,
  PermissionFlagsBits.PinMessages,
  // TempVoice moves members into their rooms and kicks them out
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.Stream,
  PermissionFlagsBits.UseVAD,
  PermissionFlagsBits.MoveMembers,
];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('invite')
    .setDescription('Get a link to add The Shopkeeper to your server.'),

  // Replies publicly with the invite embed and its Add The Shopkeeper link button.
  async execute(interaction) {
    const inviteUrl = interaction.client.generateInvite({
      scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
      permissions: PERMISSIONS,
    });
    const button = new ButtonBuilder()
      .setLabel('Add The Shopkeeper')
      .setStyle(ButtonStyle.Link)
      .setURL(inviteUrl);
    return interaction.reply({
      embeds: [replyEmbed('Every Shop needs a Shopkeeper.\n\nPress **Add The Shopkeeper** and select your\nServer, then use `/setup` to set up Shop!')
        .setAuthor({ name: 'Invite The Shopkeeper' })],
      components: [new ActionRowBuilder().addComponents(button)],
    });
  },
  PERMISSIONS,
};
