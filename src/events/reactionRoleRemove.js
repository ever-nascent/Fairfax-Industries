// Event handler: messageReactionRemove.
// Removing a reaction from a menu takes the role back.

const { menuReaction, SELF_PICKED } = require('../utils/server/reactionRoles');

module.exports = {
  name: 'messageReactionRemove',
  async execute(reaction, user) {
    const menuPick = await menuReaction(reaction, user);
    if (!menuPick) return;
    await menuPick.member.roles.remove(menuPick.roleId, SELF_PICKED)
      .catch((error) => console.error('[reactionRoles] Failed to remove role:', error.message));
  },
};
