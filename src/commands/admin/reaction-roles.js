// /reaction-roles, for staff with Manage Roles: build an emoji -> role menu as a draft,
// then post it. A slash command. `data` is what Discord shows: name, description, options.
// `execute` runs when someone uses it. Drafts and menus: utils/server/reactionRoles.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  EmbedBuilder,
} = require('discord.js');
const { replyEmbed, privateReply } = require('../../utils/embeds');
const { requirePermission } = require('../../utils/permissions');
const {
  MAX_OPTIONS,
  startDraft,
  getDraft,
  saveDraft,
  roleProblem,
  draftIsFull,
  addPair,
  removePair,
  buildEmbed,
  getMenu,
  deleteMenu,
  listMenus,
  parseEmoji,
  saveMenuRoles,
  saveMenuMode,
  saveMenuUnlock,
  fetchMenuMessage,
  withIntro,
  dropOption,
  DROPDOWN_MAX,
  isDropdown,
  embedsOf,
  dropdownRows,
  menuOptions,
  saveMenuOptions,
} = require('../../utils/server/reactionRoles');
const { BRAND_COLOR } = require('../../config');

const CLEAR = '-'; // typed as a menu's title or description to take it off
const EMOJI_ABOUT = 'Emoji for this role. Optional on a Dropdown menu.';
const NEEDS_EMOJI = 'An Emoji menu needs an emoji for each role.';
const DROPDOWN_FULL = `A Dropdown menu can have at most **${DROPDOWN_MAX}** options.`;
const EMOJI_DRAFT_FULL =
  `A menu can have at most ${MAX_OPTIONS} options. Start a second menu for the rest.`;
const HEX_COLOR = /^#?[0-9a-f]{6}$/i;
const NOT_HEX_COLOR = "That color isn't a hex code. Use 6 digits like `#5865F2`.";
const MODE_CHOICES = [
  { name: 'Multiple: Members Keep Every Role',  value: 'multi' },
  { name: 'Single: Only the Latest Role Stays', value: 'single' },
];

// Builder options that more than one subcommand shares.
const messageIdOption = (option) =>
  option.setName('message-id').setDescription('Message ID of the menu').setRequired(true);
const roleToGrantOption = (option) =>
  option.setName('role').setDescription('Role to grant').setRequired(true);
const roleToRemoveOption = (option) =>
  option.setName('role').setDescription('Role to remove').setRequired(true);
const emojiOption = (option) => option.setName('emoji').setDescription(EMOJI_ABOUT);

// Small text helpers: a hex color with its #, a mode's name, and replies subcommands share.
const withHash = (color) => (color.startsWith('#') ? color : `#${color}`);
const modeLabel = (mode) => (mode === 'single' ? 'Single' : 'Multi');
const alreadyOnMenu = (option) => `${option} is already on that menu.`;
const notOnMenu = (role) => `${role} isn't on that menu.`;
const badEmojiText = (emoji) => `I couldn't use ${emoji}. Is it a real emoji from this server?`;
const cannotReactText = (emoji) =>
  `I couldn't react with ${emoji}. Is it a real emoji from this server?`;
const noMenuText = (messageId) =>
  `There is no Reaction Role Menu with the ID \`${messageId}\` in this server. \`/reaction-roles list\` shows the IDs.`;

// The saved menu posted as `messageId`, or null when this server has none by that ID.
async function findServerMenu(messageId, guildId) {
  const menu = await getMenu(messageId);
  return menu && menu.guildId === guildId ? menu : null;
}

// Redraws a posted Dropdown menu's dropdowns. Done before anything is saved, so a bad emoji
// changes nothing. Returns false when it fails and the staff member typed an emoji, which is
// then the likely cause. Otherwise it throws.
async function redrawDropdowns(message, guild, mode, options, typedEmoji) {
  try {
    await message.edit({ components: dropdownRows(guild, mode, options) });
    return true;
  } catch (error) {
    if (typedEmoji) return false;
    throw error;
  }
}

// Reacts to a posted Emoji menu with the emoji. Returns false when Discord refuses it.
// Done before anything is saved, so a bad emoji changes nothing.
async function reactWith(message, guild, emojiKey) {
  try {
    await message.react(guild.emojis.cache.get(emojiKey) ?? emojiKey);
    return true;
  } catch {
    return false;
  }
}

// /reaction-roles new: saves a fresh draft for this member, replacing any unfinished one.
async function startNewDraft(interaction, reply) {
  const channel = interaction.options.getChannel('channel');
  const color = interaction.options.getString('color');
  if (color && !HEX_COLOR.test(color)) return reply(NOT_HEX_COLOR);
  const unlockRole = interaction.options.getRole('unlock-role');
  const problem = unlockRole && roleProblem(unlockRole, interaction.guild);
  if (problem) return reply(problem);
  await startDraft(interaction.guildId, interaction.user.id, {
    unlockRoleId: unlockRole?.id,
    title: interaction.options.getString('title'),
    description: interaction.options.getString('description'),
    color: color && withHash(color),
    channelId: channel.id,
    mode: interaction.options.getString('mode'),
    style: interaction.options.getString('style'),
  });
  return reply(`Draft started for ${channel}.\nUse \`/reaction-roles add\` to add options,\nthen \`/reaction-roles preview\` when ready.`);
}

// Runs `handleDraft` on this member's unposted draft, or says there is none.
async function runOnDraft(interaction, reply, handleDraft) {
  const draft = await getDraft(interaction.guildId, interaction.user.id);
  if (!draft) return reply('No draft in progress. Start one with `/reaction-roles new`.');
  return handleDraft(interaction, reply, draft);
}

// /reaction-roles add: puts an emoji and role on the draft and saves it.
async function addDraftOption(interaction, reply, draft) {
  const emoji = interaction.options.getString('emoji');
  const role = interaction.options.getRole('role');
  const problem = roleProblem(role, interaction.guild);
  if (problem) return reply(problem);
  if (!emoji && !isDropdown(draft)) return reply(NEEDS_EMOJI);
  if (draftIsFull(draft, emoji, role)) {
    return reply(isDropdown(draft) ? DROPDOWN_FULL : EMOJI_DRAFT_FULL);
  }
  addPair(draft, emoji, role);
  await saveDraft(interaction.guildId, interaction.user.id, draft);
  return reply(emoji ? `Added ${emoji} - ${role}.` : `Added ${role}.`);
}

// /reaction-roles remove: takes a role off the draft and saves it.
async function removeDraftOption(interaction, reply, draft) {
  const role = interaction.options.getRole('role');
  const wasRemoved = removePair(draft, role);
  if (wasRemoved) await saveDraft(interaction.guildId, interaction.user.id, draft);
  return reply(wasRemoved ? `Removed ${role}.` : `${role} wasn't in the draft.`);
}

// /reaction-roles preview: shows the draft as members will see it, with a Post button.
async function previewDraft(interaction, reply, draft) {
  if (draft.pairs.length === 0) return reply('Add at least one role before previewing.');
  const postButton = new ButtonBuilder()
    .setCustomId(`rr_post:${interaction.user.id}`)
    .setLabel('Post')
    .setStyle(ButtonStyle.Success);
  const postRow = new ActionRowBuilder().addComponents(postButton);
  const draftOptions = draft.pairs.map((pair) => [pair.roleId, pair.display]);
  // ponytail: a message holds 5 rows, so a 5-dropdown draft previews its first 4.
  // The Post button takes the last row.
  const dropdowns = isDropdown(draft)
    ? dropdownRows(interaction.guild, draft.mode, draftOptions, true).slice(0, 4)
    : [];
  return interaction.reply({
    embeds: embedsOf(buildEmbed(draft)),
    components: [...dropdowns, postRow],
    flags: MessageFlags.Ephemeral,
  });
}

// Finds the menu named in `message-id` and its message, then runs the menu- subcommand on them.
async function runOnPostedMenu(interaction, reply, subcommandName) {
  const messageId = interaction.options.getString('message-id').trim();
  const menu = await findServerMenu(messageId, interaction.guildId);
  if (!menu) return reply(noMenuText(messageId));
  const message = await fetchMenuMessage(interaction.guild, messageId, menu);
  if (!message || (!isDropdown(menu) && !message.embeds[0])) {
    return reply("I can't find that menu's message.");
  }
  // A Dropdown menu may have been posted with no title or text, so no embed
  const embed = message.embeds[0]
    ? EmbedBuilder.from(message.embeds[0])
    : new EmbedBuilder().setColor(BRAND_COLOR);
  const postedMenu = { messageId, menu, message, embed, menuText: embed.data.description ?? '' };
  const handleMenu = MENU_SUBCOMMANDS[subcommandName] ?? removeMenuOption;
  return handleMenu(interaction, reply, postedMenu);
}

// /reaction-roles menu-edit: changes a posted menu's title, text, color, mode or unlock role.
async function editMenu(interaction, reply, { messageId, menu, message, embed, menuText }) {
  const { options } = interaction;
  const title = options.getString('title');
  const description = options.getString('description');
  const color = options.getString('color');
  const mode = options.getString('mode');
  const unlockRole = options.getRole('unlock-role');
  const removesUnlockRole = options.getBoolean('no-unlock-role');
  if (!title && !description && !color && !mode && !unlockRole && !removesUnlockRole) {
    return reply('Pick at least one thing to change: title, description, color, mode or the unlock role.');
  }
  const problem = unlockRole && roleProblem(unlockRole, interaction.guild);
  if (problem) return reply(problem);
  if (color && !HEX_COLOR.test(color)) return reply(NOT_HEX_COLOR);

  if (title) embed.setTitle(title === CLEAR ? null : title);
  if (description) {
    embed.setDescription(withIntro(menuText, description === CLEAR ? '' : description));
  }
  if (color) embed.setColor(withHash(color));
  if (title || description || color) await message.edit({ embeds: embedsOf(embed) });
  // Single picks one at a time, so the dropdowns are redrawn for the new mode.
  if (mode && isDropdown(menu)) {
    await message.edit({ components: dropdownRows(interaction.guild, mode, menuOptions(menu)) });
  }
  if (mode) await saveMenuMode(messageId, menu, mode);
  if (unlockRole || removesUnlockRole) {
    const menuWithNewMode = { ...menu, ...(mode ? { mode } : {}) };
    await saveMenuUnlock(messageId, menuWithNewMode, unlockRole ? unlockRole.id : null);
  }
  const changedParts = [
    unlockRole && `unlock role, now ${unlockRole}`,
    removesUnlockRole && 'unlock role removed',
    title && 'title',
    description && 'description',
    color && 'color',
    mode && `mode, now ${modeLabel(mode)}`,
  ];
  return reply(`Updated menu \`${messageId}\`: ${changedParts.filter(Boolean).join(', ')}.`);
}

// /reaction-roles menu-change: gives one option on a posted menu a new emoji, a new role, or both.
async function changeMenuOption(interaction, reply, postedMenu) {
  const newEmoji = interaction.options.getString('new-emoji');
  const newRole = interaction.options.getRole('new-role');
  if (!newEmoji && !newRole) return reply('Give a new emoji, a new role, or both.');
  const change = { role: interaction.options.getRole('role'), newEmoji, newRole };
  const changeOption = isDropdown(postedMenu.menu) ? changeDropdownOption : changeEmojiOption;
  return changeOption(interaction, reply, postedMenu, change);
}

// menu-change on a Dropdown menu, where each option is keyed by its role.
async function changeDropdownOption(interaction, reply, postedMenu, { role, newEmoji, newRole }) {
  const { messageId, menu, message } = postedMenu;
  if (!(role.id in menu.roles)) return reply(notOnMenu(role));
  if (newRole && newRole.id !== role.id) {
    const problem = roleProblem(newRole, interaction.guild);
    if (problem) return reply(problem);
    if (newRole.id in menu.roles) return reply(alreadyOnMenu(newRole));
  }
  const roleId = (newRole ?? role).id;
  const emojiDisplay = newEmoji ? parseEmoji(newEmoji).display : menu.emojis?.[role.id] ?? null;
  const updatedOptions = menuOptions(menu)
    .map((option) => (option[0] === role.id ? [roleId, emojiDisplay] : option));
  const isRedrawn = await redrawDropdowns(
    message,
    interaction.guild,
    menu.mode,
    updatedOptions,
    newEmoji,
  );
  if (!isRedrawn) return reply(badEmojiText(newEmoji));
  await saveMenuOptions(messageId, menu, updatedOptions);
  return reply(`Menu \`${messageId}\`: ${emojiDisplay ? `${emojiDisplay} - ` : ''}<@&${roleId}>\nMembers who already have the old role keep it.`);
}

// menu-change on an Emoji menu, where each option is keyed by its emoji and is a line of the embed.
async function changeEmojiOption(interaction, reply, postedMenu, { role, newEmoji, newRole }) {
  const { messageId, menu, message, embed, menuText } = postedMenu;
  const oldKey = Object.keys(menu.roles).find((optionKey) => menu.roles[optionKey] === role.id);
  const oldLine = menuText.split('\n').find((line) => line.includes(`<@&${role.id}>`));
  if (!oldKey || !oldLine) return reply(notOnMenu(role));
  if (newRole) {
    const problem = roleProblem(newRole, interaction.guild);
    if (problem) return reply(problem);
    if (Object.values(menu.roles).includes(newRole.id)) return reply(alreadyOnMenu(newRole));
  }
  const parsedEmoji = newEmoji && parseEmoji(newEmoji);
  const isNewEmoji = parsedEmoji && parsedEmoji.key !== oldKey;
  if (isNewEmoji && parsedEmoji.key in menu.roles) return reply(alreadyOnMenu(parsedEmoji.display));
  if (isNewEmoji && !(await reactWith(message, interaction.guild, parsedEmoji.key))) {
    return reply(cannotReactText(parsedEmoji.display));
  }
  const roleId = (newRole ?? role).id;
  const emojiDisplay = parsedEmoji?.display ?? oldLine.match(/^> (.*) `-` <@&/)?.[1] ?? oldKey;
  const newLine = `> ${emojiDisplay} \`-\` <@&${roleId}>`;
  await message.edit({ embeds: [embed.setDescription(menuText.replace(oldLine, () => newLine))] });
  const newKey = parsedEmoji?.key ?? oldKey;
  const savedRoles = Object.entries(menu.roles).map(([optionKey, optionRoleId]) => (
    optionKey === oldKey ? [newKey, roleId] : [optionKey, optionRoleId]
  ));
  await saveMenuRoles(messageId, menu, Object.fromEntries(savedRoles));
  if (isNewEmoji) await message.reactions.cache.get(oldKey)?.remove().catch(() => {});
  return reply(`Menu \`${messageId}\`: ${newLine.slice(2).replace('`-`', '-')}\nMembers who already have the old role keep it.`);
}

// /reaction-roles menu-add: puts a new role option on a posted menu.
async function addMenuOption(interaction, reply, postedMenu) {
  const role = interaction.options.getRole('role');
  const problem = roleProblem(role, interaction.guild);
  if (problem) return reply(problem);
  const addition = { role, emoji: interaction.options.getString('emoji') };
  const addOption = isDropdown(postedMenu.menu) ? addDropdownOption : addEmojiOption;
  return addOption(interaction, reply, postedMenu, addition);
}

// menu-add on a Dropdown menu, where the emoji is optional.
async function addDropdownOption(interaction, reply, { messageId, menu, message }, { role, emoji }) {
  if (role.id in menu.roles) return reply(alreadyOnMenu(role));
  if (Object.keys(menu.roles).length >= DROPDOWN_MAX) return reply(DROPDOWN_FULL);
  const emojiDisplay = emoji && parseEmoji(emoji).display;
  const updatedOptions = [...menuOptions(menu), [role.id, emojiDisplay]];
  const isRedrawn = await redrawDropdowns(
    message,
    interaction.guild,
    menu.mode,
    updatedOptions,
    emoji,
  );
  if (!isRedrawn) return reply(badEmojiText(emojiDisplay));
  await saveMenuOptions(messageId, menu, updatedOptions);
  return reply(`Added ${emojiDisplay ? `${emojiDisplay} - ` : ''}${role} to menu \`${messageId}\`.`);
}

// menu-add on an Emoji menu: reacts with the emoji, then adds its line to the embed.
async function addEmojiOption(interaction, reply, postedMenu, { role, emoji }) {
  const { messageId, menu, message, embed, menuText } = postedMenu;
  if (!emoji) return reply(NEEDS_EMOJI);
  const { key: optionKey, display: emojiDisplay } = parseEmoji(emoji);
  if (optionKey in menu.roles) return reply(alreadyOnMenu(emojiDisplay));
  if (Object.keys(menu.roles).length >= MAX_OPTIONS) {
    return reply(`A menu can have at most ${MAX_OPTIONS} options.`);
  }
  const hasReacted = await reactWith(message, interaction.guild, optionKey);
  if (!hasReacted) return reply(cannotReactText(emojiDisplay));
  await message.edit({
    embeds: [embed.setDescription(`${menuText}\n> ${emojiDisplay} \`-\` ${role}`)],
  });
  await saveMenuRoles(messageId, menu, { ...menu.roles, [optionKey]: role.id });
  return reply(`Added ${emojiDisplay} - ${role} to menu \`${messageId}\`.`);
}

// /reaction-roles menu-remove: takes a role's option off a posted menu.
async function removeMenuOption(interaction, reply, { messageId, menu, message }) {
  const role = interaction.options.getRole('role');
  if (!(await dropOption(message, messageId, menu, role.id))) return reply(notOnMenu(role));
  return reply(`Removed ${role} from menu \`${messageId}\`.\nMembers who already have the role keep it.`);
}

// /reaction-roles delete: forgets a posted menu. Its message stays where it is.
async function stopTrackingMenu(interaction, reply) {
  const messageId = interaction.options.getString('message-id').trim();
  if (!(await findServerMenu(messageId, interaction.guildId))) return reply(noMenuText(messageId));
  await deleteMenu(messageId);
  return reply(`Stopped tracking menu \`${messageId}\`.`);
}

// /reaction-roles list: one line for each menu posted in this server.
async function listServerMenus(interaction, reply) {
  const menus = await listMenus(interaction.guildId);
  if (menus.length === 0) return reply("There are no active Reaction Role Menus in this Server.");
  const lines = menus.map(([messageId, menu]) => {
    const style = isDropdown(menu) ? 'Dropdown' : 'Emoji';
    const choiceCount = Object.keys(menu.roles).length;
    return `\`${messageId}\` in <#${menu.channelId}>: ${style}, ${modeLabel(menu.mode)}, Choices: ${choiceCount}`;
  });
  return interaction.reply({
    embeds: [replyEmbed(lines.join('\n')).setTitle('Reaction Role Menus')],
    flags: MessageFlags.Ephemeral,
  });
}

const DRAFT_SUBCOMMANDS = { add: addDraftOption, remove: removeDraftOption, preview: previewDraft };
// Any other menu- subcommand is menu-remove.
const MENU_SUBCOMMANDS = {
  'menu-edit':   editMenu,
  'menu-change': changeMenuOption,
  'menu-add':    addMenuOption,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('reaction-roles')
    .setDescription('Staff: build reaction role menus.')
    // Hidden from members without Manage Roles. `execute` checks it again.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('new')
        .setDescription('Start a new reaction role menu draft. Discards any unfinished draft.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Channel to post in')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName('mode')
            .setDescription('Can members pick more than one option?')
            .setRequired(true)
            .addChoices(...MODE_CHOICES),
        )
        .addStringOption((option) =>
          option
            .setName('style')
            .setDescription('Emoji reactions or dropdowns?')
            .setRequired(true)
            .addChoices(
              { name: 'Emoji: Members React to the Message', value: 'emoji' },
              { name: `Dropdown: Members Pick from a List`, value: 'dropdown' },
            ),
        )
        .addStringOption((option) => option.setName('title').setDescription('Embed title'))
        .addStringOption((option) =>
          option.setName('description').setDescription('Text shown above the options'),
        )
        .addStringOption((option) =>
          option.setName('color').setDescription('Hex color like #5865F2'),
        )
        .addRoleOption((option) =>
          option
            .setName('unlock-role')
            .setDescription('Optional: picking anything on this menu also gives this role'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('add')
        .setDescription('Add a role option to the current draft.')
        .addRoleOption(roleToGrantOption)
        .addStringOption(emojiOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('remove')
        .setDescription('Remove an option from the current draft.')
        .addRoleOption(roleToRemoveOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('preview').setDescription('Preview the draft and get a button to post it.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('menu-add')
        .setDescription('Add an option to a menu that is already posted.')
        .addStringOption(messageIdOption)
        .addRoleOption(roleToGrantOption)
        .addStringOption(emojiOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('menu-remove')
        .setDescription('Remove an option from a menu that is already posted.')
        .addStringOption(messageIdOption)
        .addRoleOption(roleToRemoveOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('menu-edit')
        .setDescription('Change the title, text, color or mode of a menu that is already posted.')
        .addStringOption(messageIdOption)
        .addStringOption((option) =>
          option
            .setName('title')
            .setDescription(`New title. ${CLEAR} removes it.`)
            .setMaxLength(256),
        )
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription(`New text above the options. ${CLEAR} removes it.`)
            .setMaxLength(1500),
        )
        .addStringOption((option) =>
          option.setName('color').setDescription('New hex color like #5865F2'),
        )
        .addRoleOption((option) =>
          option
            .setName('unlock-role')
            .setDescription('Picking anything on this menu also gives this role'),
        )
        .addBooleanOption((option) =>
          option.setName('no-unlock-role').setDescription('True = stop giving the unlock role'),
        )
        .addStringOption((option) =>
          option
            .setName('mode')
            .setDescription('Can members pick more than one option?')
            .addChoices(...MODE_CHOICES),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('menu-change')
        .setDescription("Change an option's emoji or role on a menu that is already posted.")
        .addStringOption(messageIdOption)
        .addRoleOption((option) =>
          option
            .setName('role')
            .setDescription('The option to change, by its current role')
            .setRequired(true),
        )
        .addStringOption((option) =>
          option.setName('new-emoji').setDescription('Emoji to use instead'),
        )
        .addRoleOption((option) =>
          option.setName('new-role').setDescription('Role to give instead'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('delete')
        .setDescription('Stop tracking a posted reaction role menu.')
        .addStringOption(messageIdOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('list').setDescription('List active reaction role menus.'),
    ),

  // Needs Manage Roles. `new` starts a draft; `add`, `remove` and `preview` work on that draft;
  // the menu- subcommands and `delete` work on a posted menu. `list` is the fallback.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageRoles))) return;
    const subcommandName = interaction.options.getSubcommand();
    const reply = (text) => privateReply(interaction, text);
    if (subcommandName === 'new') return startNewDraft(interaction, reply);
    const handleDraft = DRAFT_SUBCOMMANDS[subcommandName];
    if (handleDraft) return runOnDraft(interaction, reply, handleDraft);
    if (subcommandName.startsWith('menu-')) {
      return runOnPostedMenu(interaction, reply, subcommandName);
    }
    if (subcommandName === 'delete') return stopTrackingMenu(interaction, reply);
    return listServerMenus(interaction, reply);
  },
};
