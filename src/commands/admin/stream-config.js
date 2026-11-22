// /stream-config, for staff with Manage Server: this server's Twitch and TikTok go-live alerts:
// the channel, the streamer names, who gets pinged, the text under the title. A slash command.
// `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// The alerts: utils/server/streams.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ChannelType,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { replyEmbed, privateReply } = require('../../utils/embeds');
const {
  PLATFORMS,
  NAME_OK,
  getConfig,
  updateConfig,
  getDescription,
  setDescription,
  forgetStream,
  liveMessage,
} = require('../../utils/server/streams');
const { preview, filled } = require('../../utils/preview');

const PING_CHOICES = [
  { name: 'Nobody',                value: 'none' },
  { name: '@everyone',             value: 'everyone' },
  { name: 'A Role: Pick It Below', value: 'role' },
];

// A made-up stream, so staff can see the alerts with their description without going live.
function buildSampleStream(platform, login) {
  if (platform === 'twitch') {
    return {
      name: login,
      title: 'Your Stream Title Goes Here',
      url: `https://www.twitch.tv/${login}`,
      game: 'Deadlock',
    };
  }
  return {
    name: login,
    title: 'Your Stream Title Goes Here',
    url: `https://www.tiktok.com/@${login}/live`,
  };
}

// Both platforms' alert embeds with this description, for made-up streams.
async function buildAlertPreviews(guildId, description) {
  const streamSettings = await getConfig(guildId);
  return ['twitch', 'tiktok'].map((platform) => {
    const sampleStream = buildSampleStream(platform, streamSettings[platform] ?? 'streamer');
    return liveMessage(platform, sampleStream, description, streamSettings.ping).embeds[0];
  });
}

// The pop-up's text box for the description, filled with the saved one.
const buildDescriptionInput = (currentDescription) => filled(
  new TextInputBuilder()
    .setCustomId('text')
    .setLabel('Description')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(4000),
  currentDescription,
);

// How a saved ping reads: a role mention, @everyone, or nobody.
function pingText(ping) {
  if (/^\d+$/.test(ping)) return `<@&${ping}>`;
  if (ping === 'everyone') return '@everyone';
  return 'nobody';
}

// Every go-live alert setting for this server, one per line.
async function showText(guildId) {
  const streamSettings = await getConfig(guildId);
  const { channelId, twitch, tiktok, streamers } = streamSettings;
  const twitchKeysNote = twitch && !PLATFORMS.twitch.enabled()
    ? '. The Bot has no Twitch keys, so this stays off.'
    : '';
  const addedStreams = streamers
    .map((streamer) => `${PLATFORMS[streamer.platform].label} ${streamer.login}`);
  return [
    `**Alerts Channel:** ${channelId ? `<#${channelId}>` : 'Not Set'}`,
    `**Twitch:** ${twitch ?? 'Not Set'}${twitchKeysNote}`,
    `**TikTok:** ${tiktok ?? 'Not Set'}`,
    `**Added Streams:** ${streamers.length ? addedStreams.join(', ') : 'None'}`,
    `**Ping:** ${pingText(streamSettings.ping)}`,
    `**Description:** ${streamSettings.description || 'None'}`,
  ].join('\n');
}

// /stream-config channel: where the alerts are posted.
async function setAlertChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  await updateConfig(interaction.guildId, { channelId: channel.id });
  return privateReply(interaction, `Go-live alerts are posted in ${channel}.`);
}

// /stream-config twitch or tiktok: checks the name and saves it. No name turns that platform's
// alerts off.
async function setWatchedStreamer(interaction, platform) {
  const { guildId } = interaction;
  const { label } = PLATFORMS[platform];
  const name = (interaction.options.getString('name') ?? '').trim().replace(/^@/, '');
  if (name && !NAME_OK[platform].test(name)) {
    return privateReply(interaction, `**${name}** isn't a valid ${label} name.`);
  }
  if (name && PLATFORMS[platform].enabled()) {
    // the account check is a web request
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // verify throws for an account that does not exist
    const isFound = await PLATFORMS[platform].verify(name).then(() => true, () => false);
    if (!isFound) {
      return privateReply(interaction, `I couldn't look up **${name}** on ${label}. Check the spelling.`);
    }
  }
  await updateConfig(guildId, { [platform]: name || null });
  await forgetStream(guildId, platform); // switching on mid-stream stays quiet
  if (!name) return privateReply(interaction, `${label} alerts are off.`);
  const keysNote = platform === 'twitch' && !PLATFORMS.twitch.enabled()
    ? ' The Bot has no Twitch keys yet, so Twitch alerts stay off until its owner adds them.'
    : '';
  const { channelId } = await getConfig(guildId);
  const channelNote = channelId
    ? ''
    : ' Set a channel with `/stream-config channel` so the alerts have somewhere to go.';
  return privateReply(interaction, `Watching **${name}** on ${label}.${channelNote}${keysNote}`);
}

// /stream-config ping: who an alert pings.
async function setPing(interaction) {
  const pingChoice = interaction.options.getString('who');
  const role = interaction.options.getRole('role');
  const isRolePing = pingChoice === 'role';
  if (isRolePing && !role) {
    return privateReply(interaction, 'Pick the role in the **role** option.');
  }
  await updateConfig(interaction.guildId, { ping: isRolePing ? role.id : pingChoice });
  return privateReply(interaction, `Alerts ping ${isRolePing ? role : pingText(pingChoice)}.`);
}

// /stream-config preview: the settings and both alerts as members will see them, with a button
// to edit the description.
async function showPreview(interaction) {
  const { guildId } = interaction;
  return preview(interaction, {
    view: async () => {
      const settingsEmbed = replyEmbed(await showText(guildId));
      const alertEmbeds = await buildAlertPreviews(guildId, await getDescription(guildId));
      return { embeds: [settingsEmbed, ...alertEmbeds] };
    },
    edits: [{
      label: 'Edit Description',
      title: 'Go-Live Alert Description',
      inputs: async () => [buildDescriptionInput(await getDescription(guildId))],
      apply: async (fields) => {
        await setDescription(guildId, fields.text);
        if (!fields.text) return 'Description removed.';
        return 'Saved. The next go-live alerts look like the ones below.';
      },
    }],
  });
}

// /stream-config description: asks for the text under the stream title in a pop-up, saves it,
// then shows both alerts with it.
async function editDescription(interaction) {
  const { guildId } = interaction;
  const modalId = `stream-config:${interaction.id}`;
  const descriptionRow = new ActionRowBuilder()
    .addComponents(buildDescriptionInput(await getDescription(guildId)));
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(modalId)
      .setTitle('Go-Live Alert Description')
      .addComponents(descriptionRow),
  );

  const modalSubmit = await interaction.awaitModalSubmit({
    filter: (submitted) => submitted.customId === modalId,
    time: 15 * 60_000,
  }).catch(() => null);
  if (!modalSubmit) return; // closed or timed out
  const description = modalSubmit.fields.getTextInputValue('text').trim();
  await setDescription(guildId, description);
  const noteEmbed = replyEmbed(description
    ? 'Saved. The next go-live alerts look like this:'
    : 'Description removed. The next go-live alerts look like this:');
  const alertEmbeds = await buildAlertPreviews(guildId, description);
  return modalSubmit.reply({ embeds: [noteEmbed, ...alertEmbeds], flags: MessageFlags.Ephemeral });
}

// twitch and tiktok go to setWatchedStreamer. Any other subcommand is description.
const SUBCOMMANDS = {
  channel: setAlertChannel,
  ping: setPing,
  preview: showPreview,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stream-config')
    .setDescription('Staff: set up the Twitch and TikTok go-live alerts.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) => subcommand
      .setName('channel')
      .setDescription('Where the alerts are posted.')
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('Text channel')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('twitch')
      .setDescription('The Twitch channel to watch. Leave empty to stop.')
      .addStringOption((option) => option
        .setName('name')
        .setDescription('Twitch channel name')
        .setMaxLength(25)))
    .addSubcommand((subcommand) => subcommand
      .setName('tiktok')
      .setDescription('The TikTok account to watch. Leave empty to stop.')
      .addStringOption((option) => option
        .setName('name')
        .setDescription('TikTok name, without the @')
        .setMaxLength(24)))
    .addSubcommand((subcommand) => subcommand
      .setName('ping')
      .setDescription('Who an alert pings.')
      .addStringOption((option) => option
        .setName('who')
        .setDescription('Who to ping')
        .setRequired(true)
        .addChoices(...PING_CHOICES))
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The role, when you chose A Role')))
    .addSubcommand((subcommand) => subcommand
      .setName('description')
      .setDescription('Edit the text shown under the stream title.'))
    .addSubcommand((subcommand) => subcommand
      .setName('preview')
      .setDescription('See the settings and the go-live alert as members will, and edit its description.')),

  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'twitch' || subcommand === 'tiktok') {
      return setWatchedStreamer(interaction, subcommand);
    }
    const runSubcommand = SUBCOMMANDS[subcommand] ?? editDescription;
    return runSubcommand(interaction);
  },
};

module.exports.showText = showText;
