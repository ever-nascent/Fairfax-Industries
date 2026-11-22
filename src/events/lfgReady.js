// Event handler: clientReady.
// On startup: create any missing LFG roles/channels, then tidy up lobbies left from before the restart.

const { ourGuild } = require('../utils/guild');
const { ensureInfrastructure, reconcile } = require('../utils/server/lfg');

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const guild = ourGuild(client);
    if (guild) {
      await ensureInfrastructure(guild).catch((error) => console.error('[lfg] Setup failed:', error));
    }
    await reconcile(client).catch((error) => console.error('[lfg] Reconcile failed:', error));
  },
};
