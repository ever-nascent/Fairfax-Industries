// /help pages: Descend.
const levels = require('../../farm/levels');
const descent = require('../../farm/descent');
const rebirth = require('../../farm/rebirth');
const { list, pct } = require('../format');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ unlockAt, ascensions, ic }) => ({
  key: 'descend', label: 'Descend', about: 'Tutorial: the roguelite, ascensions, Rebirth', emoji: 'rank_eternus',
  pages: [
    {
      title: 'Descend Tutorial 1: Starting a Run',
      text: [
        '**Descend** is Hero Farming\'s roguelite: one hero goes down room after room, starting from **level 0 with no items**.',
        '',
        '**1.** `/farm descend run`, pick one of your unlocked heroes and an **Ascension** (0 to start; see step 10).',
        '**2.** Press **Fight** on the room screen.',
        '',
        "- A run never touches that hero's farm souls, items or level.",
        '- One run at a time. `/farm descend run` carries on the one you have.',
        '- **Build** shows your run build; **Abandon Run** ends it.',
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 2: Floors and Rooms',
      text: [
        `${descent.FLOORS} Floors of ${descent.ROOMS_PER_FLOOR} rooms: ${descent.LAST_ROOM} rooms in all. The last room of every Floor is a **boss**.`,
        '',
        '**The Floors:**',
        ...descent.FLOOR_NAMES.map((n, i) => `${i + 1}. ${n}`),
        '',
        '**Rooms:** every room is rolled for you, and the last one of a Floor is always a boss.',
        '- **Fight Room:** a Level and a pick for winning.',
        '- **Rival, Wounded Rival, a hero with a deal, the Broker.**',
        '- **Rest Stop, A Quiet Corner, The Rift, The Soul Urn, The Curiosity Dealer, A Teleporter:** a Level and what is inside. No pick, unless you win the Rift.',
        '',
        "- The room screen tells you what's in the room before you fight.",
        '- Deeper in, enemies can carry **affixes**, shown like **[Plated]** on their name (tougher, cursing, stunning, healing...).',
        '- Enemies get stronger room by room.',
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 3: Health and Dying',
      text: [
        `- **Health carries** from room to room. ${descent.REST ? `A won room gives back ${pct(descent.REST)} of your max health` : 'Winning a room heals nothing'}; a won boss heals you back up.`,
        '- **One death ends the run**, unless you hold a **Rejuv**: bosses give them, and one gets you back up mid-fight.',
        '- Your best run is kept for the leaderboard.',
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 4: Picks, Skip and Reroll',
      text: [
        'Every won room is **+1 level** and a pick:',
        '',
        "- **Pick 1 of 3 items** (weapon, vitality or spirit), the tiers rising as you go down. Look at each with the **View Item** dropdown first.",
        '- An offered upgrade of an item you hold replaces it in place.',
        `- **${levels.MAX_ITEMS} slots.** With a full build, taking an item asks which one to give up (no sell-back).`,
        `- **Reroll:** new choices, ${descent.REROLLS_PER_FLOOR} per Floor.`,
        `- **Skip:** take nothing, heal ${pct(descent.SKIP_HEAL)} and get ${descent.SKIP_BUFFS} random buffs for the rest of the run. Skipping a legendary gives ${descent.LEGEND_SKIP_BUFFS} random buffs instead, no heal (the boss already healed you).`,
        '',
        `A won fight also has a ${pct(descent.LITTLE_BUFF_CHANCE)} chance to turn up a permanent buff.`,
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 5: Levels and Ability Points',
      text: [
        `Each level in a run works like the farm: a boon, ability points, and abilities unlocking at levels ${list(unlockAt.map(String))}.`,
        '',
        '- Spend points from the **ability point dropdown** on the room screen, before you press Fight.',
        `- Upgrades cost ${list(levels.TIER_COSTS.map((c, i) => `${c} for tier ${i + 1}`))}.`,
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 6: Rivals, Heroes and the Rift',
      text: [
        'In some rooms a **hero** is waiting. Sometimes a **rival** to fight, sometimes a **wounded hero** to assist, sometimes a hero with an **offer**.',
        '',
        `- **A rival:** a full hero duel. Its build is rolled around yours, ${descent.RIVAL.levels} levels lower, at ${pct(descent.RIVAL.health)} health. **Fight** or **Walk Away** (pass with nothing). **Win** and you get +1 level, the usual buff chance and your pick of **any one item from its build**, or **Recruit** it as a temporary ally for a few fights.`,
        "- **A wounded hero:** **Recruit** them and they fight beside you for a few fights, then leave you any one Item from their build; or leave them.",
        "- **An offer:** **Accept** (or pick the Item their deal takes) or **Turn Down**. Either way you gain a level and a pick.",
        "  - Violet copies an Item.",
        "  - McGinnis upgrades one (or trades one for her Mini Turret).",
        "  - Graves lends Ghouls.",
        "  - Solomon castles an Item.",
        "  - Sinclair lends his Assistant.",
        "  - Paige writes you Plot Armor.",
        "  - Victor stitches two of your Items into one (they take one slot; if he fails both turn Fragile).",
        "  - Paradox seals an Item with a cooldown in a Time Capsule (back before the Floor ends, its cooldown shorter for every room it was away).",
        "  - Mirage's Traveler takes you to a room type you pick for the next room.",
        "  - Rem tucks in a Lil Helper you feed Items (it fights, and its resist helps you).",
        "  - Dynamo grades your hero and coaches you on one enemy of the next Floor.",
        "  - Infernus tempers an Item in his fire (each Stoke adds to its stats, and each one after the first can burn it to ash).",
        "  - Ivy promises to pluck you out of the next fight that would kill you and set you down at a Rest Stop **3** rooms back (the rooms from there are fought again for no Level and no pick).",
        `- **The Rift:** an event room where 1 to ${descent.RIFT.heroes[1]} heroes fight over an Unstable Rift, everyone against everyone. Win it and **${descent.MINIONS.rift.count} Rift Troopers** fight beside you for the rest of the Floor. Lose it and you flee with what health you have left, at least ${pct(descent.RIFT.flee)}: it can't end your run.`,
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 7: Bosses',
      text: [
        'The last room of each Floor is a **boss**: a real Deadlock boss sized to the depth (Guardian, Walker, Mid-Boss, Base Guardian, Shrine).',
        '',
        '- A boss gives a **Rejuv**.',
        `- Then a pick of 3 **permanent buffs** (each worth ${descent.BOSS_BUFFS} stacks), or on some Floors a pick of 3 **legendaries**.`,
        `- **Room ${descent.LAST_ROOM}** is the Patron, then the Weakened Patron, in one fight. Beat it and the descent is **cleared**.`,
      ].join('\n'),
    },
    {
      title: "Descend Tutorial 8: The Broker's Stall",
      text: [
        `From room ${descent.BROKER_FROM} a **Mystery Room** is sometimes **the Broker's stall** (at most ${descent.BROKER_MAX} a run). No fight, no level, no pick.`,
        '',
        `- **Corrupt** a tier 3 or 4 item you hold: it gets the corrupted bonuses and your hero a drawback. The price is ${pct(descent.BROKER_COST)} of your max health.`,
        "- **View Item** shows what an item turns into first. **Leave** is free.",
        "- **Fragile Items:** meet him with no tier 3 or 4 item and he pushes a weaker, cracked item on you. It shatters if you use a Rejuv in a won fight or drop very low mid-fight. A later stall mends it into an Enhanced item, free.",
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 9: Tokens and the Leaderboard',
      text: [
        `- Clearing room **${descent.TOKEN_ROOM}** pays a **Character Unlock Token**, once per member.`,
        '- Clearing each **Ascension** the first time pays one too.',
        '- `/farm descend leaderboard`: the server\'s deepest runs, the highest Ascension first, then the most rooms.',
      ].join('\n'),
    },
    {
      title: 'Descend Tutorial 10: Ascensions',
      text: [
        `Clear a descent and the next **Ascension** unlocks, up to ${descent.MAX_ASCENSION}. Clearing Ascension N unlocks N + 1 for **every** hero you have.`,
        '',
        '- You pick the Ascension on the start screen; it stays the same for the whole run.',
        '- **They stack:** Ascension 5 has the rules of 1 to 5.',
        '',
        "The next page lists every Ascension's rule.",
      ].join('\n'),
    },
    { title: 'The Ascension List', text: ascensions.join('\n') },
    {
      title: 'Descend Tutorial 11: Rebirth',
      text: [
        `A hero that has **won a siege** and then clears Descend on **Ascension ${rebirth.FIRST} or higher** is **reborn** with a permanent rank:`,
        '',
        ...rebirth.RANKS.map((r, i) => `${ic(`rank_${r.toLowerCase()}`)}**${r}**: Ascension ${rebirth.FIRST + i}`),
        '',
        `Each rank is **+${pct(rebirth.BONUS)}** health, weapon damage and spirit power, in Hero Farming and in Descend. The rank follows the highest Ascension that hero cleared.`,
      ].join('\n'),
    },
    { title: '/farm descend', command: 'farm', subs: ['descend'], text: '`run` starts or carries on your descent. `leaderboard` shows the deepest runs on this server.' },
  ],
});
