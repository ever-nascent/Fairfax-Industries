// /help pages: Getting Started.
const { soulsText } = require('../../format');
const xp = require('../../economy/xp');
const { DAILY_SOULS, WEEKLY_SOULS } = require('../../economy/quests');
const { MIN_BET } = require('../../games/casino');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ ic }) => ({
  key: 'start', label: 'Getting Started', about: 'What the Bot is and where to begin', emoji: 'souls',
  pages: [
    {
      title: 'Welcome to the Shop',
      text: [
        "Come on in, pal. I'm The Shopkeeper. I run the souls economy around here, the games in the back room, and I keep the heroes sharp.",
        '',
        '**How this menu works**',
        '- The first dropdown picks a **category**, the second picks a **page** in it.',
        '- **Back** and **Next** step through a category page by page. Hero Farming, Descend and the Shop open with a step-by-step tutorial.',
        '- Every command page ends with **How To Use**: each option, what it does and what to type.',
        '',
        "Start with **Souls** on the next page: everything else runs on them.",
      ].join('\n'),
    },
    {
      title: 'Souls: The One Currency',
      text: [
        `${ic('souls')}**Souls** are the money of this server. Each server has its own balance, so what you earn here stays here.`,
        '',
        '**Earn them**',
        '- Chatting: every level you reach pays souls (see Souls & XP).',
        `- \`/urn\` once a day, \`/quests\` (dailies pay ${soulsText(DAILY_SOULS)}, weeklies ${soulsText(WEEKLY_SOULS)}), \`/trivia\` and \`/lockle daily\`.`,
        '- Soul Bags that drop in chat now and then: first to press **Grab** keeps it.',
        '- Winning bets in `/mini-game`.',
        '',
        '**Spend them**',
        '- `/shop`: hero cards for your `/rank` card, Soul Boosts, Rejuvs and Hideouts.',
        '- Bets in `/mini-game`.',
        '',
        "**Hero Farming is apart:** each farm hero earns and spends its **own** souls. They never touch your balance, and your balance never buys farm items.",
        '',
        'Check your balance with `/souls balance` (only you see it).',
      ].join('\n'),
    },
    {
      title: 'Your First Day',
      text: [
        'A good first run through the joint:',
        '',
        `**1.** \`/urn\`: your free daily souls. Come back every day to grow the streak (up to ${xp.URN_MAX_DAYS} days).`,
        "**2.** `/quests`: today's and this week's goals. They pay the moment you finish them.",
        '**3.** `/trivia` and `/lockle daily`: a few right answers pay well.',
        '**4.** `/rank`: your level card. Buy a hero for it in `/shop`.',
        '**5.** `/farm base`: pick a hero and start **Hero Farming** (its tutorial is in this menu).',
        '**6.** `/farm descend run`: once you have a hero, take it down the roguelite (tutorial in this menu too).',
        `**7.** \`/mini-game\`: feeling lucky? The minimum bet is ${soulsText(MIN_BET)}.`,
      ].join('\n'),
    },
  ],
});
