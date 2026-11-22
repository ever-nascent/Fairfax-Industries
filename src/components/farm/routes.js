// Every Hero Farming route, with the Descend routes first. This is the list components/index.js loads.
const { MessageFlags } = require('discord.js');
const {
  getFarmUser, upgradeAbility, buyItem, sellItem, equipLegendary, unlockHero, switchHero, corruptItem,
  setImbue, hatchEgg, fightRival, walkAway,
} = require('../../utils/farm/play');
const { drawbackLine } = require('../../utils/farm/corruption');
const { buffText } = require('../../utils/farm/buffs');
const { fmt } = require('../../utils/format');
const {
  DAMAGE_ID, DAMAGETAB_ID, DUEL_ID, WALK_ID, HERO_ID, PICK_ID, TARGET_ID, SEND_ID, BACK_ID, HEROCARD_ID,
  UPGRADE_ID, ITEM_ID, BUY_ID, SHOPMODE_ID, SELL_ID, SWITCH_ID, SWITCHTO_ID, UNLOCK_ID, IMBUE_ID, IMBUESET_ID,
  SHOPTAB_ID, CORRUPT_ID, HATCH_ID, LEGEND_ID, ROOM_ID, titleCase, timeLeft, pickView, homeView, heroView,
  targetView,
} = require('../../utils/farm/views');
const {
  BUY_PROBLEMS, SELL_TO_BUY_PROBLEMS, fightBreakdowns, followUpPrivately, heldItemProblem, heroAction,
  heroScreen, isPressedByOwner, matchesButton, matchesMenu, ownerIdOf, pickScreen, playDuel, redraw,
  replaceWithScreen, replyBreakdownGone, rivalNameOf, rowsWithoutRival, sendTrip, shopScreen, showPrivateCopy,
} = require('./shared');
const { ABILITY_POINT_PROBLEMS, breakdownPage, chooseFirstHero } = require('./descendShared');
const { descentRoutes } = require('./descendRoutes');

module.exports = [
  ...descentRoutes,
  {
    name: 'farm',
    label: 'Hero button', // the owner's message redraws; anyone else sees that hero's build privately
    matches: matchesButton(HEROCARD_ID),
    execute: (interaction) => {
      if (interaction.user.id === ownerIdOf(interaction)) return redraw(interaction, () => heroScreen(interaction));
      return showPrivateCopy(interaction, async () => {
        const record = await getFarmUser(ownerIdOf(interaction));
        if (!record.hero) return 'They have no hero yet.';
        const ownersHeroScreen = await heroView(interaction.member, record);
        return { ...ownersHeroScreen, content: `<@${ownerIdOf(interaction)}>'s ${record.hero}.` };
      });
    },
  },
  {
    name: 'farm',
    label: 'Ability upgrade',
    matches: matchesMenu(UPGRADE_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const upgrade = await upgradeAbility(interaction.user.id, Number(interaction.values[0]));
      return ABILITY_POINT_PROBLEMS[upgrade.error];
    }),
  },
  {
    name: 'farm',
    label: 'Pick item',
    matches: matchesMenu(ITEM_ID),
    // shows the item; Buy buys it
    execute: (interaction) => redraw(
      interaction,
      () => shopScreen(interaction, ...interaction.customId.split(':').slice(2, 4), interaction.values[0]),
    ),
  },
  {
    name: 'farm',
    label: 'Buy item',
    matches: matchesButton(BUY_ID),
    execute: (interaction) => {
      const shopPage = interaction.customId.split(':').slice(2, 4).join(':'); // the tab and price it was bought from
      return heroAction(interaction, async () => {
        const itemName = interaction.customId.split(':').slice(4).join(':');
        const purchase = await buyItem(interaction.user.id, itemName);
        const upgradedText = purchase.used?.length
          ? titleCase(`Upgraded ${purchase.used.join(' + ')} into ${itemName} for ${fmt(purchase.paid)} souls.`)
          : null;
        // an imbue item asks which ability right away
        if (purchase.imbue) return { say: upgradedText, where: `hero:imbue:${itemName}` };
        if (upgradedText) return upgradedText;
        // which item to sell for it
        if (purchase.error === 'full') return { say: null, where: `shop:${shopPage}:room:${itemName}` };
        return heldItemProblem(purchase) ?? BUY_PROBLEMS[purchase.error];
      }, `shop:${shopPage}`);
    },
  },
  {
    name: 'farm',
    label: 'Sell for a new item',
    matches: matchesMenu(ROOM_ID),
    execute: (interaction) => {
      const [, , tab, tier, ...nameParts] = interaction.customId.split(':');
      const itemName = nameParts.join(':');
      return heroAction(interaction, async () => {
        const purchase = await buyItem(interaction.user.id, itemName, { sell: interaction.values[0] });
        if (!purchase.ok) return heldItemProblem(purchase) ?? SELL_TO_BUY_PROBLEMS[purchase.error];
        const upgradedFromText = purchase.used.length ? `, upgraded from ${purchase.used.join(' + ')},` : '';
        const soldText = titleCase(
          `Sold ${purchase.sold} for ${fmt(purchase.refund)} souls and bought ${itemName}${upgradedFromText} for ${fmt(purchase.paid)} souls.`,
        );
        return purchase.imbue ? { say: soldText, where: `hero:imbue:${itemName}` } : soldText;
      }, `shop:${tab}:${tier}`);
    },
  },
  {
    name: 'farm',
    label: 'Legendary select',
    matches: matchesMenu(LEGEND_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const equipping = await equipLegendary(interaction.user.id, interaction.values[0]);
      return equipping.ok ? null : 'Your hero does not have that legendary.';
    }),
  },
  {
    name: 'farm',
    label: 'Item shop button',
    matches: matchesButton(SHOPMODE_ID),
    execute: (interaction) => {
      const screenPath = interaction.customId.endsWith(':on') ? 'shop:weapon' : 'hero:main';
      return heroAction(interaction, async () => {}, screenPath);
    },
  },
  {
    name: 'farm',
    label: 'Shop tab',
    matches: matchesButton(SHOPTAB_ID),
    execute: (interaction) => {
      const [, , tab, tier] = interaction.customId.split(':');
      return redraw(interaction, () => shopScreen(interaction, tab, tier));
    },
  },
  {
    name: 'farm',
    label: 'Sell item',
    matches: matchesMenu(SELL_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const sale = await sellItem(interaction.user.id, interaction.values[0]);
      return sale.ok ? null : 'You do not have that item.';
    }, 'shop:sell'),
  },
  {
    name: 'farm',
    label: 'Imbue item select',
    matches: matchesMenu(IMBUE_ID),
    execute: (interaction) => heroAction(interaction, async () => {}, `hero:imbue:${interaction.values[0]}`),
  },
  {
    name: 'farm',
    label: 'Imbue ability select',
    matches: matchesMenu(IMBUESET_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const itemName = interaction.customId.split(':').slice(2).join(':');
      const imbuing = await setImbue(interaction.user.id, itemName, Number(interaction.values[0]));
      return imbuing.ok ? null : 'You do not have that item.';
    }),
  },
  {
    name: 'farm',
    label: 'Corrupt item',
    matches: matchesMenu(CORRUPT_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const itemName = interaction.values[0];
      const corruption = await corruptItem(interaction.user.id, itemName);
      if (corruption.ok) {
        return titleCase(`Corrupted ${itemName} for ${fmt(corruption.paid)} souls. Its drawback: ${drawbackLine(corruption)}. Its bonuses are on the Hero screen.`);
      }
      if (corruption.error === 'closed') {
        return titleCase(`The Broker is closed. He opens in ${timeLeft(corruption.opens - Date.now())}.`);
      }
      return {
        souls: "Your hero can't afford that.",
        one: titleCase('Your hero already has a corrupted item.'),
        missing: 'You do not have that item.',
        unknown: "That item can't be corrupted.",
      }[corruption.error];
    }, 'shop:broker'),
  },
  {
    name: 'farm',
    label: 'Hatch Egg button',
    matches: matchesButton(HATCH_ID),
    execute: (interaction) => heroAction(interaction, async () => {
      const hatching = await hatchEgg(interaction.user.id);
      if (!hatching.ok) return 'You do not have an egg to hatch.';
      const sentenceEnding = hatching.buffs.length ? ', and these permanent buffs:' : '.';
      const hatchedLine = titleCase(`The egg hatched: +${fmt(hatching.souls)} souls${sentenceEnding}`);
      const buffLines = hatching.buffs.map((buffKey) => buffText(buffKey, 1));
      return [hatchedLine, ...buffLines].join('\n');
    }),
  },
  {
    name: 'farm',
    label: 'Hero select',
    matches: matchesMenu(HERO_ID),
    execute: (interaction) => redraw(interaction, () => pickScreen(interaction, interaction.values[0])),
  },
  {
    name: 'farm',
    label: 'Switch Hero button',
    matches: matchesButton(SWITCH_ID),
    execute: (interaction) => {
      const mode = interaction.customId.split(':')[2];
      return redraw(interaction, () => pickScreen(interaction, null, mode));
    },
  },
  {
    name: 'farm',
    label: 'Switch button',
    matches: matchesButton(SWITCHTO_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      const hero = interaction.customId.split(':')[2];
      await interaction.deferUpdate();
      const switching = await switchHero(interaction.user.id, hero);
      if (switching.ok) {
        const record = await getFarmUser(interaction.user.id);
        return replaceWithScreen(interaction, await homeView(interaction.member, record));
      }
      await replaceWithScreen(interaction, await pickScreen(interaction, hero));
      const problem = { locked: 'Unlock that hero first.', same: 'That is already your hero.' }[switching.error];
      if (problem) await followUpPrivately(interaction, problem);
    },
  },
  {
    name: 'farm',
    label: 'Unlock button',
    matches: matchesButton(UNLOCK_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      const hero = interaction.customId.split(':')[2];
      await interaction.deferUpdate();
      const unlocking = await unlockHero(interaction.user.id, hero);
      await replaceWithScreen(interaction, await pickScreen(interaction, hero));
      const problem = {
        token: 'You need a Character Unlock Token. Win the Base Siege with a hero to earn one.',
        owned: 'You already have that hero.',
        unknown: 'That hero is not available.',
      }[unlocking.error];
      if (problem) await followUpPrivately(interaction, problem);
    },
  },
  {
    name: 'farm',
    label: 'Hero Select button',
    matches: matchesButton(PICK_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      const hero = interaction.customId.split(':')[2];
      await interaction.deferUpdate();
      await chooseFirstHero(interaction, hero);
      const record = await getFarmUser(interaction.user.id);
      const screenView = record.hero ? await homeView(interaction.member, record) : await pickView(interaction.member);
      await replaceWithScreen(interaction, screenView);
    },
  },
  {
    name: 'farm',
    label: 'Target select',
    matches: matchesMenu(TARGET_ID),
    execute: (interaction) => redraw(interaction, async () => { // a Guardian or Walker comes as '<key>:<lane>'
      const [targetKey, lane] = interaction.values[0].split(':');
      if (targetKey === 'shop') return shopScreen(interaction); // the item shop is an option of the /farm base dropdown
      return targetView(interaction.member, targetKey, await getFarmUser(interaction.user.id), Date.now(), lane);
    }),
  },
  {
    name: 'farm',
    label: 'Back button',
    matches: matchesButton(BACK_ID),
    execute: (interaction) => redraw(interaction, async () => {
      const record = await getFarmUser(interaction.user.id);
      return homeView(interaction.member, record);
    }),
  },
  {
    name: 'farm',
    label: 'Rival Fight button', // the duel is settled at once by play.js fightRival, then replayed like a trip
    matches: matchesButton(DUEL_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      await interaction.deferUpdate();
      const rivalName = rivalNameOf(interaction);
      const duel = await fightRival(interaction.user.id, rivalName);
      // The trip's result keeps its rival embed without the buttons. The duel plays in a message of its own,
      // and its result is a new one.
      await interaction.editReply({ components: rowsWithoutRival(interaction) });
      if (duel.error) {
        const noDuelText = duel.error === 'owned'
          ? `You already have ${rivalName} unlocked.`
          : 'That rival has already left.';
        return followUpPrivately(interaction, noDuelText);
      }
      return playDuel(interaction, duel.run);
    },
  },
  {
    name: 'farm',
    label: 'Rival Walk Away button',
    matches: matchesButton(WALK_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      await interaction.deferUpdate();
      const rivalLetGo = walkAway(interaction.user.id, rivalNameOf(interaction));
      await interaction.editReply({ components: rowsWithoutRival(interaction) });
      return followUpPrivately(interaction, rivalLetGo ? `You let ${rivalLetGo} go.` : 'That rival has already left.');
    },
  },
  {
    name: 'farm',
    label: 'Damage Breakdown button', // anyone may look; the answer is private
    matches: matchesButton(DAMAGE_ID),
    async execute(interaction) {
      const breakdownId = interaction.customId.split(':')[2];
      if (!fightBreakdowns.has(breakdownId)) return replyBreakdownGone(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return interaction.editReply(await breakdownPage(breakdownId, 'damage'));
    },
  },
  {
    name: 'farm',
    // the breakdown's pages: the hero's damage, the enemies' damage, healing, both builds as the fight started
    label: 'Damage Breakdown page button',
    matches: matchesButton(DAMAGETAB_ID),
    async execute(interaction) {
      const [, breakdownId, tab] = interaction.customId.split(':');
      if (!fightBreakdowns.has(breakdownId)) return replyBreakdownGone(interaction);
      await interaction.deferUpdate();
      return replaceWithScreen(interaction, await breakdownPage(breakdownId, tab));
    },
  },
  {
    name: 'farm',
    label: 'Send button',
    matches: matchesButton(SEND_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      await sendTrip(interaction);
    },
  },
];
