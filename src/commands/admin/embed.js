// /embed (Manage Messages): staff post an announcement embed in a channel.
// A pop-up takes the title, message, color, picture and footer.
// The optional role ping goes above the embed, since a mention inside an embed never pings.
// @everyone and @here never ping.
// `announce` is shared with /say, which posts plain text.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
} = require('discord.js');
const { requirePermission, botMissing } = require('../../utils/permissions');
const { privateReply } = require('../../utils/embeds');
const { REPLY_COLOR } = require('../../config');
const { styleValue } = require('./welcome-config');

const MODAL_WAIT_MS = 15 * 60_000;

// The /embed pop-up's text boxes: [id, label, style, max length].
const INPUTS = [
  ['title',   'Title',               TextInputStyle.Short,     256],
  ['message', 'Message',             TextInputStyle.Paragraph, 4000],
  ['color',   'Color, Like #5865F2', TextInputStyle.Short,     7],
  ['image',   'Big Picture: A Link', TextInputStyle.Short,     1000],
  ['footer',  'Footer',              TextInputStyle.Short,     2048],
];

// The embed from the form's fields: { embed } or { error }.
function buildEmbed(fields) {
  const colorSetting = styleValue('color', fields.color);
  const imageSetting = styleValue('image', fields.image);
  if (colorSetting.error || imageSetting.error) {
    return { error: colorSetting.error ?? imageSetting.error };
  }
  const embed = new EmbedBuilder()
    .setColor(colorSetting.value ?? REPLY_COLOR)
    .setDescription(fields.message.trim());
  const title = fields.title?.trim();
  const footer = fields.footer?.trim();
  if (title) embed.setTitle(title);
  if (imageSetting.value) embed.setImage(imageSetting.value);
  if (footer) embed.setFooter({ text: footer });
  return { embed };
}

// /embed's pop-up fields as a message to post: { embeds } or { error }.
function buildEmbedMessage(fields) {
  const { embed, error } = buildEmbed(fields);
  return error ? { error } : { embeds: [embed] };
}

// The slash command shape both /embed and /say use.
const commandData = (name, description) => new SlashCommandBuilder()
  .setName(name)
  .setDescription(description)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addChannelOption((option) =>
    option
      .setName('channel')
      .setDescription('Where to post it')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setRequired(true),
  )
  .addRoleOption((option) =>
    option
      .setName('ping')
      .setDescription(`A role to ping above the ${name === 'embed' ? 'embed' : 'message'}`),
  );

// Why staff can't post in `channel` with this ping, or null when they can.
// Staff only post where they could post themselves,
// and only ping a role they could ping themselves.
function findAnnounceProblem(interaction, channel, role, extraPermissionNames) {
  const memberPermissions = interaction.member.permissionsIn(channel);
  const canPost = memberPermissions.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
  ]);
  if (!canPost) return `You can't post in ${channel}.`;
  if (role && role.id === interaction.guild.id) {
    return `@everyone can't be pinged with \`/${interaction.commandName}\`. Pick a role.`;
  }
  const needsMentionEveryone = role && !role.mentionable;
  if (needsMentionEveryone && !memberPermissions.has(PermissionFlagsBits.MentionEveryone)) {
    return `You can't ping ${role} in ${channel}.`;
  }
  return botMissing(interaction.guild, channel, [
    'ViewChannel',
    'SendMessages',
    ...extraPermissionNames,
    ...(needsMentionEveryone ? ['MentionEveryone'] : []),
  ]);
}

// One pop-up text box in its own row. Only `message` is required.
const buildInputRow = ([inputId, label, style, maxLength]) => new ActionRowBuilder().addComponents(
  new TextInputBuilder()
    .setCustomId(inputId)
    .setLabel(label)
    .setStyle(style)
    .setMaxLength(maxLength)
    .setRequired(inputId === 'message'),
);

// Shows the pop-up and waits for it. Returns the submitted pop-up, or null when staff
// didn't send it within 15 minutes.
async function askForFields(interaction, modalTitle, inputs) {
  const modalId = `${interaction.commandName}:${interaction.id}`;
  const modal = new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(modalTitle)
    .addComponents(...inputs.map(buildInputRow));
  await interaction.showModal(modal);
  return interaction
    .awaitModalSubmit({
      filter: (submitted) => submitted.customId === modalId,
      time: MODAL_WAIT_MS,
    })
    .catch(() => null);
}

// What staff typed in each text box, keyed by its id.
const readFields = (submission, inputs) => Object.fromEntries(
  inputs.map(([inputId]) => [inputId, submission.fields.getTextInputValue(inputId)]),
);

// Posts `payload` in `channel`, letting only `role` ping, and tells staff whether it worked.
// `commandName` labels the error log, since a pop-up submission has no command name of its own.
async function postAnnouncement(commandName, submission, channel, role, payload) {
  try {
    const allowedMentions = role ? { roles: [role.id] } : { parse: [] };
    await channel.send({ ...payload, allowedMentions });
  } catch (error) {
    console.error(`[${commandName}] posting in #${channel.name} failed:`, error.message);
    return privateReply(submission, `I couldn't post in ${channel}.`);
  }
  return privateReply(submission, `Posted in ${channel}.`);
}

// Checks the channel and ping, shows the pop-up, then posts what `build(fields)` returns:
// { embeds } or { content }, or { error } to tell staff instead.
// Each of `inputs` is [id, label, style, max length]. Only `message` is required.
async function announce(interaction, announceSettings) {
  const { modalTitle, inputs, build, extraPerms: extraPermissionNames = [] } = announceSettings;
  if (!(await requirePermission(interaction, PermissionFlagsBits.ManageMessages))) return;
  const channel = interaction.options.getChannel('channel');
  const role = interaction.options.getRole('ping');
  const problem = findAnnounceProblem(interaction, channel, role, extraPermissionNames);
  if (problem) return privateReply(interaction, problem);

  const submission = await askForFields(interaction, modalTitle, inputs);
  if (!submission) return;

  const { error, ...payload } = build(readFields(submission, inputs));
  if (error) return privateReply(submission, error);
  if (role) payload.content = payload.content ? `${role}\n${payload.content}` : `${role}`;
  return postAnnouncement(interaction.commandName, submission, channel, role, payload);
}

module.exports = {
  data: commandData('embed', 'Staff: post an embed message in a channel.'),
  // Opens the Embed Message pop-up and posts what staff typed as an embed.
  execute: (interaction) => announce(interaction, {
    modalTitle: 'Embed Message',
    inputs: INPUTS,
    extraPerms: ['EmbedLinks'],
    build: buildEmbedMessage,
  }),
};

module.exports.buildEmbed = buildEmbed;
module.exports.announce = announce;
module.exports.commandData = commandData;
