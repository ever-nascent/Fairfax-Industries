// The tickets' clock, utils/server/tickets.js `sweep`: on startup, then every minute, a ticket whose close
// request ran out of time or that the server's auto-close rules say is done is closed.
// Anything missed while the bot was off happens at the next start.
const { sweep, refreshPanels } = require('../utils/server/tickets');

const SWEEP_INTERVAL_MS = 60_000;

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const sweepTickets = () => sweep(client)
      .catch((error) => console.error('[tickets] Sweep failed:', error));
    await refreshPanels(client)
      .catch((error) => console.error('[tickets] Redrawing panels failed:', error.message));
    await sweepTickets();
    setInterval(sweepTickets, SWEEP_INTERVAL_MS).unref();
  },
};
