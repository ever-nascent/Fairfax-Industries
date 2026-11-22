// /help pages: Shop.
const { soulsText } = require('../../format');
const xp = require('../../economy/xp');
const { STYLES } = require('../../shop/shop');
const { DEAL_OFF } = require('../../shop/dailyDeal');
const { HIDEOUT_PRICE, HIDEOUT_LEVEL, MAX_MEMBERS } = require('../../shop/hideout');
const { dur } = require('../format');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ ic }) => ({
  key: 'shop', label: 'Shop', about: 'Tutorial: Daily Deal, hero cards, Soul Boost, Rejuv, Hideout, Color Role', emoji: 'rejuv',
  pages: [
    {
      title: 'Shop Tutorial 1: Opening the Shop',
      text: [
        '`/shop` opens **The Curiosity Shop**: the first screen shows your level, your souls and the shelf.',
        '',
        `- **Daily Deal** is the first section: one thing a day at **${Math.round(DEAL_OFF * 100)}%** off (a Hero Card, a Soul Boost or a Rejuv). One per member. It changes at midnight UTC.`,
        '- The **section dropdown** sits on top of every Shop page: Daily Deal, Hero Cards, Soul Boost, Rejuv, Hideout and Color Role.',
        "- Staff can turn sections off or change prices with `/shop-config`, so what you see may differ from these pages.",
        '- The Shop message is public, but only you can press its buttons.',
        "- Every buy answers you **privately**: a receipt, or why not (not enough souls, you already own it, you carry the most you can).",
        '- Prices are in your server souls (`/souls balance`), never your farm heroes\' souls.',
        '',
        'Press **Next** for each section.',
      ].join('\n'),
    },
    {
      title: 'Shop Tutorial 2: Hero Cards',
      text: [
        'Put a hero on your `/rank` card.',
        '',
        '**1.** Pick **Hero Cards** in the section dropdown.',
        '**2.** Pick a hero from one of the two hero dropdowns: the card redraws with that hero and your own stats.',
        `**3.** Switch the style with the buttons under the card: **${STYLES.icon.label}** (${soulsText(STYLES.icon.price)}) or **${STYLES.portrait.label}** (${soulsText(STYLES.portrait.price)}). They are sold separately.`,
        "**4.** Press **Buy**: it's greyed out if you can't afford it. Buying equips the card.",
        '**5.** Cards you own show **Equip** (or **Equipped**). **Use Plain Card** goes back to no hero.',
      ].join('\n'),
    },
    {
      title: 'Shop Tutorial 3: Soul Boost',
      text: [
        `${ic('souls')}**Soul Boost**: ${soulsText(xp.BOOST_PRICE)} for ${dur(xp.BOOST_MS / 1000)}. Buying again while one is running adds another ${dur(xp.BOOST_MS / 1000)}.`,
        '',
        '**Doubles:** chat and voice XP, the souls a level-up pays, `/urn` and `/trivia`.',
        "**Doesn't double:** mini-game winnings, quests, Lockle or anything in Hero Farming.",
        '',
        '`/souls balance` shows how long your boost has left.',
      ].join('\n'),
    },
    {
      title: 'Shop Tutorial 4: Rejuv',
      text: [
        `${ic('rejuv')}**Rejuv**: ${soulsText(xp.REJUV_PRICE)}, carry up to ${xp.REJUV_MAX}.`,
        '',
        "It saves a broken `/urn` streak: when you miss a day, `/urn` asks **Use Rejuv** (the streak carries on) or **Start Over** (you keep the Rejuv).",
        '',
        "These are the server's Rejuvs. Hero Farming Rejuvs are separate: they come from the Mid-Boss and Descend's bosses.",
      ].join('\n'),
    },
    {
      title: 'Shop Tutorial 5: Hideout',
      text: [
        `${ic('hideout')}**Hideout**: ${soulsText(HIDEOUT_PRICE)}, needs level ${HIDEOUT_LEVEL}, one per member.`,
        '',
        "Your own private **voice channel and text channel** in the Hideouts category. A control panel is pinned in the text channel:",
        '- **Rename** it (once a day; names go through the censor).',
        `- **Add / Remove Member**: up to ${MAX_MEMBERS} members can come in.`,
        '- **User Limit** for the voice channel.',
        '',
        'It hides itself while you are away from the server and opens again when you come back.',
      ].join('\n'),
    },
    {
      title: 'Shop Tutorial 6: Color Role',
      text: [
        'A role of your own, with the **name** and **color** you pick.',
        '',
        '**1.** Pick **Color Role** in the section dropdown and press **Buy**.',
        '**2.** A pop-up asks for a name and a hex color, like `#e39a3b`.',
        '**3.** I make the role and give it to you. Your name shows in that color.',
        '',
        'To change it, press **Recolor**. That costs less than the first buy.',
        'Names go through the censor. Staff set the prices with `/shop-config`.',
      ].join('\n'),
    },
    { title: '/shop', command: 'shop', text: 'Opens The Curiosity Shop. The tutorial pages before this one walk through every section.' },
  ],
});
