// Where each slash command may be used. Staff set it with /command-channels; interactionCreate.js asks `whereNot` before running a command.
// Rules are per command name, so they cover all of its subcommands. Per command: `only` (if not empty, the command works only in these
// channels or categories) and `block` (it never works in these). A category covers its channels, a channel covers its threads.
// Saved in data/commandChannels.json, key: server id.
const { getStore } = require('../../storage');

const EXEMPT = 'command-channels'; // always works everywhere, so staff can't lock themselves out of fixing it
const store = () => getStore('commandChannels');

const getRules = async (guildId) => (await store().get(guildId)) ?? {};

// Adds `channelId` to the command's `kind` list ('only' or 'block'), or takes it off if it's there. Returns that list.
async function toggle(guildId, command, kind, channelId) {
  let list;
  await store().update(guildId, (cur) => {
    const rules = { ...cur };
    const rule = { only: [], block: [], ...rules[command] };
    rule[kind] = rule[kind].includes(channelId) ? rule[kind].filter((id) => id !== channelId) : [...rule[kind], channelId];
    list = rule[kind];
    if (rule.only.length || rule.block.length) rules[command] = rule;
    else delete rules[command];
    return rules;
  });
  return list;
}

const reset = (guildId, command) => store().update(guildId, (cur) => {
  const { [command]: _gone, ...rest } = cur ?? {};
  return rest;
});

// null if `command` may be used in `channel`, else the sentence to tell the member.
async function whereNot(guildId, command, channel) {
  if (command === EXEMPT) return null;
  const rule = (await getRules(guildId))[command];
  if (!rule) return null;
  const here = [channel.id, channel.parentId, channel.parent?.parentId].filter(Boolean);
  const inList = (list) => list.some((id) => here.includes(id));
  if (rule.block.length && inList(rule.block)) return `\`/${command}\` can't be used in this channel.`;
  if (rule.only.length && !inList(rule.only)) return `\`/${command}\` can only be used in ${rule.only.map((id) => `<#${id}>`).join(' ')}.`;
  return null;
}

module.exports = { EXEMPT, getRules, toggle, reset, whereNot };
