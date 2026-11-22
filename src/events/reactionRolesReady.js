// Event handler: clientReady.
// On startup: a #roles menu whose emoji was replaced in the server points at an emoji id that no longer exists. The
// startup check replaces an emoji when a hero's wiki icon changes. Read its name from the menu text, find the emoji
// now in the server, and fix the text, the saved menu and the bot's reaction. The new reaction lands at the end of
// the row. Normally nothing is stale and nothing is requested.

const { EmbedBuilder } = require('discord.js');
const { ourGuild } = require('../utils/guild');
const reactionRoles = require('../utils/server/reactionRoles');

// The replacement for each stale emoji id: the server's emoji now carrying the name the menu text gives it.
// A stale emoji with no replacement is logged and left out.
function findReplacements(guild, messageId, staleIds, namesById) {
  const swaps = new Map();
  for (const staleId of staleIds) {
    const replacement = namesById.has(staleId)
      && guild.emojis.cache.find((emoji) => emoji.name === namesById.get(staleId));
    if (replacement) {
      swaps.set(staleId, replacement.id);
      continue;
    }
    const staleName = namesById.get(staleId) ?? 'unknown name';
    console.log(`[roles] Menu ${messageId}: emoji ${staleId} (${staleName}) is gone and has no replacement, left alone`);
  }
  return swaps;
}

// Swaps the replacements for the stale emojis into one menu's text, its saved roles and the bot's reactions.
// Throws when the menu's message can't be fetched.
async function repairMenu(guild, messageId, menu, staleIds) {
  const channel = await guild.channels.fetch(menu.channelId);
  const message = await channel.messages.fetch(messageId);
  const embed = message.embeds[0];
  const namesById = reactionRoles.emojiNames(embed?.description ?? '');
  const swaps = findReplacements(guild, messageId, staleIds, namesById);
  if (!swaps.size) return;
  const repaired = reactionRoles.swapEmojis(menu, embed.description, swaps);
  await message.edit({ embeds: [EmbedBuilder.from(embed).setDescription(repaired.text)] });
  await reactionRoles.saveMenuRoles(messageId, menu, repaired.roles);
  for (const emojiId of swaps.values()) {
    await message.react(guild.emojis.cache.get(emojiId))
      .catch((error) => console.error(`[roles] Reaction ${emojiId} failed:`, error.message));
  }
  const repairedNames = [...swaps.keys()].map((staleId) => namesById.get(staleId)).join(', ');
  console.log(`[roles] Repaired menu ${messageId}: ${repairedNames}`);
}

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client) {
    const guild = ourGuild(client);
    if (!guild) return;
    const liveEmojiIds = new Set(guild.emojis.cache.keys());
    for (const [messageId, menu] of await reactionRoles.listMenus(guild.id)) {
      const staleIds = reactionRoles.staleKeys(menu, liveEmojiIds);
      if (!staleIds.length) continue;
      await repairMenu(guild, messageId, menu, staleIds)
        .catch((error) => console.error(`[roles] Repairing menu ${messageId} failed:`, error.message));
    }
  },
};
