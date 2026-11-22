// Event handler: clientReady.
// On startup: look up the :souls: and /trivia streak bar emojis, then run voice XP.
// Voice XP is off by default and switched on with /xp-config voice. Once a minute, everyone in a
// voice channel with at least one other listener gets XP. voiceEarners leaves out deafened members,
// the AFK channel and ignored channels.

const { ourGuild } = require('../utils/guild');
const { getSettings, addXp, announceLevelUp, loadSoulsEmoji, voiceEarners } = require('../utils/economy/xp');
const { loadStreakEmojis } = require('../utils/games/trivia');
const { runInGuild } = require('../utils/guildContext');

const VOICE_XP_INTERVAL_MS = 60_000;

// Looks up the :souls: and /trivia streak bar emojis in the home server.
// A failed lookup is logged, never thrown.
function loadHomeEmojis(homeGuild) {
  try {
    loadSoulsEmoji(homeGuild);
  } catch (error) {
    console.error('[xp] Souls emoji:', error.message);
  }
  try {
    loadStreakEmojis(homeGuild);
  } catch (error) {
    console.error('[trivia] Streak bar emojis:', error.message);
  }
}

// Gives one minute of voice XP to everyone voiceEarners counts in `guild`, when voice XP is on
// there, and announces any level-up. A failure is logged, never thrown.
async function awardVoiceXp(guild) {
  try {
    const settings = await getSettings(guild.id);
    if (!settings.voiceEnabled) return;
    for (const memberId of voiceEarners(guild, settings)) {
      const xpGain = await addXp(memberId, settings.voiceXpPerMinute);
      await announceLevelUp(guild, memberId, xpGain);
    }
  } catch (error) {
    console.error(`[xp] Voice XP in "${guild.name}":`, error.message);
  }
}

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const homeGuild = ourGuild(client);
    if (!homeGuild) return;
    loadHomeEmojis(homeGuild);
    setInterval(() => {
      for (const guild of client.guilds.cache.values()) {
        runInGuild(guild.id, () => awardVoiceXp(guild));
      }
    }, VOICE_XP_INTERVAL_MS);
  },
};
