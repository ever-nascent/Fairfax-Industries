// /help pages: Souls & XP.
const { soulsText } = require('../../format');
const xp = require('../../economy/xp');
const { DAILY_SOULS, WEEKLY_SOULS } = require('../../economy/quests');
const jackpot = require('../../economy/jackpot');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ ic }) => ({
  key: 'xp', label: 'Souls & XP', about: 'Levels, the daily Urn, quests, your balance, leaderboards', emoji: 'souls',
  pages: [
    {
      title: 'Chat XP and Levels',
      text: [
        'You earn **XP** by chatting. A counted message gives a random handful of XP, at most one message per cooldown (staff set the numbers with `/xp-config`).',
        '',
        "**What doesn't count:** Bot and system messages, censored messages, repeating your last message, very short messages (if staff set a minimum length) and channels staff told me to ignore.",
        '',
        '**Voice XP** (if staff turned it on): XP every minute in a voice channel with at least one other person, as long as you are not deafened.',
        '',
        `**Levels** stop at a max level (Configurable By Staff, ${xp.MAX_LEVEL} by default). Every level-up pays souls, more for each higher level. A ${ic('souls')}Soul Boost from \`/shop\` doubles both the XP and those souls for an hour.`,
        '',
        "**Soul Bags:** a counted chat message now and then drops a bag of souls in that channel. The first member to press **Grab** keeps it.",
      ].join('\n'),
    },
    {
      title: '/rank', command: 'rank',
      text: 'Draws your **level card**: level, XP to the next level, your rank on the server and your total XP. Name another member to see theirs.\n\nThe card shows the hero card you have equipped (bought in `/shop`, Hero Cards).',
    },
    {
      title: '/urn', command: 'urn',
      text: [
        'Claim the **daily Soul Urn**. It pays more each day in a row:',
        `- Day 1 pays ${soulsText(xp.URN_BASE)}, each day in a row adds ${soulsText(xp.URN_PER_DAY)}, up to day ${xp.URN_MAX_DAYS} (${soulsText(xp.URN_BASE + xp.URN_PER_DAY * (xp.URN_MAX_DAYS - 1))}).`,
        '- The message tells you when the next one is ready.',
        `- Miss a day and the streak breaks. If you carry a ${ic('rejuv')}**Rejuv** (from \`/shop\`), I ask whether to use it to save the streak or start over and keep it.`,
        '- A Soul Boost doubles the Urn.',
      ].join('\n'),
    },
    {
      title: '/souls', command: 'souls',
      text: [
        '**`/souls balance`**: your souls, Soul Boost, Rejuvs, your Urn and trivia, and your last few souls changes. Only you see it.',
        '',
        "**`/souls hero`**: one of your Hero Farming heroes' **own** souls, level, Rejuvs and permanent buffs, and its recent souls changes. Leave `hero` empty for your current hero.",
      ].join('\n'),
    },
    {
      title: '/quests', command: 'quests',
      text: [
        "Today's **daily** quests and this week's **weekly** quests, the same for everyone, with how far along you are.",
        '',
        `- A daily pays ${soulsText(DAILY_SOULS)}; new ones every day at midnight UTC.`,
        `- A weekly pays ${soulsText(WEEKLY_SOULS)}; new ones every Monday.`,
        '- They count chat messages, mini-game bets, won farm fights, Descend rooms, trivia answers, the Urn and Lockle.',
        "- **Paid the moment you finish one.** If you finish it with a command or button, I tell you privately; otherwise `/quests` shows it.",
      ].join('\n'),
    },
    {
      title: '/jackpot', command: 'jackpot',
      text: [
        'The **Jackpot**. One Ticket is one chance, and one Ticket is drawn when staff draw it (or every Monday at midnight UTC if they turned on auto-draw). Its owner takes the pot.',
        '',
        `- A Ticket costs ${soulsText(jackpot.TICKET)}. You can hold **${jackpot.MAX_TICKETS}** a week.`,
        `- **${Math.round((1 - jackpot.HOUSE) * 100)}%** of every Ticket goes into the pot.`,
        '- The screen shows the pot, how many Tickets are sold, yours, and last week\'s winner.',
        '- Only you can use the Buy dropdown on your screen. Every buy answers you privately.',
      ].join('\n'),
    },
    {
      title: '/leaderboard', command: 'leaderboard',
      text: "The server's **top 10** as a picture, by level and XP or by souls, with your own place underneath.",
    },
  ],
});
