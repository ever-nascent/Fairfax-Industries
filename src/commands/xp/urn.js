// /urn: the daily Soul Urn, with Souls, streaks, and a Rejuv to save a broken streak. A slash command.
// `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// The rules: claimUrn in utils/economy/xp.js; the Rejuv buttons: components/urn.js.
const path = require('node:path');
const {
  SlashCommandBuilder,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
} = require('discord.js');
const { claimUrn, URN_MAX_DAYS } = require('../../utils/economy/xp');
const { track } = require('../../utils/economy/quests');
const { heroEmoji } = require('../../utils/heroes');
const { soulsText, boldSouls, rejuvIcon } = require('../../utils/format');
const { pickRandom } = require('../../utils/random');
const { ASSETS } = require('../../utils/art');
const { streakBar } = require('../../utils/games/trivia'); // the same bar as /trivia

const CARD_ART_FOLDER = path.join(ASSETS, 'card');
const URN_COLOR = 0x20a8b8; // the urn's teal
const MILLISECONDS_PER_DAY = 86400000;
// The Soul Urn's own voice lines, from deadlock.wiki "Soul Urn/Voice lines". Footers can't be italic.
const URN_LINE = "You'd think people would be more excited about a jar of Souls!";
// When they come back after missing days: its "left behind" lines.
const MISSED_LINES = [
  'I was beginning to feel abandoned.',
  "I can't believe I've been left here to rot!",
  'I was worried I was forgotten.',
  "Hmph, it's about time!",
];
const REJUV_ID = 'urn_rejuv'; // custom id: urn_rejuv:<user id>:<use|fresh>

// The urn's small icon for the embed's author line. The picture is from deadlock.wiki.
const makeIconFile = () =>
  new AttachmentBuilder(path.join(CARD_ART_FOLDER, 'soul_urn.png'), { name: 'soul_urn.png' });
// The urn's big render for the embed's thumbnail.
const makeRenderFile = () => new AttachmentBuilder(
  path.join(CARD_ART_FOLDER, 'soul_urn_render.png'),
  { name: 'soul_urn_render.png' },
);

// When the next Urn opens, in Unix seconds for a Discord timestamp. Days roll over at midnight UTC.
const nextUrnTime = () => {
  const nextMidnight = new Date();
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.floor(nextMidnight.getTime() / 1000);
};

// A teal embed with the Soul Urn author line. Send makeIconFile's attachment with it.
const buildUrnEmbed = () => new EmbedBuilder()
  .setColor(URN_COLOR)
  .setAuthor({ name: 'Soul Urn', iconURL: 'attachment://soul_urn.png' });

// A server emoji as message text with a trailing space, or nothing when the server has no such emoji.
const emojiText = (emoji) => (emoji ? `<:${emoji.name}:${emoji.id}> ` : '');

// A number of days as text: "1 day" or "3 days".
const daysText = (count) => (count === 1 ? '1 day' : `${count} days`);

// The Streak field: the bar on its own line, then the days in a row, with Max Bonus once it is reached.
function streakFieldText(streak) {
  const daysInARow = streak === 1 ? '1 Day in a Row!' : `${streak} Days in a Row!`;
  const bar = streakBar(Math.min(streak, URN_MAX_DAYS), URN_MAX_DAYS);
  const maxBonusText = streak >= URN_MAX_DAYS ? ', Max Bonus' : '';
  return `${bar}\n**${daysInARow}**${maxBonusText}`;
}

// The Rejuvs a member carries as text, led by the server's Rejuv emoji when it has one.
const rejuvCountText = (rejuvEmoji, rejuvs) => `${emojiText(rejuvEmoji)}${rejuvs}`;

// The public "delivered the urn" message. The streak bar fills up to the max bonus, URN_MAX_DAYS days.
function claimedMessage(member, { souls, user, rejuvUsed }) {
  const embed = buildUrnEmbed()
    .setThumbnail('attachment://soul_urn_render.png')
    .setDescription(`${member} delivered the Urn for ${boldSouls(souls)}.`)
    .addFields(
      { name: 'Streak',   value: streakFieldText(user.urnStreak) },
      { name: 'Balance',  value: soulsText(user.souls),     inline: true },
      { name: 'Next Urn', value: `<t:${nextUrnTime()}:R>`, inline: true },
    )
    .setFooter({ text: `"${URN_LINE}"` });
  if (rejuvUsed) {
    const rejuvsLeft = `${rejuvCountText(heroEmoji(member.guild, 'rejuv'), user.rejuvs)} left`;
    embed.addFields({ name: 'Rejuv Used', value: rejuvsLeft, inline: true });
  }
  return { embeds: [embed], files: [makeIconFile(), makeRenderFile()], components: [] };
}

// Whole days between the last claimed Urn and today, counting neither day.
// `lastUrnDay` is the saved day string.
function countMissedDays(lastUrnDay, now) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  return Math.round((today - Date.parse(lastUrnDay)) / MILLISECONDS_PER_DAY) - 1;
}

// The Use Rejuv and Start Over buttons for a broken streak. Their custom ids carry `member`'s id.
function buildRejuvButtons(member, rejuvEmoji) {
  const useButton = new ButtonBuilder()
    .setCustomId(`${REJUV_ID}:${member.id}:use`)
    .setLabel('Use Rejuv')
    .setStyle(ButtonStyle.Success);
  if (rejuvEmoji) useButton.setEmoji(rejuvEmoji);
  const startOverButton = new ButtonBuilder()
    .setCustomId(`${REJUV_ID}:${member.id}:fresh`)
    .setLabel('Start Over')
    .setStyle(ButtonStyle.Secondary);
  return new ActionRowBuilder().addComponents(useButton, startOverButton);
}

// Their streak broke and they carry a Rejuv: use it, or start over and keep the Rejuv.
function rejuvMessage(member, user, now = new Date()) {
  const missedDays = countMissedDays(user.urnDay, now);
  const rejuvEmoji = heroEmoji(member.guild, 'rejuv');
  const embed = buildUrnEmbed()
    .setThumbnail('attachment://soul_urn_render.png')
    .setDescription(`${member}, your **Streak** broke!\n\nUse a ${rejuvIcon()}Rejuv to save it, or start over and keep your ${rejuvIcon()}Rejuv.`)
    .addFields(
      { name: 'Streak', value: daysText(user.urnStreak),                inline: true },
      { name: 'Missed', value: daysText(missedDays),                    inline: true },
      { name: 'Rejuvs', value: rejuvCountText(rejuvEmoji, user.rejuvs), inline: true },
    )
    .setFooter({ text: `"${pickRandom(MISSED_LINES)}"` });
  return {
    embeds: [embed],
    files: [makeIconFile(), makeRenderFile()],
    components: [buildRejuvButtons(member, rejuvEmoji)],
  };
}

// The private reply when today's Urn is already claimed.
function replyAlreadyClaimed(interaction) {
  const embed = buildUrnEmbed()
    .setDescription(`You already claimed today's Urn. Next one <t:${nextUrnTime()}:R>.`);
  return interaction.reply({
    embeds: [embed],
    files: [makeIconFile()],
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = {
  data: new SlashCommandBuilder().setName('urn').setDescription('Claim your daily Soul Urn.'),
  REJUV_ID,
  claimedMessage,

  // Claims today's Urn and posts it. A broken streak with a Rejuv in hand asks what to do first.
  async execute(interaction) {
    const urnClaim = await claimUrn(interaction.user.id);
    if (urnClaim.ask) return interaction.reply(rejuvMessage(interaction.member, urnClaim.user));
    if (!urnClaim.claimed) return replyAlreadyClaimed(interaction);
    await track(interaction.user.id, 'urn'); // quests
    return interaction.reply(claimedMessage(interaction.member, urnClaim));
  },
};
