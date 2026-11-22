// /tempvoice, for staff: Creator Channels for temporary voice channels.
// Logic: utils/server/tempVoice.js.
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { requirePermission, botMissing } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const tempVoice = require('../../utils/server/tempVoice');

const { NEEDS } = tempVoice;

// Builder options that more than one subcommand shares.
const categoryOption = (option) =>
  option.setName('category').setDescription('Category').addChannelTypes(ChannelType.GuildCategory);
const creatorChannelOption = (option) => option
  .setName('channel')
  .setDescription('The Creator Channel')
  .addChannelTypes(ChannelType.GuildVoice)
  .setRequired(true);

// One /tempvoice show line: the Creator Channel, its name template, user limit and bitrate.
function describeCreatorChannel(channelId, creatorSettings) {
  const { template, limit, bitrate } = creatorSettings;
  const bitrateText = bitrate ? `, **${bitrate / 1000}** kbps` : '';
  return `<#${channelId}>: ${template}, limit **${limit || 'none'}**${bitrateText}`;
}

// /tempvoice panel: posts the control panel in the channel the command was used in.
async function postPanel(interaction) {
  await interaction.channel.send(tempVoice.panelView());
  return privateReply(interaction, 'Posted the panel.');
}

// /tempvoice show: one line for each Creator Channel in this server.
async function listCreatorChannels(interaction) {
  const creatorChannels = Object.entries(await tempVoice.configs().all())
    .filter(([, creatorSettings]) => creatorSettings.guildId === interaction.guild.id);
  if (!creatorChannels.length) {
    return privateReply(interaction, 'No Creator Channels yet. Run `/tempvoice setup`.');
  }
  const lines = creatorChannels
    .map(([channelId, creatorSettings]) => describeCreatorChannel(channelId, creatorSettings));
  return privateReply(interaction, lines.join('\n'));
}

// /tempvoice setup: makes a category with a Creator Channel and the control panel.
async function setUpTempVoice(interaction, reply) {
  const { guild, options } = interaction;
  const category = options.getChannel('category');
  const missing = botMissing(guild, category, NEEDS);
  if (missing) return reply(missing);
  const { creator, controls } = await tempVoice.setup(guild, category);
  return reply(`Done. Join ${creator} to get a channel. The controls are in ${controls}.`);
}

// /tempvoice add: makes an existing voice channel a Creator Channel.
async function addCreatorChannel(interaction, reply, channel) {
  const { guild, options } = interaction;
  const category = options.getChannel('category');
  const missing = botMissing(guild, category ?? channel.parent, NEEDS)
    ?? botMissing(guild, channel, ['MoveMembers']);
  if (missing) return reply(missing);
  await tempVoice.addCreator(guild, channel, category);
  return reply(`${channel} is a Creator Channel now. Use \`/tempvoice panel\` to post the controls.`);
}

// /tempvoice edit: changes what a Creator Channel's new channels start with. An option left
// empty keeps its saved setting.
async function editCreatorChannel(interaction, reply, channel) {
  const { guild, options } = interaction;
  const category = options.getChannel('category');
  const missing = category && botMissing(guild, category, NEEDS);
  if (missing) return reply(missing);
  const bitrateKbps = options.getInteger('bitrate');
  await tempVoice.configs().update(channel.id, (creatorSettings) => ({
    ...creatorSettings,
    template: options.getString('name') ?? creatorSettings.template,
    limit: options.getInteger('user-limit') ?? creatorSettings.limit,
    bitrate: bitrateKbps ? bitrateKbps * 1000 : creatorSettings.bitrate,
    categoryId: category?.id ?? creatorSettings.categoryId,
  }));
  return reply(`Updated ${channel}.`);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tempvoice')
    .setDescription('Staff: set up temporary voice channels.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((subcommand) => subcommand
      .setName('setup')
      .setDescription('Make a category with a Creator Channel and the control panel.')
      .addChannelOption(categoryOption))
    .addSubcommand((subcommand) => subcommand
      .setName('add')
      .setDescription('Make an existing voice channel a Creator Channel.')
      .addChannelOption(creatorChannelOption)
      .addChannelOption(categoryOption))
    .addSubcommand((subcommand) => subcommand
      .setName('remove')
      .setDescription('Stop a channel making temporary channels.')
      .addChannelOption(creatorChannelOption))
    .addSubcommand((subcommand) => subcommand
      .setName('edit')
      .setDescription("Change what a Creator Channel's channels start with.")
      .addChannelOption(creatorChannelOption)
      .addChannelOption(categoryOption)
      .addStringOption((option) => option
        .setName('name')
        .setDescription("Name, with {user} and {number}. Default: {user}'s Voice Channel")
        .setMaxLength(100))
      .addIntegerOption((option) => option
        .setName('user-limit')
        .setDescription('Starting user limit (0 = none)')
        .setMinValue(0)
        .setMaxValue(99))
      .addIntegerOption((option) => option
        .setName('bitrate')
        .setDescription('Starting bitrate in kbps')
        .setMinValue(8)
        .setMaxValue(384)))
    .addSubcommand((subcommand) => subcommand
      .setName('panel')
      .setDescription('Post the control panel here.'))
    .addSubcommand((subcommand) => subcommand
      .setName('show')
      .setDescription('List the Creator Channels.')),

  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageChannels))) return;
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'panel') return postPanel(interaction);
    if (subcommand === 'show') return listCreatorChannels(interaction);
    await interaction.deferReply({ flags: 64 });
    const reply = (text) => interaction.editReply({ embeds: [replyEmbed(text)] });
    if (subcommand === 'setup') return setUpTempVoice(interaction, reply);
    const channel = interaction.options.getChannel('channel');
    if (subcommand === 'add') return addCreatorChannel(interaction, reply, channel);
    const savedCreatorSettings = await tempVoice.configs().get(channel.id);
    if (!savedCreatorSettings) return reply(`${channel} isn't a Creator Channel.`);
    if (subcommand === 'remove') {
      await tempVoice.configs().delete(channel.id);
      return reply(`${channel} no longer makes channels.`);
    }
    return editCreatorChannel(interaction, reply, channel);
  },
};
