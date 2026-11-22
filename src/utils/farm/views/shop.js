// The Item shop screen, drawn like the in-game shop, one tab at a time.
const { AttachmentBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { itemByName, innateStats, drawbackText } = require('../stats');
const tooltips = require('../tooltips');
const { shopTab, listPage, brokerPage, BROKER, TIER_PRICE } = require('../shopCard');
const { bonusLines, corruptionBlock } = require('../corruption');
const {
  SLOTS, MAX_ITEMS, countItems, priceFor, heldIn, POOL, itemsOf, sellPrice, brokerOpen, brokerNext,
  brokerCloses, corruptible, corruptPrice, canBuy,
} = require('../levels');
const { cooldownsActive: cooldownsOnNow } = require('../play');
const { fmt, titleCase } = require('../../format');
const {
  BACK_ID, BUY_ID, CORRUPT_ID, HEROCARD_ID, ITEM_ID, ROOM_ID, SELL_ID, SHOPTAB_ID, brokerPicture, embed,
  heroPicture, row, soulsFile, timeLeft,
} = require('./shared');
const { ITEM_STAT_TEXT, brokerLine, itemStats } = require('./screens');

// ---- the item shop: drawn like the in-game shop, one tab at a time (shopCard.js) ----
// Tabs: Weapon / Vitality / Spirit, each with price buttons 800 / 1,600 / 3,200 / 6,400 (one tier at a time,
// big enough to read; no tier
// has more than 25 items, so one buy dropdown), Broker (corrupt one tier 3 or 4 item, while he is open), Sell
// (half the price back). Back goes to /farm base,
// Hero to the hero screen.
const SHOP_TABS = { weapon: 'Weapon', vitality: 'Vitality', spirit: 'Spirit', broker: 'Broker', sell: 'Sell' };
const buyText = (name, owned) => {
  const card = itemByName(name);
  const { price, used } = priceFor(card, owned);
  const holder = heldIn(name, owned);
  const kind = SLOTS.find((slot) => POOL[slot].includes(name));
  return titleCase(`${owned[kind].includes(name) ? 'Owned  -  ' : holder ? `In ${holder}  -  ` : used.length ? `Upgrade from ${used.join(' + ')}  -  ` : ''}${fmt(price)} souls  -  ${itemSummary(card)}`).slice(0, 100);
};
// The wiki's item text is HTML plus game tokens: highlights become bold, the grey small print an italic
// paragraph, icon / key tokens go.
const itemText = (raw = '') => {
  const text = String(raw)
    .replace(/\{g:citadel_binding:'(\w+)'\}/g, '$1')
    .replace(/\{g:citadel_inline_attribute:'(\w+)'\}/g, (_, attribute) => (attribute === 'SpiritIcon'
      ? 'Spirit '
      : attribute === 'SpiritDPS'
        ? 'Spirit Damage per Second'
        : attribute.replace(/^Bonus/, '').replace(/Tech/g, 'Spirit').replace(/([a-z])([A-Z])/g, '$1 $2')))
    .replace(/<span class="diminish">([\s\S]*?)<\/span>(?=\s*$|<)/g, (_, markup) => `\n\n${markup.replace(/<br\s*\/?>/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => `*${line.replace(/<[^>]+>/g, '')}*`).join('\n')}`)
    // an icon inside left "** move speed**"
    .replace(/<span class="highlight">([\s\S]*?)<\/span>/g, (_, markup) => {
      markup = markup.replace(/<[^>]+>/g, '').trim();
      return markup ? `**${markup}**` : '';
    })
    .replace(/(\d)mm\b/g, '$1m') // the game's "32mm range" (a number with its unit, then "m" again)
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > 700 ? `${text.slice(0, 700).replace(/\s+\S*$/, '')}...` : text;
};
// Every farm enemy counts as a hero for item effects (his standing call), so "an enemy Hero" is just "an
// enemy" here. A text that names
// non-heroes really treats them differently (Ballistic Enchantment, Lifestrike...) and is left as the game wrote it.
const anyEnemy = (text) => (/non-hero/i.test(text) ? text : text
  .replace(/\benemy heroes\b/gi, 'enemies').replace(/\ban enemy hero\b/gi, 'an enemy').replace(/\benemy hero\b/gi, 'enemy')
  .replace(/\b(a|one) hero\b/gi, 'an enemy').replace(/\bdifferent heroes\b/gi, 'different enemies').replace(/\bshooting heroes\b/gi, 'shooting enemies')
  .replace(/\bhero kill\b/gi, 'kill'));
// Where an item works differently here than the game's text says (or nothing to aim with): one line under it.
const ITEM_NOTES = {
  'Warp Stone': 'It fires on its own here: it teleports you out of the next enemy attack or blast, which then deals nothing.',
  Rebuttal: "Parries happen on their own here, against the front enemy's attacks . Walkers, the Mid-Boss, Shrines and Patrons can't be parried. A parry also stuns the attacker for 2.75s and it takes +25% damage meanwhile.",
  Counterspell: 'It works on its own here: it parries the next enemy curse or stomp, and blocks other crowd control half the time.',
  'Active Reload': 'Here the timing is hit on its own 70% of the time.',
  'Glass Cannon': 'Every kill counts here. The stacks stay on the hero between fights, and all of them are lost when it dies.',
  'Trophy Collector': 'Kills give the stacks here. They stay on the hero between fights, and all of them are lost when it dies.',
  'Eternal Gift': 'Here: every 15s of fighting on farm trips gives the hero a random permanent buff, kept for good.',
  'Stamina Mastery': 'There is no air jumping here: only its Stamina numbers count.',
};
// What an item does, the way the game's tooltip says it (tooltips.js): the always-on numbers, then each
// passive / active part
// with its text and numbers. Precision is ours (ITEM_PRECISION), so it joins the always-on numbers. Without a
// tooltip: the card's text and stats.
function itemLines(card) {
  const parts = tooltips.sections(card);
  if (!parts.length) return [itemText(card.Description), itemStats(card)].filter(Boolean);
  // not in the game's tooltip
  const ours = innateStats(card)
    .filter(([statKey]) => statKey === 'Precision' || statKey === 'HeadshotPrecision')
    .map(([statKey, statValue]) => `+${statValue} ${ITEM_STAT_TEXT[statKey][0]}`);
  const always = [...parts.filter((part) => part.type === 'innate').flatMap((part) => part.stats), ...ours];
  const lines = always.length ? [always.join(', ')] : [];
  for (const part of parts.filter((candidate) => candidate.type !== 'innate')) {
    const text = anyEnemy(itemText(part.text).replace(/\s*\n+\s*/g, ' '));
    lines.push(`**${part.type === 'active' ? 'Active' : 'Passive'}:** ${[text, part.stats.length && `(${part.stats.join(', ')})`].filter(Boolean).join(' ')}`);
  }
  if (ITEM_NOTES[card.Name]) lines.push(`*${ITEM_NOTES[card.Name]}*`);
  return lines;
}
// The short version for a dropdown: the always-on numbers, else the first part's numbers, else its text.
const itemSummary = (card) => {
  const parts = tooltips.sections(card);
  return parts.map((part) => part.stats.join(', ')).find(Boolean)
    || itemStats(card)
    || itemText(parts[0]?.text ?? card.Description).replace(/\*+/g, '');
};
// `picked` is the item chosen in the dropdown: its card is framed, its page (description, stats, price, souls
// left) is in the embed, and Buy confirms.
// Items are paid with the hero's own souls.
// `room`: Buy was pressed with a full build, so the screen asks which item to sell for it (no trip to the Sell tab).
async function shopView(member, record, tab = 'weapon', now = Date.now(), tier = 1, picked = null, room = false) {
  const balance = record.souls ?? 0;
  if (!SHOP_TABS[tab]) tab = 'weapon';
  tier = [1, 2, 3, 4].includes(Number(tier)) ? Number(tier) : 1;
  const owned = itemsOf(record.items);
  const held = SLOTS.flatMap((slot) => owned[slot]);
  const shopEmbed = embed()
    .setTitle(`Item Shop  -  ${SHOP_TABS[tab]}${SLOTS.includes(tab) ? `  -  ${fmt(TIER_PRICE[tier])}` : ''}`)
    .setImage('attachment://shop.jpg')
    .setThumbnail('attachment://thumb.png')
    .addFields({ name: `${record.hero}'s Souls`, value: fmt(balance), inline: true }, {
      name: 'Items',
      value: `${countItems(owned)} / ${MAX_ITEMS}`,
      inline: true,
    });
  // the price picked stays when the tab changes
  const components = [row(...Object.entries(SHOP_TABS).map(([key, label]) => new ButtonBuilder()
    .setCustomId(`${SHOPTAB_ID}:${member.id}:${key}:${tier}`)
    .setLabel(label)
    .setStyle(key === tab ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(key === tab)))];
  let pic;
  let buy = null;
  if (SLOTS.includes(tab)) {
    if (!POOL[tab].includes(picked) || itemByName(picked).Tier !== tier || !canBuy(record.hero, picked)) picked = null;
    const state = (name) => {
      const mine = held.includes(name);
      const holder = !mine && heldIn(name, owned);
      const { price, used } = priceFor(itemByName(name), owned);
      return {
        owned: mine,
        corrupted: record.corrupted?.name === name,
        inside: !!holder,
        upgrade: !mine && !holder && used.length > 0,
        poor: !mine && !holder && (price > balance || !canBuy(record.hero, name)),
        picked: name === picked,
      };
    };
    pic = await shopTab({ kind: tab, tier, names: POOL[tab], state });
    // ':price' keeps these apart from the tab button with the same tab and tier (Discord refuses duplicate ids)
    components.push(row(...[1, 2, 3, 4].map((tierNumber) => new ButtonBuilder()
      .setCustomId(`${SHOPTAB_ID}:${member.id}:${tab}:${tierNumber}:price`)
      .setLabel(fmt(TIER_PRICE[tierNumber]))
      .setStyle(tierNumber === tier ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(tierNumber === tier))));
    const names = POOL[tab].filter((itemName) => itemByName(itemName).Tier === tier && canBuy(record.hero, itemName));
    components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${ITEM_ID}:${member.id}:${tab}:${tier}`)
      .setPlaceholder(titleCase(`Buy a ${fmt(TIER_PRICE[tier])} souls item`))
      .addOptions(names.map((name) => ({
        label: name,
        value: name,
        default: name === picked,
        description: buyText(name, owned),
      })))));
    if (picked) {
      const card = itemByName(picked);
      const { price, used } = priceFor(card, owned);
      const holder = heldIn(picked, owned);
      const mine = held.includes(picked);
      const full = countItems(owned) - used.length >= MAX_ITEMS;
      // a full build sells one for it (buyItem counts the refund)
      const sale = full
        ? Math.max(
          0,
          ...held
            .filter((itemName) => !used.includes(itemName))
            .map((itemName) => sellPrice(itemByName(itemName), record.corrupted)),
        )
        : 0;
      const why = mine ? 'You already own this.' : holder ? `Already part of ${holder}.` : record.corrupted
        && used.includes(record.corrupted.name) ? `That would use up your corrupted ${record.corrupted.name}.`
        : price > balance + sale ? `You need ${fmt(price - balance - sale)} more souls.` : null;
      const lines = [`**${picked}**  -  ${card.Activation === 'Passive' ? 'Passive' : 'Active'}`, ...itemLines(card)];
      if (used.length) lines.push(titleCase(`Upgrades ${used.join(' + ')} for ${fmt(price)} souls, ${fmt(TIER_PRICE[tier] - price)} off.`));
      // full: what's left depends on the item sold
      lines.push(why
        ? `*${why}*`
        : titleCase(`Costs ${fmt(price)} souls.${full ? '' : ` You will have ${fmt(balance - price)} left.`}`));
      if (full && !why) lines.push(titleCase(room
        ? `Your build is full at ${MAX_ITEMS} Items. Choose an Item to sell for ${picked}.`
        : `Your build is full at ${MAX_ITEMS} Items. Buy asks which Item to sell for it.`));
      shopEmbed.setDescription(lines.join('\n'));
      if (full && !why && room) { // that item is sold for half its price and the new one takes its slot, in one go
        const sellable = held.filter((itemName) => !used.includes(itemName));
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${ROOM_ID}:${member.id}:${tab}:${tier}:${picked}`)
          .setPlaceholder(titleCase(`Sell an Item for ${picked}`))
          .addOptions(sellable.map((itemName) => ({
            label: itemName,
            value: itemName,
            description: titleCase(`Sells for ${fmt(sellPrice(itemByName(itemName), record.corrupted))} souls${record.corrupted?.name === itemName ? ', corrupted' : ''}`),
          })))));
      }
      buy = new ButtonBuilder()
        .setCustomId(`${BUY_ID}:${member.id}:${tab}:${tier}:${picked}`)
        .setLabel(`Buy: ${fmt(price)}`)
        .setStyle(ButtonStyle.Success)
        .setDisabled(!!why);
    }
  } else if (tab === 'broker') { // corrupt one owned tier 3 or 4 item (one per hero), only while he is open
    const open = brokerOpen(now) || !cooldownsOnNow();
    const choices = held.filter((itemName) => corruptible(itemByName(itemName)) && itemName !== record.legendary);
    const lines = [titleCase(brokerLine(now)), titleCase("Corrupting makes an item stronger, with one random drawback. It costs the item's price again, and a hero can have one."),
      titleCase('Each item below lists what corrupting it changes. The drawback is rolled when you corrupt it.')];
    if (record.corrupted) lines.push(titleCase(`${record.hero} already has a corrupted item. Sell it to corrupt another.`));
    shopEmbed.setDescription(lines.join('\n'));
    // what corrupting each item changes, the corrupted one with its drawback; Discord allows 6,000 characters in all
    let room = 5000 - lines.join('\n').length;
    for (const name of choices.slice(0, 20)) {
      const blockText = record.corrupted?.name === name
        ? corruptionBlock(record.corrupted)
        : (bonusLines(name).join('\n') || 'None Listed').slice(0, 1024);
      const field = {
        name: record.corrupted?.name === name
          ? `${name}: Corrupted`
          : `${name}  -  ${fmt(corruptPrice(itemByName(name)))} Souls`,
        value: blockText,
      };
      room -= field.name.length + field.value.length;
      if (room < 0) break;
      shopEmbed.addFields(field);
    }
    const can = open && !record.corrupted; // lit and corruptible; otherwise greyed
    pic = await brokerPage({
      open, timer: timeLeft(brokerOpen(now)
        ? brokerCloses(now) - now
        : brokerNext(now) - now), empty: titleCase('Corrupting needs a tier 3 or 4 item.'),
      cards: choices.map((name) => (record.corrupted?.name === name ? {
        name,
        state: { glow: BROKER, ribbon: 'CORRUPTED', note: drawbackText(record.corrupted), noteColor: BROKER },
      }
        : {
          name,
          state: can
            ? { glow: BROKER, ribbon: 'CORRUPT', note: `${fmt(corruptPrice(itemByName(name)))} Souls` }
            : { poor: true, note: `${fmt(corruptPrice(itemByName(name)))} Souls` },
        })),
    });
    if (open && !record.corrupted && choices.length) {
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${CORRUPT_ID}:${member.id}`)
        .setPlaceholder(titleCase('Corrupt an Item'))
        .addOptions(choices.map((name) => ({
          label: name,
          value: name,
          description: titleCase(`Costs ${fmt(corruptPrice(itemByName(name)))} souls`),
        })))));
    }
  } else { // sell: half the price back (a legendary can't be sold)
    const sellable = held.filter((name) => name !== record.legendary);
    pic = await listPage({
      title: 'Sell Items', line: titleCase('Items sell back for half of what they cost.'), accent: '#e4b20c',
      empty: titleCase(`${record.hero} has no items.`),
      cards: held.map((name) => ({
        name,
        state: name === record.legendary
          ? { note: "Can't Be Sold", noteColor: '#8f867b' }
          : {
            corrupted: record.corrupted?.name === name,
            note: `${fmt(sellPrice(itemByName(name), record.corrupted))} Souls`,
          },
      })),
    });
    if (sellable.length) {
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${SELL_ID}:${member.id}`)
        .setPlaceholder(titleCase('Sell an item back for half its price'))
        .addOptions(sellable.map((name) => ({
          label: name,
          value: name,
          description: titleCase(`Sells for ${fmt(sellPrice(itemByName(name), record.corrupted))} souls${record.corrupted?.name === name ? ', corrupted' : ''}`),
        })))));
    }
  }
  const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
  components.push(row(
    button(`${BACK_ID}:${member.id}`, 'Back'),
    button(`${HEROCARD_ID}:${member.id}`, 'Hero'),
    ...(buy ? [buy] : []),
  ));
  return {
    embeds: [shopEmbed],
    components,
    files: [
      soulsFile(),
      tab === 'broker' ? brokerPicture() : await heroPicture(record.hero),
      new AttachmentBuilder(pic, { name: 'shop.jpg' }),
    ],
  };
}
// A picture with its empty border cut off, on a square (the camp triangles sit small in their files; an
// author icon is only 24 px). Kept per file.
const trims = new Map();
async function trimmed(file) {
  if (!trims.has(file)) {
    const img = await loadImage(file);
    const probe = createCanvas(img.width, img.height);
    const context = probe.getContext('2d');
    context.drawImage(img, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, img.width, img.height);
    let [x0, y0, x1, y1] = [img.width, img.height, 0, 0];
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (pixels[(y * img.width + x) * 4
      + 3] > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const [width, height] = [Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)];
    const side = Math.max(width, height);
    const square = createCanvas(side, side);
    square.getContext('2d').drawImage(
      img,
      x0,
      y0,
      width,
      height,
      (side - width) / 2,
      (side - height) / 2,
      width,
      height,
    );
    trims.set(file, square.toBuffer('image/png'));
  }
  return trims.get(file);
}

module.exports = { itemText, itemLines, itemSummary, shopView, trimmed };
