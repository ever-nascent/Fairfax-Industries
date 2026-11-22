// /reaction-roles' draft buttons and a Dropdown menu's picks.
// Button / dropdown / pop-up routes: each route has `matches` and `execute`. `matches` says whether
// a click is the route's own, usually by the customId prefix.
// components/index.js lists every route file.
const { MessageFlags } = require('discord.js');
const {
  getDraft,
  clearDraft,
  buildEmbed,
  saveMenu,
  getMenu,
  isDropdown,
  embedsOf,
  dropdownRows,
  PICK_ID,
  SELF_PICKED,
} = require('../utils/server/reactionRoles');
const { replyEmbed } = require('../utils/embeds');

// Sends the draft's menu to `channel`: a Dropdown menu with its dropdowns, an Emoji menu with its
// reactions added one at a time. Returns the sent message.
async function sendMenu(channel, guild, draft) {
  const isDropdownMenu = isDropdown(draft);
  const components = isDropdownMenu
    ? dropdownRows(guild, draft.mode, draft.pairs.map((pair) => [pair.roleId, pair.display]))
    : [];
  const message = await channel.send({ embeds: embedsOf(buildEmbed(draft)), components });
  for (const pair of isDropdownMenu ? [] : draft.pairs) {
    await message
      .react(pair.display)
      .catch((error) => console.error('[reactionRoles] Failed to react:', error.message));
  }
  return message;
}

// "Post" button on a reaction-role draft preview: sends the menu to the draft's target channel,
// seeds the reactions on an Emoji menu or adds the dropdowns on a Dropdown menu, and persists the
// menu.
async function handlePost(interaction) {
  const [, draftUserId] = interaction.customId.split(':');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const draft = await getDraft(interaction.guildId, draftUserId);
  if (!draft) {
    await interaction.editReply({
      embeds: [replyEmbed('This draft has expired. Start a new one with `/reaction-roles new`.')],
    });
    return;
  }

  const channel = await interaction.guild.channels.fetch(draft.channelId).catch(() => null);
  if (!channel) {
    await interaction.editReply({
      embeds: [replyEmbed('The intended channel for this message no longer exists')],
    });
    return;
  }

  const message = await sendMenu(channel, interaction.guild, draft);
  await saveMenu(message.id, interaction.guildId, channel.id, draft);
  await clearDraft(interaction.guildId, draftUserId);

  await interaction.editReply({ embeds: [replyEmbed(`Posted in ${channel}.`)] });
}

// Which roles a pick adds and which it removes. Each picked menu role is added, or removed if the
// member has it. Single mode also takes off the menu's other roles. Any pick also gives the unlock
// role.
function planRoleChanges(member, menu, pickedValues) {
  const hasRole = (roleId) => member.roles.cache.has(roleId);
  const menuRoleIds = Object.values(menu.roles);
  const pickedRoleIds = pickedValues.filter((roleId) => menuRoleIds.includes(roleId));
  const roleIdsToAdd = pickedRoleIds.filter((roleId) => !hasRole(roleId));
  const roleIdsToRemove = pickedRoleIds.filter((roleId) => hasRole(roleId));
  if (menu.mode === 'single' && roleIdsToAdd.length) {
    const otherHeldRoleIds = menuRoleIds.filter(
      (roleId) => roleId !== roleIdsToAdd[0] && hasRole(roleId),
    );
    roleIdsToRemove.push(...otherHeldRoleIds);
  }
  if (menu.unlockRoleId && pickedRoleIds.length && !hasRole(menu.unlockRoleId)) {
    roleIdsToAdd.push(menu.unlockRoleId);
  }
  return { roleIdsToAdd, roleIdsToRemove };
}

// Adds or removes each role, one at a time, with `method` 'add' or 'remove'. A role that fails is
// logged and skipped. Returns the changed roles as mentions, leaving out the unlock role.
async function changeRoles(member, roleIds, method, unlockRoleId) {
  const changedRoleIds = [];
  for (const roleId of roleIds) {
    await member.roles[method](roleId, SELF_PICKED).then(
      () => changedRoleIds.push(roleId),
      (error) => console.error(`[reactionRoles] Failed to ${method} a role:`, error.message),
    );
  }
  return changedRoleIds
    .filter((roleId) => roleId !== unlockRoleId)
    .map((roleId) => `<@&${roleId}>`)
    .join(', ');
}

// A pick on a Dropdown menu: each picked role is added, or removed if the member has it. Single
// mode also takes off the menu's other roles. Any pick also gives the unlock role, which is never
// taken back, as reacting does on an Emoji menu.
async function handlePick(interaction) {
  const menu = await getMenu(interaction.message.id);
  // Redraw the dropdowns as they are, so the member's pick doesn't stay showing in their dropdown
  await interaction.update({ components: interaction.message.components });
  if (!menu || menu.guildId !== interaction.guildId) return; // a menu staff stopped tracking

  const { member } = interaction;
  const { roleIdsToAdd, roleIdsToRemove } = planRoleChanges(member, menu, interaction.values);
  const addedText = await changeRoles(member, roleIdsToAdd, 'add', menu.unlockRoleId);
  const removedText = await changeRoles(member, roleIdsToRemove, 'remove', menu.unlockRoleId);
  const answerText = [addedText && `Added ${addedText}.`, removedText && `Removed ${removedText}.`]
    .filter(Boolean)
    .join(' ');
  if (answerText) {
    await interaction.followUp({ embeds: [replyEmbed(answerText)], flags: MessageFlags.Ephemeral });
  }
}

module.exports = [
  {
    name: 'reactionRoles',
    label: 'Post button',
    matches: (interaction) => interaction.isButton() && interaction.customId.startsWith('rr_post:'),
    execute: handlePost,
  },
  {
    name: 'reactionRoles',
    label: 'Dropdown pick',
    matches: (interaction) =>
      interaction.isStringSelectMenu() && interaction.customId.startsWith(`${PICK_ID}:`),
    execute: handlePick,
  },
];
