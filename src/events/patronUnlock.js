// Event handler: guildMemberUpdate.
// Picking a Patron in #roles makes a new member a Citizen, which unlocks the rest of the server.

const { isHomeGuild } = require('../utils/guild');
const { giveCitizen, isUnlocked } = require('../utils/server/memberRoles');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(_oldMember, member) {
    if (!isHomeGuild(member.guild.id) || !isUnlocked(member)) return;
    await giveCitizen(member, 'Picked a Patron')
      .catch((error) => console.error('[roles] Citizen role failed:', error.message));
  },
};
