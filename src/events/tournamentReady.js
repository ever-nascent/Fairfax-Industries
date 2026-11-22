// The tournaments' clock, utils/server/tournamentPlay.js `sweep`: on startup, then every minute,
// each running tournament gets its sign-ups closed on time, its match pings with Check In,
// its no-show flags and its scrim pings. Anything missed while the bot was off happens at the next start.
const tournaments = require('../utils/server/tournaments');
const { sweep } = require('../utils/server/tournamentPlay');
const { runInGuild } = require('../utils/guildContext');

const SWEEP_INTERVAL_MS = 60_000;

// Sweeps every running tournament, one at a time, inside its own server. A tournament whose server
// the bot isn't in is skipped. One failed sweep is logged and the rest still run.
async function sweepAllTournaments(client) {
  for (const tournament of await tournaments.allRunning()) {
    const guild = client.guilds.cache.get(tournament.guildId);
    if (!guild) continue;
    await runInGuild(tournament.guildId, () => sweep(guild, tournament.id))
      .catch((error) => console.error(`[tournament] Sweep of "${tournament.name}" failed:`, error));
  }
}

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const sweepTournaments = () => sweepAllTournaments(client)
      .catch((error) => console.error('[tournament] Sweep failed:', error));
    await sweepTournaments();
    setInterval(sweepTournaments, SWEEP_INTERVAL_MS).unref();
  },
};
