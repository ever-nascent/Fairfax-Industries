// /xp-config (Manage Server): chat XP, voice XP, the level-up channel, ignored channels,
// the Soul Bag, the max level. A slash command. `data` is what Discord shows
// (name, description, options); `execute` runs when someone uses it.
// The XP rules: utils/economy/xp.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { REPLY_COLOR } = require('../../config');
const { privateReply } = require('../../utils/embeds');
const { getSettings, updateSettings, LEVEL_LIMIT } = require('../../utils/economy/xp');

// The channels as mentions with a space between them. An empty list gives an empty string.
const channelMentions = (channelIds) => channelIds
  .map((channelId) => `<#${channelId}>`)
  .join(' ');

// The `channel` option of soul-bag-block and soul-bag-only.
const bagChannelOption = (option) => option
  .setName('channel')
  .setDescription('Text channel, forum or category')
  .addChannelTypes(
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildForum,
    ChannelType.GuildCategory,
  )
  .setRequired(true);

// Adds the picked channel to the settings list `listKey`, or takes it off when it is already there,
// and saves. Returns the channel and the list as saved.
async function toggleListedChannel(interaction, listKey) {
  const channel = interaction.options.getChannel('channel');
  const savedSettings = await updateSettings(interaction.guildId, (settings) => {
    const isListed = settings[listKey].includes(channel.id);
    settings[listKey] = isListed
      ? settings[listKey].filter((listedId) => listedId !== channel.id)
      : [...settings[listKey], channel.id];
  });
  return { channel, listedIds: savedSettings[listKey] };
}

// /xp-config chat: XP per chat message, the seconds between counted messages,
// and the shortest message that counts. `min-length` left empty keeps its saved value.
async function setChatXp(interaction) {
  const { options } = interaction;
  const minXp = options.getInteger('min');
  const maxXp = options.getInteger('max');
  const cooldownSeconds = options.getInteger('cooldown');
  if (minXp > maxXp) return privateReply(interaction, "`min` can't be bigger than `max`.");
  const minLength = options.getInteger('min-length');
  const savedSettings = await updateSettings(interaction.guildId, (settings) => {
    Object.assign(settings, { minXp, maxXp, cooldownSeconds });
    if (minLength !== null) settings.minLength = minLength;
  });
  const lengthNote = savedSettings.minLength
    ? ` Messages under **${savedSettings.minLength}** characters don't count.`
    : '';
  return privateReply(
    interaction,
    `Chat XP is now **${minXp}–${maxXp}** per message, once every **${cooldownSeconds}s**.${lengthNote}`,
  );
}

// /xp-config voice: turns voice XP on or off. `per-minute` left empty keeps its saved value.
async function setVoiceXp(interaction) {
  const isEnabled = interaction.options.getBoolean('enabled');
  const perMinute = interaction.options.getInteger('per-minute');
  const savedSettings = await updateSettings(interaction.guildId, (settings) => {
    settings.voiceEnabled = isEnabled;
    if (perMinute) settings.voiceXpPerMinute = perMinute;
  });
  return privateReply(
    interaction,
    isEnabled
      ? `Voice XP is **on**: **${savedSettings.voiceXpPerMinute} XP/min**.`
      : 'Voice XP is **off**.',
  );
}

// /xp-config level-ups: turns level-up messages on or off. Members level up either way.
async function setLevelUps(interaction) {
  const isOn = interaction.options.getBoolean('on');
  const savedSettings = await updateSettings(
    interaction.guildId,
    (settings) => (settings.levelUpsOn = isOn),
  );
  if (!isOn) {
    return privateReply(interaction, 'Level-up messages are **off**. Members still level up and get their Souls.');
  }
  return privateReply(
    interaction,
    savedSettings.levelUpChannelId
      ? `Level-up messages are **on**, in <#${savedSettings.levelUpChannelId}>.`
      : 'Level-up messages are **on**, but no channel is set. Pick one with `/xp-config level-up-channel`.',
  );
}

// /xp-config level-up-channel: where level-ups are announced. No channel turns them off.
async function setLevelUpChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  const savedSettings = await updateSettings(
    interaction.guildId,
    (settings) => (settings.levelUpChannelId = channel?.id ?? null),
  );
  if (!channel) return privateReply(interaction, 'Level-up announcements are **off**.');
  const switchedOffNote = savedSettings.levelUpsOn
    ? ''
    : ' They are switched off right now: turn them on with `/xp-config level-ups`.';
  return privateReply(interaction, `Level-ups will be announced in ${channel}.${switchedOffNote}`);
}

// /xp-config ignore-channel: no XP in a channel or category, or XP again when it was ignored.
async function toggleIgnoredChannel(interaction) {
  const { channel, listedIds } = await toggleListedChannel(interaction, 'ignoredChannelIds');
  return privateReply(
    interaction,
    listedIds.includes(channel.id)
      ? `${channel} no longer gives XP.`
      : `${channel} gives XP again.`,
  );
}

// /xp-config soul-bag: the % chance of a Soul Bag per counted chat message,
// and the minutes between bags. A chance of 0 turns them off.
async function setSoulBagDrops(interaction) {
  const bagChance = interaction.options.getNumber('chance');
  const bagCooldownMinutes = interaction.options.getInteger('cooldown');
  await updateSettings(
    interaction.guildId,
    (settings) => Object.assign(settings, { bagChance, bagCooldownMinutes }),
  );
  return privateReply(
    interaction,
    bagChance
      ? `A Soul Bag has a **${bagChance}%** chance per chat message, at most once every **${bagCooldownMinutes} min**.`
      : 'Soul Bags are **off**.',
  );
}

// /xp-config soul-bag-block: no Soul Bags in a channel or category, or allows them again.
async function toggleBagBlockedChannel(interaction) {
  const { channel, listedIds } = await toggleListedChannel(interaction, 'bagBlockedChannelIds');
  return privateReply(
    interaction,
    listedIds.includes(channel.id)
      ? `Soul Bags no longer drop in ${channel}.`
      : `Soul Bags can drop in ${channel} again.`,
  );
}

// /xp-config soul-bag-only: adds a channel to the only places Soul Bags drop, or removes it.
// With none listed, bags drop anywhere that isn't blocked.
async function toggleBagOnlyChannel(interaction) {
  const { channel, listedIds } = await toggleListedChannel(interaction, 'bagAllowedChannelIds');
  if (!listedIds.length) {
    return privateReply(interaction, `${channel} removed. No channels are listed now, so Soul Bags can drop anywhere that isn't blocked.`);
  }
  const changeText = listedIds.includes(channel.id) ? `${channel} added` : `${channel} removed`;
  return privateReply(
    interaction,
    `${changeText}. Soul Bags now drop only in ${channelMentions(listedIds)}.`,
  );
}

// /xp-config max-level: the highest level members can reach.
async function setMaxLevel(interaction) {
  const level = interaction.options.getInteger('level');
  await updateSettings(interaction.guildId, (settings) => (settings.maxLevel = level));
  return privateReply(
    interaction,
    `The max level is now **${level}**. Members already above it stay put until their XP is next worked out.`,
  );
}

// The Level-Up Channel field of /xp-config show: the channel, or why nobody sees level-ups.
function describeLevelUpChannel(settings) {
  if (!settings.levelUpsOn) {
    const keptNote = settings.levelUpChannelId
      ? `, channel kept: <#${settings.levelUpChannelId}>`
      : '';
    return `Off (\`/xp-config level-ups\`)${keptNote}`;
  }
  if (settings.levelUpChannelId) return `<#${settings.levelUpChannelId}>`;
  return 'Off: nobody sees level-ups. Set one with `/xp-config level-up-channel`.';
}

// The embed of /xp-config show: one field per XP setting.
function buildXpSettingsEmbed(settings) {
  const lengthNote = settings.minLength ? `, ${settings.minLength}+ characters` : '';
  return new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('XP Settings')
    .addFields(
      {
        name: 'Chat XP',
        value: `${settings.minXp}–${settings.maxXp} per message, every ${settings.cooldownSeconds}s${lengthNote}`,
        inline: true,
      },
      { name: 'Max Level', value: String(settings.maxLevel), inline: true },
      {
        name: 'Voice XP',
        value: settings.voiceEnabled ? `On, ${settings.voiceXpPerMinute}/min` : 'Off',
        inline: true,
      },
      {
        name: 'Soul Bag',
        value: settings.bagChance
          ? `${settings.bagChance}% per message, every ${settings.bagCooldownMinutes} min`
          : 'Off',
        inline: true,
      },
      { name: 'Level-Up Channel', value: describeLevelUpChannel(settings) },
      {
        name: 'Soul Bags Only In',
        value: channelMentions(settings.bagAllowedChannelIds) || 'Anywhere',
      },
      { name: 'No Soul Bags In', value: channelMentions(settings.bagBlockedChannelIds) || 'None' },
      { name: 'No XP In', value: channelMentions(settings.ignoredChannelIds) || 'None' },
    );
}

// /xp-config show: every XP setting of this server.
async function showXpSettings(interaction) {
  const settings = await getSettings(interaction.guildId);
  return interaction.reply({
    embeds: [buildXpSettingsEmbed(settings)],
    flags: MessageFlags.Ephemeral,
  });
}

// The function each subcommand runs. `show` is the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  chat:               setChatXp,
  voice:              setVoiceXp,
  'level-ups':        setLevelUps,
  'level-up-channel': setLevelUpChannel,
  'ignore-channel':   toggleIgnoredChannel,
  'soul-bag':         setSoulBagDrops,
  'soul-bag-block':   toggleBagBlockedChannel,
  'soul-bag-only':    toggleBagOnlyChannel,
  'max-level':        setMaxLevel,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('xp-config')
    .setDescription('Staff: manage XP and levels.')
    // Hidden from members without Manage Server. `execute` checks it again.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('chat')
        .setDescription('XP per chat message and the cooldown between counted messages.')
        .addIntegerOption((option) =>
          option
            .setName('min')
            .setDescription('Least XP per message. Default 15.')
            .setMinValue(0)
            .setMaxValue(1000)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('max')
            .setDescription('Most XP per message. Default 25.')
            .setMinValue(0)
            .setMaxValue(1000)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('cooldown')
            .setDescription('Seconds between counted messages. Default 60.')
            .setMinValue(0)
            .setMaxValue(3600)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('min-length')
            .setDescription('Shortest message in characters that counts. 0 is any. Default 0.')
            .setMinValue(0)
            .setMaxValue(200),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('voice')
        .setDescription('Turn voice XP on or off.')
        .addBooleanOption((option) =>
          option.setName('enabled').setDescription('On or off').setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('per-minute')
            .setDescription('XP per minute in voice. Default 10.')
            .setMinValue(1)
            .setMaxValue(1000),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('level-ups')
        .setDescription('Turn level-up messages on or off.')
        .addBooleanOption((option) =>
          option.setName('on').setDescription('On or off').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('level-up-channel')
        .setDescription('Where level-ups are announced. Leave empty to turn them off.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Channel')
            .addChannelTypes(ChannelType.GuildText),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('ignore-channel')
        .setDescription('No XP in this channel or category. Run again to turn it back on.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Text, voice or stage channel, forum or category')
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildForum,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildCategory,
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('soul-bag-block')
        .setDescription('No Soul Bags in this channel or category. Run again to allow them.')
        .addChannelOption(bagChannelOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('soul-bag-only')
        .setDescription('Soul Bags drop only in the channels you add here. Run again to remove one.')
        .addChannelOption(bagChannelOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('soul-bag')
        .setDescription('How often a Soul Bag drops in chat.')
        .addNumberOption((option) =>
          option
            .setName('chance')
            .setDescription('% chance per counted chat message. Default 2. 0 is off.')
            .setMinValue(0)
            .setMaxValue(100)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('cooldown')
            .setDescription('Minutes between bags. Default 60.')
            .setMinValue(0)
            .setMaxValue(1440)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('max-level')
        .setDescription('The highest level members can reach.')
        .addIntegerOption((option) =>
          option
            .setName('level')
            .setDescription('Max level. Default 99.')
            .setMinValue(1)
            .setMaxValue(LEVEL_LIMIT)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('show').setDescription('Show the current XP settings.'),
    ),

  // Runs the subcommand's handler. Anything else shows the settings.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommandName = interaction.options.getSubcommand();
    const runSubcommand = SUBCOMMAND_HANDLERS[subcommandName] ?? showXpSettings;
    return runSubcommand(interaction);
  },
};
