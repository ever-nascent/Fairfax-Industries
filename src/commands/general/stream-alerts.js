// /stream-alerts add | remove | list, for Manage Server: more go-live alerts for this server. Staff add a
// Twitch or TikTok account, and staff remove any.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// The rules and the clock: utils/server/streams.js, events/streamsReady.js.
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const {
  PLATFORMS,
  NAME_OK,
  MAX_STREAMERS,
  getConfig,
  addStreamer,
  removeStreamer,
} = require('../../utils/server/streams');

// The web address of an account's channel, by platform.
const CHANNEL_URL = {
  twitch: (login) => `https://www.twitch.tv/${login}`,
  tiktok: (login) => `https://www.tiktok.com/@${login}`,
};
// The required platform option of /stream-alerts add: Twitch or TikTok.
const platformOption = (option) => option
  .setName('platform')
  .setDescription('Where They Stream')
  .setRequired(true)
  .addChoices({ name: 'Twitch', value: 'twitch' }, { name: 'TikTok', value: 'tiktok' });

// The account's name in bold, as a link: the name opens their channel.
const linkedName = (platform, login) => `[**${login}**](${CHANNEL_URL[platform](login)})`;

// Whether the account is live now. Null when its platform has no keys or the check fails.
const fetchLiveState = (account) => {
  const streamPlatform = PLATFORMS[account.platform];
  return streamPlatform.enabled() ? streamPlatform.fetchLive(account.login).catch(() => null) : null;
};

// How the list shows who alerts ping: a role mention, @everyone, or Nobody.
const describePing = (ping) => {
  if (/^\d+$/.test(ping)) return `<@&${ping}>`;
  return ping === 'everyone' ? '@everyone' : 'Nobody';
};

// One line of the list: the platform, the linked account name and, for an added Streamer, who added them.
const accountLine = (account) => {
  const addedByNote = account.addedBy ? `, added by <@${account.addedBy}>` : '';
  const accountLink = linkedName(account.platform, account.login);
  return `- ${PLATFORMS[account.platform].label}: ${accountLink}${addedByNote}`;
};

// /stream-alerts list: every account with alerts, the server's own channels first, then where alerts post,
// who they ping and who is live now. Sent privately with no pings.
async function showLiveAlertsList(interaction, streamConfig) {
  const accounts = [
    ...['twitch', 'tiktok']
      .filter((platform) => streamConfig[platform])
      .map((platform) => ({ platform, login: streamConfig[platform] })),
    ...streamConfig.streamers,
  ];
  await interaction.deferReply({ flags: MessageFlags.Ephemeral }); // "live now" is a web request per account
  const liveStates = await Promise.all(accounts.map(fetchLiveState));
  const accountsText = accounts.map(accountLine).join('\n')
    || 'No Streamers are configured for Live Alerts.';
  const liveAccounts = accounts
    .filter((account, accountIndex) => liveStates[accountIndex])
    .map((account) => `**${account.login}** on ${PLATFORMS[account.platform].label}`);
  const settingsText = [
    // no channel: /stream-alerts add says so
    streamConfig.channelId ? `Alerts post in <#${streamConfig.channelId}>.` : '',
    `Pings: ${describePing(streamConfig.ping)}`,
    liveAccounts.length ? `Live now: ${liveAccounts.join(', ')}` : '',
  ].filter(Boolean).join('\n');
  const embed = replyEmbed(`${accountsText}\n\n${settingsText}`).setTitle('Live Alerts');
  return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

// /stream-alerts add: checks the username and that the account exists, then adds it to this server's alerts.
// Refused privately when alerts have no channel, the platform has no keys or the list is full.
async function addLiveAlert(interaction, streamConfig) {
  if (!streamConfig.channelId) {
    return privateReply(
      interaction,
      'Live Alerts do not have a designated channel.\n\nPlease use `/stream-config channel` to select\none, then re-attempt adding a Streamer.',
    );
  }
  const platform = interaction.options.getString('platform');
  const platformLabel = PLATFORMS[platform].label;
  const username = interaction.options.getString('name').trim().replace(/^@/, '');
  if (!NAME_OK[platform].test(username)) {
    return privateReply(interaction, `**${username}** isn't a ${platformLabel} username.`);
  }
  if (!PLATFORMS[platform].enabled()) {
    return privateReply(interaction, `${platformLabel} alerts are off. The Bot has no ${platformLabel} keys.`);
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral }); // the account check below is a web request
  try {
    await PLATFORMS[platform].verify(username); // throws for an account that does not exist
  } catch {
    return interaction.editReply(`I couldn't find **${username}** on ${platformLabel}. Check the spelling.`);
  }
  const addOutcome = await addStreamer(interaction.guildId, platform, username, interaction.user.id);
  if (!addOutcome.ok) {
    return interaction.editReply(addOutcome.reason === 'full'
      ? `This Server has **${MAX_STREAMERS}** added Streamers, the most it can have. Remove one first.`
      : `**${username}** is already on the Live Alerts.`);
  }
  return interaction.editReply(
    `**${username}** is on the Live Alerts. When they go live on ${platformLabel}, an alert posts in <#${streamConfig.channelId}>.`,
  );
}

// /stream-alerts remove: takes a Streamer off this server's alerts. The picked value is "platform:name",
// and everything after the first colon is the name.
async function removeLiveAlert(interaction) {
  const [platform, ...nameParts] = interaction.options.getString('streamer').split(':');
  const username = nameParts.join(':');
  const removeOutcome = PLATFORMS[platform]
    ? await removeStreamer(interaction.guildId, platform, username)
    : 'none';
  const replyByOutcome = {
    ok: `**${username}** is off the Live Alerts.`,
    none: "That Streamer isn't on the Live Alerts. Pick one from the list.",
  };
  return privateReply(interaction, replyByOutcome[removeOutcome]);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stream-alerts')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDescription('Live Alerts: this Server is notified when a specified Twitch or TikTok Streamer goes live.')
    .addSubcommand((subcommand) => subcommand
      .setName('add')
      .setDescription('Add a Streamer to the Live Alerts list.')
      .addStringOption(platformOption)
      .addStringOption((option) => option
        .setName('name')
        .setDescription('Their Username, No @')
        .setMaxLength(25)
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('remove')
      .setDescription('Remove a Streamer from the Live Alerts list.')
      .addStringOption((option) => option
        .setName('streamer')
        .setDescription('The Streamer')
        .setRequired(true)
        .setAutocomplete(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('list')
      .setDescription('Every Streamer on the Live Alerts list, and where the alerts post.')),

  // Lists this server's added Streamers that match what was typed. Values are "platform:name".
  async autocomplete(interaction) {
    const typedText = interaction.options.getFocused().toLowerCase();
    const { streamers } = await getConfig(interaction.guildId);
    const matchingStreamers = streamers.filter(
      (streamer) => streamer.login.toLowerCase().includes(typedText),
    );
    await interaction.respond(matchingStreamers
      .slice(0, 25)
      .map((streamer) => ({
        name: `${PLATFORMS[streamer.platform].label}: ${streamer.login}`,
        value: `${streamer.platform}:${streamer.login}`,
      })));
  },

  // Staff only. Loads this server's alert settings, then runs the subcommand.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommand = interaction.options.getSubcommand();
    const streamConfig = await getConfig(interaction.guildId);
    if (subcommand === 'list') return showLiveAlertsList(interaction, streamConfig);
    if (subcommand === 'add') return addLiveAlert(interaction, streamConfig);
    return removeLiveAlert(interaction);
  },
};
