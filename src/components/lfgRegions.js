// The "Rename the role too?" buttons after /lfg-config region-rename. Rename Role opens a pop-up to
// type the new name; Keep Role Name closes the question.
// Only the staff member who ran the command can answer. Region settings: utils/server/lfg.js.
const {
  ActionRowBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { OWNER_ID, GUILD_ID } = require('../config');
const { privateReply, replyEmbed } = require('../utils/embeds');
const { getSettings } = require('../utils/server/lfg');

const BUTTON_ID_PREFIX = 'lfg_role:';
const MODAL_ID_PREFIX = 'lfg_role_name:';
const ROLE_GONE_TEXT = "That region's role is gone, so there is nothing to rename.";

// Swaps the question on the message the buttons were on for `text`, with the buttons gone.
const replaceQuestionWith = (interaction, text) =>
  interaction.update({ embeds: [replyEmbed(text)], components: [] });

// The bot's owner in its home server, or anyone with Manage Roles, may rename a region's role.
const canRename = (interaction) =>
  (interaction.user.id === OWNER_ID && interaction.guildId === GUILD_ID)
  || interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles);

// The region's linked role, or null when the region has no role or the role is gone.
async function findRegionRole(interaction, regionKey) {
  const region = (await getSettings(interaction.guildId))?.regions?.[regionKey];
  if (!region?.roleId) return null;
  return interaction.guild.roles.cache.get(region.roleId) ?? null;
}

// The pop-up to type the role's new name, filled in with its name now.
function buildRenameModal(regionKey, currentName) {
  const nameInput = new TextInputBuilder()
    .setCustomId('name')
    .setLabel('New Role Name')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setValue(currentName.slice(0, 100))
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId(`${MODAL_ID_PREFIX}${regionKey}`)
    .setTitle('Rename the Role')
    .addComponents(new ActionRowBuilder().addComponents(nameInput));
}

// Rename Role opens the pop-up; Keep Role Name answers the question and leaves the role alone.
async function handleButton(interaction) {
  const [, action, runnerId, regionKey] = interaction.customId.split(':');
  if (interaction.user.id !== runnerId) {
    return privateReply(interaction, 'Only the person who ran the rename can answer this.');
  }
  if (action === 'keep') return replaceQuestionWith(interaction, 'Left the role as it is.');
  if (!canRename(interaction)) {
    return privateReply(interaction, "You need Manage Roles to rename a role.");
  }
  const role = await findRegionRole(interaction, regionKey);
  if (!role) return replaceQuestionWith(interaction, ROLE_GONE_TEXT);
  return interaction.showModal(buildRenameModal(regionKey, role.name));
}

// The typed name: renames the role, or says privately why it couldn't.
async function handleModal(interaction) {
  const regionKey = interaction.customId.slice(MODAL_ID_PREFIX.length);
  const role = await findRegionRole(interaction, regionKey);
  const name = interaction.fields.getTextInputValue('name').trim();
  if (!role) return privateReply(interaction, ROLE_GONE_TEXT);
  const oldName = role.name;
  const renameError = await role
    .setName(name, `LFG region role renamed by ${interaction.user.tag}`)
    .then(() => null, (error) => error.message);
  if (renameError) return privateReply(interaction, `I couldn't rename ${role}: ${renameError}`);
  // The same message the buttons were on: swap the question for the answer.
  return replaceQuestionWith(interaction, `Renamed the role **${oldName}** to ${role}.`);
}

module.exports = [
  {
    name: 'lfgRegions',
    label: 'Rename role buttons',
    matches: (interaction) =>
      interaction.isButton() && interaction.customId.startsWith(BUTTON_ID_PREFIX),
    execute: handleButton,
  },
  {
    name: 'lfgRegions',
    label: 'Rename role pop-up',
    matches: (interaction) =>
      interaction.isModalSubmit() && interaction.customId.startsWith(MODAL_ID_PREFIX),
    execute: handleModal,
  },
];
