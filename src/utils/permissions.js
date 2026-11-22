// Permission gates for staff commands: `requirePermission(interaction, flag)` answers "you can't" and returns false
// when the member lacks it.
// The owner (OWNER_ID in config.js) passes every gate in the home server only (GUILD_ID), never in someone else's.
// `requireOwner` is for switches that reach every server (the owner can use it anywhere).
const { MessageFlags } = require('discord.js');

const { OWNER_ID, GUILD_ID } = require('../config');

// True when the member may use the command. Answers "you can't" and returns false otherwise.
async function requirePermission(interaction, permissionFlag) {
  const isOwnerAtHome = interaction.user.id === OWNER_ID && interaction.guildId === GUILD_ID;
  if (isOwnerAtHome || interaction.memberPermissions?.has(permissionFlag)) return true;
  await interaction.reply({ content: "You don't have permission to use this command.", flags: MessageFlags.Ephemeral });
  return false;
}

// Only the bot's owner. Answers "you can't" and returns false for anyone else.
async function requireOwner(interaction) {
  if (interaction.user.id === OWNER_ID) return true;
  await interaction.reply({ content: 'Only the Bot owner can use this command.', flags: MessageFlags.Ephemeral });
  return false;
}

// ---- the bot's own permissions ----

const spaced = (name) => `**${name.replace(/([a-z])([A-Z])/g, '$1 $2')}**`; // MoveMembers -> **Move Members**
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;
// What the bot's features use. Discord's "Missing Permissions" error doesn't say which one,
// so a failed command lists these.
const USUAL_PERMISSIONS = [
  'ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'AddReactions', 'ManageMessages',
  'ManageChannels', 'ManageRoles', 'MoveMembers', 'Connect', 'Speak', 'CreatePublicThreads',
];

// The message for a command or click Discord refused for the bot's permissions,
// or null when the error is something else.
function permissionProblem(interaction, error) {
  if (error?.code !== MISSING_PERMISSIONS && error?.code !== MISSING_ACCESS) return null;
  const missing = interaction.appPermissions?.missing(USUAL_PERMISSIONS) ?? [];
  return missing.length
    ? `I couldn't do that because my role is missing permissions. In this channel I don't have: ${missing.map(spaced).join(', ')}. Ask staff to give my role those.`
    : "I couldn't do that because my role is missing a permission. Discord doesn't say which one. Ask staff to check my role's permissions, here and in the channel this command works with.";
}

// What the bot lacks in `where` (a channel or category; the whole server when null), as a sentence,
// or null when it has it all.
function botMissing(guild, where, flags) {
  const botMember = guild.members.me;
  const missing = (where ? botMember.permissionsIn(where) : botMember.permissions).missing(flags);
  if (!missing.length) return null;
  return `My role is missing ${missing.map(spaced).join(', ')}${where ? ` in ${where}` : ''}. Give my role ${missing.length > 1 ? 'those' : 'that'} and try again.`;
}

module.exports = { requirePermission, requireOwner, permissionProblem, botMissing };
