// Event handler: clientReady.
// Once a minute, for every server that set up alerts with /stream-config: check each streamer's Twitch and TikTok
// once, even if several servers follow the same one, and post in that server's alerts channel. Fairfax's alerts start
// set up.

const { PLATFORMS, checkLive, getConfig, streamerState } = require('../utils/server/streams');

const CHECK_MS = 60_000;

const warnedGuildIds = new Set(); // servers already complained about, so a broken setup isn't logged every minute
// server:platform:login -> its last error, logged once until it changes or works again, not every minute
const lastErrors = new Map();

// The server's own Twitch and TikTok, then every streamer added with /stream-alerts.
const watchedStreamers = (streamSettings) => [
  ...Object.keys(PLATFORMS).map((platform) => ({ platform, login: streamSettings[platform] })),
  ...streamSettings.streamers.map((streamer) => ({
    ...streamer,
    stateName: streamerState(streamer.platform, streamer.login),
  })),
];

// Runs one live check and posts the alert when the streamer went live. Its error is logged once, until the error
// changes or the check works again.
async function checkOneStreamer(guild, platform, login, target) {
  const errorKey = `${guild.id}:${platform}:${login.toLowerCase()}`;
  await checkLive(platform, target).then(() => lastErrors.delete(errorKey), (error) => {
    if (lastErrors.get(errorKey) !== error.message) {
      console.error(`[streams] ${PLATFORMS[platform].label} ${login} in "${guild.name}":`, error.message);
    }
    lastErrors.set(errorKey, error.message);
  });
}

// Checks every streamer one server follows, one at a time. A server whose alerts channel is gone or can't hold
// messages is skipped, and warned about once.
async function checkServer(guild, lookUpLive) {
  const streamSettings = await getConfig(guild.id);
  if (!streamSettings.channelId) return;
  const channel = await guild.channels.fetch(streamSettings.channelId).catch(() => null);
  if (!channel?.isTextBased()) {
    if (!warnedGuildIds.has(guild.id)) {
      console.warn(`[streams] "${guild.name}": no alerts channel ${streamSettings.channelId}: set one with /stream-config channel.`);
    }
    warnedGuildIds.add(guild.id);
    return;
  }
  for (const { platform, login, stateName } of watchedStreamers(streamSettings)) {
    if (!login || !PLATFORMS[platform].enabled()) continue;
    // the server's own pair, or one added name on both platforms
    const person = stateName ? `x:${login.toLowerCase()}` : 'main';
    const target = {
      guildId: guild.id,
      login,
      stateName,
      person,
      channel,
      description: streamSettings.description,
      ping: streamSettings.ping,
      fetchLive: (streamerLogin) => lookUpLive(platform, streamerLogin),
    };
    await checkOneStreamer(guild, platform, login, target);
  }
}

// One check of every server. A streamer several servers follow is looked up once and the answer shared.
async function checkAllServers(client) {
  const liveLookups = new Map(); // "platform:login" -> one lookup shared by every server following that streamer
  const lookUpLive = (platform, login) => {
    const lookupKey = `${platform}:${login.toLowerCase()}`;
    if (!liveLookups.has(lookupKey)) liveLookups.set(lookupKey, PLATFORMS[platform].fetchLive(login));
    return liveLookups.get(lookupKey);
  };
  for (const guild of client.guilds.cache.values()) await checkServer(guild, lookUpLive);
}

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    if (!PLATFORMS.twitch.enabled()) console.log('[streams] Twitch alerts off: no Twitch keys in .env (run setup.py twitch).');
    const runCheck = () => checkAllServers(client)
      .catch((error) => console.error('[streams] Check failed:', error.message));
    runCheck();
    setInterval(runCheck, CHECK_MS);
  },
};
