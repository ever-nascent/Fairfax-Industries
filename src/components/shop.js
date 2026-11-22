// /shop's section dropdown and buy buttons.
// Button / dropdown / pop-up routes: each route has `matches` and `execute`. `matches` says whether
// a click is the route's own, usually by the customId prefix.
// components/index.js lists every route file.
// What each buy does: utils/shop/shop.js.
const { MessageFlags } = require('discord.js');
const {
  heroCardsView,
  SECTION_VIEWS,
  STYLES,
  SECTION_ID,
  SELECT_ID,
  STYLE_ID,
  BUY_ID,
  EQUIP_ID,
  BOOST_ID,
  REJUV_ID,
  HIDEOUT_BUY_ID,
  COLOR_ID,
  DEAL_ID,
  receipts,
  FAILED,
} = require('../utils/shop/shop');
const { buyCard, equipCard, buyBoost, buyRejuv } = require('../utils/economy/xp');
const { buyHideout, getHideout } = require('../utils/shop/hideout');
const { shopConfig } = require('../utils/shop/shopSettings');
const { MODAL_ID, getColorRole, colorModal, buyColorRole } = require('../utils/shop/colorRole');
const { dealOf, buyDeal } = require('../utils/shop/dailyDeal');
const { privateReply, replyEmbed } = require('../utils/embeds');

const NOT_FOR_SALE_TEXT = "That's not for sale here anymore.";

const replyNotYourShop = (interaction) =>
  interaction.reply({ content: 'Open your own with `/shop`.', flags: MessageFlags.Ephemeral });

// Route matchers for the dropdowns, buttons and pop-ups whose custom ids start with `<idPrefix>:`.
const isDropdownFor = (idPrefix) => (interaction) =>
  interaction.isStringSelectMenu() && interaction.customId.startsWith(`${idPrefix}:`);
const isButtonFor = (idPrefix) => (interaction) =>
  interaction.isButton() && interaction.customId.startsWith(`${idPrefix}:`);
const isModalFor = (idPrefix) => (interaction) =>
  interaction.isModalSubmit() && interaction.customId.startsWith(`${idPrefix}:`);

// /shop's dropdowns and buttons redraw the Shop message with `buildView(member)`.
// Only the person who opened the Shop can use them.
// `beforeRedraw` runs after the owner check, for example the purchase, then the Shop is redrawn.
async function redrawShop(interaction, buildView, beforeRedraw) {
  const [, ownerId] = interaction.customId.split(':');
  if (interaction.user.id !== ownerId) {
    await replyNotYourShop(interaction);
    return;
  }
  await interaction.deferUpdate();
  if (beforeRedraw) await beforeRedraw();
  const shopView = await buildView(interaction.member);
  // attachments: [] drops the previous card image so only the new one is attached.
  await interaction.editReply({ ...shopView, attachments: [] });
}

// Runs one purchase and returns the Shopkeeper's receipt text. A section staff turned off sells
// nothing. A purchase that throws is logged and gets `failedText`.
async function buyAndWriteReceipt(interaction, section, buy, buildReceipt, failedText) {
  try {
    const settings = await shopConfig(interaction.member.guild.id);
    if (!settings.on(section)) return NOT_FOR_SALE_TEXT;
    return await buildReceipt(await buy(settings), settings);
  } catch (error) {
    console.error(`[shop] ${interaction.customId.split(':')[0]} failed:`, error);
    return failedText;
  }
}

// A purchase from Shop section `section`. `buy(settings)` runs after the owner check, where
// `settings` is this server's Shop settings, prices included. The Shop is redrawn, then the buyer
// privately gets the Shopkeeper's receipt from `buildReceipt(purchaseResult, settings)`, or
// `failedText` if the purchase threw, which is logged. A section staff turned off sells nothing.
async function purchase(
  interaction,
  section,
  buildView,
  buy,
  buildReceipt,
  failedText = FAILED.card,
) {
  let receiptText;
  await redrawShop(interaction, buildView, async () => {
    receiptText = await buyAndWriteReceipt(interaction, section, buy, buildReceipt, failedText);
  });
  if (receiptText) {
    await interaction.followUp({
      embeds: [replyEmbed(receiptText)],
      flags: MessageFlags.Ephemeral,
    });
  }
}

module.exports = [
  {
    name: 'shop-section',
    label: 'Shop section select',
    matches: isDropdownFor(SECTION_ID),
    execute: (interaction) => redrawShop(interaction, SECTION_VIEWS[interaction.values[0]]),
  },
  {
    name: 'shop',
    label: 'Hero card select',
    matches: isDropdownFor(SELECT_ID),
    // Picking a hero keeps the style on screen, from the last part of the id.
    execute: (interaction) => {
      const [, , , style] = interaction.customId.split(':');
      return redrawShop(
        interaction,
        (member) => heroCardsView(member, interaction.values[0], style),
      );
    },
  },
  {
    name: 'shop-style',
    label: 'Hero card style',
    matches: isButtonFor(STYLE_ID),
    execute: (interaction) => {
      const [, , slug, style] = interaction.customId.split(':');
      return redrawShop(interaction, (member) => heroCardsView(member, slug, style));
    },
  },
  {
    name: 'shop-buy',
    label: 'Hero card buy',
    matches: isButtonFor(BUY_ID),
    // The redraw shows the result: Equipped, or Buy still greyed out if they couldn't afford it.
    execute: (interaction) => {
      const [, , slug, style] = interaction.customId.split(':');
      if (!STYLES[style]) return;
      return purchase(
        interaction,
        'hero-cards',
        (member) => heroCardsView(member, slug, style),
        (settings) => buyCard(interaction.user.id, `${slug}:${style}`, settings.price(style)),
        (purchaseResult, settings) =>
          receipts.card(purchaseResult, slug, style, settings.price(style)),
      );
    },
  },
  {
    name: 'shop-equip',
    label: 'Hero card equip',
    matches: isButtonFor(EQUIP_ID),
    execute: (interaction) => {
      const [, , slug, style] = interaction.customId.split(':');
      const isPlain = slug === 'plain';
      const cardKey = isPlain ? null : `${slug}:${style}`;
      return redrawShop(
        interaction,
        (member) => heroCardsView(member, isPlain ? null : slug, style),
        () => equipCard(interaction.user.id, cardKey),
      );
    },
  },
  {
    name: 'shop-boost',
    label: 'Soul Boost buy',
    matches: isButtonFor(BOOST_ID),
    // The redraw shows the result: time left, or Buy greyed out if they couldn't afford it.
    execute: (interaction) =>
      purchase(
        interaction,
        'soul-boost',
        SECTION_VIEWS['soul-boost'],
        (settings) => buyBoost(interaction.user.id, Date.now(), settings.price('boost')),
        (purchaseResult, settings) => receipts.boost(purchaseResult, settings.price('boost')),
      ),
  },
  {
    name: 'shop-rejuv',
    label: 'Rejuv buy',
    matches: isButtonFor(REJUV_ID),
    // The redraw shows the result: carrying one more, or Buy greyed out.
    execute: (interaction) =>
      purchase(
        interaction,
        'rejuv',
        SECTION_VIEWS.rejuv,
        (settings) => buyRejuv(interaction.user.id, settings.price('rejuv')),
        (purchaseResult, settings) => receipts.rejuv(purchaseResult, settings.price('rejuv')),
      ),
  },
  {
    name: 'shop-hideout',
    label: 'Hideout buy',
    matches: isButtonFor(HIDEOUT_BUY_ID),
    // Makes the channels, then the redraw shows Owned + a link to them.
    execute: (interaction) =>
      purchase(
        interaction,
        'hideout',
        SECTION_VIEWS.hideout,
        (settings) =>
          buyHideout(interaction.member, settings.price('hideout'), settings.hideoutLevel),
        async (purchaseResult, settings) => receipts.hideout(
          purchaseResult,
          purchaseResult ? null : await getHideout(interaction.user.id),
          settings.price('hideout'),
          settings.hideoutLevel,
        ),
        FAILED.hideout,
      ),
  },
  {
    name: 'shop-deal',
    label: 'Daily Deal buy',
    matches: isButtonFor(DEAL_ID),
    // Buys today's deal. It is worked out again at the click, so a screen left open past midnight
    // sells today's, at today's price.
    execute: (interaction) => {
      let deal;
      return purchase(
        interaction,
        'daily-deal',
        SECTION_VIEWS['daily-deal'],
        async (settings) => {
          deal = dealOf(settings, interaction.member.guild.id);
          return deal ? buyDeal(interaction.user.id, deal) : { ok: false };
        },
        (purchaseResult) => receipts.deal(purchaseResult, deal),
      );
    },
  },
  {
    name: 'shop-color',
    label: 'Color Role button',
    matches: isButtonFor(COLOR_ID),
    // Opens the pop-up for a name and a hex colour, filled in with the role they have now.
    async execute(interaction) {
      const [, ownerId] = interaction.customId.split(':');
      if (interaction.user.id !== ownerId) return replyNotYourShop(interaction);
      const settings = await shopConfig(interaction.member.guild.id);
      if (!settings.on('color-role')) return privateReply(interaction, NOT_FOR_SALE_TEXT);
      const currentColorRole = await getColorRole(interaction.member.guild, ownerId);
      return interaction.showModal(colorModal(ownerId, currentColorRole));
    },
  },
  {
    name: 'shop-color-modal',
    label: 'Color Role pop-up',
    matches: isModalFor(MODAL_ID),
    // Makes or recolors the role, then the Shop is redrawn and the buyer gets a private receipt.
    execute: (interaction) => {
      let price;
      return purchase(
        interaction,
        'color-role',
        SECTION_VIEWS['color-role'],
        async (settings) => {
          const currentColorRole = await getColorRole(
            interaction.member.guild,
            interaction.user.id,
          );
          price = settings.price(currentColorRole ? 'recolor' : 'color');
          return buyColorRole(
            interaction.member,
            interaction.fields.getTextInputValue('name'),
            interaction.fields.getTextInputValue('color'),
            settings,
          );
        },
        (purchaseResult) => receipts.color(purchaseResult, price),
        FAILED.color,
      );
    },
  },
];
