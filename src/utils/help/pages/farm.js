// /help pages: Hero Farming.
const { fmt, soulsText } = require('../../format');
const targets = require('../../farm/targets');
const levels = require('../../farm/levels');
const descent = require('../../farm/descent');
const { ENCOUNTER_CHANCE } = require('../../farm/encounter');
const { COOLDOWN: ROAM_COOLDOWN } = require('../../farm/roam');
const { BRIDGE } = require('../../farm/buffs');
const { MAX_REJUVS, OFFER_MS } = require('../../farm/play');
const { dur, list, pct } = require('../format');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ TARGETS, WAVES, SIEGE, CLEAR_CAP, unlockAt, lanes, WALKER_STEP }) => ({
  key: 'farm', label: 'Hero Farming', about: 'Tutorial: heroes, targets, items, levels, rivals, the Broker', emoji: 'haze',
  pages: [
    {
      title: 'Farming Tutorial 1: Pick Your Hero',
      text: [
        "**Hero Farming** is a game of its own: you send a Deadlock hero after camps, lane bosses and the enemy base, and it grows stronger with every trip.",
        '',
        '**1.** Run `/farm base`. The first time, it opens the **hero pick**: your first hero is free.',
        '**2.** Everything is saved **per hero**: its own souls, level, items, ability points, cooldowns, buffs and Rejuvs.',
        '**3.** More heroes are unlocked with **Character Unlock Tokens** (step 10). Switching between unlocked heroes is free (**Switch Hero** on `/farm base`).',
        '',
        "Farm messages are public, but only you can press the buttons that act. Anyone can press **Hero**, the build buttons or **Damage Breakdown** to see yours privately.",
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 2: The Base and Its Targets',
      text: [
        '`/farm base` shows your hero and a dropdown of every target with **Ready** or the time left. Each one has its own cooldown:',
        '',
        ...Object.values(TARGETS).map((t) => `- **${t.name}**: every ${dur(t.cooldown)}`),
        `- **Roam**: every ${dur(ROAM_COOLDOWN)}`,
        `- **Waves**: once every ${dur(WAVES.cooldown)} per lane`,
        `- **Base Siege**: every ${dur(SIEGE.cooldown)}`,
        '',
        'The other commands jump straight to a target: `/farm jungle`, `/farm lane`, `/farm siege`.',
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 3: Sending a Fight',
      text: [
        '**1.** Pick a target: its details screen shows the enemies and what they pay.',
        '**2.** Press **Send**. The fight plays out in the message, updating every few seconds with health bars and a battle log.',
        "**3.** Win and your hero's **own souls** go up. Lose and you get nothing.",
        "**4.** Either way the target's cooldown starts.",
        '',
        '**Damage Breakdown** (under every result) has five pages: your damage by gun, melee, each ability and each item; the enemies\' damage; your healing; your build and the enemies\' build as the fight started.',
        '',
        `**Targets grow:** every clear makes that target stronger for you, up to ${CLEAR_CAP} clears. A lost fight takes one clear back, so it settles where you can still beat it.`,
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 4: Levels and Ability Points',
      text: [
        `A hero **levels up** from the souls its trips have paid, up to level ${levels.MAX_LEVEL}. Each level is a boon: more health, damage and spirit.`,
        '',
        `- **Abilities unlock** at levels ${list(unlockAt.map(String))}, in slot order.`,
        `- **Ability points** come with levels (${levels.POINTS(levels.MAX_LEVEL)} at the max). Upgrading an ability costs ${list(levels.TIER_COSTS.map((c, i) => `${c} for tier ${i + 1}`))}.`,
        '- Spend them from `/farm hero view` (or **Hero** on `/farm base`): the dropdown under the hero card.',
        '',
        "`/farm hero view` draws the hero card: level, the three stat panels, items and the ability bar.",
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 5: Items and the Item Shop',
      text: [
        `Open the **Item Shop** from the \`/farm base\` dropdown or the hero screen. It's drawn like the in-game shop, paid with your hero's own souls.`,
        '',
        `- Tabs: **Weapon**, **Vitality**, **Spirit**, plus the **Broker** and **Sell**. The price buttons switch tiers; buy from the dropdown.`,
        `- **${levels.MAX_ITEMS} item slots**, any mix. Buying with a full build asks which item to sell for it.`,
        '- **Upgrades:** owning a component makes its upgrade cost only the difference (the component is used up).',
        `- **Selling** gives back ${pct(levels.sellPrice({ Cost: 1000 }) / 1000)} of the price.`,
        '- Items that **imbue** an ability ask which one; change it free on the hero screen.',
        '',
        "Every item's real effect is simulated in fights. Look any item up with `/item`.",
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 6: Roaming and Buffs',
      text: [
        `\`/farm jungle roam\` (every ${dur(ROAM_COOLDOWN)}) sends your hero around the map. No fight: it brings back a haul of crates, Sinner's Sacrifices and Golden Statues, drawn on one card.`,
        '',
        '- **Permanent buffs:** a roam can find them. They are kept on that hero for good. Which buffs can be found changes every day.',
        `- **Bridge buffs:** a roam may also find this hour's bridge buff (${list(Object.values(BRIDGE).map((b) => b.name))}). It's held until your next fight, which uses it up.`,
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 7: Lanes, Walkers and Waves',
      text: [
        `There are three lanes: ${lanes}. Each has its own **Guardian** and **Walker**.`,
        '',
        `- \`/farm lane guardian\`: beat it and it stays down for its cooldown (${dur(TARGETS.guardian.cooldown)}).`,
        `- \`/farm lane walker\`: only while that lane's Guardian is down. It has ${fmt(WALKER_STEP)} more health for every other Walker already down, and stays down ${dur(TARGETS.walker.cooldown)}.`,
        `- \`/farm lane wave\`: an endless run of lane troopers, once every ${dur(WAVES.cooldown)} per lane. Every wave cleared pays (${soulsText(targets.wavePay(1))} for the first, more for each after) and each wave is stronger. Falling loses nothing you earned.`,
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 8: Mid-Boss, Rejuvs and the Siege',
      text: [
        `- **Mid-Boss** (\`/farm jungle midboss\`, every ${dur(TARGETS['mid-boss'].cooldown)}): a hard fight that drops a **Rejuv**. A hero carries up to ${MAX_REJUVS}.`,
        '- **Rejuvs** are used in the siege: when your hero dies, it gets back up at full health.',
        `- **Base Siege** (\`/farm siege\`, every ${dur(SIEGE.cooldown)}): needs **all three Walkers down**. The Base Guardians, both Shrines and the Patron in one go, health carrying through. It needs a full, well-chosen build and your Rejuvs.`,
        '',
        "A hero's **first siege win** pays a Character Unlock Token (step 10), and a siege win is what makes Rebirth possible (see Descend).",
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 9: Legendaries',
      text: [
        `There are ${levels.LEGENDARY_NAMES.length} **legendaries**: the game's Tier 5 items. They can't be bought, only found.`,
        '',
        `- Every enemy killed in a won fight has a small chance to drop one; a won siege rolls ${pct(levels.SIEGE_LEGENDARY_CHANCE)} once.`,
        '- A legendary gets its **own slot**, on top of the normal ones.',
        '- Every legendary a hero finds is kept. Change which one is in the slot from the hero screen (**Change your legendary**).',
        '- Legendaries are never sold.',
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 10: Rivals and New Heroes',
      text: [
        `**Rivals:** after a won fight there's a ${pct(ENCOUNTER_CHANCE)} chance a rival hero shows up. **Fight** for a full hero-versus-hero duel, or **Walk Away**. A rival waits ${dur(OFFER_MS / 1000)} from when the result shows.`,
        '',
        '**Character Unlock Tokens** unlock more heroes (no souls price). You earn one:',
        "- for each hero's first siege win,",
        `- for clearing Descend room ${descent.TOKEN_ROOM} (once),`,
        '- for each Descend Ascension cleared the first time.',
        '',
        "Spend a token with `/farm hero unlock` (or **Switch Hero** on `/farm base`). Tokens are only paid while you have more heroes left to unlock than tokens.",
      ].join('\n'),
    },
    {
      title: 'Farming Tutorial 11: The Broker',
      text: [
        `**The Broker** opens for ${dur(levels.BROKER.open / 1000)} every ${dur(levels.BROKER.every / 1000)} (UTC). Find him in the Item Shop's Broker tab.`,
        '',
        '- He **corrupts** one owned tier 3 or 4 item per hero, for its price again.',
        "- A corrupted item gets extra bonuses, and your hero gets one random **drawback**.",
        "- It sells for half of both prices and can't be used up by an upgrade.",
        '',
        "See what an item turns into with `/item` and its **Corrupted** button.",
      ].join('\n'),
    },
    { title: '/farm base', command: 'farm', subs: ['base'], text: "Hero Farming's home: the hero pick the first time, then your hero, every target with its cooldown, the Item Shop, Hero and Switch Hero." },
    { title: '/farm jungle', command: 'farm', subs: ['jungle'], text: 'Camps of Haunts (each Haunt rolls a trait like Armored or Brittle), the roam, and the Mid-Boss. Opens the target\'s details screen with **Send**.' },
    { title: '/farm lane', command: 'farm', subs: ['lane'], text: "A lane's Guardian, its Walker, or its trooper waves. Pick the lane in the `lane` option." },
    { title: '/farm siege', command: 'farm', subs: ['siege'], text: 'The Base Siege details screen, drawn as a card. It unlocks once all three Walkers are down.' },
    { title: '/farm hero', command: 'farm', subs: ['hero'], text: '`view`: your hero card, with the ability point and legendary dropdowns and the Item Shop button. `unlock`: spend a Character Unlock Token on a new hero.' },
  ],
});
