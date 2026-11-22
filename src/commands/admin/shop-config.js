// /shop-config, for staff: which Shop sections are on, what each thing costs, the Hideout's
// level, and where Color Roles are made. Saved per server. A slash command: `data` is what
// Discord shows, `execute` runs when someone uses it.
// What the Shop does with these: utils/shop/shop.js. The settings: utils/shop/shopSettings.js.
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply } = require('../../utils/embeds');
const {
  ITEMS,
  SECTION_NAMES,
  shopConfig,
  updateShopConfig,
} = require('../../utils/shop/shopSettings');
const { boldSouls } = require('../../utils/format');
const { LEVEL_LIMIT } = require('../../utils/economy/xp');

// Slash command choices from a table keyed by choice value. `labelOf` gives each entry's shown name.
const choicesFrom = (table, labelOf) =>
  Object.entries(table).map(([key, entry]) => ({ name: labelOf(entry), value: key }));

// The private summary: each section on or off, every price with changed ones marked, the Hideout
// level and where Color Roles go.
async function buildSummary(guild) {
  const shopSettings = await shopConfig(guild.id);
  const sectionLines = Object.entries(SECTION_NAMES)
    .map(([key, label]) => `${shopSettings.on(key) ? 'On' : 'Off'}: **${label}**`);
  const priceLines = Object.entries(ITEMS).map(([key, item]) => {
    const price = shopSettings.price(key);
    return `${item.label}: ${boldSouls(price)}${price === item.price ? '' : ', Changed'}`;
  });
  const colorBelowRole = shopSettings.colorBelow && guild.roles.cache.get(shopSettings.colorBelow);
  return [
    '**Sections**', ...sectionLines, '',
    '**Prices**', ...priceLines, '',
    `**Hideout Level:** ${shopSettings.hideoutLevel}`,
    `**Color Roles Go Under:** ${colorBelowRole ? `${colorBelowRole}` : "The Shopkeeper's Top Role"}`,
  ].join('\n');
}

// /shop-config section: puts a Shop section on the shelf or takes it off. Returns the reply line.
async function setSection(guild, options) {
  const sectionKey = options.getString('section');
  const isOn = options.getBoolean('on');
  await updateShopConfig(guild.id, (shopSettings) => ({
    ...shopSettings,
    off: isOn
      ? (shopSettings.off ?? []).filter((offSection) => offSection !== sectionKey)
      : [...new Set([...(shopSettings.off ?? []), sectionKey])],
  }));
  return `**${SECTION_NAMES[sectionKey]}** is ${isOn ? 'on the shelf' : 'off the shelf'}.`;
}

// /shop-config price: sets what an item costs. With no Souls given, it goes back to the usual
// price. Returns the reply line.
async function setPrice(guild, options) {
  const itemKey = options.getString('item');
  const souls = options.getInteger('souls');
  await updateShopConfig(guild.id, (shopSettings) => {
    const prices = { ...shopSettings.prices };
    if (souls === null) delete prices[itemKey];
    else prices[itemKey] = souls;
    return { ...shopSettings, prices };
  });
  const item = ITEMS[itemKey];
  if (souls === null) return `**${item.label}** is back to ${boldSouls(item.price)}.`;
  return `**${item.label}** now costs ${boldSouls(souls)}.`;
}

// /shop-config hideout-level: the level a member needs to buy a Hideout. Returns the reply line.
async function setHideoutLevel(guild, options) {
  const level = options.getInteger('level');
  await updateShopConfig(guild.id, (shopSettings) => ({ ...shopSettings, hideoutLevel: level }));
  return `A Hideout needs **Level ${level}** now.`;
}

// /shop-config color-below: the role new Color Roles are made under. No role means the Bot's top
// role. Returns the reply line.
async function setColorBelow(guild, options) {
  const role = options.getRole('role');
  await updateShopConfig(guild.id, (shopSettings) => ({
    ...shopSettings,
    colorBelow: role?.id ?? null,
  }));
  if (!role) return "New Color Roles go just under my top role.";
  return `New Color Roles go just under ${role}.`;
}

// Any other subcommand but show is color-below.
const SETTING_CHANGES = {
  section: setSection,
  price: setPrice,
  'hideout-level': setHideoutLevel,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('shop-config')
    .setDescription('Staff: set up the Shop.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('show')
        .setDescription('Every Shop section and price.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('section')
        .setDescription('Put a Shop section on the shelf or take it off.')
        .addStringOption((option) =>
          option
            .setName('section')
            .setDescription('Which section')
            .setRequired(true)
            .addChoices(...choicesFrom(SECTION_NAMES, (sectionName) => sectionName)),
        )
        .addBooleanOption((option) =>
          option
            .setName('on')
            .setDescription('On sale?')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('price')
        .setDescription("Set what something costs in this server's Shop.")
        .addStringOption((option) =>
          option
            .setName('item')
            .setDescription('Which item')
            .setRequired(true)
            .addChoices(...choicesFrom(ITEMS, (item) => item.label)),
        )
        .addIntegerOption((option) =>
          option
            .setName('souls')
            .setDescription('Price in Souls. Leave empty for the usual price.')
            .setMinValue(1)
            .setMaxValue(1_000_000_000),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('hideout-level')
        .setDescription('The level a member needs to buy a Hideout.')
        .addIntegerOption((option) =>
          option
            .setName('level')
            .setDescription('Level')
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(LEVEL_LIMIT),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('color-below')
        .setDescription('New Color Roles are made just under this role. Leave empty for my top role.')
        .addRoleOption((option) => option.setName('role').setDescription('A staff role works well')),
    ),

  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const { guild, options } = interaction;
    const subcommand = options.getSubcommand();
    if (subcommand === 'show') return privateReply(interaction, await buildSummary(guild));
    const changeSetting = SETTING_CHANGES[subcommand] ?? setColorBelow;
    return privateReply(interaction, await changeSetting(guild, options));
  },
};
