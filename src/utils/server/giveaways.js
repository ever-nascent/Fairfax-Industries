// Giveaways: staff start one with /giveaway, members press Enter (press again to leave), and when the time is up the winners are
// drawn once, announced and shown on the message. One record per giveaway in data/giveaways.json, keyed by its message id:
//   { guildId, channelId, messageId, prize, winners (how many), endsAt, hostId, entries: [user id], ended, endedAt, winnerIds, pastWinnerIds (earlier draws) }
// The command: commands/admin/giveaway.js. The Enter button: components/giveaways.js. The clock: events/giveawaysReady.js.
const crypto = require('node:crypto');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getStore } = require('../../storage');
const { REPLY_COLOR } = require('../../config');

const ENTER_ID = 'giveaway_enter';
const UNIT = { m: 60_000, h: 3_600_000, d: 86_400_000 };
const MIN_MS = 60_000;
const MAX_MS = 30 * UNIT.d;
const KEEP_MS = 30 * UNIT.d; // an ended giveaway can be rerolled for this long, then it is forgotten

const store = () => getStore('giveaways');

// "30m", "2h", "1d 12h" -> milliseconds (1 minute to 30 days), or null.
function parseDuration(text) {
  const s = (text ?? '').trim().toLowerCase();
  if (!/^(\d+\s*[mhd]\s*)+$/.test(s)) return null;
  const ms = [...s.matchAll(/(\d+)\s*([mhd])/g)].reduce((n, [, v, u]) => n + Number(v) * UNIT[u], 0);
  return ms >= MIN_MS && ms <= MAX_MS ? ms : null;
}

// `n` different entries, picked at random.
function pick(pool, n, randomInt = crypto.randomInt) {
  const left = [...pool];
  const out = [];
  while (out.length < n && left.length) out.push(left.splice(randomInt(left.length), 1)[0]);
  return out;
}

const mentions = (ids) => ids.map((id) => `<@${id}>`).join(', ');
// No winner: nobody entered, or a reroll found everyone who entered had already won.
const noWinner = (rec) => (rec.entries.length ? 'Everyone who entered has already won.' : 'Nobody entered.');

// The giveaway's message: a payload.
function view(rec) {
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle(rec.prize)
    .setDescription(rec.ended ? (rec.winnerIds.length ? `Won by ${mentions(rec.winnerIds)}.` : noWinner(rec)) : 'Press **Enter** to join. Press it again to leave.')
    .addFields(
      { name: rec.ended ? 'Ended' : 'Ends', value: `<t:${Math.floor((rec.ended ? rec.endedAt : rec.endsAt) / 1000)}:R>`, inline: true },
      { name: 'Winners', value: `**${rec.winners}**`, inline: true },
      { name: 'Entries', value: `**${rec.entries.length}**`, inline: true },
      { name: 'Hosted By', value: `<@${rec.hostId}>`, inline: true },
    );
  const button = new ButtonBuilder().setCustomId(ENTER_ID).setLabel('Enter').setStyle(ButtonStyle.Success).setDisabled(rec.ended);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)], allowedMentions: { parse: [] } };
}

// Posts a giveaway in `channel` and saves it. Returns the record, or null when the post failed.
async function create(channel, { guildId, prize, winners, ms, hostId }, now = Date.now()) {
  const rec = { guildId, channelId: channel.id, messageId: null, prize, winners, endsAt: now + ms, hostId, entries: [], ended: false, endedAt: null, winnerIds: [] };
  const message = await channel.send(view(rec)).catch((error) => {
    console.error('[giveaway] Could not post:', error.message);
    return null;
  });
  if (!message) return null;
  rec.messageId = message.id;
  await store().set(message.id, rec);
  return rec;
}

// Enter or leave. Returns { state: 'joined' | 'left' | 'ended' | 'gone', rec }.
async function toggle(id, userId) {
  let result = { state: 'gone' };
  await store().update(id, (cur) => {
    if (!cur) return cur;
    if (cur.ended) {
      result = { state: 'ended', rec: cur };
      return cur;
    }
    const has = cur.entries.includes(userId);
    const next = { ...cur, entries: has ? cur.entries.filter((e) => e !== userId) : [...cur.entries, userId] };
    result = { state: has ? 'left' : 'joined', rec: next };
    return next;
  });
  return result;
}

// Shows the result on the giveaway's message and announces the winners under it.
async function announce(guild, rec, again = false) {
  const channel = await guild.channels.fetch(rec.channelId).catch(() => null);
  if (!channel) return;
  const message = await channel.messages.fetch(rec.messageId).catch(() => null);
  await message?.edit(view(rec)).catch(() => {});
  const text = rec.winnerIds.length
    ? `${again ? 'New Winners' : 'Congratulations'} ${mentions(rec.winnerIds)}! You won **${rec.prize}**.`
    : `**${rec.prize}**: ${noWinner(rec)}`;
  const payload = { content: text, allowedMentions: { users: rec.winnerIds } };
  await (message ? message.reply(payload) : channel.send(payload)).catch((error) => console.error('[giveaway] Could not announce:', error.message));
}

// Ends a giveaway now (or when its time is up). Draws once, in one locked step. Returns the record, or null if it was already over or is unknown.
async function finish(guild, id, now = Date.now(), randomInt = crypto.randomInt) {
  let rec = null;
  await store().update(id, (cur) => {
    if (!cur || cur.ended) return cur;
    rec = { ...cur, ended: true, endedAt: now, winnerIds: pick(cur.entries, cur.winners, randomInt) };
    return rec;
  });
  if (rec) await announce(guild, rec);
  return rec;
}

// Draws new winners from the entries who have not won yet. Returns the record, or null if there is no ended giveaway with that id.
async function reroll(guild, id, randomInt = crypto.randomInt) {
  let rec = null;
  await store().update(id, (cur) => {
    if (!cur?.ended) return cur;
    const won = [...(cur.pastWinnerIds ?? []), ...cur.winnerIds]; // every reroll skips everyone who has won this giveaway, not just the last draw
    rec = { ...cur, pastWinnerIds: won, winnerIds: pick(cur.entries.filter((e) => !won.includes(e)), cur.winners, randomInt) };
    return rec;
  });
  if (rec) await announce(guild, rec, true);
  return rec;
}

// This server's giveaways, newest first. `active`: only the ones still running.
async function list(guildId, { active = false } = {}) {
  return Object.values(await store().all())
    .filter((r) => r.guildId === guildId && (!active || !r.ended))
    .sort((a, b) => b.endsAt - a.endsAt);
}

// Ends every giveaway whose time is up and forgets the old ones. The clock calls this.
async function sweep(client, now = Date.now()) {
  for (const rec of Object.values(await store().all())) {
    if (rec.ended && now - rec.endedAt > KEEP_MS) await store().delete(rec.messageId);
    else if (!rec.ended && rec.endsAt <= now) {
      const guild = client.guilds.cache.get(rec.guildId);
      if (guild) await finish(guild, rec.messageId, now).catch((e) => console.error(`[giveaway] Ending "${rec.prize}" failed:`, e));
    }
  }
}

module.exports = { ENTER_ID, parseDuration, pick, view, create, toggle, finish, reroll, list, sweep };
