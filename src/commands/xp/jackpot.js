// /jackpot: the Jackpot. Shows the pot, your Tickets and last week's winner, with a Buy dropdown.
// Only the runner can use the dropdown.
// The rules: utils/economy/jackpot.js; the dropdown: components/jackpot.js; the weekly draw: events/jackpotReady.js.
const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  EmbedBuilder,
} = require('discord.js');
const { getUser } = require('../../utils/economy/xp');
const {
  TICKET,
  HOUSE,
  MAX_TICKETS,
  status,
  drawAndAnnounce,
  lastLine,
  tickets,
} = require('../../utils/economy/jackpot');
const { fmt, soulsText, boldSouls } = require('../../utils/format');
const { REPLY_COLOR } = require('../../config');

const BUY_ID = 'jackpot_buy'; // custom id: jackpot_buy:<user id>; the chosen value is the count

// One Buy dropdown choice: `count` Tickets and what they cost.
const buyChoice = (count) => ({
  label: `${count} ${count === 1 ? 'Ticket' : 'Tickets'}: ${fmt(count * TICKET)} Souls`,
  value: String(count),
});

// The jackpot embed: the pot, the draw, the member's Tickets and Souls, and the last winner.
// `jackpot` is this week's status for the member; `souls` is their balance.
function buildJackpotEmbed(jackpot, souls) {
  const drawText = jackpot.auto ? `<t:${Math.floor(jackpot.drawAt / 1000)}:R>` : 'When Staff Draw';
  const lastWinnerText = jackpot.last ? lastLine(jackpot.last) : 'Nobody Has Won Yet.';
  return new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('Jackpot')
    .setDescription(`**${Math.round((1 - HOUSE) * 100)}%** of every Ticket goes into the pot.`)
    .addFields(
      { name: 'The Pot',      value: soulsText(jackpot.pot),                 inline: true },
      { name: 'Tickets Sold', value: `**${jackpot.sold}**`,                  inline: true },
      { name: 'Draw',         value: drawText,                               inline: true },
      { name: 'Your Tickets', value: `**${jackpot.mine}** / ${MAX_TICKETS}`, inline: true },
      { name: 'Ticket Price', value: soulsText(TICKET),                      inline: true },
      { name: 'Your Balance', value: soulsText(souls),                       inline: true },
      { name: 'Last Winner',  value: lastWinnerText },
    );
}

// The Buy dropdown: one choice per Ticket count the member has left and can afford, always at least 1.
// It is greyed out when they have no Tickets left this week or can't afford one.
function buildBuyMenu(memberId, jackpot, souls) {
  const maxBuyable = Math.max(1, Math.min(jackpot.left, Math.floor(souls / TICKET)));
  return new StringSelectMenuBuilder()
    .setCustomId(`${BUY_ID}:${memberId}`)
    .setPlaceholder('Buy Tickets')
    .setDisabled(jackpot.left < 1 || souls < TICKET)
    .addOptions(Array.from({ length: maxBuyable }, (_emptySlot, index) => buyChoice(index + 1)));
}

// The jackpot screen for `member`: a message payload. Runs the weekly draw first when it is due.
async function jackpotView(member, now = Date.now()) {
  await drawAndAnnounce(member.guild, now); // the week may have turned since the last sweep
  const jackpot = await status(member.guild.id, member.id, now);
  const { souls } = await getUser(member.id);
  return {
    embeds: [buildJackpotEmbed(jackpot, souls)],
    components: [new ActionRowBuilder().addComponents(buildBuyMenu(member.id, jackpot, souls))],
    allowedMentions: { parse: [] },
  };
}

// What the buyer is told, privately, after buying.
function receipt(purchase) {
  if (purchase.ok) return `You bought ${tickets(purchase.count)} for ${boldSouls(purchase.cost)}.`;
  if (purchase.reason === 'limit') return `You can hold **${MAX_TICKETS}** Tickets a week.`;
  return "You don't have enough Souls for that.";
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('jackpot')
    .setDescription('The Jackpot: buy Tickets, one winner takes the pot.'),
  BUY_ID,
  jackpotView,
  receipt,

  // Public; only the runner can use the Buy dropdown.
  async execute(interaction) {
    return interaction.reply(await jackpotView(interaction.member));
  },
};
