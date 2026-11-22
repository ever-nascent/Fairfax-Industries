// /lfg mode: ping the LFG role and open a voice lobby.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// Lobbies, roles and channels: utils/server/lfg.js.
const {
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  MessageFlags,
} = require('discord.js');
const { BRAND_COLOR } = require('../../config');
const { replyEmbed, privateReply } = require('../../utils/embeds');
const {
  RANKS,
  MODES,
  lfgRoleName,
  joinableRanks,
  getSettings,
  registerLobby,
  findOpenLobbyFor,
  getTimeoutMinutes,
  isSetUp,
  regionForChannel,
} = require('../../utils/server/lfg');

// The highest rank role the member holds, or null when they hold none. RANKS runs lowest to highest.
const highestRankHeld = (settings, member) => {
  const heldRanks = RANKS.filter((rankName) => member.roles.cache.has(settings.roles[rankName]));
  return heldRanks[heldRanks.length - 1] ?? null; // if they somehow hold several, use the highest
};

// The role an LFG post pings and the roles that may join its lobby. `allowedRoleIds` null means anyone can join.
// A ranked lobby pings its rank's LFG role, and only the ranks that may play with that rank can join.
function lobbyAccess(settings, mode, rank) {
  if (mode !== 'ranked') {
    return { pingRoleId: settings.roles[MODES[mode].lfgRole], allowedRoleIds: null };
  }
  return {
    pingRoleId: settings.roles[lfgRoleName(rank)],
    allowedRoleIds: joinableRanks(rank).map((rankName) => settings.roles[rankName]),
  };
}

// Voice channel overwrites that keep everyone but the allowed roles out of a lobby. The bot keeps Connect and
// Manage Channels. Empty when `allowedRoleIds` is null, so anyone can join.
function lobbyOverwrites(guild, allowedRoleIds) {
  if (!allowedRoleIds) return [];
  return [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect] },
    ...allowedRoleIds.map((roleId) => ({ id: roleId, allow: [PermissionFlagsBits.Connect] })),
    { id: guild.members.me.id, allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] },
  ];
}

// The public LFG post: who is looking, the lobby to join and, for ranked, the ranks that can join.
function buildLfgEmbed(guild, user, voice, fullLabel, rank) {
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Looking for a Game: ${fullLabel}`)
    .setDescription(`${user} is looking for a **${fullLabel}** game!\nJoin the lobby: ${voice}`)
    .setThumbnail(user.displayAvatarURL())
    .setFooter({ text: `Lobby deletes itself after ${getTimeoutMinutes(guild.id)} min with nobody in it` })
    .setTimestamp();
  if (rank) {
    embed.addFields({ name: 'Who Can Join', value: joinableRanks(rank).join(', ') });
  }
  return embed;
}

// The private reply when the LFG post could not be sent and its lobby was deleted.
function buildPostFailedEmbed(label, region) {
  return replyEmbed('An error occurred while posting your LFG. The lobby has been removed. Please run `/lfg` again.')
    .setColor(0xed4245) // Discord red: an error
    .setTitle('LFG Not Created')
    .addFields(
      { name: 'Mode', value: label, inline: true },
      { name: 'Region', value: region.label, inline: true },
      { name: 'Lobby', value: 'Removed', inline: true },
    )
    .setTimestamp();
}

// Mentions of every region's LFG channel, for a member who ran /lfg somewhere else.
const lfgChannelMentions = (settings) => Object.values(settings.regions ?? {})
  .map((savedRegion) => `<#${savedRegion.channelId}>`)
  .join(' ');

// The server's #roles text channel, where members pick a rank role. Undefined when there is none.
const findRolesChannel = (guild) => guild.channels.cache.find(
  (channel) => channel.name === 'roles' && channel.type === ChannelType.GuildText,
);

// Creates the lobby's voice channel in the LFG category, named after the region, the mode and the member.
function createLobbyVoice(interaction, settings, region, label, allowedRoleIds) {
  const { guild, member, user } = interaction;
  return guild.channels.create({
    name: `${region.label} · ${label} · ${member.displayName}`.slice(0, 100),
    type: ChannelType.GuildVoice,
    parent: settings.categoryId,
    permissionOverwrites: lobbyOverwrites(guild, allowedRoleIds),
    reason: `/lfg by ${user.tag}`,
  });
}

// Sends the LFG post and returns its message. Undefined when the post fails, which is logged.
const sendLfgPost = (lfgChannel, pingRoleId, embed) => lfgChannel
  .send({
    content: `<@&${pingRoleId}>`,
    embeds: [embed],
    allowedMentions: { roles: [pingRoleId] }, // ping only the LFG role; the runner is shown, not pinged
  })
  .catch((error) => console.error('[lfg] Post failed:', error.message));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lfg')
    .setDescription('Look for a Deadlock game: pings players and opens a voice lobby.')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('Game mode')
        .setRequired(true)
        .addChoices(
          { name: 'Standard', value: 'standard' },
          { name: 'Street Brawl', value: 'streetbrawl' },
          { name: 'Ranked', value: 'ranked' },
        ),
    ),

  // Opens a voice lobby and pings the LFG role in this channel, or tells the member privately why it can't.
  async execute(interaction) {
    const reply = (text) => privateReply(interaction, text);
    const { guild, member, user } = interaction;
    const mode = interaction.options.getString('mode');
    const settings = await getSettings(guild.id);
    if (!isSetUp(settings)) {
      return reply('LFG is not set up in this server yet. A server admin can run `/lfg-config setup`.');
    }
    if (settings.disabledModes?.includes(mode)) return reply(`${MODES[mode].label} LFG is turned off right now.`);

    // The region comes from the channel /lfg is run in.
    const region = regionForChannel(settings, interaction.channelId);
    if (!region) return reply(`Run /lfg in an LFG channel: ${lfgChannelMentions(settings)}`);

    // One open lobby per person.
    const openLobbyChannelId = await findOpenLobbyFor(guild, user.id);
    if (openLobbyChannelId) return reply(`You already have an open lobby: <#${openLobbyChannelId}>`);

    // A ranked lobby is for the member's rank, so a member with no rank role can't open one.
    const rank = mode === 'ranked' ? highestRankHeld(settings, member) : null;
    if (mode === 'ranked' && !rank) {
      return reply(`You don't have a rank role yet. Grab yours in ${findRolesChannel(guild) ?? '#roles'} first.`);
    }
    const { pingRoleId, allowedRoleIds } = lobbyAccess(settings, mode, rank);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const label = rank ? `${MODES.ranked.label} · ${rank}` : MODES[mode].label;
    const fullLabel = `${region.label} ${label}`;
    const voice = await createLobbyVoice(interaction, settings, region, label, allowedRoleIds);

    const lfgChannel = interaction.channel;
    const message = await sendLfgPost(
      lfgChannel,
      pingRoleId,
      buildLfgEmbed(guild, user, voice, fullLabel, rank),
    );
    // No post, no lobby: delete the voice channel so it isn't left behind, and tell the runner.
    if (!message) {
      await voice.delete('LFG post failed').catch(() => null);
      return interaction.editReply({ embeds: [buildPostFailedEmbed(label, region)] });
    }

    await registerLobby(interaction.client, voice, {
      ownerId: user.id,
      mode,
      rank,
      region: region.key,
      messageId: message.id,
      textChannelId: lfgChannel.id,
    });

    await interaction.editReply({ embeds: [replyEmbed(`Lobby created: ${voice}. Posted here.`)] });
  },
};
