// /help's small formatters, and the How To Use fields built from a command's own options.
const { PermissionFlagsBits, PermissionsBitField, ApplicationCommandOptionType: T } = require('discord.js');
const { fmt } = require('../format');

const games = {
  doorman: require('../games/doorman'), blackjack: require('../games/blackjack'), sinclair: require('../games/sinclair'), bebop: require('../games/bebop'),
  yamato: require('../games/yamato'), silver: require('../games/silver'), rem: require('../games/rem'), pocket: require('../games/pocket'),
  paige: require('../games/paige'), abrams: require('../games/abrams'), solomon: require('../games/solomon'),
};
const CATEGORY_ID = 'help_cat'; // select: help_cat:<user id>, value = a category key
const PAGE_ID = 'help_page'; // select: help_page:<user id>:<category>, value = a page index
// select: help_group:<user id>:<category>:<page index>, value = a group index (a page with `groups`)
const GROUP_ID = 'help_group';
// buttons: help_go:<user id>:<category>:<page index>:<b|n> (b / n keep Back and Next apart when both go
// nowhere)
const TURN_ID = 'help_go';
// ---- little formatters ----
const pct = (x) => `${+(x * 100).toFixed(2)}%`;
const times = (x) => `${+x.toFixed(3)}×`;
const dur = (seconds) => (seconds >= 3600 ? `${+(seconds / 3600).toFixed(1)} h` : `${Math.round(seconds / 60)} min`);
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const multOf = (game) => times(game.winnings(1000) / 1000); // the games whose win pays one multiple of the bet
const permName = (flag) => (flag === 'ManageGuild' ? 'Manage Server' : flag.replace(/([a-z])([A-Z])/g, '$1 $2'));
// The member's view of the bot: what they may see. Built from an interaction, or by hand in tests.
function contextOf(interaction) {
  return {
    guild: interaction.guild,
    home: require('../guild').isHomeGuild(interaction.guildId),
    perms: interaction.memberPermissions ?? new PermissionsBitField(),
    owner: interaction.user?.id === require('../../config').OWNER_ID,
    commands: interaction.client.commands,
  };
}
const canUse = (command, ctx) => {
  if (!command) return false;
  if (command.homeOnly && !ctx.home) return false;
  if (command.ownerOnly && !ctx.owner) return false; // /farm-config: only the bot owner
  const needs = command.data.toJSON().default_member_permissions;
  return !needs || ctx.perms.has(BigInt(needs));
};
// /souls' staff subcommands sit beside the members' ones
const staffSub = (description) => description.startsWith('Staff:');
// ---- "How To Use": built from a command's own options ----
function optionLine(o) {
  const kind = o.choices?.length ? `one of: ${o.choices.map((c) => c.name).join(', ')}` : o.autocomplete ? 'start typing, then pick from the list'
    : { [T.Boolean]: 'true or false', [T.User]: 'a member', [T.Channel]: 'a channel', [T.Role]: 'a role', [T.Attachment]: 'a file' }[o.type]
      ?? (o.min_value !== undefined && o.max_value !== undefined ? `${fmt(o.min_value)}-${fmt(o.max_value)}` : o.type === T.String ? 'text' : 'a number');
  return `- \`${o.name}\`${o.required ? '' : ' (optional)'}: ${o.description} (${kind})`;
}
// only: a Set of subcommand names to list (a page's group), or null for all of them.
function usageEntries(json, ctx, only = null) {
  const out = [];
  const add = (path, description, options = []) => {
    if (staffSub(description) && !ctx.perms.has(PermissionFlagsBits.ManageGuild)) return;
    const args = options.map((o) => (o.required ? `${o.name}:` : `[${o.name}:]`)).join(' ');
    out.push([`**\`/${path}${args ? ` ${args}` : ''}\`**  ${description}`, ...options.map(optionLine)].join('\n'));
  };
  const subs = (json.options ?? []).filter((o) => o.type === T.Subcommand || o.type === T.SubcommandGroup);
  if (!subs.length) add(json.name, json.description, json.options);
  for (const s of subs) {
    if (only && !only.has(s.name)) continue;
    if (s.type === T.Subcommand) add(`${json.name} ${s.name}`, s.description, s.options);
    else for (const g of s.options ?? []) add(`${json.name} ${s.name} ${g.name}`, g.description, g.options);
  }
  return out;
}
// The entries packed into fields of at most 1,024 characters (Discord's limit). group: one of the page's
// `groups`, so only its subcommands are listed.
function usageFields(command, ctx, group = null) {
  const json = command.data.toJSON();
  const fields = [];
  const who = [];
  if (json.default_member_permissions) who.push(`Needs ${list(new PermissionsBitField(BigInt(json.default_member_permissions)).toArray().map(permName))}.`);
  if (command.homeOnly) who.push('Only in the Fairfax server.');
  if (who.length) fields.push({ name: 'Who Can Use It', value: who.join(' ') });
  const title = group?.label ? `How To Use: ${group.label}` : 'How To Use';
  const name = () => (fields.some((f) => f.name.startsWith('How')) ? `${title} (more)` : title);
  let chunk = '';
  for (const entry of usageEntries(json, ctx, group && new Set(group.subs)).map((e) => e.slice(0, 1024))) {
    if (chunk && chunk.length + entry.length + 2 > 1024) { fields.push({ name: name(), value: chunk }); chunk = ''; }
    chunk = chunk ? `${chunk}\n\n${entry}` : entry;
  }
  if (chunk) fields.push({ name: name(), value: chunk });
  return fields;
}

module.exports = {
  games, CATEGORY_ID, PAGE_ID, GROUP_ID, TURN_ID, pct, times, dur, list, multOf, contextOf, canUse,
  usageFields,
};
