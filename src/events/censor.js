// Event handler: messageCreate, messageUpdate.
// Deletes messages containing a censored phrase and warns the author. Staff with Manage Messages are exempt.

const { PermissionFlagsBits } = require('discord.js');
const { replyEmbed } = require('../utils/embeds');
const { pickRandom } = require('../utils/random');
const { WARN_LINES, findPhrase, getPhrases } = require('../utils/server/censor');

const WARNING_LIFETIME_MS = 15_000; // the warning cleans itself up so it doesn't clutter the channel

// Deletes the message when it holds one of the server's censored phrases, then posts a warning to the author that
// deletes itself. Bots, DMs and staff are left alone.
async function deleteIfCensored(message) {
  if (message.author.bot || !message.guild) return;
  if (message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;
  if (!findPhrase(message.content, await getPhrases(message.guild.id))) return;
  await message.delete().catch(() => {}); // already gone, or the bot lacks Manage Messages
  const warning = await message.channel
    .send({
      content: `${message.author}`,
      embeds: [replyEmbed(pickRandom(WARN_LINES))],
      allowedMentions: { users: [message.author.id] },
    })
    .catch(() => null);
  if (warning) setTimeout(() => warning.delete().catch(() => {}), WARNING_LIFETIME_MS);
}

module.exports = [
  {
    name: 'messageCreate',
    execute: deleteIfCensored,
  },
  {
    // An edit can't be used to sneak a phrase past the filter.
    name: 'messageUpdate',
    async execute(_oldMessage, message) {
      if (message.partial || !message.content) return;
      return deleteIfCensored(message);
    },
  },
];
