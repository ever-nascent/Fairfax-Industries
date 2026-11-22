// /item: look up any shop item (the 156 shop items + the 17 legendaries) by typing part of its name.
// `search` is the autocomplete (typos, word order and partial words all work); `itemView` is the embed: what
// it does, its in-game price,
// what it is built from and upgrades into, with Details / Enhanced / Corrupted buttons and a View Upgrade
// Tree dropdown.
// Item data is the wiki's cards (stats.js) with the game's tooltips and bonus labels from deadlock-api.com
// (tooltips.js, corruption.js, refreshed
// daily at startup), pictures from itemArt.js. Prices are the game's own, never the souls economy's scale.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const {
  AttachmentBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require('discord.js');
const { ITEMS, LEGENDARIES, itemByName, DRAWBACKS } = require('./stats');
const { itemFile, fetchMissing, CORRUPTED_FRAME, enhancedOverlay } = require('./itemArt');
const { bonusLines } = require('./corruption');
const { itemLines } = require('./views');
const { fmt, soulsText } = require('../format');

const ITEM_VIEW_ID = 'iteminfo'; // button: iteminfo:<details | enhanced | corrupted>:<user id>:<item name>
const TREE_ID = 'itemtree'; // dropdown: itemtree:<user id>, value = the item name
const ALL = [...ITEMS, ...LEGENDARIES].sort((left, right) => left.Name.localeCompare(right.Name));
const SLOT = { Weapon: 'Weapon', Armor: 'Vitality', Tech: 'Spirit' };
const COLOR = { Weapon: 0xe0a030, Armor: 0x6cb04a, Tech: 0xa070d8 }; // the game's shop colours: orange, green, purple
const VIEWS = { details: 'Details', enhanced: 'Enhanced', corrupted: 'Corrupted' };
const have = (card) => fs.existsSync(itemFile(card.Name));
const tierText = (card) => (card.Tier === 5 ? 'Legendary' : `Tier ${card.Tier}`);

// ---- search ----
const norm = (text) =>
  String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const NAMES = ALL.map((card) => ({ item: card, key: norm(card.Name) }));

function lev(first, second) { // edit distance, a swapped pair of letters ("toxci") counts as one
  let older = [];
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let index = 1; index <= first.length; index++) {
    const currentRow = [index];
    for (let innerIndex = 1; innerIndex <= second.length; innerIndex++) {
      currentRow[innerIndex] = Math.min(
        previous[innerIndex] + 1,
        currentRow[innerIndex - 1] + 1,
        previous[innerIndex - 1] + (first[index - 1] === second[innerIndex - 1] ? 0 : 1),
      );
      if (index > 1
        && innerIndex > 1
        && first[index - 1] === second[innerIndex - 2]
        && first[index - 2] === second[innerIndex - 1]) currentRow[innerIndex] = Math.min(
          currentRow[innerIndex],
          older[innerIndex - 2] + 1,
        );
    }
    older = previous;
    previous = currentRow;
  }
  return previous[second.length];
}
const subsequence = (query, candidate) => {
  let at = 0;
  for (const letter of candidate) if (letter === query[at]) at++;
  return at === query.length;
};

// How well a typed text points at a name, 0 (not at all) to 100 (exactly). Both are already normalised.
function score(query, name) {
  if (name === query) return 100;
  if (name.startsWith(query)) return 90;
  const words = name.split(' ');
  const tokens = query.split(' ');
  if (words.some((word) => word.startsWith(query))) return 80;
  if (name.includes(query)) return 70;
  if (tokens.every((token) => words.some((word) => word.startsWith(token)))) return 65; // "bullets toxic", "tox bul"
  // typos: each typed word within a few edits of the start of some word of the name ("toxci bulets")
  let off = 0;
  for (const token of tokens) {
    const allowed = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
    const best = Math.min(...words.map((word) => Math.min(lev(token, word.slice(0, token.length)), lev(token, word))));
    if (best > allowed) { off = -1; break; }
    off += best;
  }
  if (off >= 0) return 55 - off * 5;
  // "tbul" -> Toxic Bullets
  return query.length >= 3 && subsequence(query.replace(/ /g, ''), name.replace(/ /g, '')) ? 30 : 0;
}

// The cards that best match what was typed, best first (nothing typed: the first ones A-Z).
function search(text, limit = 25) {
  const query = norm(text ?? '');
  if (!query) return NAMES.slice(0, limit).map((entry) => entry.item);
  return NAMES.map((entry) => ({ item: entry.item, s: score(query, entry.key) })).filter((match) => match.s > 0)
    .sort((left, right) => right.s - left.s
      || left.item.Name.localeCompare(right.item.Name)).slice(0, limit).map((match) => match.item);
}

// The autocomplete list: "Toxic Bullets - Spirit, Tier 3, 3,200", a legendary says Legendary (the pick is
// just the name).
const choices = (text) =>
  search(text).map((card) => ({
    name: `${card.Name}  -  ${SLOT[card.Slot]}, ${tierText(card)}, ${fmt(card.Cost)}`.slice(0, 100),
    value: card.Name,
  }));

// What was typed in the command's box, resolved to one card: an exact name, else the best match if it is a good one.
function resolve(text) {
  const exact = itemByName(String(text).trim());
  if (exact) return exact;
  const query = norm(text);
  const [best] = search(text, 1);
  return best && score(query, norm(best.Name)) >= 40 ? best : null;
}

// ---- the item's family ----
const byKey = new Map(ALL.map((card) => [card.Key, card]));
const builtFrom = (card) => (card.Components ?? []).map((componentKey) => byKey.get(componentKey)).filter(Boolean);
const upgradesInto = (card) => ALL.filter((other) => (other.Components ?? []).includes(card.Key));
const has = (card, view) =>
  view === 'details'
    || Object.keys(card[view === 'enhanced' ? 'PropertyUpgrades' : 'CorruptedUpgrades'] ?? {}).length > 0;

// ---- the embed ----
// The item's picture; in the Corrupted view the game's corrupted frame is laid over it, in the Enhanced view
// the wiki's blue gradient, like everywhere else in the bot.
async function pictureOf(card, view) {
  const name = path.basename(itemFile(card.Name));
  if (view === 'details') return new AttachmentBuilder(itemFile(card.Name), { name });
  const art = await loadImage(itemFile(card.Name));
  const canvas = createCanvas(art.width, art.height);
  const context = canvas.getContext('2d');
  context.drawImage(art, 0, 0);
  if (view === 'enhanced') enhancedOverlay(context, 0, 0, art.width, art.height);
  else context.drawImage(await loadImage(CORRUPTED_FRAME), 0, 0, art.width, art.height);
  return new AttachmentBuilder(canvas.toBuffer('image/png'), { name: `${view}_${name}` });
}
const wiki = (card) => `https://deadlock.wiki/${encodeURIComponent(card.Name.replace(/ /g, '_'))}`;
const names = (cards) => cards.map((card) => `**${card.Name}**: ${fmt(card.Cost)}`).join('\n');

function sectionOf(card, view) {
  if (view === 'details') return itemLines(card).join('\n\n'); // a blank line between effects
  if (view === 'enhanced') return [
    '**Enhanced Bonuses**',
    ...(bonusLines(card.Name, 'enhanced').length ? bonusLines(card.Name, 'enhanced') : ['None Listed']),
  ].join('\n');
  const tier = card.Tier === 4 ? 1 : 0; // DRAWBACKS ranges: [tier 3, tier 4]
  const drawbacks = Object
    .values(DRAWBACKS)
    .map((drawback) => `${drawback.name} -${drawback.range[tier][0]} to -${drawback.range[tier][1]}${drawback.unit}`);
  return [
    '**Corrupted Bonuses**',
    ...(bonusLines(card.Name).length ? bonusLines(card.Name) : ['None Listed']),
    '',
    '**Possible Drawbacks**',
    ...drawbacks,
  ].join('\n');
}

// Everything to send for one item and view. The item is the thumbnail; an item with an upgrade tree (parts or
// upgrades) also gets the View Upgrade Tree dropdown,
// which opens any item in that tree in the same message (no upgrade pictures in the embed).
async function itemView(card, view = 'details', userId = '0') {
  if (!has(card, view)) view = 'details';
  if (!have(card)) await fetchMissing().catch(() => {}); // a first-time picture; the embed still works without it
  const infoEmbed = new EmbedBuilder()
    .setColor(COLOR[card.Slot])
    .setTitle(`${card.Name}${view === 'details' ? '' : `  -  ${VIEWS[view]}`}`)
    .setURL(wiki(card))
    .setDescription(sectionOf(card, view).slice(0, 4000))
    .addFields(
      { name: 'Cost', value: soulsText(card.Cost), inline: true },
      { name: 'Type', value: SLOT[card.Slot], inline: true },
      { name: 'Tier', value: card.Tier === 5 ? 'Legendary' : String(card.Tier), inline: true },
      { name: 'Use', value: card.Activation === 'Passive' ? 'Passive' : 'Active', inline: true },
    );
  if (view === 'details') { // only the parts of the tree it has
    if (builtFrom(card).length) infoEmbed.addFields({
      name: 'Built From',
      value: names(builtFrom(card)),
      inline: true,
    });
    if (upgradesInto(card).length) infoEmbed.addFields({
      name: 'Upgrades Into',
      value: names(upgradesInto(card)),
      inline: true,
    });
  }
  const shown = have(card);
  const picture = shown && (await pictureOf(card, view));
  if (picture) infoEmbed.setThumbnail(`attachment://${picture.name}`);
  const buttons = Object.entries(VIEWS).map(([key, label]) => new ButtonBuilder()
    .setCustomId(`${ITEM_VIEW_ID}:${key}:${userId}:${card.Name}`)
    .setLabel(label)
    .setStyle(key === view ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(key === view || !has(card, key)));
  const components = [new ActionRowBuilder().addComponents(...buttons)];
  const tree = [
    ...builtFrom(card).map((relatedCard) => [relatedCard, 'Built from']),
    ...upgradesInto(card).map((relatedCard) => [relatedCard, 'Upgrades into']),
  ]
    .slice(0, 25)
    .map(([relatedCard, how]) => ({ i: relatedCard, how }));
  if (tree.length) {
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId(`${TREE_ID}:${userId}`)
      .setPlaceholder('View Upgrade Tree')
      .addOptions(tree.map(({ i: relatedCard, how }) => ({
        label: relatedCard.Name,
        description: `${how} - ${tierText(relatedCard)}, ${fmt(relatedCard.Cost)} Souls`,
        value: relatedCard.Name,
      })))));
  }
  return { embeds: [infoEmbed], files: picture ? [picture] : [], components };
}

module.exports = { ITEM_VIEW_ID, TREE_ID, search, choices, resolve, itemView, builtFrom, upgradesInto, has };
