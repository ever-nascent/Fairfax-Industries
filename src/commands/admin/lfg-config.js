// /lfg-config (Manage Channels): set LFG up in a server with `setup` and `pings-menu`,
// close a lobby, the empty-lobby timeout, the lobby category, mode settings, and the LFG regions:
// add, remove, or rename a region's channel and role. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// Lobbies and the region list: utils/server/lfg.js.
// The "rename the role too?" buttons: components/lfgRegions.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { REPLY_COLOR } = require('../../config');
const { replyEmbed, privateReply } = require('../../utils/embeds');
const { findOrCreateChannel } = require('../../utils/guild');
const { menusWithRole, fetchMenuMessage, dropOption } = require('../../utils/server/reactionRoles');
const { pingMenuMessage } = require('../../components/lfgPings');
const {
  MODES,
  getSettings,
  updateSettings,
  closeLobby,
  isLobby,
  openLobbies,
  regionKey,
  regionChannelName,
  ensureInfrastructure,
  isSetUp,
  RANKS,
  PING_ROLES,
} = require('../../utils/server/lfg');

const MODE_CHOICES = Object.entries(MODES).map(([modeKey, mode]) => ({
  name: mode.label,
  value: modeKey,
}));

// The "what now" lines at the end of the /lfg-config setup reply.
const SETUP_NEXT_STEPS = [
  '**Next:**',
  '• `/lfg-config pings-menu` in a channel members can see: they pick their LFG pings from it.',
  '• Ranked LFG uses the rank roles, Initiate to Eternus. Give members theirs with `/reaction-roles`, or by hand.',
  '• `/lfg-config region-add` for more regions, and `/lfg` to start a lobby inside a region channel.',
];

// The required `region` option, with autocomplete.
const regionOption = (option) =>
  option
    .setName('region')
    .setDescription('Pick a region')
    .setAutocomplete(true)
    .setRequired(true);

// A region as one line: its label, its channel and its role if it has one.
const regionLine = (region) =>
  `**${region.label}** <#${region.channelId}>${region.roleId ? ` · <@&${region.roleId}>` : ''}`;

// Fills in the deferred reply with `text` in a green embed.
const editReplyText = (interaction, text) => interaction.editReply({ embeds: [replyEmbed(text)] });

// Why `role` can't be linked to a region, or null when it can. @everyone and Bot roles can't.
const findRoleLinkProblem = (guild, role) =>
  role && (role.id === guild.id || role.managed)
    ? `${role} can't be linked: it's @everyone or belongs to a Bot.`
    : null;

// Whether a region other than `ownKey` already shows `label`, ignoring case.
const isLabelTaken = (regions, label, ownKey) => Object.entries(regions).some(
  ([savedKey, region]) => savedKey !== ownKey && region.label.toLowerCase() === label.toLowerCase(),
);

// Autocomplete choices for the `region` option: the regions whose label has the typed text.
async function regionChoices(guildId, typed) {
  const savedSettings = await getSettings(guildId);
  return Object.entries(savedSettings?.regions ?? {})
    .filter(([, region]) => region.label.toLowerCase().includes(typed))
    .slice(0, 25)
    .map(([savedKey, region]) => ({ name: region.label, value: savedKey }));
}

// Autocomplete choices for the `lobby` option: the open lobbies whose name has the typed text.
async function lobbyChoices(guild, typed) {
  const lobbies = await openLobbies(guild);
  return lobbies
    .filter((lobby) => lobby.name.toLowerCase().includes(typed))
    .slice(0, 25)
    .map((lobby) => ({ name: lobby.name.slice(0, 100), value: lobby.id }));
}

// The /lfg-config setup reply: what was made or found, the regions, and what to do next.
function buildSetupReport(lfgSettings) {
  const regionLines = Object.values(lfgSettings.regions).map(regionLine).join('\n');
  return [
    `LFG is set up. I made or found ${RANKS.length} rank roles, ${PING_ROLES.length} LFG ping roles and an **LFG** category.`,
    '',
    '**Regions**',
    regionLines,
    '',
    ...SETUP_NEXT_STEPS,
  ].join('\n');
}

// /lfg-config setup: makes or finds the rank and ping roles, the LFG category and a first region.
async function setUpLfg(interaction) {
  const label = (interaction.options.getString('region') ?? 'Any').trim() || 'Any';
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const firstRegion = { label, name: regionChannelName(label) };
    const lfgSettings = await ensureInfrastructure(interaction.guild, {
      regions: { [regionKey(label, {})]: firstRegion },
    });
    return interaction.editReply({ embeds: [replyEmbed(buildSetupReport(lfgSettings))] });
  } catch (error) {
    console.error('[lfg] /lfg-config setup failed:', error);
    return editReplyText(interaction, "I couldn't finish setting LFG up. Check that I have **Manage Roles** and **Manage Channels**, then run `/lfg-config setup` again.");
  }
}

// /lfg-config pings-menu: posts the LFG Pings dropdown in this channel.
async function postPingsMenu(interaction) {
  await interaction.channel.send(pingMenuMessage());
  return privateReply(interaction, 'Posted the LFG Pings dropdown.');
}

// /lfg-config close: closes an open lobby now, even with people in it.
async function closeLobbyNow(interaction) {
  const lobby = interaction.guild.channels.cache.get(interaction.options.getString('lobby'));
  if (!lobby || !(await isLobby(lobby.id))) {
    return privateReply(interaction, "That lobby isn't open anymore. Pick one from the list.");
  }
  const reason = interaction.options.getString('reason');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reasonNote = reason ? `: ${reason}` : '';
  await closeLobby(interaction.client, lobby.id, {
    why: `closed by ${interaction.user.tag}${reasonNote}`.slice(0, 400),
    force: true,
  });
  const closedEmbed = replyEmbed(`Closed **${lobby.name}**.`).setTimestamp();
  return interaction.editReply({ embeds: [closedEmbed] });
}

// /lfg-config timeout: how many minutes an empty lobby waits before it deletes itself.
async function setEmptyTimeout(interaction) {
  const minutes = interaction.options.getInteger('minutes');
  await updateSettings(interaction.guildId, (savedSettings) => (
    savedSettings.timeoutMinutes = minutes
  ));
  return privateReply(interaction, `LFG VC's will now automatically be deleted when vacant for **${minutes} minute${minutes === 1 ? '' : 's'}**.`);
}

// /lfg-config lobby-category: the category new lobby voice channels are made in.
async function setLobbyCategory(interaction) {
  const category = interaction.options.getChannel('category');
  await updateSettings(interaction.guildId, (savedSettings) => (
    savedSettings.categoryId = category.id
  ));
  return privateReply(interaction, `New LFG VC's will be created under the **${category.name}** category.`);
}

// /lfg-config mode: turns a game mode on or off for /lfg.
async function setModeEnabled(interaction) {
  const modeKey = interaction.options.getString('mode');
  const isEnabled = interaction.options.getBoolean('enabled');
  await updateSettings(interaction.guildId, (savedSettings) => {
    const disabledModes = new Set(savedSettings.disabledModes ?? []);
    if (isEnabled) disabledModes.delete(modeKey);
    else disabledModes.add(modeKey);
    savedSettings.disabledModes = [...disabledModes];
  });
  return privateReply(interaction, `**${MODES[modeKey].label}** is now **${isEnabled ? 'enabled' : 'disabled'}** for /lfg.`);
}

// /lfg-config region-add: adds a region with the picked channel, or a new #lfg-<name> one.
// A linked role needs the staff member to have Manage Roles.
async function addRegion(interaction, lfgSettings, regions) {
  const { guild } = interaction;
  const label = interaction.options.getString('name').trim();
  const pickedChannel = interaction.options.getChannel('channel');
  const role = interaction.options.getRole('role');
  if (isLabelTaken(regions, label)) {
    return privateReply(interaction, `There is already a region called **${label}**.`);
  }
  const roleProblem = findRoleLinkProblem(guild, role);
  if (roleProblem) return privateReply(interaction, roleProblem);
  if (role && !(await requirePermission(interaction, PermissionFlagsBits.ManageRoles))) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const channel = pickedChannel ?? (await findOrCreateChannel(
    guild,
    {
      name: regionChannelName(label),
      type: ChannelType.GuildText,
      parent: lfgSettings.lfgCategoryId,
    },
    null,
  ));
  if (Object.values(regions).some((region) => region.channelId === channel.id)) {
    return editReplyText(interaction, `${channel} is already a region's channel.`);
  }
  const newKey = regionKey(label, regions);
  const region = {
    label,
    name: channel.name,
    channelId: channel.id,
    ...(role && { roleId: role.id }),
  };
  await updateSettings(interaction.guildId, (savedSettings) => (
    savedSettings.regions = { ...savedSettings.regions, [newKey]: region }
  ));
  return editReplyText(interaction, `Added the region ${regionLine(region)}. \`/lfg\` works in ${channel} now.`);
}

// The region staff picked in the `region` option, with its role and its channel.
// `role` and `channel` are empty when the region has none or they were deleted.
// Returns null when there is no such region.
async function findPickedRegion(interaction, regions) {
  const { guild } = interaction;
  const pickedKey = interaction.options.getString('region');
  const region = regions[pickedKey];
  if (!region) return null;
  const role = region.roleId ? guild.roles.cache.get(region.roleId) : null;
  const channel = await guild.channels.fetch(region.channelId).catch(() => null);
  return { pickedKey, region, role, channel };
}

// /lfg-config region-role: links a role to the region, or unlinks it when no role is given.
async function linkRegionRole(interaction, regions, { pickedKey, region }) {
  if (!(await requirePermission(interaction, PermissionFlagsBits.ManageRoles))) return;
  const newRole = interaction.options.getRole('role');
  const roleProblem = findRoleLinkProblem(interaction.guild, newRole);
  if (roleProblem) return privateReply(interaction, roleProblem);
  await updateSettings(interaction.guildId, (savedSettings) => {
    const { roleId: _oldRoleId, ...regionWithoutRole } = savedSettings.regions[pickedKey];
    const linkedRegion = { ...regionWithoutRole, ...(newRole && { roleId: newRole.id }) };
    savedSettings.regions = { ...savedSettings.regions, [pickedKey]: linkedRegion };
  });
  return privateReply(
    interaction,
    newRole
      ? `**${region.label}** is now linked to ${newRole}.`
      : `**${region.label}** has no linked role now.`,
  );
}

// Asks whether to rename the region's role too.
// Rename Role opens a pop-up to type its new name, handled in components/lfgRegions.js.
function askAboutRoleRename(interaction, pickedKey, role, renamedText) {
  const userId = interaction.user.id;
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`lfg_role:rename:${userId}:${pickedKey}`)
      .setLabel('Rename Role')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`lfg_role:keep:${userId}:${pickedKey}`)
      .setLabel('Keep Role Name')
      .setStyle(ButtonStyle.Secondary),
  );
  return interaction.editReply({
    embeds: [replyEmbed(`${renamedText}\nThis region has the role ${role}. Rename it too?`)],
    components: [buttons],
  });
}

// /lfg-config region-rename: renames the region's channel, the label shown on lobbies, or both.
// When the region has a role, asks about renaming that too.
async function renameRegion(interaction, regions, { pickedKey, region, role, channel }) {
  const channelName = interaction.options.getString('channel-name');
  const label = interaction.options.getString('label')?.trim();
  if (!channelName && !label) {
    return privateReply(interaction, 'Give a new channel name, a new label, or both.');
  }
  if (label && isLabelTaken(regions, label, pickedKey)) {
    return privateReply(interaction, `There is already a region called **${label}**.`);
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (channelName && channel) {
    // Discord only allows 2 channel renames per 10 minutes.
    const renameError = await channel
      .setName(channelName, `LFG region renamed by ${interaction.user.tag}`)
      .then(() => null, (error) => error.message);
    if (renameError) {
      return editReplyText(interaction, `I couldn't rename ${channel}: ${renameError}`);
    }
  }
  await updateSettings(interaction.guildId, (savedSettings) => {
    const renamedRegion = {
      ...region,
      label: label ?? region.label,
      name: channel?.name ?? region.name,
    };
    savedSettings.regions = { ...savedSettings.regions, [pickedKey]: renamedRegion };
  });
  const channelNote = channel ? ` ${channel}` : '';
  const labelNote = label ? `, now shown as **${label}** on lobbies` : '';
  const renamedText = `Renamed${channelNote}${labelNote}.`;
  if (!role) return editReplyText(interaction, renamedText);
  return askAboutRoleRename(interaction, pickedKey, role, renamedText);
}

// Takes the role off one #roles menu. Returns whether it was on there and is gone now.
// A dropdown menu needs its message. Any other menu needs the message's embed too.
async function dropRoleFromMenu(guild, menuMessageId, menu, roleId) {
  const menuMessage = await fetchMenuMessage(guild, menuMessageId, menu);
  const isMenuThere = Boolean(menu.style === 'dropdown' ? menuMessage : menuMessage?.embeds[0]);
  if (!isMenuThere) return false;
  return dropOption(menuMessage, menuMessageId, menu, roleId);
}

// Deletes the region's role and takes it off the #roles menus that offer it.
// Returns the lines that tell staff what happened.
async function deleteRegionRole(guild, role, auditReason) {
  try {
    await role.delete(auditReason);
  } catch (error) {
    return [`I couldn't delete ${role.name}: ${error.message}`];
  }
  const lines = [`Deleted the role **${role.name}**.`];
  // The role may be a #roles option: take it off those menus too, or they'd show a deleted role.
  for (const [menuMessageId, menu] of await menusWithRole(guild.id, role.id)) {
    if (await dropRoleFromMenu(guild, menuMessageId, menu, role.id)) {
      lines.push(`Took it off the menu \`${menuMessageId}\` in <#${menu.channelId}>.`);
    }
  }
  return lines;
}

// Deletes the region's channel. Returns the line that tells staff how it went.
async function deleteRegionChannel(channel, auditReason) {
  try {
    await channel.delete(auditReason);
  } catch (error) {
    return `I couldn't delete the channel: ${error.message}`;
  }
  return `Deleted **#${channel.name}**.`;
}

// /lfg-config region-remove: removes the region, and deletes its channel and role if staff say so.
// The last region can't be removed, since /lfg needs one.
async function removeRegion(interaction, regions, { pickedKey, region, role, channel }) {
  if (Object.keys(regions).length === 1) {
    return privateReply(interaction, "That's the only LFG region left, and `/lfg` needs one. Add another first, or rename this one.");
  }
  const shouldDeleteChannel = interaction.options.getBoolean('delete-channel');
  const shouldDeleteRole = interaction.options.getBoolean('delete-role');
  const deletesRole = shouldDeleteRole && role;
  if (deletesRole && !(await requirePermission(interaction, PermissionFlagsBits.ManageRoles))) {
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await updateSettings(interaction.guildId, (savedSettings) => {
    const { [pickedKey]: _removedRegion, ...remainingRegions } = savedSettings.regions;
    savedSettings.regions = remainingRegions;
  });
  const lines = [`Removed the region **${region.label}**.`];
  const auditReason = `LFG region ${region.label} removed by ${interaction.user.tag}`;

  if (deletesRole) {
    lines.push(...(await deleteRegionRole(interaction.guild, role, auditReason)));
  } else if (role) {
    lines.push(`Kept the role ${role}.`);
  }

  if (shouldDeleteChannel && channel) lines.push(await deleteRegionChannel(channel, auditReason));
  else if (channel) lines.push(`Kept ${channel} as a normal channel.`);

  return editReplyText(interaction, lines.join('\n'));
}

// /lfg-config show: the regions, lobby category, empty timeout and which modes are on.
function showSettings(interaction, lfgSettings, regions) {
  const disabledModes = new Set(lfgSettings.disabledModes ?? []);
  const regionLines = Object.values(regions).map(regionLine).join('\n').slice(0, 1024);
  const modeStates = Object.entries(MODES)
    .map(([modeKey, mode]) => `${mode.label}: ${disabledModes.has(modeKey) ? 'Off' : '**On**'}`)
    .join(' · ');
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('LFG Settings')
    .addFields(
      { name: 'Regions', value: regionLines || 'none' },
      { name: 'Lobby Category', value: `<#${lfgSettings.categoryId}>`, inline: true },
      { name: 'Empty Timeout', value: `${lfgSettings.timeoutMinutes ?? 5} min`, inline: true },
      { name: 'Modes', value: modeStates },
    );
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

// Subcommands that need LFG set up but nothing else loaded first.
const SETTING_HANDLERS = {
  'pings-menu':     postPingsMenu,
  close:            closeLobbyNow,
  timeout:          setEmptyTimeout,
  'lobby-category': setLobbyCategory,
  mode:             setModeEnabled,
};

// Subcommands that work on the region staff picked in the `region` option.
const PICKED_REGION_HANDLERS = {
  'region-role':   linkRegionRole,
  'region-rename': renameRegion,
  'region-remove': removeRegion,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lfg-config')
    .setDescription('Staff: manage the LFG system.')
    // Hidden from members without Manage Channels. `execute` checks it again.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('setup')
        .setDescription('Set LFG up in this server: the ping and rank roles, an LFG category and a first region channel.')
        .addStringOption((option) =>
          option
            .setName('region')
            .setDescription('Name of the first region, e.g. NA. Add more later with region-add')
            .setMaxLength(30),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('pings-menu')
        .setDescription('Post the LFG Pings dropdown here, so members can pick their LFG ping roles.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('close')
        .setDescription('Close an LFG lobby now, even if people are in it.')
        // Autocomplete lists only the lobbies that are open right now.
        .addStringOption((option) =>
          option
            .setName('lobby')
            .setDescription('Pick an open lobby')
            .setAutocomplete(true)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option.setName('reason').setDescription('Saved in the server audit log'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('timeout')
        .setDescription('How long an empty lobby waits before deleting itself.')
        .addIntegerOption((option) =>
          option
            .setName('minutes')
            .setDescription('1 to 120 minutes. Default 5.')
            .setMinValue(1)
            .setMaxValue(120)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('lobby-category')
        .setDescription('Category new lobby voice channels are created in.')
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
        .setName('mode')
        .setDescription('Turn a game mode on or off for /lfg.')
        .addStringOption((option) =>
          option
            .setName('mode')
            .setDescription('Game mode')
            .setRequired(true)
            .addChoices(...MODE_CHOICES),
        )
        .addBooleanOption((option) =>
          option.setName('enabled').setDescription('On or off').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('region-add')
        .setDescription('Add an LFG region: a new channel, or one you already have.')
        .addStringOption((option) =>
          option
            .setName('name')
            .setDescription('Name shown on lobbies, like Europe')
            .setMaxLength(30)
            .setRequired(true),
        )
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Use this channel. Leave empty to make a new #lfg-<name>.')
            .addChannelTypes(ChannelType.GuildText),
        )
        .addRoleOption((option) =>
          option
            .setName('role')
            .setDescription('A role that belongs to this region. Remove and rename keep it in step.'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('region-remove')
        .setDescription('Remove an LFG region, and its channel and role if you say so.')
        .addStringOption(regionOption)
        .addBooleanOption((option) =>
          option
            .setName('delete-channel')
            .setDescription('Delete its channel. False keeps it as a normal channel.')
            .setRequired(true),
        )
        .addBooleanOption((option) =>
          option
            .setName('delete-role')
            .setDescription('Delete its role too. Needs Manage Roles. False keeps it.')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('region-rename')
        .setDescription("Rename a region's channel. I'll ask about its role after.")
        .addStringOption(regionOption)
        .addStringOption((option) =>
          option.setName('channel-name').setDescription('New channel name').setMaxLength(100),
        )
        .addStringOption((option) =>
          option
            .setName('label')
            .setDescription('New name shown on lobbies. Default is unchanged.')
            .setMaxLength(30),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('region-role')
        .setDescription("Link a role to a region, or unlink it. Needs Manage Roles.")
        .addStringOption(regionOption)
        .addRoleOption((option) =>
          option.setName('role').setDescription('The role. Leave empty to unlink.'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('show').setDescription('Show the current LFG settings.'),
    ),

  // Fills in the list under the `region` or `lobby` option as staff type.
  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const typed = focused.value.toLowerCase();
    if (focused.name === 'region') {
      return interaction.respond(await regionChoices(interaction.guildId, typed));
    }
    await interaction.respond(await lobbyChoices(interaction.guild, typed));
  },

  // `setup` runs on its own. Every other subcommand needs LFG set up first.
  // `show` is the fallback when no other subcommand matches.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageChannels))) return;
    const subcommandName = interaction.options.getSubcommand();
    if (subcommandName === 'setup') return setUpLfg(interaction);
    if (!isSetUp(await getSettings(interaction.guildId))) {
      return privateReply(interaction, 'LFG is not set up in this server yet. Run `/lfg-config setup` first.');
    }
    const settingHandler = SETTING_HANDLERS[subcommandName];
    if (settingHandler) return settingHandler(interaction);

    const lfgSettings = await getSettings(interaction.guildId);
    const regions = lfgSettings.regions ?? {};
    if (subcommandName === 'region-add') return addRegion(interaction, lfgSettings, regions);
    const regionHandler = PICKED_REGION_HANDLERS[subcommandName];
    if (!regionHandler) return showSettings(interaction, lfgSettings, regions);

    const picked = await findPickedRegion(interaction, regions);
    if (!picked) {
      return privateReply(interaction, "That region doesn't exist. Pick one from the list.");
    }
    return regionHandler(interaction, regions, picked);
  },
};
