// Event handler: voiceStateUpdate, channelDelete, clientReady.
// TempVoice: make a room when someone joins a Creator Channel, delete empty ones, keep the records true.

const tempVoice = require('../utils/server/tempVoice');

// A .catch handler that logs which TempVoice task failed and the error's message.
const logFailure = (taskName) => (error) => console.error(`[tempvoice] ${taskName} failed:`, error.message);

module.exports = [
  {
    name: 'voiceStateUpdate',
    async execute(oldState, newState) {
      if (oldState.channelId === newState.channelId) return;
      await tempVoice.onVoiceChange(oldState, newState).catch(logFailure('Voice change'));
    },
  },
  {
    name: 'channelDelete',
    async execute(channel) {
      if (channel.guild) await tempVoice.channelDeleted(channel).catch(logFailure('Channel cleanup'));
    },
  },
  {
    name: 'clientReady',
    once: true,
    async execute(client) {
      for (const guild of client.guilds.cache.values()) {
        await tempVoice.reconcile(guild).catch(logFailure(`Startup check in "${guild.name}"`));
      }
    },
  },
];
