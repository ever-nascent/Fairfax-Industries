// Daily and weekly quests. The same quests for everyone: 3 dailies and 2 weeklies picked from the
// pools below by the date, each paid the moment its goal is reached. Dailies change at UTC midnight
// and weeklies on Monday, like /urn. Progress is counted by `track(userId, kind)`, called where the
// thing happens: a bet taken, a fight won, a counted chat message and so on.
// Saved in data/quests.json.
const { createHash } = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const path = require('node:path');
const { AttachmentBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getStore } = require('../../storage');
const { SCALE } = require('./economy');
const { changeSouls } = require('./xp');
const { soulsText } = require('../format');
const { REPLY_COLOR } = require('../../config');

const DAILY_SOULS = 40 * SCALE;
const WEEKLY_SOULS = 250 * SCALE;
const DAILY_COUNT = 3;
const WEEKLY_COUNT = 2;
// kind = what track() is told; goal = how many; text = how the quest reads.
const DAILY_QUESTS = [
  { kind: 'chat',    goal: 10, text: 'Send 10 Messages' },
  { kind: 'game',    goal: 3,  text: 'Play 3 Betting Games' },
  { kind: 'fight',   goal: 3,  text: 'Win 3 Hero Farming Fights' },
  { kind: 'descend', goal: 3,  text: 'Clear 3 Descend Rooms' },
  { kind: 'trivia',  goal: 3,  text: 'Answer 3 Trivia Questions Correctly' },
  { kind: 'urn',     goal: 1,  text: 'Claim Your Soul Urn' },
  { kind: 'lockle',  goal: 1,  text: 'Solve the Daily Lockle' },
];
const WEEKLY_QUESTS = [
  { kind: 'chat',    goal: 60, text: 'Send 60 Messages' },
  { kind: 'game',    goal: 20, text: 'Play 20 Betting Games' },
  { kind: 'fight',   goal: 15, text: 'Win 15 Hero Farming Fights' },
  { kind: 'descend', goal: 20, text: 'Clear 20 Descend Rooms' },
  { kind: 'trivia',  goal: 15, text: 'Answer 15 Trivia Questions Correctly' },
  { kind: 'urn',     goal: 5,  text: 'Claim Your Soul Urn 5 Days in a Row' },
  { kind: 'lockle',  goal: 4,  text: 'Solve the Daily Lockle 4 Times' },
];
const SOULS_ICON_PATH = path.join(__dirname, '..', '..', '..', 'assets', 'card', 'souls_icon.png');

const questStore = () => getStore('quests'); // user id -> { day, week, p: { quest id: progress } }

// The UTC date of `now`, as YYYY-MM-DD.
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
// The UTC date of the Monday that starts `now`'s week.
function weekOf(now) {
  const weekStart = new Date(now);
  weekStart.setUTCHours(0, 0, 0, 0);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  return weekStart.toISOString().slice(0, 10);
}
// When the next day's quests start, in ms.
const dailyRefreshAt = (now) => Date.parse(dayOf(now)) + 86_400_000;
// When the next week's quests start, in ms.
const weeklyRefreshAt = (now) => Date.parse(weekOf(now)) + 7 * 86_400_000;

const sha1Hex = (text) => createHash('sha1').update(text).digest('hex');
// `count` quests of `pool`, the same for everyone: the pool ordered by a hash of the date.
const pickQuests = (pool, count, seed) => [...pool]
  .sort((left, right) => sha1Hex(seed + left.kind).localeCompare(sha1Hex(seed + right.kind)))
  .slice(0, count);

// The quests picked for one period, each with its id, its period and its reward in Souls.
const questsFor = (period, pool, count, seed, souls) => pickQuests(pool, count, seed)
  .map((quest) => ({ ...quest, id: `${period[0]}-${quest.kind}`, period, souls }));

// The quests running at `now`: [{ id, period, kind, goal, text, souls }].
function activeQuests(now = new Date()) {
  return [
    ...questsFor('daily', DAILY_QUESTS, DAILY_COUNT, dayOf(now), DAILY_SOULS),
    ...questsFor('weekly', WEEKLY_QUESTS, WEEKLY_COUNT, weekOf(now), WEEKLY_SOULS),
  ];
}

// Whether a saved record's progress for a daily or weekly quest is from the running day or week.
const isFromThisPeriod = (record, isDaily, now) => (isDaily
  ? record?.day === dayOf(now)
  : record?.week === weekOf(now));

// The saved progress that is still for the running day or week. Last period's progress is dropped.
function currentProgress(savedRecord, now) {
  const currentEntries = Object.entries(savedRecord?.p ?? {})
    .filter(([questId]) => isFromThisPeriod(savedRecord, questId[0] === 'd', now));
  return Object.fromEntries(currentEntries);
}

// A quest paid while a command or button is being handled is announced to that member at the end
// of it by withQuests, privately, so the note never comes before the reply.
const questsToAnnounce = new AsyncLocalStorage();

// Counts `count` of `kind` towards the member's running quests of that kind, then pays the ones it
// completes, one at a time. Returns the quests completed.
async function countAndPay(userId, kind, count, now) {
  const openQuests = activeQuests(now).filter((quest) => quest.kind === kind);
  if (!openQuests.length) return [];
  const completed = [];
  await questStore().update(userId, (savedRecord) => {
    const record = { day: dayOf(now), week: weekOf(now), p: currentProgress(savedRecord, now) };
    let hasChanged = JSON.stringify(record) !== JSON.stringify(savedRecord);
    for (const quest of openQuests) {
      const progressBefore = record.p[quest.id] ?? 0;
      if (progressBefore >= quest.goal) continue;
      record.p[quest.id] = Math.min(quest.goal, progressBefore + count);
      hasChanged = true;
      if (record.p[quest.id] === quest.goal) completed.push(quest);
    }
    return hasChanged ? record : savedRecord;
  });
  for (const quest of completed) {
    await changeSouls(userId, quest.souls, 'quest');
    questsToAnnounce.getStore()?.push(quest);
  }
  return completed;
}

// Counts `count` of `kind` for a member towards every running quest of that kind and pays the ones
// it completes. Never throws: a quest problem must not break the game or fight it was counted for.
// Returns the quests completed.
// the payout comes after the progress is saved, so a crash between the two loses one reward;
// add a paid flag if that matters.
async function track(userId, kind, count = 1, now = new Date()) {
  // tests that count exact balances set this, since a quest would pay into them
  if (process.env.NO_QUESTS) return [];
  try {
    return await countAndPay(userId, kind, count, now);
  } catch (error) {
    console.error('[quests] Could not count', kind, error);
    return [];
  }
}

// One completed quest as an embed field: its text and the Souls it paid.
const questField = (quest) => ({
  name: quest.text,
  value: `> ${soulsText(quest.souls)} Earned`,
  inline: true,
});

// Tells the member privately which quests they just completed, as a follow-up when the handler
// already replied. A failed send is logged, not thrown.
async function announceQuests(interaction, completed) {
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setAuthor({
      name: completed.length > 1 ? 'Quests Complete' : 'Quest Complete',
      iconURL: 'attachment://souls.png',
    })
    .addFields(completed.map(questField));
  const icon = new AttachmentBuilder(SOULS_ICON_PATH, { name: 'souls.png' });
  const payload = { embeds: [embed], files: [icon], flags: MessageFlags.Ephemeral };
  try {
    const hasReplied = interaction.replied || interaction.deferred;
    await (hasReplied ? interaction.followUp(payload) : interaction.reply(payload));
  } catch (error) {
    console.error('[quests] Could not tell the member:', error.message);
  }
}

// Runs a command or button handler and returns what it returns. If the handler completed quests,
// the member is told afterwards in a private follow-up.
async function withQuests(interaction, handler) {
  const completed = [];
  const handlerResult = await questsToAnnounce.run(completed, handler);
  if (completed.length) await announceQuests(interaction, completed);
  return handlerResult;
}

// /quests: the member's running quests and how far along they are.
async function questsEmbed(userId, now = new Date()) {
  const record = await questStore().get(userId);
  const progressOf = (quest) => (isFromThisPeriod(record, quest.period === 'daily', now)
    ? record?.p?.[quest.id] ?? 0
    : 0);
  // the same bar as /urn; loaded here because trivia.js needs this file
  const { streakBar } = require('../games/trivia');
  const periodLines = (period) => activeQuests(now)
    .filter((quest) => quest.period === period)
    .map((quest) => {
      const progress = Math.min(progressOf(quest), quest.goal);
      return `• ${progress >= quest.goal ? '**Done:**' : `**${progress}/${quest.goal}:**`} ${quest.text}
${streakBar(Math.floor((progress / quest.goal) * 10), 10)} ${soulsText(quest.souls)}`;
    })
    .join('\n\n');
  return new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle('Quests')
    // In the description, not fields: the emoji bars make each period longer than a field's 1,024 characters.
    .setDescription(`**Daily:** Refreshes <t:${dailyRefreshAt(now) / 1000}:R>

${periodLines('daily')}

**Weekly:** Refreshes <t:${weeklyRefreshAt(now) / 1000}:R>

${periodLines('weekly')}`)
    .setFooter({ text: 'Do the work and I pay on the spot.' });
}

module.exports = { track, withQuests, questsEmbed, activeQuests, weekOf, DAILY_SOULS, WEEKLY_SOULS };
