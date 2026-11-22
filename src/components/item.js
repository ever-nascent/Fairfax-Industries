// /item's Details / Enhanced / Corrupted buttons and the View Upgrade Tree dropdown.
// Button routes: each route has `matches` and `execute`. `matches` says whether a click is the
// route's own, usually by the customId prefix. components/index.js lists every route file.
// Whoever ran /item switches the message; anyone else gets the page they pressed privately.
const { MessageFlags } = require('discord.js');
const { ITEM_VIEW_ID, TREE_ID, resolve, itemView } = require('../utils/farm/itemInfo');

// The buttons carry the item's name; the dropdown carries it as the picked value and opens that
// item's Details.
async function onView(interaction) {
  // item names have no ':' but split anyway
  const [, viewName, ownerId, ...nameParts] = interaction.customId.split(':');
  return showItemPage(interaction, nameParts.join(':'), viewName, ownerId);
}
const onTree = (interaction) => {
  const [, ownerId] = interaction.customId.split(':');
  return showItemPage(interaction, interaction.values[0], 'details', ownerId);
};

// Shows one view of an item: switches the /item message for the member who ran it, or replies
// privately to anyone else.
async function showItemPage(interaction, itemName, viewName, ownerId) {
  const card = resolve(itemName);
  if (!card) {
    return interaction.reply({
      content: 'That item is gone from the game data.',
      flags: MessageFlags.Ephemeral,
    });
  }
  const isOwner = interaction.user.id === ownerId;
  const itemPage = await itemView(card, viewName, ownerId);
  if (isOwner) return interaction.update({ ...itemPage, attachments: [] });
  return interaction.reply({ ...itemPage, flags: MessageFlags.Ephemeral });
}

module.exports = [
  {
    name: 'item',
    label: 'Item view button',
    matches: (interaction) =>
      interaction.isButton() && interaction.customId.startsWith(`${ITEM_VIEW_ID}:`),
    execute: onView,
  },
  {
    name: 'item',
    label: 'View Upgrade Tree dropdown',
    matches: (interaction) =>
      interaction.isStringSelectMenu() && interaction.customId.startsWith(`${TREE_ID}:`),
    execute: onTree,
  },
];
