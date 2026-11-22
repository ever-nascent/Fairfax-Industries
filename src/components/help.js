// /help's category, page and section dropdowns and its Back / Next buttons.
// Button / dropdown routes: each route has `matches` and `execute`. `matches` says whether a click
// is the route's own, usually by the customId prefix. components/index.js lists every route file.
// The member who ran /help turns its pages; anyone else gets the page they picked as their own
// private copy. The pages: utils/help.js.
const { MessageFlags } = require('discord.js');
const { CATEGORY_ID, PAGE_ID, TURN_ID, GROUP_ID, helpView, contextOf } = require('../utils/help');

// Shows a help page: redraws /help for the member who ran it, or replies privately to anyone else.
function showHelpPage(interaction, ownerId, categoryKey, pageIndex, groupIndex = 0) {
  const isOwner = interaction.user.id === ownerId;
  const helpPage = helpView(
    contextOf(interaction),
    interaction.user.id,
    categoryKey,
    pageIndex,
    groupIndex,
  );
  if (isOwner) return interaction.update(helpPage);
  return interaction.reply({ ...helpPage, flags: MessageFlags.Ephemeral });
}

// Route matchers for the dropdowns and buttons whose custom ids start with `<idPrefix>:`.
const hasIdPrefix = (interaction, idPrefix) => interaction.customId?.startsWith(`${idPrefix}:`);
const isDropdownFor = (idPrefix) => (interaction) =>
  interaction.isStringSelectMenu() && hasIdPrefix(interaction, idPrefix);
const isButtonFor = (idPrefix) => (interaction) =>
  interaction.isButton() && hasIdPrefix(interaction, idPrefix);

module.exports = [
  {
    name: 'help',
    label: 'Category dropdown',
    matches: isDropdownFor(CATEGORY_ID),
    execute: (interaction) => {
      const [, ownerId] = interaction.customId.split(':');
      return showHelpPage(interaction, ownerId, interaction.values[0], 0);
    },
  },
  {
    name: 'help',
    label: 'Page dropdown',
    matches: isDropdownFor(PAGE_ID),
    execute: (interaction) => {
      const [, ownerId, categoryKey] = interaction.customId.split(':');
      return showHelpPage(interaction, ownerId, categoryKey, interaction.values[0]);
    },
  },
  {
    name: 'help',
    label: 'Section dropdown',
    // On a page with `groups`, like /tournament: which group of subcommands How To Use lists.
    matches: isDropdownFor(GROUP_ID),
    execute: (interaction) => {
      const [, ownerId, categoryKey, pageIndex] = interaction.customId.split(':');
      return showHelpPage(interaction, ownerId, categoryKey, pageIndex, interaction.values[0]);
    },
  },
  {
    name: 'help',
    label: 'Back / Next button',
    matches: isButtonFor(TURN_ID),
    execute: (interaction) => {
      const [, ownerId, categoryKey, pageIndex] = interaction.customId.split(':');
      return showHelpPage(interaction, ownerId, categoryKey, pageIndex);
    },
  },
];
