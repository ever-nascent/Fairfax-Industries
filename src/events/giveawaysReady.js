// Event handler: clientReady.
// The giveaways' clock: on startup, then every 30 seconds, utils/server/giveaways.js `sweep` draws and announces the
// winners of each giveaway whose time is up. One missed while the bot was off ends at the next start.
const { sweep } = require('../utils/server/giveaways');

const CHECK_MS = 30_000;

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const endDueGiveaways = () => sweep(client)
      .catch((error) => console.error('[giveaway] Sweep failed:', error));
    await endDueGiveaways();
    setInterval(endDueGiveaways, CHECK_MS).unref();
  },
};
