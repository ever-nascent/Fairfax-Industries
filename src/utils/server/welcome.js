// Welcome messages: one set of settings per server (/welcome-config, or /setup). Fairfax keeps its own walk-through
// (#welcome -> #rules -> #roles, events/welcome.js) and only uses the on / off switch; every other server gets one message in a
// channel its staff pick, with their own text.
const { getStore } = require('../../storage');
const { isHomeGuild } = require('../guild');
const { replyEmbed } = require('../embeds');

const DEFAULT_TEXT = 'Welcome to **{server}**, {member}!';
const MAX_TEXT = 1000;
const store = () => getStore('welcomeSettings'); // guild id -> { on, channelId, text }

const defaults = (guildId) => ({ on: isHomeGuild(guildId), channelId: null, text: DEFAULT_TEXT, roleIds: [], title: null, color: null, thumbnail: null, image: null }); // roleIds: all given to every new member, whether or not the message is on
const getWelcome = async (guildId) => {
  const saved = (await store().get(guildId)) ?? {};
  const cfg = { ...defaults(guildId), ...saved };
  if (!saved.roleIds && saved.roleId) cfg.roleIds = [saved.roleId]; // the old single join role
  return cfg;
};
const updateWelcome = (guildId, patch) => store().update(guildId, (saved) => ({ ...defaults(guildId), ...saved, ...patch }));

// {member} is a mention, {server} the server's name, {count} the member count.
const render = (text, member) => text.replaceAll('{member}', `${member}`).replaceAll('{server}', member.guild.name).replaceAll('{count}', `${member.guild.memberCount}`);

// The same for a title, which can't show a mention: {member} is the member's name there.
const renderPlain = (text, member) => text.replaceAll('{member}', member.displayName).replaceAll('{server}', member.guild.name).replaceAll('{count}', `${member.guild.memberCount}`);

// The welcome as an embed: the text, plus the server's title, color, thumbnail ('avatar' = the new member's picture) and image when set.
function welcomeEmbed(cfg, member) {
  const embed = replyEmbed(render(cfg.text, member));
  if (cfg.title) embed.setTitle(renderPlain(cfg.title, member).slice(0, 256));
  if (cfg.color != null) embed.setColor(cfg.color); // 0 is black, not "unset"
  if (cfg.thumbnail) embed.setThumbnail(cfg.thumbnail === 'avatar' ? member.displayAvatarURL() : cfg.thumbnail);
  if (cfg.image) embed.setImage(cfg.image);
  return embed;
}

module.exports = { DEFAULT_TEXT, MAX_TEXT, getWelcome, updateWelcome, render, renderPlain, welcomeEmbed };
