// /leaderboard xp|souls: the top 10 as a picture. A slash command.
// `data` is what Discord shows: its name, description and options. `execute` runs when someone uses it.
// The ranking: utils/economy/xp.js; the picture: utils/economy/rankCard.js.
const { SlashCommandBuilder, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { leaderboard, progress, standing, maxLevel } = require('../../utils/economy/xp');
const { renderLeaderboard, CARD_COLOR } = require('../../utils/economy/rankCard');
const { fmt } = require('../../utils/format');

// A ranked member's current display name. Members who left fall back to their username, else 'Unknown'.
// `members` holds the server members fetched for the board.
async function rankedName(interaction, members, userId) {
  return members.get(userId)?.displayName
    ?? (await interaction.client.users.fetch(userId).catch(() => null))?.username
    ?? 'Unknown';
}

// One row of the picture per ranked member: name, level, how full the level bar is, XP and Souls.
// A member at the top level gets a full bar.
async function buildRows(interaction, topEntries) {
  const levelCap = await maxLevel();
  const members = await interaction.guild.members
    .fetch({ user: topEntries.map((entry) => entry.userId) })
    .catch(() => new Map());
  return Promise.all(topEntries.map(async (entry) => {
    const name = await rankedName(interaction, members, entry.userId);
    const levelProgress = progress(entry.xp, levelCap);
    const fill = levelProgress.level >= levelCap ? 1 : levelProgress.into / levelProgress.need;
    return { name, level: levelProgress.level, fill, xp: entry.xp, souls: entry.souls };
  }));
}

// The reply when nobody is on the board yet.
function replyEmptyBoard(interaction, rankedBy) {
  const emptyEmbed = new EmbedBuilder()
    .setColor(CARD_COLOR)
    .setDescription(`Nobody has any ${rankedBy === 'xp' ? 'XP' : 'souls'} yet.`);
  return interaction.reply({ embeds: [emptyEmbed] });
}

// The embed that holds the board picture. Its footer shows the runner's own spot when they have one.
function buildBoardEmbed(runnerStanding) {
  const embed = new EmbedBuilder().setColor(CARD_COLOR).setImage('attachment://leaderboard.png');
  if (!runnerStanding?.position) return embed;
  return embed.setFooter({
    text: `You are #${fmt(runnerStanding.position)} of ${fmt(runnerStanding.total)}`,
  });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('The 10 biggest high rollers in the joint. Think you made the cut?')
    .addSubcommand(
      (subcommand) => subcommand.setName('xp').setDescription('Top 10 by level and XP.'),
    )
    .addSubcommand((subcommand) => subcommand.setName('souls').setDescription('Top 10 by Souls.')),

  // Replies with the top 10 picture, ranked by the chosen subcommand. Public.
  async execute(interaction) {
    const rankedBy = interaction.options.getSubcommand();
    const topEntries = await leaderboard(10, rankedBy);
    if (topEntries.length === 0) return replyEmptyBoard(interaction, rankedBy);
    await interaction.deferReply();
    const rows = await buildRows(interaction, topEntries);
    // The runner's own spot when they're not in the top 10.
    const isRunnerOnBoard = topEntries.some((entry) => entry.userId === interaction.user.id);
    const runnerStanding = isRunnerOnBoard ? null : await standing(interaction.user.id, rankedBy);
    const embed = buildBoardEmbed(runnerStanding);
    const pngBuffer = await renderLeaderboard(interaction.guild.name, rows, rankedBy);
    await interaction.editReply({
      embeds: [embed],
      files: [new AttachmentBuilder(pngBuffer, { name: 'leaderboard.png' })],
    });
  },
};
