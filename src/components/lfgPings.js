// The LFG Pings dropdown in #roles: pick any LFG ping roles; the picks replace the ones you had.
const {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
} = require('discord.js');
const { BRAND_COLOR } = require('../config');
const { PING_ROLES } = require('../utils/server/lfg');
const { replyEmbed } = require('../utils/embeds');

const MENU_ID = 'lfg_pings';
const NO_PINGS_VALUE = 'none';
const PICK_REASON = 'Self-picked from the LFG Pings dropdown';

// The #roles post. Posted once by hand, like the reaction-role menus; the bot only answers the
// dropdown.
function pingMenuMessage() {
  const pingDropdown = new StringSelectMenuBuilder()
    .setCustomId(MENU_ID)
    .setPlaceholder('Choose Your LFG Pings')
    .setMinValues(1)
    .setMaxValues(PING_ROLES.length + 1)
    .addOptions(
      { label: 'No Pings', value: NO_PINGS_VALUE, description: 'Remove all your LFG pings' },
      ...PING_ROLES.map((name) => ({ label: name, value: name })),
    );
  const menuEmbed = new EmbedBuilder()
    .setTitle('LFG Pings')
    .setDescription("Select which LFG pings you'd like to be notified for:")
    .setColor(BRAND_COLOR);
  return {
    embeds: [menuEmbed],
    components: [new ActionRowBuilder().addComponents(pingDropdown)],
  };
}

// A pick on the dropdown: gives the picked ping roles, takes off the unpicked ones the member has,
// then tells them privately which pings they have now.
async function handlePick(interaction) {
  const { member, guild } = interaction;
  const pickedNames = interaction.values.includes(NO_PINGS_VALUE) ? [] : interaction.values;
  const pingRoles = PING_ROLES
    .map((name) => guild.roles.cache.find((role) => role.name === name))
    .filter(Boolean);
  const wantedRoles = pingRoles.filter((role) => pickedNames.includes(role.name));
  const rolesToRemove = pingRoles.filter(
    (role) => !wantedRoles.includes(role) && member.roles.cache.has(role.id),
  );
  const rolesToAdd = wantedRoles.filter((role) => !member.roles.cache.has(role.id));
  if (rolesToRemove.length) await member.roles.remove(rolesToRemove, PICK_REASON);
  if (rolesToAdd.length) await member.roles.add(rolesToAdd, PICK_REASON);

  // Re-sending the same components clears the picks from the shared dropdown, then only the picker
  // sees the answer.
  await interaction.update({ components: interaction.message.components });
  const answerText = wantedRoles.length
    ? `Your LFG pings: ${wantedRoles.join(', ')}`
    : 'You have no LFG pings.';
  await interaction.followUp({ embeds: [replyEmbed(answerText)], flags: MessageFlags.Ephemeral });
}

module.exports = [
  {
    name: 'lfgPings',
    label: 'LFG Pings dropdown',
    matches: (interaction) => interaction.isStringSelectMenu() && interaction.customId === MENU_ID,
    execute: handlePick,
  },
];
module.exports.pingMenuMessage = pingMenuMessage;
