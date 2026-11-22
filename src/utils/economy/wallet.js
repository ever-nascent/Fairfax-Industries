// What `/souls balance` and `/souls hero` show. They replace `/wallet` and both are private.
// The command is `/souls`, in utils/economy/ledger.js, whose other subcommands are the staff tools.
const { EmbedBuilder } = require('discord.js');
const { triviaOdds, REJUV_MAX, URN_MAX_DAYS } = require('./xp');
const { label } = require('./soulsLedger');
const { fmt, soulsText, rejuvIcon } = require('../format');
const { CARD_COLOR } = require('./rankCard');
const { HEROES, heroArt } = require('../heroes');
const { progress } = require('../farm/levels');
const { buffText } = require('../farm/buffs');
const { MAX_REJUVS, heroOf } = require('../farm/play');
const { heroPicture } = require('../farm/views');

// A Discord timestamp tag for `timeMs`. The default style 'R' shows it relative, like "in 3 hours".
const discordTimestamp = (timeMs, style = 'R') => `<t:${Math.floor(timeMs / 1000)}:${style}>`;
// A souls change with its sign in front, like +1,200 or −300.
const signedAmount = (souls) => `${souls > 0 ? '+' : '−'}${fmt(Math.abs(souls))}`;
// The Recent field: one row per ledger line, in the order given.
const recentLines = (ledgerLines) => ledgerLines
  .map((line) => `**${signedAmount(line.d)}** ${label(line.r)} ${discordTimestamp(line.t)}`)
  .join('\n');

// The Soul Urn status: claimed today, with when the next one opens at UTC midnight, or ready,
// with the streak so far.
function urnStatus(user, now) {
  const today = now.toISOString().slice(0, 10);
  if (user.urnDay !== today) return `Ready: use \`/urn\`${user.urnStreak ? `, Streak ${user.urnStreak}` : ''}`;
  const nextMidnight = new Date(now);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return `Claimed. Next ${discordTimestamp(nextMidnight.getTime())}`;
}

// `/souls balance`: the server balance, Soul Boost, Rejuvs, urn and trivia status, and the last few
// changes to the server balance. Returns the embed.
function walletEmbed(member, user, recent, now = new Date()) {
  const urnText = urnStatus(user, now);
  const answersLeft = triviaOdds(user, now).left;
  const boostText = user.boostUntil > now.getTime()
    ? `Ends ${discordTimestamp(user.boostUntil)}`
    : 'Not Active';
  const triviaText = answersLeft > 0
    ? `${answersLeft} paid answers left`
    : 'No paid answers left until midnight UTC';
  const embed = new EmbedBuilder()
    .setColor(CARD_COLOR)
    .setAuthor({ name: `${member.displayName}'s Wallet` })
    .setDescription(soulsText(user.souls))
    .addFields(
      { name: 'Soul Boost', value: boostText, inline: true },
      { name: 'Rejuvs', value: `${rejuvIcon()}${user.rejuvs} / ${REJUV_MAX}`, inline: true },
      { name: 'Soul Urn', value: `${urnText}\nStreak bonus maxes at ${URN_MAX_DAYS} days`, inline: false },
      { name: 'Trivia Today', value: triviaText, inline: false },
    );
  if (recent.length) embed.addFields({ name: 'Recent', value: recentLines(recent) });
  return embed;
}

// A hero's roaming buffs with its Eternal Gift stacks added on, as { buffKey: stacks }.
const permanentBuffs = (heroState) => Object.entries(heroState.gifts ?? {}).reduce(
  (totals, [buffKey, stacks]) => ({ ...totals, [buffKey]: (totals[buffKey] ?? 0) + stacks }),
  { ...heroState.buffs },
);

// The Permanent Buffs field: one row per buff, or 'None Yet'.
function buffListText(buffs) {
  const buffEntries = Object.entries(buffs);
  if (!buffEntries.length) return 'None Yet';
  return buffEntries.map(([buffKey, stacks]) => buffText(buffKey, stacks)).join('\n');
}

// `/souls hero`: one of the member's Hero Farming heroes. `farmUser` is the record from
// play.js getFarmUser, and `recent` is that hero's ledger lines. Shows its own souls, level,
// Rejuvs, its permanent buffs from roaming and Eternal Gift, which are what it fights with,
// and its last few souls changes. In the hero's colour, its icon in the corner.
// Returns the reply's { embeds, files }.
async function heroWalletView(member, farmUser, hero, recent) {
  const heroState = heroOf(farmUser, hero);
  const slug = HEROES.find((heroEntry) => heroEntry.name === hero).slug;
  const buffs = permanentBuffs(heroState);
  const embed = new EmbedBuilder()
    .setColor((await heroArt(slug, 'icon')).color)
    .setAuthor({ name: `${member.displayName}'s ${hero}` })
    .setThumbnail('attachment://thumb.png')
    .setDescription(soulsText(heroState.souls))
    .addFields(
      { name: 'Level', value: `${progress(heroState.earned).level}`, inline: true },
      { name: 'Rejuvs', value: `${rejuvIcon()}${heroState.rejuvs} / ${MAX_REJUVS}`, inline: true },
      { name: 'Permanent Buffs', value: buffListText(buffs), inline: false },
    )
    .setFooter({
      text: hero === farmUser.hero ? 'Your current hero.' : `Switch to ${hero} on /farm base to spend these.`,
    });
  if (recent.length) embed.addFields({ name: 'Recent', value: recentLines(recent) });
  return { embeds: [embed], files: [await heroPicture(hero)] };
}

module.exports = { walletEmbed, heroWalletView };
