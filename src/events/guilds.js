// The bot joining or leaving a server: written to the console so you can see who invited it. A server's saved
// progress is kept when the bot leaves, so a re-invite picks up where it stopped.
// On a join it also posts a hello pointing the staff to /setup and /help, in the server's system channel or else the
// first channel it can post in.
const { ChannelType, EmbedBuilder } = require('discord.js');
const { BRAND_COLOR } = require('../config');

const POST_PERMISSIONS = ['ViewChannel', 'SendMessages', 'EmbedLinks'];

// Where the hello goes: the system channel, where Discord posts joins, else the top text channel the bot can post in.
// Null if there is none.
function helloChannel(guild) {
  const botMember = guild.members.me;
  const canPostIn = (channel) => channel?.type === ChannelType.GuildText
    && botMember.permissionsIn(channel).has(POST_PERMISSIONS);
  if (canPostIn(guild.systemChannel)) return guild.systemChannel;
  const postableChannels = [...guild.channels.cache.values()]
    .filter(canPostIn)
    .sort((left, right) => left.rawPosition - right.rawPosition);
  return postableChannels[0] ?? null;
}

// The hello message: thanks for adding the bot, and where staff start.
const buildHelloMessage = (guild) => ({
  embeds: [
    new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle('Thanks for Adding The Shopkeeper')
      .setDescription(`Staff can set **${guild.name}** up with \`/setup\`. It goes one feature at a time and every step can be skipped.`)
      .addFields(
        { name: 'Set Up', value: '`/setup`', inline: true },
        { name: 'Every Command', value: '`/help`', inline: true },
      )
      .setFooter({ text: '/setup needs the Manage Server permission.' }),
  ],
});

module.exports = [
  {
    name: 'guildCreate',
    async execute(guild) {
      console.log(`[guilds] Joined "${guild.name}" (${guild.id}), ${guild.memberCount} members`);
      await helloChannel(guild)
        ?.send(buildHelloMessage(guild))
        .catch((error) => console.error('[guilds] Hello failed:', error.message));
    },
  },
  {
    name: 'guildDelete',
    async execute(guild) {
      console.log(`[guilds] Left "${guild.name ?? 'a server'}" (${guild.id})`);
    },
  },
];

module.exports.helloChannel = helloChannel;
