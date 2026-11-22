// /rank [member]: the level card. A slash command.
// `data` is what Discord shows: its name, description and options. `execute` runs when someone uses it.
// The card is drawn in utils/economy/rankCard.js.
const { SlashCommandBuilder, AttachmentBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getUser, progress, standing, maxLevel } = require('../../utils/economy/xp');
const { renderRankCard, CARD_COLOR, cardColor } = require('../../utils/economy/rankCard');
const { getHero, heroArt } = require('../../utils/heroes');
const { pickRandom } = require('../../utils/random');
const { fmt } = require('../../utils/format');

// The Shopkeeper's replies when someone checks a bot's rank.
const SELF_LINE = "Me? Kid, I don't level up. I *own* the place. Now you gonna buy somethin', or you just here for the air conditioning?";
const BOT_LINES = [
  "That's a Bot, pal. No levels, no Souls, and it's never bought a single thing from me. Next customer!",
  "A Bot? It's been sittin' at level zero since the day it walked in. Never bought so much as a gumball.",
  "I don't keep a tab for machines. Can't shake their hand, can't take their Souls. What else you got?",
];

// The private reply when someone checks a bot's rank. The Shopkeeper has its own line for itself.
function replyBotLine(interaction, targetUser) {
  const line = targetUser.id === interaction.client.user.id ? SELF_LINE : pickRandom(BOT_LINES);
  return interaction.reply({
    embeds: [new EmbedBuilder().setColor(CARD_COLOR).setDescription(line)],
    flags: MessageFlags.Ephemeral,
  });
}

// The art for their equipped hero card from the Shop, saved as '<slug>:<style>'.
// Null means the plain card.
async function equippedHeroArt(savedCard) {
  const [slug, style] = savedCard?.split(':') ?? [];
  return getHero(slug) ? await heroArt(slug, style) : null;
}

// The card's footer: total XP, then their place on the board when they have one.
function rankFooterText(xp, position, total) {
  const placeText = position ? `  ·  #${fmt(position)} of ${fmt(total)}` : '';
  return `Total XP: ${fmt(xp)}${placeText}`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription("Show your level card or someone else's.")
    .addUserOption((option) => option.setName('member').setDescription('Whose card to show')),

  // Replies with the level card as a picture. Public, except the reply about a bot.
  async execute(interaction) {
    // Works for someone who left the server too: their XP is kept and shown under their username.
    // /leaderboard does the same.
    const targetUser = interaction.options.getUser('member') ?? interaction.user;
    const member = targetUser.id === interaction.user.id
      ? interaction.member
      : interaction.options.getMember('member');
    if (targetUser.bot) return replyBotLine(interaction, targetUser);
    await interaction.deferReply();
    const [savedUser, { position, total }] = await Promise.all([
      getUser(targetUser.id),
      standing(targetUser.id),
    ]);
    const levelCap = await maxLevel();
    const { level, into, need } = progress(savedUser.xp, levelCap);
    const hero = await equippedHeroArt(savedUser.card);
    const pngBuffer = await renderRankCard({
      name: member?.displayName ?? targetUser.username,
      level,
      into,
      need,
      souls: savedUser.souls,
      maxLevel: levelCap,
      hero,
      position,
    });
    const embed = new EmbedBuilder()
      .setColor(hero ? cardColor(hero.color) : CARD_COLOR)
      .setImage('attachment://rank.png')
      .setFooter({ text: rankFooterText(savedUser.xp, position, total) });
    await interaction.editReply({
      embeds: [embed],
      files: [new AttachmentBuilder(pngBuffer, { name: 'rank.png' })],
    });
  },
};
