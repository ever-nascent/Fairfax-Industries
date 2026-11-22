// /voice: control your temporary voice channel, with the same controls as the panel buttons.
// Logic: utils/server/tempVoice.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { replyEmbed } = require('../../utils/embeds');
const tempVoice = require('../../utils/server/tempVoice');

// The subcommands with no options, as name and description.
const PLAIN_SUBCOMMANDS = [
  ['lock',         'Lock or unlock your channel.'],
  ['hide',         'Hide or show your channel.'],
  ['waiting-room', 'Add or remove a waiting room.'],
  ['thread',       'Start a thread in your channel.'],
  ['nsfw',         'Mark your channel NSFW or not.'],
  ['claim',        'Take over a channel whose owner left.'],
  ['delete',       'Delete your channel.'],
];
// The subcommands about one member, as name and description.
const MEMBER_SUBCOMMANDS = [
  ['trust',    'Let a member join while it is locked.'],
  ['untrust',  'Take trust away.'],
  ['invite',   'Invite a member.'],
  ['block',    'Block a member from your channel.'],
  ['unblock',  'Unblock a member.'],
  ['kick',     'Remove a member from your channel.'],
  ['transfer', 'Give your channel to a member in it.'],
];

const voiceCommand = new SlashCommandBuilder()
  .setName('voice')
  .setDescription('Control your temporary voice channel.');
// Adds one subcommand to `voiceCommand`. `addOptions`, when given, adds its options.
const addSubcommand = (name, description, addOptions) => voiceCommand.addSubcommand((subcommand) => {
  subcommand.setName(name).setDescription(description);
  addOptions?.(subcommand);
  return subcommand;
});

addSubcommand('name', 'Rename your channel.', (subcommand) => subcommand
  .addStringOption((option) => option
    .setName('name')
    .setDescription('New name')
    .setMaxLength(100)
    .setRequired(true)));
addSubcommand('limit', 'Set how many members can join.', (subcommand) => subcommand
  .addIntegerOption((option) => option
    .setName('users')
    .setDescription('0 = no limit')
    .setMinValue(0)
    .setMaxValue(99)
    .setRequired(true)));
addSubcommand('bitrate', 'Set the audio quality.', (subcommand) => subcommand
  .addIntegerOption((option) => option
    .setName('kbps')
    .setDescription('Bitrate in kbps')
    .setMinValue(8)
    .setMaxValue(384)
    .setRequired(true)));
addSubcommand('region', 'Set the voice region.', (subcommand) => subcommand
  .addStringOption((option) => option
    .setName('region')
    .setDescription('Region')
    .setRequired(true)
    .addChoices(...tempVoice.regionChoices())));
for (const [name, description] of PLAIN_SUBCOMMANDS) addSubcommand(name, description);
for (const [name, description] of MEMBER_SUBCOMMANDS) {
  addSubcommand(name, description, (subcommand) => subcommand
    .addUserOption((option) => option.setName('member').setDescription('Member').setRequired(true)));
}

// What `tempVoice.act` needs for a subcommand: its typed value,
// or a list holding the picked member's id.
// The list is empty for a subcommand with no options. Bitrate goes in bits per second.
function readActionInput(interaction, subcommand) {
  const readTypedValue = {
    name: () => interaction.options.getString('name'),
    limit: () => interaction.options.getInteger('users'),
    bitrate: () => interaction.options.getInteger('kbps') * 1000,
    region: () => interaction.options.getString('region'),
  }[subcommand];
  return readTypedValue?.() ?? [interaction.options.getUser('member')?.id].filter(Boolean);
}

module.exports = {
  data: voiceCommand,
  // Runs the subcommand on the member's own temporary voice channel.
  // Only they see the reply, which says what changed or why it could not.
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const actionInput = readActionInput(interaction, subcommand);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // tempVoice calls the waiting room `waiting`.
    const action = subcommand === 'waiting-room' ? 'waiting' : subcommand;
    const replyText = await tempVoice.act(interaction.member, action, actionInput);
    return interaction.editReply({ embeds: [replyEmbed(replyText)] });
  },
};
