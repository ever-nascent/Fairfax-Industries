// Jackpot, the second Souls sink from the economy review. Members buy tickets with server Souls.
// Every Monday at midnight UTC, like the weekly quests, if staff turned auto-draw on, or whenever
// staff draw it, one ticket is drawn and its owner takes the pot. The pot is what the tickets cost
// minus HOUSE, which is removed for good. One record per server in data/jackpot.json:
//   { week, tickets: { user id: count }, last: { week, winner, pot, mine, sold } | null, channelId, auto }
// `week` is the Monday these tickets are for; `auto` false means staff draw by hand.
// The command and its Buy buttons: commands/xp/jackpot.js, components/jackpot.js.
// The weekly draw: events/jackpotReady.js.
const crypto = require('node:crypto');
const { EmbedBuilder } = require('discord.js');
const { getStore } = require('../../storage');
const { SCALE } = require('./economy');
const { changeSouls } = require('./xp');
const { weekOf } = require('./quests');
const { boldSouls, soulsText } = require('../format');
const { REPLY_COLOR } = require('../../config');

const TICKET = 100 * SCALE; // 1,000 Souls
const HOUSE = 0.1; // the share of every ticket removed for good
const MAX_TICKETS = 20; // per member per week
const WEEK_MS = 7 * 86_400_000;

const jackpotStore = () => getStore('jackpot'); // key: server id
// A server's first record for `week`: no tickets, no last draw, no channel, staff draw by hand.
const blankRecord = (week) => ({ week, tickets: {}, last: null, channelId: null, auto: false });
// How many tickets the server's members bought in all.
const ticketsSold = (record) => Object.values(record.tickets)
  .reduce((total, count) => total + count, 0);
// The Souls a pot of `ticketCount` tickets pays: what they cost minus the house share, rounded down.
const potOf = (ticketCount) => Math.floor(ticketCount * TICKET * (1 - HOUSE));
// When this week's draw is due, in ms: the next Monday at midnight UTC.
const drawAt = (now = Date.now()) => Date.parse(weekOf(now)) + WEEK_MS;

// Draws the winner when `force` is set because staff drew it, or when auto-draw is on and the week
// has turned. Returns the draw, { week, winner, pot, mine, sold }, the first time, else null.
// The winner is picked and the tickets cleared in one locked step, so it can only happen once;
// the pot is paid after. a crash between the two loses that pot, and the ledger shows no 'jackpot'
// win for the week; add a paid flag if it ever happens.
async function settle(guildId, now = Date.now(), randomInt = crypto.randomInt, force = false) {
  const week = weekOf(now);
  let drawn = null;
  await jackpotStore().update(guildId, (record) => {
    if (!record || (!force && (!record.auto || record.week === week))) return record;
    const totalSold = ticketsSold(record);
    if (!totalSold) return { ...record, week, tickets: {} };
    // Count a random ticket number down through each member's tickets, in order, to find its owner.
    let ticketNumber = randomInt(totalSold);
    const [winner, winnerTickets] = Object.entries(record.tickets)
      .find(([, count]) => (ticketNumber -= count) < 0);
    drawn = {
      week: record.week,
      winner,
      pot: potOf(totalSold),
      mine: winnerTickets,
      sold: totalSold,
    };
    return { ...record, week, tickets: {}, last: drawn };
  });
  if (drawn) await changeSouls(drawn.winner, drawn.pot, 'jackpot');
  return drawn;
}

// This week's jackpot as `userId` sees it: { pot, sold, mine, left, drawAt, last, channelId, auto }.
// `left` is how many tickets they may still buy.
async function status(guildId, userId, now = Date.now()) {
  await settle(guildId, now);
  const record = (await jackpotStore().get(guildId)) ?? blankRecord(weekOf(now));
  const memberTickets = record.tickets[userId] ?? 0;
  const soldCount = ticketsSold(record);
  return {
    pot: potOf(soldCount),
    sold: soldCount,
    mine: memberTickets,
    left: MAX_TICKETS - memberTickets,
    drawAt: drawAt(now),
    last: record.last,
    channelId: record.channelId,
    auto: !!record.auto,
  };
}

// Takes back `count` tickets the member claimed but couldn't pay for.
function releaseTickets(guildId, userId, count) {
  return jackpotStore().update(guildId, (record) => {
    const remainingTickets = (record.tickets[userId] ?? 0) - count;
    const ticketsByMember = { ...record.tickets, [userId]: remainingTickets };
    if (remainingTickets <= 0) delete ticketsByMember[userId];
    return { ...record, tickets: ticketsByMember };
  });
}

// Buys `count` tickets. The tickets are claimed first, inside the store lock so the weekly limit
// holds under fast clicks, then paid for; if the member can't pay, the claim is taken back.
// Returns { ok: true, count, cost, user } or { ok: false, reason: 'limit' | 'souls' }.
async function buyTickets(guildId, userId, count, now = Date.now()) {
  await settle(guildId, now);
  const week = weekOf(now);
  let isClaimed = false;
  await jackpotStore().update(guildId, (savedRecord) => {
    const record = savedRecord ?? blankRecord(week);
    const memberTickets = record.tickets[userId] ?? 0;
    if (!(count >= 1) || memberTickets + count > MAX_TICKETS) return savedRecord;
    isClaimed = true;
    return { ...record, tickets: { ...record.tickets, [userId]: memberTickets + count } };
  });
  if (!isClaimed) return { ok: false, reason: 'limit' };
  const cost = count * TICKET;
  const user = await changeSouls(userId, -cost, 'jackpot');
  if (user) return { ok: true, count, cost, user };
  await releaseTickets(guildId, userId, count);
  return { ok: false, reason: 'souls' };
}

// Saves `changes` onto the server's record, starting a blank one for this week if it has none.
const saveSettings = (guildId, changes, now) => jackpotStore().update(
  guildId,
  (savedRecord) => ({ ...(savedRecord ?? blankRecord(weekOf(now))), ...changes }),
);
// Staff: where the winner is announced. null means nowhere; /jackpot still shows last week's.
const setChannel = (guildId, channelId, now = Date.now()) => saveSettings(guildId, { channelId }, now);
// Staff: true draws on its own every Monday; false, the default, draws only when staff draw it.
const setAuto = (guildId, auto, now = Date.now()) => saveSettings(guildId, { auto }, now);

// A ticket count in bold with its word: "**1** Ticket", "**3** Tickets".
const tickets = (count) => `**${count}** ${count === 1 ? 'Ticket' : 'Tickets'}`;
// "<@id> won **9,000 Souls** with **3** of **10** Tickets."
const lastLine = (last) => `<@${last.winner}> won ${boldSouls(last.pot)} with **${last.mine}** of ${tickets(last.sold)}.`;

// The Shopkeeper's lines, original and in his voice.
const WIN_LINES = [
  "I pulled a name outta the jar and it's yours. Don't spend it all in one place. Spend it in mine.",
  "Somebody's gotta win, and this week it's you. Drinks are on the winner, that's the rule.",
  'One ticket outta the whole jar, and it had your name on it. Lucky you.',
];

// The post in the announcement channel once a week's winner is drawn. It pings only the winner,
// and shows when the next draw is due only when auto-draw is on.
function winnerMessage(drawn, auto) {
  const nextDrawField = {
    name: 'Next Draw',
    value: `<t:${Math.floor(drawAt() / 1000)}:R>`,
    inline: true,
  };
  const priceField = { name: 'Ticket Price', value: soulsText(TICKET), inline: true };
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('Jackpot')
    .setDescription(`${lastLine(drawn)}\n\n${WIN_LINES[crypto.randomInt(WIN_LINES.length)]}`)
    .addFields(...(auto ? [nextDrawField] : []), priceField)
    .setFooter({ text: 'Buy Tickets with /jackpot.' });
  return {
    content: `<@${drawn.winner}>`,
    embeds: [embed],
    allowedMentions: { users: [drawn.winner] },
  };
}

// Settles the server's jackpot, see settle, and posts the winner in the channel staff set.
// Returns the draw or null.
async function drawAndAnnounce(guild, now = Date.now(), force = false) {
  const drawn = await settle(guild.id, now, undefined, force);
  if (!drawn) return null;
  console.log(`[jackpot] "${guild.name}": ${drawn.winner} won ${drawn.pot} Souls (${drawn.mine} of ${drawn.sold} tickets)`);
  const { channelId, auto } = (await jackpotStore().get(guild.id)) ?? {};
  const channel = channelId && (await guild.channels.fetch(channelId).catch(() => null));
  await channel?.send(winnerMessage(drawn, auto))
    .catch((error) => console.error('[jackpot] Could not announce the winner:', error.message));
  return drawn;
}

// The ids of every server that has a jackpot record. The weekly sweep goes over these.
const servers = async () => Object.keys(await jackpotStore().all());

module.exports = {
  TICKET,
  HOUSE,
  MAX_TICKETS,
  potOf,
  drawAt,
  settle,
  status,
  buyTickets,
  setChannel,
  setAuto,
  lastLine,
  tickets,
  winnerMessage,
  drawAndAnnounce,
  servers,
};
