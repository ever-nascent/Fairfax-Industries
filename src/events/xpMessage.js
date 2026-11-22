// Event handler: messageCreate.
// Chat XP: one counted message per cooldown, random XP between min and max.
// chatCounts holds what doesn't count.
// Every counted message can also drop a Soul Bag, whether or not its XP is on cooldown.

const { PermissionFlagsBits } = require('discord.js');
const { getSettings, addXp, announceLevelUp, chatCounts, isIgnored } = require('../utils/economy/xp');
const { findPhrase, getPhrases } = require('../utils/server/censor');
const { shouldDrop, dropBag } = require('../utils/economy/soulBag');
const { track } = require('../utils/economy/quests');
const { runInGuild } = require('../utils/guildContext');

// Gives a chat message its XP and its chance at a Soul Bag, then announces a level-up and counts it
// toward quests. A message that doesn't count gets nothing.
async function countMessage(message) {
  const settings = await getSettings(message.guild.id);
  // A message the censor is about to delete earns nothing.
  // Staff are exempt here, like they are from the censor.
  const isCensored = !message.member?.permissions.has(PermissionFlagsBits.ManageMessages)
    && !!findPhrase(message.content, await getPhrases(message.guild.id));
  if (!chatCounts(message, settings, isCensored)) return;
  // isIgnored just means "is in this list or under it".
  const isBagAllowedHere = !settings.bagAllowedChannelIds.length
    || isIgnored(settings, message.channel, settings.bagAllowedChannelIds);
  const canDropBagHere = isBagAllowedHere
    && !isIgnored(settings, message.channel, settings.bagBlockedChannelIds);
  if (canDropBagHere && shouldDrop(settings)) await dropBag(message.channel);
  const xpAmount = settings.minXp + Math.floor(Math.random() * (settings.maxXp - settings.minXp + 1));
  const xpGain = await addXp(
    message.author.id,
    xpAmount,
    { fromChat: true, cooldownSeconds: settings.cooldownSeconds },
  );
  await announceLevelUp(message.guild, message.author.id, xpGain);
  // Counts toward quests. No private note here, since /quests shows it.
  if (xpGain) await track(message.author.id, 'chat');
}

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (message.author.bot || !message.guild) return;
    return runInGuild(message.guild.id, () => countMessage(message));
  },
};
