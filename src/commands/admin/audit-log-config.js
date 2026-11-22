// /audit-log-config (Administrator): which events #audit-log records, ignored channels/members,
// the channel itself. A slash command. `data` is what Discord shows (name, description, options);
// `execute` runs when someone uses it.
// The logging itself is utils/audit/.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
  AttachmentBuilder,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { REPLY_COLOR } = require('../../config');
const { privateReply } = require('../../utils/embeds');
const {
  EVENTS,
  getSettings,
  updateSettings,
  getHistory,
  snapshotInvites,
  findDeleter,
  ts,
  clip,
} = require('../../utils/audit/auditLog');

const ALL_EVENTS = 'all';
const FIELD_MAX_LENGTH = 1024;
const HISTORY_MAX_LENGTH = 3800;

// Adds `id` to the settings list `listKey`, or takes it off when `isListed` is false.
// Saves the settings.
const setListed = (guildId, listKey, id, isListed) => updateSettings(guildId, (settings) => {
  settings[listKey] = isListed
    ? [...new Set([...settings[listKey], id])]
    : settings[listKey].filter((listedId) => listedId !== id);
});

// The lines joined one per line, stopping before the text would pass `maxLength` characters.
function joinLinesUpTo(lines, maxLength) {
  let text = '';
  for (const line of lines) {
    if (text.length + line.length + 1 > maxLength) break;
    text += `${line}\n`;
  }
  return text;
}

// The member's whole history as a .txt file, in the order it was recorded, with full timestamps.
function buildHistoryFile(user, history) {
  const fullHistory = history
    .map((record) => `${new Date(record.at).toISOString()} ${record.text}`)
    .join('\n');
  return new AttachmentBuilder(Buffer.from(fullHistory), { name: `history-${user.id}.txt` });
}

// The mentions joined by spaces and cut to fit an embed field, or 'None' when there are none.
const mentionsOrNone = (mentions) => clip(mentions.join(' '), FIELD_MAX_LENGTH) || 'None';

// /audit-log-config event: turns one event, or every event, on or off.
async function setEventLogging(interaction) {
  const eventKey = interaction.options.getString('event');
  const isOn = interaction.options.getBoolean('on');
  if (eventKey !== ALL_EVENTS && !EVENTS[eventKey]) {
    return privateReply(interaction, 'Pick an event from the list.');
  }
  await updateSettings(interaction.guildId, (settings) => {
    const eventKeys = eventKey === ALL_EVENTS ? Object.keys(EVENTS) : [eventKey];
    settings.off = isOn
      ? settings.off.filter((offKey) => !eventKeys.includes(offKey))
      : [...new Set([...settings.off, ...eventKeys])];
  });
  const eventName = eventKey === ALL_EVENTS ? 'All Events' : `**${EVENTS[eventKey]}**`;
  return privateReply(interaction, `${eventName}: now **${isOn ? 'on' : 'off'}**.`);
}

// /audit-log-config ignore-channel: stops or starts logging a channel,
// or a category and every channel in it.
async function setChannelIgnored(interaction) {
  const channel = interaction.options.getChannel('channel');
  const isIgnored = interaction.options.getBoolean('ignore');
  await setListed(interaction.guildId, 'ignoredChannels', channel.id, isIgnored);
  const isCategory = channel.type === ChannelType.GuildCategory;
  const childChannelsNote = isCategory ? ' and every channel in it' : '';
  return privateReply(
    interaction,
    isIgnored
      ? `Nothing in ${channel}${childChannelsNote} is logged now.`
      : `${channel}${childChannelsNote} is logged again.`,
  );
}

// /audit-log-config ignore-member: stops or starts logging what a member does.
async function setMemberIgnored(interaction) {
  const user = interaction.options.getUser('member');
  const isIgnored = interaction.options.getBoolean('ignore');
  await setListed(interaction.guildId, 'ignoredMembers', user.id, isIgnored);
  return privateReply(
    interaction,
    isIgnored ? `Nothing ${user} does is logged now.` : `${user} is logged again.`,
  );
}

// /audit-log-config channel: moves the audit log. It starts recording from now.
async function setLogChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  await updateSettings(interaction.guildId, (settings) => (settings.channelId = channel.id));
  await snapshotInvites(interaction.guild); // so the first joins can name their invite
  await findDeleter(interaction.guild); // and old deletes aren't blamed for new ones
  return privateReply(interaction, `The audit log now posts in ${channel} and starts recording from now. Its permissions weren't changed: check who can see it.`);
}

// /audit-log-config account-age: joins from accounts younger than this many days are flagged.
async function setNewAccountDays(interaction) {
  const days = interaction.options.getInteger('days');
  await updateSettings(interaction.guildId, (settings) => (settings.newAccountDays = days));
  return privateReply(interaction, `Joins from accounts younger than **${days} day${days === 1 ? '' : 's'}** are flagged as new accounts.`);
}

// /audit-log-config history: a member's records, newest first.
// When they don't all fit, the full list comes as a file.
async function showMemberHistory(interaction) {
  const user = interaction.options.getUser('member');
  const history = await getHistory(interaction.guildId, user.id);
  if (!history.length) return privateReply(interaction, `Nothing recorded for ${user} yet.`);
  const lines = history
    .map((record) => `${ts(record.at)} ${record.text}`)
    .reverse(); // newest first
  const text = joinLinesUpTo(lines, HISTORY_MAX_LENGTH);
  const shownCount = text.trim().split('\n').length;
  const isCut = shownCount < lines.length;
  const cutNote = isCut ? `, newest ${shownCount} shown, all in the file` : '';
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle(`History: ${user.username}`)
    .setDescription(text)
    .setFooter({ text: `User ID: ${user.id} | ${history.length} records${cutNote}` });
  const files = isCut ? [buildHistoryFile(user, history)] : [];
  return interaction.reply({
    embeds: [embed],
    files,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// /audit-log-config overview: the log channel, the new-account age, and what is off or ignored.
async function showOverview(interaction) {
  const settings = await getSettings(interaction.guildId);
  const offEvents = Object.keys(EVENTS).filter((eventKey) => settings.off.includes(eventKey));
  const offEventNames = offEvents.map((eventKey) => EVENTS[eventKey]).join('\n');
  const ignoredChannelMentions = settings.ignoredChannels.map((id) => `<#${id}>`);
  const ignoredMemberMentions = settings.ignoredMembers.map((id) => `<@${id}>`);
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('Audit Log Overview')
    .addFields(
      {
        name: 'Log Channel',
        value: settings.channelId
          ? `<#${settings.channelId}>`
          : 'Not set: nothing is logged. Use /audit-log-config channel.',
        inline: true,
      },
      { name: 'New Account Under', value: `${settings.newAccountDays} days`, inline: true },
      {
        name: `Events Off: ${offEvents.length}/${Object.keys(EVENTS).length}`,
        value: clip(offEventNames, FIELD_MAX_LENGTH) || 'All Events Are Enabled',
      },
      { name: 'Ignored Channels', value: mentionsOrNone(ignoredChannelMentions) },
      { name: 'Ignored Members', value: mentionsOrNone(ignoredMemberMentions) },
    );
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

// The function each subcommand runs. `overview` is the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  event:            setEventLogging,
  'ignore-channel': setChannelIgnored,
  'ignore-member':  setMemberIgnored,
  channel:          setLogChannel,
  'account-age':    setNewAccountDays,
  history:          showMemberHistory,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('audit-log-config')
    .setDescription('Staff: choose what the audit log records.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('event')
        .setDescription('Turn one event or every event on or off.')
        .addStringOption((option) =>
          option
            .setName('event')
            .setDescription('Start typing to search')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addBooleanOption((option) =>
          option.setName('on').setDescription('On or off').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('ignore-channel')
        .setDescription('Stop or start logging what happens in a channel or category.')
        .addChannelOption((option) =>
          option.setName('channel').setDescription('Channel or category').setRequired(true),
        )
        .addBooleanOption((option) =>
          option
            .setName('ignore')
            .setDescription('True = ignore it, false = log it again')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('ignore-member')
        .setDescription('Stop or start logging what a member does.')
        .addUserOption((option) =>
          option.setName('member').setDescription('Member').setRequired(true),
        )
        .addBooleanOption((option) =>
          option
            .setName('ignore')
            .setDescription('True = ignore them, false = log them again')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('channel')
        .setDescription('Move the audit log to another channel.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Channel')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('account-age')
        .setDescription('Flag joins from accounts younger than this.')
        .addIntegerOption((option) =>
          option
            .setName('days')
            .setDescription('Days. Default 7.')
            .setMinValue(1)
            .setMaxValue(365)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('history')
        .setDescription("A member's names, nicknames, joins/leaves and mod actions.")
        .addUserOption((option) =>
          option
            .setName('member')
            .setDescription('A member, also one who has left')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('overview').setDescription('Show the current audit log settings.'),
    ),

  // Suggests up to 25 events whose key or name holds what staff typed, with All Events first.
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const choices = [[ALL_EVENTS, 'All Events'], ...Object.entries(EVENTS)]
      .filter(([eventKey, name]) => eventKey.includes(typed) || name.toLowerCase().includes(typed))
      .slice(0, 25)
      .map(([eventKey, name]) => ({ name: name.slice(0, 100), value: eventKey }));
    await interaction.respond(choices);
  },

  // Runs the subcommand's handler. Anything else shows the overview.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.Administrator))) return;
    const runSubcommand = SUBCOMMAND_HANDLERS[interaction.options.getSubcommand()] ?? showOverview;
    return runSubcommand(interaction);
  },
};
