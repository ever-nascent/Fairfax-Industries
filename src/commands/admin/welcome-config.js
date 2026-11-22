// /welcome-config (Manage Server): this server's welcome message: on or off, the channel, the text.
// A slash command. `data` is what Discord shows (name, description, options);
// `execute` runs when someone uses it.
// The message itself: events/welcome.js, settings in utils/server/welcome.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { replyEmbed, privateReply } = require('../../utils/embeds');
const { isHomeGuild } = require('../../utils/guild');
const {
  getWelcome,
  updateWelcome,
  render,
  welcomeEmbed,
  MAX_TEXT,
} = require('../../utils/server/welcome');
const { preview, filled } = require('../../utils/preview');

// The style settings. Each one can also be cleared again with /welcome-config style clear.
const STYLE_KEYS = ['title', 'color', 'thumbnail', 'image'];
const STYLE_INPUT_LABELS = {
  title:     'Title: {member}, {server} and {count} Work',
  color:     'Color, Like #5865F2',
  thumbnail: 'Small Picture: a Link or avatar',
  image:     'Big Picture: A Link',
};
const MAX_LISTED_JOIN_ROLES = 40;
const HOME_SERVER_REFUSAL = "This server's welcome messages are written in the Bot's own code.";
const SAVED_HEADING = 'Saved. New members will see:';
const SAVED_NOTE = 'Saved. New members see the message below.';

// A choice of the style `clear` option: the setting's key, shown with a capital first letter.
const toStyleChoice = (key) => ({ name: key[0].toUpperCase() + key.slice(1), value: key });

// Whether `text` is a full link that starts with https. Anything that is not a link gives false.
const isHttpsLink = (text) => {
  try {
    return new URL(text).protocol === 'https:';
  } catch {
    return false;
  }
};

// A typed hex color like `#5865F2` as { value } holding the number, or { error }.
function parseHexColor(typed) {
  const hexMatch = /^#?([0-9a-f]{6})$/i.exec(typed);
  return hexMatch
    ? { value: parseInt(hexMatch[1], 16) }
    : { error: 'Write the color as hex, like `#5865F2`.' };
}

// One style setting as staff typed it: { value } to save, or { error }.
// Empty text gives { value: null }, which puts the setting back to the default.
function styleValue(key, typed) {
  const trimmed = (typed ?? '').trim();
  if (!trimmed) return { value: null };
  if (key === 'title') return { value: trimmed.slice(0, 256) };
  if (key === 'color') return parseHexColor(trimmed);
  if (key === 'thumbnail' && trimmed.toLowerCase() === 'avatar') return { value: 'avatar' };
  if (isHttpsLink(trimmed)) return { value: trimmed };
  const avatarNote = key === 'thumbnail' ? ', or `avatar`' : '';
  return { error: `The ${key} has to be a picture link starting with \`https://\`${avatarNote}.` };
}

// Reads each style setting in `keys` with styleValue, its text from `typedFor(key)`.
// Returns { patch } to save, or the first { error }.
function parseStyleSettings(keys, typedFor) {
  const patch = {};
  for (const key of keys) {
    const { value: parsedSetting, error } = styleValue(key, typedFor(key));
    if (error) return { error };
    patch[key] = parsedSetting;
  }
  return { patch };
}

// A saved style setting written the way staff type it, to pre-fill the Edit Style pop-up.
// A color becomes hex again.
const styleSettingText = (settings, key) => {
  if (key === 'color' && settings.color != null) {
    return `#${settings.color.toString(16).padStart(6, '0')}`;
  }
  return settings[key] ?? '';
};

// The join roles as mentions, or 'Not Set'. Past the first 40 it says how many more there are.
function describeJoinRoles(roleIds) {
  if (!roleIds.length) return 'Not Set';
  const roleMentions = roleIds
    .slice(0, MAX_LISTED_JOIN_ROLES)
    .map((id) => `<@&${id}>`)
    .join(' ');
  const moreNote = roleIds.length > MAX_LISTED_JOIN_ROLES
    ? ` and ${roleIds.length - MAX_LISTED_JOIN_ROLES} more`
    : '';
  return roleMentions + moreNote;
}

// The server's welcome settings for staff, one per line.
// The home server keeps its own walk-through, so it shows only the on/off switch and the join roles.
async function showText(guild) {
  const settings = await getWelcome(guild.id);
  const joinRolesLine = `**Join Roles:** ${describeJoinRoles(settings.roleIds)}`;
  const onOrOff = settings.on ? 'On' : 'Off';
  if (isHomeGuild(guild.id)) {
    return `**Welcome Messages:** ${onOrOff}\n${joinRolesLine}\nThis server keeps its own walk-through (#welcome, #rules, #roles).`;
  }
  return [
    `**Welcome Message:** ${onOrOff}`,
    `**Channel:** ${settings.channelId ? `<#${settings.channelId}>` : 'Not Set'}`,
    `**Text:** ${settings.text}`,
    `**Style:** ${STYLE_KEYS.map((key) => `${key} ${settings[key] ?? 'default'}`).join(', ')}`,
    joinRolesLine,
  ].join('\n');
}

// Whether the bot can't give `role` to new members:
// @everyone, an app's role, or one at or above the bot's top role.
const isUngivableRole = (guild, role) => role.id === guild.id
  || role.managed
  || role.comparePositionTo(guild.members.me.roles.highest) >= 0;

// The Welcome Text pop-up input, filled in with the saved text.
const buildWelcomeTextInput = (savedText) => new TextInputBuilder()
  .setCustomId('text')
  .setLabel('Welcome Text')
  .setStyle(TextInputStyle.Paragraph)
  .setMaxLength(MAX_TEXT)
  .setValue(savedText.slice(0, MAX_TEXT))
  .setPlaceholder('Welcome to {server}, {member}!');

// The Edit Style pop-up's inputs, one per style setting, filled in with what is saved now.
async function buildStyleInputs(guildId) {
  const settings = await getWelcome(guildId);
  return STYLE_KEYS.map((key) => filled(
    new TextInputBuilder()
      .setCustomId(key)
      .setLabel(STYLE_INPUT_LABELS[key])
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(key === 'title' ? 256 : 1000),
    styleSettingText(settings, key),
  ));
}

// Saves `patch` to the server's welcome settings.
// Returns the note shown above the redrawn preview.
async function saveForPreview(guildId, patch) {
  await updateWelcome(guildId, patch);
  return SAVED_NOTE;
}

// /welcome-config toggle: turns the welcome message on or off.
// Turning it on with no channel set also says how to pick one.
async function toggleWelcome(interaction) {
  const { guild } = interaction;
  const isOn = interaction.options.getBoolean('on');
  await updateWelcome(guild.id, { on: isOn });
  const isMissingChannel = isOn
    && !isHomeGuild(guild.id)
    && !(await getWelcome(guild.id)).channelId;
  const channelTip = isMissingChannel
    ? ' Pick a channel with `/welcome-config channel` so it has somewhere to go.'
    : '';
  return privateReply(interaction, `The welcome message is **${isOn ? 'on' : 'off'}**.${channelTip}`);
}

// /welcome-config channel: where the welcome message is posted.
async function setWelcomeChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  await updateWelcome(interaction.guild.id, { channelId: channel.id });
  return privateReply(interaction, `New members are welcomed in ${channel}.`);
}

// /welcome-config role-add: adds a role every new member gets when they join.
async function addJoinRole(interaction) {
  const { guild } = interaction;
  const role = interaction.options.getRole('role');
  if (isUngivableRole(guild, role)) {
    return privateReply(interaction, `I can't give ${role}. It has to be a normal role below my highest role.`);
  }
  const { roleIds } = await getWelcome(guild.id);
  if (roleIds.includes(role.id)) return privateReply(interaction, `New members already get ${role}.`);
  await updateWelcome(guild.id, { roleIds: [...roleIds, role.id] });
  return privateReply(
    interaction,
    `New members get ${role} when they join. That's **${roleIds.length + 1}** join roles.`,
  );
}

// /welcome-config role-remove: stops giving a role to new members.
async function removeJoinRole(interaction) {
  const { guild } = interaction;
  const role = interaction.options.getRole('role');
  const { roleIds } = await getWelcome(guild.id);
  if (!roleIds.includes(role.id)) {
    return privateReply(interaction, `${role} isn't one of the join roles.`);
  }
  await updateWelcome(guild.id, { roleIds: roleIds.filter((id) => id !== role.id) });
  return privateReply(interaction, `New members no longer get ${role}.`);
}

// /welcome-config role-list: the join roles line of the settings.
// With `clear`, it removes every join role first.
async function listJoinRoles(interaction) {
  const { guild } = interaction;
  if (interaction.options.getBoolean('clear')) await updateWelcome(guild.id, { roleIds: [] });
  const settingsText = await showText(guild);
  const joinRolesLine = settingsText.split('\n').find((line) => line.startsWith('**Join Roles'));
  return privateReply(interaction, joinRolesLine);
}

// /welcome-config style: saves the style options that were given, and `clear` empties one of them.
// An empty option keeps its saved setting. Replies with the welcome message as it looks now.
async function setWelcomeStyle(interaction) {
  const { guild, options } = interaction;
  if (isHomeGuild(guild.id)) return privateReply(interaction, HOME_SERVER_REFUSAL);
  const clearedKey = options.getString('clear');
  const typedKeys = STYLE_KEYS.filter((key) => options.getString(key)?.trim()); // empty keeps it
  const { patch: typedPatch, error } = parseStyleSettings(
    typedKeys,
    (key) => options.getString(key),
  );
  if (error) return privateReply(interaction, error);
  const stylePatch = clearedKey ? { [clearedKey]: null, ...typedPatch } : typedPatch;
  if (!Object.keys(stylePatch).length) return privateReply(interaction, 'Give at least one option.');
  const savedSettings = await updateWelcome(guild.id, stylePatch);
  return interaction.reply({
    embeds: [replyEmbed(SAVED_HEADING), welcomeEmbed(savedSettings, interaction.member)],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// /welcome-config preview: the welcome message as new members see it, with buttons to edit its text
// and style. Each edit saves at once. The home server gets its settings as text only.
async function previewWelcome(interaction) {
  const { guild } = interaction;
  if (isHomeGuild(guild.id)) return privateReply(interaction, await showText(guild));
  return preview(interaction, {
    view: async () => ({
      embeds: [
        replyEmbed(await showText(guild)),
        welcomeEmbed(await getWelcome(guild.id), interaction.member),
      ],
    }),
    edits: [
      {
        label: 'Edit Text',
        title: 'Welcome Message',
        inputs: async () => [buildWelcomeTextInput((await getWelcome(guild.id)).text)],
        apply: (fields) => saveForPreview(guild.id, { text: fields.text }),
      },
      {
        label: 'Edit Style',
        title: 'Welcome Style',
        inputs: () => buildStyleInputs(guild.id),
        apply: async (fields) => {
          const { patch, error } = parseStyleSettings(STYLE_KEYS, (key) => fields[key]);
          if (error) return error;
          return saveForPreview(guild.id, patch);
        },
      },
    ],
  });
}

// /welcome-config message: a pop-up to edit the welcome text, then a look at the saved message.
// Nothing happens when the pop-up is closed or left for 15 minutes.
async function editWelcomeText(interaction) {
  const { guild } = interaction;
  if (isHomeGuild(guild.id)) return privateReply(interaction, HOME_SERVER_REFUSAL);
  const modalId = `welcome-config:${interaction.id}`;
  const textInput = buildWelcomeTextInput((await getWelcome(guild.id)).text).setRequired(true);
  await interaction.showModal(new ModalBuilder()
    .setCustomId(modalId)
    .setTitle('Welcome Message')
    .addComponents(new ActionRowBuilder().addComponents(textInput)));
  const modalSubmit = await interaction
    .awaitModalSubmit({ filter: (submitted) => submitted.customId === modalId, time: 15 * 60_000 })
    .catch(() => null);
  if (!modalSubmit) return;
  const text = modalSubmit.fields.getTextInputValue('text').trim();
  await updateWelcome(guild.id, { text });
  return modalSubmit.reply({
    embeds: [replyEmbed(SAVED_HEADING), replyEmbed(render(text, interaction.member))],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// The function each subcommand runs. `message` is the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  toggle:        toggleWelcome,
  channel:       setWelcomeChannel,
  'role-add':    addJoinRole,
  'role-remove': removeJoinRole,
  'role-list':   listJoinRoles,
  style:         setWelcomeStyle,
  preview:       previewWelcome,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('welcome-config')
    .setDescription('Staff: set up the welcome message for new members.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) => subcommand
      .setName('toggle')
      .setDescription('Turn the welcome message on or off.')
      .addBooleanOption((option) => option
        .setName('on')
        .setDescription('True = on, false = off')
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('channel')
      .setDescription('Where the welcome message is posted.')
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('Text channel')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('role-add')
      .setDescription('Add a role every new member gets when they join. Use it again for more roles.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The role to give')
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('role-remove')
      .setDescription('Stop giving a role to new members.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The role to stop giving')
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('role-list')
      .setDescription('See every role new members get, and clear them all if you want.')
      .addBooleanOption((option) => option
        .setName('clear')
        .setDescription('True = remove every join role')))
    .addSubcommand((subcommand) => subcommand
      .setName('message')
      .setDescription('Edit the welcome text. {member}, {server} and {count} are filled in.'))
    .addSubcommand((subcommand) => subcommand
      .setName('style')
      .setDescription('The welcome title, color, thumbnail and image. Empty options stay as they are.')
      .addStringOption((option) => option
        .setName('title')
        .setDescription('Title. {member}, {server} and {count} work here too')
        .setMaxLength(256))
      .addStringOption((option) => option
        .setName('color')
        .setDescription('Color as hex, like #5865F2'))
      .addStringOption((option) => option
        .setName('thumbnail')
        .setDescription('A picture link, or "avatar" for their own picture'))
      .addStringOption((option) => option.setName('image').setDescription('A big picture link'))
      .addStringOption((option) => option
        .setName('clear')
        .setDescription('Remove one of them again')
        .addChoices(...STYLE_KEYS.map(toStyleChoice))))
    .addSubcommand((subcommand) => subcommand
      .setName('preview')
      .setDescription('See the welcome message as new members will, and edit it.')),

  // Runs the subcommand's handler. Anything else is `message`.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const runSubcommand = SUBCOMMAND_HANDLERS[interaction.options.getSubcommand()]
      ?? editWelcomeText;
    return runSubcommand(interaction);
  },
};

module.exports.showText = showText;
module.exports.styleValue = styleValue; // /embed checks its color and picture the same way
