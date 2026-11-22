// The Hideout control panel, pinned in the owner's text channel: member pickers, buttons and their
// pop-ups. Only the owner can use them. Custom ids: hideout:<owner id>:<action>.
const { MessageFlags } = require('discord.js');
const { privateReply, replyEmbed } = require('../utils/embeds');
const hideout = require('../utils/shop/hideout');

// Answers after a deferUpdate, so only the owner sees it.
const followUpPrivately = (interaction, text) =>
  interaction.followUp({ embeds: [replyEmbed(text)], flags: MessageFlags.Ephemeral });
const mentionMembers = (memberIds) => memberIds.map((memberId) => `<@${memberId}>`).join(', ');

// The rename pop-up: renames the Hideout, or says why not.
async function renameFromModal(interaction, guild, ownerId) {
  const name = interaction.fields.getTextInputValue('name').trim();
  const error = await hideout.rename(guild, ownerId, name);
  return privateReply(interaction, error ?? `Renamed to **${name}**.`);
}

// The voice limit pop-up: takes 0 to 99, where 0 removes the limit.
async function setLimitFromModal(interaction, guild, ownerId) {
  const limit = Number(interaction.fields.getTextInputValue('limit'));
  if (!Number.isInteger(limit) || limit < 0 || limit > 99) {
    return privateReply(interaction, 'Pick a number from 0 to 99 (0 = no limit).');
  }
  await hideout.setLimit(guild, ownerId, limit);
  const limitText = limit ? `Voice limit set to **${limit}**.` : 'Voice limit removed.';
  return privateReply(interaction, limitText);
}

// The pickers on the panel: changing access takes a moment, so they acknowledge first. The panel
// redraws itself, which also clears the picks, then only the owner sees the answer.

// The member picker: lets the picked members in, up to the Hideout's member cap.
async function letInPicked(interaction, guild, ownerId) {
  await interaction.deferUpdate();
  const pickedUsers = [...interaction.users.values()];
  const { added, skipped } = await hideout.addMembers(guild, ownerId, pickedUsers);
  const didNotFitNote = skipped
    ? `\nYour Hideout holds ${hideout.MAX_MEMBERS} members, so ${skipped} didn't fit. Remove someone first.`
    : '';
  const letInText = added.length ? `Let in: ${mentionMembers(added)}` : 'Nobody new to let in.';
  return followUpPrivately(interaction, letInText + didNotFitNote);
}

// The remove dropdown: takes the picked members out.
async function removePicked(interaction, guild, ownerId) {
  await interaction.deferUpdate();
  await hideout.removeMembers(guild, ownerId, interaction.values);
  return followUpPrivately(interaction, `Removed: ${mentionMembers(interaction.values)}`);
}

// Any panel button, picker or pop-up: checks the clicker owns this Hideout and it still exists,
// then runs the action named in the custom id.
async function onPanel(interaction) {
  const [, ownerId, action] = interaction.customId.split(':');
  if (interaction.user.id !== ownerId) {
    return privateReply(interaction, "This isn't your Hideout. Only its owner can use the panel.");
  }
  const { guild } = interaction;
  const savedHideout = await hideout.getHideout(ownerId);
  if (!savedHideout || savedHideout.pending) {
    return privateReply(interaction, "This Hideout isn't set up anymore.");
  }

  if (action === 'rename' || action === 'limit') {
    return interaction.showModal(hideout.panelModal(action, ownerId, savedHideout, guild));
  }
  if (action === 'rename_modal') return renameFromModal(interaction, guild, ownerId);
  if (action === 'limit_modal') return setLimitFromModal(interaction, guild, ownerId);
  if (action === 'add_pick') return letInPicked(interaction, guild, ownerId);
  if (action === 'remove_pick') return removePicked(interaction, guild, ownerId);
}

module.exports = [
  {
    name: 'hideout',
    label: 'Hideout panel',
    matches: (interaction) =>
      typeof interaction.customId === 'string'
      && interaction.customId.startsWith(`${hideout.PANEL_ID}:`),
    execute: onPanel,
  },
];
