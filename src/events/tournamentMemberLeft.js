// A member left the server: utils/server/tournaments.js `memberLeft` takes them off their tournament teams.
// A Captain's team goes to its longest-standing player, or is disbanded if nobody else is on it.
const tournaments = require('../utils/server/tournaments');

// Acts on one team the member left. A disbanded team is wound up. Any other team hears who left,
// and when it was the Captain, the new Captain gets the team role and the Captain Role first.
async function handleTeamLeft(member, { t: tournament, team, disbanded, promoted, newCaptainId }) {
  if (disbanded) return tournaments.afterDisband(member.guild, tournament, team, promoted);
  const tellTeam = (text) => tournaments.note(member.guild, tournament.id, team.id, text);
  if (!newCaptainId) return tellTeam(`<@${member.id}> left the server and is off the team.`);
  await tournaments.giveRole(member.guild, team, newCaptainId);
  await tournaments.syncCaptainRole(member.guild, [newCaptainId]);
  await tellTeam(`The Captain left the server. <@${newCaptainId}> is the Captain of **${team.name}** now.`);
}

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    for (const teamLeft of await tournaments.memberLeft(member.guild.id, member.id)) {
      await handleTeamLeft(member, teamLeft);
    }
  },
};
