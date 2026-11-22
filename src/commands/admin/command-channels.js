// /command-channels (Manage Server): where each slash command can be used.
// A rule on a command covers all its subcommands.
// The rules and the check: utils/server/commandChannels.js, run from events/interactionCreate.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { REPLY_COLOR } = require('../../config');
const { privateReply } = require('../../utils/embeds');
const { EXEMPT, getRules, toggle, reset } = require('../../utils/server/commandChannels');

const CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
  ChannelType.GuildCategory,
];

// The required `command` option, with autocomplete.
const commandOption = (option) =>
  option
    .setName('command')
    .setDescription('The command, without the /')
    .setAutocomplete(true)
    .setRequired(true);

// The required `channel` option: a channel or a category.
const channelOption = (option) =>
  option
    .setName('channel')
    .setDescription('Channel or category')
    .addChannelTypes(...CHANNEL_TYPES)
    .setRequired(true);

// A typed command name in lowercase, without a leading /.
const normalizeCommandName = (typedName) => typedName.toLowerCase().replace(/^\//, '');

// The channels as mentions, separated by spaces.
const channelMentions = (channelIds) => channelIds.map((id) => `<#${id}>`).join(' ');

// One command's entry in /command-channels show: its name, where it only works,
// and where it never works.
function describeRule([commandName, rule]) {
  const onlyLine = rule.only.length ? `\nOnly in ${channelMentions(rule.only)}` : '';
  const blockLine = rule.block.length ? `\nNever in ${channelMentions(rule.block)}` : '';
  return `**/${commandName}**${onlyLine}${blockLine}`;
}

// /command-channels show: every command that has a rule.
async function showRules(interaction) {
  const rules = Object.entries(await getRules(interaction.guildId));
  const description = rules.map(describeRule).join('\n\n')
    || 'No command has a rule, so every command works everywhere. Add one with `/command-channels only` or `block`.';
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('Command Channels')
    .setDescription(description);
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

// /command-channels reset: removes every rule from the command.
async function resetRules(interaction, command) {
  await reset(interaction.guildId, command);
  return privateReply(interaction, `\`/${command}\` works everywhere again.`);
}

// /command-channels only|block: puts the channel on the command's `kind` list,
// or takes it off if it's already there.
async function toggleRuleChannel(interaction, command, kind) {
  const channel = interaction.options.getChannel('channel');
  const channelIds = await toggle(interaction.guildId, command, kind, channel.id);
  const isListed = channelIds.includes(channel.id);
  if (kind === 'block') {
    return privateReply(
      interaction,
      isListed
        ? `\`/${command}\` and its subcommands no longer work in ${channel}.`
        : `\`/${command}\` works in ${channel} again.`,
    );
  }
  return privateReply(interaction, channelIds.length
    ? `\`/${command}\` and its subcommands now work only in ${channelMentions(channelIds)}.`
    : `\`/${command}\` has no channel list now, so it works anywhere that isn't blocked.`);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName(EXEMPT)
    .setDescription('Staff: choose where each command can be used.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('only')
        .setDescription('The command works only in the channels you add. Run again to remove one.')
        .addStringOption(commandOption)
        .addChannelOption(channelOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('block')
        .setDescription('The command never works in this channel or category. Run again to allow it.')
        .addStringOption(commandOption)
        .addChannelOption(channelOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('reset')
        .setDescription('Remove every rule from a command.')
        .addStringOption(commandOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('show').setDescription('Every command that has a rule.'),
    ),

  // Suggests up to 25 command names that hold what staff typed, in alphabetical order.
  // This command itself is left out, since it can't have rules.
  async autocomplete(interaction, client) {
    const typed = normalizeCommandName(interaction.options.getFocused());
    const choices = [...client.commands.keys()]
      .filter((commandName) => commandName !== EXEMPT && commandName.includes(typed))
      .sort()
      .slice(0, 25)
      .map((commandName) => ({ name: `/${commandName}`, value: commandName }));
    await interaction.respond(choices);
  },

  // `show` lists the rules. The others first check the command can have rules at all.
  async execute(interaction, client) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommandName = interaction.options.getSubcommand();
    if (subcommandName === 'show') return showRules(interaction);

    const command = normalizeCommandName(interaction.options.getString('command'));
    if (command === EXEMPT) {
      return privateReply(interaction, `\`/${EXEMPT}\` always works everywhere, so it can't be restricted.`);
    }
    if (!client.commands.has(command)) {
      return privateReply(interaction, `There's no \`/${command}\` command. Pick one from the list that appears as you type.`);
    }

    if (subcommandName === 'reset') return resetRules(interaction, command);
    return toggleRuleChannel(interaction, command, subcommandName);
  },
};
