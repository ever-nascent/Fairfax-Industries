// /jackpot-config channel (Manage Server): where the Jackpot's winner is announced.
// A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// The jackpot itself: utils/economy/jackpot.js.
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply } = require('../../utils/embeds');
const { setChannel, setAuto, drawAndAnnounce, lastLine } = require('../../utils/economy/jackpot');

// /jackpot-config auto: draws on its own every Monday, or only when staff draw.
async function setAutoDraw(interaction) {
  const isOn = interaction.options.getBoolean('on');
  await setAuto(interaction.guildId, isOn);
  return privateReply(
    interaction,
    isOn
      ? 'The Jackpot is drawn on its own every Monday at midnight UTC.'
      : 'The Jackpot is only drawn when staff use `/jackpot-config draw`.',
  );
}

// /jackpot-config draw: draws the winner now and announces them.
async function drawNow(interaction) {
  const jackpotDraw = await drawAndAnnounce(interaction.guild, Date.now(), true);
  return privateReply(
    interaction,
    jackpotDraw ? `Drawn. ${lastLine(jackpotDraw)}` : 'Nobody has bought a Ticket yet.',
  );
}

// /jackpot-config channel: where the winner is announced. No channel turns the post off.
async function setAnnounceChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  await setChannel(interaction.guildId, channel?.id ?? null);
  return privateReply(
    interaction,
    channel
      ? `The Jackpot's winner is announced in ${channel}.`
      : "The Jackpot's winner is no longer announced. `/jackpot` still shows the last winner.",
  );
}

// The function each subcommand runs. `channel` is the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  auto: setAutoDraw,
  draw: drawNow,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('jackpot-config')
    .setDescription('Staff: set up the Jackpot.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('channel')
        .setDescription('Where the weekly winner is announced. Leave empty to turn the post off.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Channel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('auto')
        .setDescription('Draw on its own every Monday, or only when staff use /jackpot-config draw.')
        .addBooleanOption((option) =>
          option.setName('on').setDescription('On or off').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('draw').setDescription('Draw the winner now.'),
    ),

  // Runs the subcommand's handler. Anything else sets the announce channel.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommandName = interaction.options.getSubcommand();
    const runSubcommand = SUBCOMMAND_HANDLERS[subcommandName] ?? setAnnounceChannel;
    return runSubcommand(interaction);
  },
};
