// Event handler: clientReady.
// The Jackpot's draw, from utils/economy/jackpot.js: on startup, then every 5 minutes, every server with auto-draw on
// whose week has turned gets its winner drawn, paid and announced. A draw missed while the bot was off happens at the
// next start.

const { drawAndAnnounce, servers } = require('../utils/economy/jackpot');
const { runInGuild } = require('../utils/guildContext');

const CHECK_MS = 5 * 60_000;

// Offers the draw to every server with a Jackpot, one at a time. drawAndAnnounce draws only where it is due.
// A server that fails is logged and the rest go on.
async function drawDueJackpots(client) {
  for (const guildId of await servers()) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    await runInGuild(guildId, () => drawAndAnnounce(guild))
      .catch((error) => console.error(`[jackpot] Draw in "${guild.name}" failed:`, error));
  }
}

const logCheckFailure = (error) => console.error('[jackpot] Draw check failed:', error);

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    await drawDueJackpots(client).catch(logCheckFailure);
    setInterval(() => drawDueJackpots(client).catch(logCheckFailure), CHECK_MS).unref();
  },
};
