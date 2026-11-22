// Event handler: clientReady, guildMemberRemove, channelDelete, guildMemberAdd.
// Hideouts: make the category on startup; remake a Hideout channel deleted by hand; hide a Hideout while its owner
// is gone, open it again when they're back.

const { ownerLeftOrReturned, channelDeleted, reconcile } = require('../utils/shop/hideout');
const { runInGuild } = require('../utils/guildContext');

// Runs a Hideout job with the server's data. A failure is logged after `failureText`.
const runHideoutJob = (guildId, job, failureText) =>
  runInGuild(guildId, job).catch((error) => console.error(failureText, error.message));

module.exports = [
  {
    name: 'clientReady',
    once: true,
    async execute(client) {
      for (const guild of client.guilds.cache.values()) {
        // catch up on leaves, rejoins and deleted channels from while the bot was off.
        // A server with no Hideouts does nothing.
        await runHideoutJob(guild.id, () => reconcile(guild), `[hideout] Startup check in "${guild.name}" failed:`);
      }
    },
  },
  {
    name: 'guildMemberRemove',
    async execute(member) {
      await runHideoutJob(member.guild.id, () => ownerLeftOrReturned(member, false), '[hideout] Hiding failed:');
    },
  },
  {
    name: 'channelDelete',
    async execute(channel) {
      if (!channel.guild) return;
      await runHideoutJob(
        channel.guild.id,
        () => channelDeleted(channel.guild, channel.id),
        '[hideout] Remaking a channel failed:',
      );
    },
  },
  {
    name: 'guildMemberAdd',
    async execute(member) {
      await runHideoutJob(member.guild.id, () => ownerLeftOrReturned(member, true), '[hideout] Reopening failed:');
    },
  },
];
