// The hero pick, the home screen, and the hero screen with its level, abilities, stats and Items.
const path = require('node:path');
const { AttachmentBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { HEROES: HERO_DATA, ABILITIES, innateStats, effectValue } = require('../stats');
const { IMBUES, NO_ULT_IMBUE } = require('../items');
const { roster, heroInfo, buildHero } = require('../hero');
const {
  TARGETS, SIEGE, LANES, LANED, payout, CLEAR_CAP, clearsOf, clearPower, clearSouls,
} = require('../targets');
const { heroCard } = require('../heroCard');
const { corruptionBlock } = require('../corruption');
const {
  progress, pointsSpent, campMultiplier, TIER_COSTS, MAX_TIER, SLOTS, itemsOf, brokerOpen, brokerNext,
  brokerCloses,
} = require('../levels');
const { homeCard } = require('../homeCard');
const { rankOf, rankText, BONUS } = require('../rebirth');
const {
  MAX_REJUVS, cooldownSeconds, cooldownLeft, fightKit, hasHero, slotOf, lockedBy, EGG,
} = require('../play');
const { PAYOUT_SCALE } = require('../targets');
const { heroEmoji } = require('../../heroes');
const { fmt, rejuvIcon, titleCase } = require('../../format');
const {
  mapIcon, splitField, iconLine, abilityIcon, itemIcon, abilityOutOfFight, itemOutOfFight, stacksOf,
  heldItems, timed, shown,
} = require('../icons');
const {
  BACK_ID, HATCH_ID, HEROCARD_ID, HERO_ID, HOME_ORDER, ICONS, IMBUESET_ID, IMBUE_ID, LEGEND_ID, PICK_ID,
  SHOPMODE_ID, SWITCHTO_ID, SWITCH_ID, TARGET_ID, UNLOCK_ID, UPGRADE_ID, embed, every, heroPicture, heroText,
  nameOf, places, plural, row, slugOf, souls, soulsFile, statLines, status, timeLeft,
} = require('./shared');

// ---- hero pick ----
// No `selected`: the list of heroes. With one: that hero's stats and abilities and a Select button (nothing
// is saved until then).
// A member who already has a hero (`record`) gets the same screen for switching: each hero shows its level or
// its unlock price, and the
// button is Switch (any time) or Unlock (a Character Unlock Token).
async function pickView(member, selected = null, record = null, mode = 'switch') {
  const guild = member.guild;
  const names = roster();
  const switching = !!record?.hero;
  const levelOf = (heroName) =>
    progress(heroName === record.hero ? record.earned : record.heroes?.[heroName]?.earned).level;
  const tokens = record?.tokens ?? 0;
  // a picked hero decides which list the dropdowns show
  if (switching && selected) mode = hasHero(record, selected) ? 'switch' : 'unlock';
  // Switch lists unlocked heroes, Unlock the locked ones
  const pool = switching ? names.filter((heroName) => hasHero(record, heroName) === (mode === 'switch')) : names;
  const back = new ButtonBuilder()
    .setCustomId(`${BACK_ID}:${member.id}`)
    .setLabel('Back')
    .setStyle(ButtonStyle.Secondary);
  // a dropdown holds 25 options: a bigger roster is split A to Z over two of them
  const sorted = [...pool].sort((leftName, rightName) => leftName
    .replace(/^The /, '')
    .localeCompare(rightName.replace(/^The /, '')));
  const halves = pool.length <= 25
    ? [pool]
    : [sorted.slice(0, Math.ceil(sorted.length / 2)), sorted.slice(Math.ceil(sorted.length / 2))];
  const menus = !pool.length ? [] : halves.map((part, index) => new StringSelectMenuBuilder().setCustomId(`${HERO_ID}:${member.id}${index ? `:${index}` : ''}`)
    .setPlaceholder(halves.length > 1
      ? `${part[0]} to ${part.at(-1)}`
      : switching ? 'Choose a Hero' : 'Choose Your Hero')
    .addOptions(part.map((heroName) => ({
      label: heroName,
      value: heroName,
      emoji: heroEmoji(guild, slugOf(heroName)),
      default: heroName === selected,
    }))));
  const heroEmbed = embed();
  const files = [soulsFile()];
  const components = menus.map((menu) => row(menu));
  if (switching && !selected) {
    const unlock = mode === 'unlock';
    const locked = pool.map((heroName) => `${heroText(guild, heroName)}**${heroName}**  -  Locked`).join('\n');
    const noToken = '**You do not have a Character Unlock Token.** Win the Base Siege with a hero to earn one.';
    heroEmbed.setTitle(unlock ? 'Unlock Hero' : 'Switch Hero').setDescription(unlock
      ? (pool.length
        ? `${tokens > 0 ? `You have **${tokens}** Character Unlock Token${tokens === 1 ? '' : 's'}.\nSelect a Hero to Unlock with one of your Character Tokens.` : noToken}\n\n${locked}`
        : 'You have unlocked every hero.')
      : `Each hero keeps its own souls, level, abilities and items,\nand its own buffs, cooldowns and ${rejuvIcon()}Rejuvs.\n\n` +
        pool
          .map((heroName) => `${heroText(guild, heroName)}**${heroName}**  -  Level ${levelOf(heroName)}${heroName === record.hero ? '  -  Current Hero' : ''}`)
          .join('\n'),
    ).setFooter({ text: unlock ? tokenText(tokens) : 'Switching is free.' });
    if (unlock) { // the token in the corner, like its own screen
      heroEmbed.setThumbnail('attachment://token.png');
      files.push(new AttachmentBuilder(path.join(ICONS, 'unlock-token.png'), { name: 'token.png' }));
    }
    const unlockButton = new ButtonBuilder()
      .setCustomId(`${SWITCH_ID}:${member.id}:unlock`)
      .setLabel('Unlock Hero')
      .setStyle(ButtonStyle.Success);
    // Unlock Hero sits under the Switch Hero list, only while a hero is locked
    components.push(row(...(unlock || pool.length === names.length ? [back] : [unlockButton, back])));
  } else if (!selected) {
    heroEmbed.setTitle('Pick Your Hero').setDescription(
      'Pick the hero who farms for you. You gear them up and send them out,\nand they stay yours, so choose the one you want to run with.\n\n' +
      names
        .map((heroName) => `${heroText(guild, heroName)}**${heroName}**  -  ${fmt(HERO_DATA[heroName].MaxHealth)} HP  -  ${Math.round(HERO_DATA[heroName].Weapon.DPS)} DPS`)
        .join('\n'),
    ).setFooter({ text: 'Your first hero is free. More can be unlocked later.' });
  } else {
    const heroDetails = heroInfo(selected);
    const owned = switching && hasHero(record, selected);
    const current = switching && selected === record.hero;
    heroEmbed.setTitle(owned ? `${selected}  -  Level ${levelOf(selected)}` : selected)
      .setDescription(current
        ? `__${selected} is your current Hero.__`
        : owned
          ? `__Switch to ${selected}?__`
          : switching
            ? `__Unlock ${selected} with a Character Unlock Token?__`
            : `__Select ${selected} as your Hero?__`)
      .addFields(
        ...statLines(selected).map(([name, statValue]) => ({ name, value: statValue, inline: true })),
        {
          name: 'Abilities',
          value: heroDetails
            .map(([
              name,
              text,
            ], index) => `${[abilityIcon(name), `**${name}${index === 3 ? ', Ultimate' : ''}**`].filter(Boolean).join(' : ')}\n${text}`)
            .join('\n\n').slice(0, 1024),
        },
      )
      .setThumbnail('attachment://thumb.png')
      .setFooter({ text: current ? 'Pick another hero to switch or unlock.'
        : owned ? `Switching is free. ${selected} has its own souls, items and cooldowns.`
        : switching ? `Unlocking does not switch. ${selected} starts at level 0 with no souls or items. ${tokenText(tokens)}`
        : `Select to make ${selected} your hero. Your first hero is free.` });
    files.push(await heroPicture(selected));
    const button = (id, label, disabled = false) =>
      new ButtonBuilder()
        .setCustomId(`${id}:${member.id}:${selected}`)
        .setLabel(label)
        .setStyle(ButtonStyle.Success)
        .setDisabled(disabled);
    if (!switching) components.push(row(button(PICK_ID, 'Select')));
    else if (current) components.push(row(back));
    else if (owned) components.push(row(button(SWITCHTO_ID, 'Switch'), back));
    else components.push(row(button(UNLOCK_ID, 'Unlock Hero', tokens < 1), back));
  }
  return { embeds: [heroEmbed], components, files };
}
// ---- home ----
// A map emoji (icons.js) for a dropdown option ({ emoji }) or a button; nothing when the bot has none.
const emojiOf = (name) => {
  const icon = mapIcon(name);
  return icon ? { emoji: { id: icon.id, name: icon.name } } : {};
};
const withEmoji = (button, name) => {
  const icon = mapIcon(name);
  return icon ? button.setEmoji({ id: icon.id, name: icon.name }) : button;
};
const targetMenu = (userId, record, now, current) =>
  new StringSelectMenuBuilder()
    .setCustomId(`${TARGET_ID}:${userId}`)
    .setPlaceholder(`Choose Where to Send ${record.hero}`).addOptions(
    [...places().map(([key, lane]) => ({
      label: nameOf(
        key,
        lane,
      ), value: slotOf(
        key,
        lane,
      ), description: `${status(record, key, now, lane)}  -  ${every(cooldownSeconds(key))}`.slice(
        0,
        100,
      ), default: slotOf(key, lane) === current,
    // the shop opens from this dropdown
    })), {
      label: 'Item Shop',
      value: 'shop',
      description: 'Buy, sell and corrupt items',
      ...emojiOf('curiosity_shop'),
    }],
  );
// What a trip pays this member: camps pay more as their hero levels, every target as it has grown with their clears.
const payAmount = (key, record) => {
  const grown = clearSouls(record?.clears?.[key]);
  if (key === 'siege') return Math.round(payout(SIEGE.stages.reduce((total, st) => total + st.souls, 0)) * grown);
  const base = payout(TARGETS[key].souls) * grown;
  return Math.round(key.endsWith('-camp') ? base * campMultiplier(progress(record?.earned).level) : base);
};
// "Grown Stronger  -  45%  (3 / 10 clears)": how much tougher this member's clears have made the target.
const grownField = (key, record) => ({
  name: 'Grown Stronger',
  value: `${Math.round((clearPower(record.clears?.[key], key) - 1) * 100)}%, ${clearsOf(record.clears?.[key])} / ${CLEAR_CAP} clears`,
});
const payText = (key, record) => {
  if (key === 'roam') return 'Crates, Buffs and More';
  return souls(payAmount(key, record)) + (TARGETS[key]?.rejuv ? ` + ${rejuvIcon()}1 Rejuv` : '');
};
// The stats the hero fights with right now: base, its boons (level), items, permanent buffs and what its own
// abilities add
// (Abrams' Infernal Resilience: health and regen), so it is the very sheet a fight uses.
const currentStats = (record) => buildHero(record.hero, fightKit({ ...record, items: itemsOf(record.items) })).stats;
// The stacks a hero carries into its next fight: each ability's, then each item's, with what they give
// ("**Guided Owl:** 3 kills:
// +6 Spirit Power"). Empty when it has none.
const stackLines = (hero) => [
  ...hero.abilities.map((ability) => [ability.data.Name, ability.stackText?.()]),
  ...hero.items.map((heldItem) => [heldItem.name, heldItem.stackText?.()]),
]
  .filter(([, text]) => text).map(([name, text]) => `**${name}:** ${text}`);
// "3 Ready" or the wait until the first lane's wave run is back (waves are never locked).
const waveText = (record, now) => {
  const lefts = Object.keys(LANES).map((lane) => cooldownLeft(record, slotOf('waves', lane), now));
  const open = lefts.filter((cooldown) => cooldown <= 0).length;
  return open ? `${open} Ready` : timeLeft(Math.min(...lefts));
};
// One drawn card (homeCard.js) with every target; the dropdown below it still lists them with their cooldowns.
async function homeView(member, record, now = Date.now()) {
  const hero = record.hero;
  const day = new Date(now).toISOString().slice(0, 10);
  const tiles = HOME_ORDER.map((key) => {
    const left = cooldownLeft(record, key, now);
    const tile = { key, left, timeLeft: timeLeft(left) };
    if (LANED.has(key)) { // one tile for the three lanes: a pip per lane (lit = it can be fought now), and how many can
      const lanes = Object
        .keys(LANES)
        .map((lane) => ({
          lane,
          left: cooldownLeft(record, slotOf(key, lane), now),
          locked: !!lockedBy(record, key, lane, now),
        }));
      const open = lanes.filter((lane) => lane.left <= 0 && !lane.locked);
      tile.pips = lanes.map((lane) => ({ lane: lane.lane, on: lane.left <= 0 && !lane.locked }));
      tile.ready = open.length > 0;
      // none can be fought: "Locked" while a lane only waits on its Guardian, else the time until the first one is back
      tile.text = open.length
        ? `${open.length} Ready`
        : lanes.some((lane) => lane.left <= 0) ? 'Locked' : timeLeft(Math.min(...lanes.map((lane) => lane.left)));
    }
    // (its screen says how many Walkers are down)
    if (key === 'siege' && left <= 0 && lockedBy(record, 'siege', undefined, now)) {
      tile.ready = false;
      tile.text = 'Locked';
    }
    if (key === 'roam') tile.extra = 'Crates and Buffs';
    else tile.pay = payAmount(key, record);
    if (TARGETS[key]?.rejuv) tile.rejuv = true;
    return tile;
  });
  const card = await homeCard({ tiles, heldBridge: record.bridge ?? [], now, day });
  // no text but the hero's current stats (base plus the permanent buffs it has found)
  const st = currentStats(record);
  const heroEmbed = embed()
    .setTitle(`${hero}  -  Level ${progress(record.earned).level}`)
    .setImage('attachment://home.jpg')
    .setThumbnail('attachment://thumb.png')
    .addFields(
      { name: 'Health', value: fmt(Math.round(st.maxHealth)), inline: true },
      { name: 'Bullet Damage', value: `${+(st.bulletDamage * st.weaponDamageMult).toFixed(1)}`, inline: true },
      { name: 'Fire Rate', value: `${+st.fireRate.toFixed(2)}/s`, inline: true },
      { name: 'Ammo', value: `${st.clip}`, inline: true },
      { name: 'Spirit Power', value: `${+st.spirit.toFixed(1)}`, inline: true },
      { name: 'Cooldown Reduction', value: `${+(st.cdr * 100).toFixed(1)}%`, inline: true },
      { name: 'Rejuvs', value: `${rejuvIcon()}${record.rejuvs} / ${MAX_REJUVS}`, inline: true },
      // fills the empty slot beside Rejuvs; waves have no tile on the card
      { name: 'Waves', value: waveText(record, now), inline: true },
    );
  const heroButton = new ButtonBuilder()
    .setCustomId(`${HEROCARD_ID}:${member.id}`)
    .setLabel('Hero')
    .setStyle(ButtonStyle.Secondary);
  const buttons = [heroButton];
  if (roster().length > 1) buttons.push(new ButtonBuilder()
    .setCustomId(`${SWITCH_ID}:${member.id}`)
    .setLabel('Switch Hero')
    .setStyle(ButtonStyle.Secondary));
  return {
    embeds: [heroEmbed],
    components: [row(targetMenu(member.id, record, now)), row(...buttons)],
    files: [soulsFile(), await heroPicture(hero), new AttachmentBuilder(card, { name: 'home.jpg' })],
  };
}
// ---- the hero screen: level, abilities, stats and items ----
// The wiki's stat names on an item -> how to write one ("+210 Health").
const ITEM_STAT_TEXT = {
  BonusHealth: ['Health', ''], BonusHealthRegen: ['Health Regen', ''],
  BaseAttackDamagePercent: ['Weapon Damage', '%'], BonusFireRate: ['Fire Rate', '%'],
  BonusClipSizePercent: ['Ammo', '%'], BulletResist: ['Bullet Resist', '%'],
  TechResist: ['Spirit Resist', '%'], TechPower: ['Spirit Power', ''],
  SpiritPower: ['Spirit Power', ''], BulletLifestealPercent: ['Lifesteal', '%'],
  CooldownReduction: ['Cooldown Reduction', '%'], BonusAbilityDurationPercent: ['Ability Duration', '%'],
  OutOfCombatHealthRegen: ['Regen Out of Combat', ''],
  AbilityLifestealPercentHero: ['Spirit Lifesteal', '%'],
  AbilityLifestealPercentHeroPassive: ['Spirit Lifesteal', '%'],
  TechPowerPercent: ['Spirit Power', '%'], MaxHealthLossPercent: ['Max Health', '%'],
  NonPlayerBonusWeaponPower: ['Weapon Damage vs Camps', '%'],
  NonPlayerBulletResist: ['Bullet Resist vs Camps', '%'],
  BonusMoveSpeed: ['Move Speed', ' m/s'], BonusSprintSpeed: ['Sprint Speed', ' m/s'],
  TechRangeMultiplier: ['Ability Range', '%'], StatusResistancePercent: ['Debuff Resist', '%'],
  Stamina: ['Stamina', ''],
  BonusMeleeDamagePercent: ['Melee Damage', '%'], Precision: ['Precision', ''],
  HeadshotPrecision: ['Headshot Precision', ''], BonusAbilityCharges: ['Ability Charges', ''],
  ItemCooldownReduction: ['Item Cooldown Reduction', '%'], HealAmpCastPercent: ['Healing', '%'],
};
const itemStats = (card) =>
  innateStats(card)
    .filter(([statKey]) => ITEM_STAT_TEXT[statKey])
    .map(([
      statKey,
      statValue,
    ]) => `${statValue >= 0 ? '+' : ''}${+statValue.toFixed(2)}${ITEM_STAT_TEXT[statKey][1]} ${ITEM_STAT_TEXT[statKey][0]}`)
    .join(', ');
// What a hatched egg would give now: { souls, buffs } (play.js hatchEgg).
const eggWorth = (record) => ({
  souls: Math.round((effectValue(EGG, 'StartingGold') + (record.egg ?? 0)) * PAYOUT_SCALE),
  buffs: Math.floor((record.egg ?? 0) / effectValue(EGG, 'BonusBuffsPerGold')),
});
// "The Broker Is Open For 21 More Minutes" / "The Broker Opens In 2h 10m" (30 minutes every 3 hours, UTC).
const brokerLine = (now) => (brokerOpen(now)
  ? `The Broker is open for ${timeLeft(brokerCloses(now) - now)} more.`
  : `The Broker opens in ${timeLeft(brokerNext(now) - now)}.`);
// The hero card's stat panels (heroCard.js) from a stat sheet: the game's names for them on the HUD (his list, Oct 3).
const statsFor = (st) => {
  const pct = (fraction) => `${+(fraction * 100).toFixed(1)}%`;
  return {
    Health: fmt(Math.round(st.maxHealth)),
    'Bullet Damage': `${+(st.bulletDamage * st.weaponDamageMult).toFixed(1)}`,
    'Fire Rate': `${+st.fireRate.toFixed(2)}/s`,
    Ammo: `${st.clip}`, 'Spirit Power': `${+st.spirit.toFixed(1)}`, Lifesteal: st.spiritLifesteal
      ? `${pct(st.lifesteal)} / ${pct(st.spiritLifesteal)}`
      : pct(st.lifesteal), Precision: `${+st.precision.toFixed(1)}`,
    'Headshot Precision': `${st.noHeadshot ? 0 : +(st.headshot ?? st.precision).toFixed(1)}`,
    'Melee Armor': pct(st.meleeResist ?? 0),
    'Ability Cooldown': st.cdr ? `-${pct(st.cdr)}` : '0%', 'Ability Duration': `+${pct(st.durationMult - 1)}`,
    'Ability Range': `+${pct(st.rangeMult - 1)}`, 'Movement Speed': `${+st.moveSpeed.toFixed(1)} m/s`,
    'Health Regen': `${+st.healthRegen.toFixed(1)}/s`, 'Bullet Armor': pct(st.bulletResist),
    'Spirit Armor': pct(st.spiritResist),
  };
};
// mode: 'main' | 'imbue:<item>' (pick its ability). Buying, selling and the Broker are in the item shop (shopView).
// The souls shown are the hero's own.
async function heroView(member, record, mode = 'main') {
  const hero = record.hero;
  const levelInfo = progress(record.earned);
  const left = levelInfo.points - pointsSpent(record.tiers);
  const owned = itemsOf(record.items);
  const slots = Object.entries(HERO_DATA[hero].BoundAbilities).map(([slot, { Key }]) => ({
    slot: Number(slot), name: ABILITIES[Key].Name, tier: record.tiers?.[slot]
      ?? 0, locked: Number(slot) > levelInfo.unlocks,
  }));
  const stats = statsFor(currentStats(record));
  const card = await heroCard({
    hero,
    progress: levelInfo,
    pointsLeft: Math.max(0, left),
    abilities: slots,
    stats,
    items: owned,
    souls: record.souls ?? 0,
    corrupted: record.corrupted?.name,
    legendary: record.legendary ?? undefined,
    rebirth: rankOf(record.rebirth),
  });
  const heroEmbed = embed()
    .setTitle(`${hero}  -  Level ${levelInfo.level}`)
    .setImage('attachment://hero.jpg')
    .setThumbnail('attachment://thumb.png');
  // the 12 and the legendary slot
  const held = [...SLOTS.flatMap((slot) => owned[slot]), ...(record.legendary ? [record.legendary] : [])];
  const reborn = rankOf(record.rebirth);
  const notes = reborn
    ? [`**Rebirth: ${rankText(member.guild, reborn)}**  -  +${Math.round(BONUS * reborn * 100)}% Health, Weapon Damage and Spirit Power`]
    : [];
  const itemFields = []; // what the hero's items are doing, one field each
  const imbued = held.filter((itemName) => IMBUES.includes(itemName));
  const abilityName = (slot) => slots.find((ability) => ability.slot === slot)?.name ?? `Ability ${slot}`;
  if (imbued.length) itemFields.push({
    name: 'Imbued',
    value: imbued.map((itemName) => `> ${itemName}\nInto ${abilityName(record.imbues?.[itemName] ?? 1)}`).join('\n'),
  });
  if (held.includes(EGG.Name)) {
    const worth = eggWorth(record);
    itemFields.push({
      name: 'Golden Goose Egg',
      value: `Hatches for ${fmt(worth.souls)} souls\nand ${plural(worth.buffs, 'permanent buff')}`,
    });
  }
  const built = buildHero(hero, fightKit({ ...record, items: owned }));
  const stacks = stackLines(built);
  if (stacks.length) itemFields.push({ name: 'Stacks', value: stacks.join('\n').slice(0, 1024) });
  // Each ability and item with its icon: "Icon : Name : Stack N : Cooldown / Active"
  const kitFields = [
    ...splitField(
      'Abilities',
      built.abilities
        .filter((ability) => !ability.hidden)
        .map((ability) => iconLine(
          abilityIcon(ability.name),
          ability.name,
          stacksOf(ability),
          abilityOutOfFight(ability, slots.find((slot) => slot.slot === ability.slot)?.locked),
        )),
    ),
    // a plain passive is left out
    ...((fields) => (fields.length ? splitField('Items', fields) : []))(heldItems(built)
      .filter(([, heldItem]) => shown(heldItem))
      .map(([name, heldItem]) => iconLine(
        itemIcon(name),
        name,
        stacksOf(heldItem),
        timed(heldItem) ? itemOutOfFight(heldItem) : '',
      ))),
  ];
  const components = [];
  const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
  const [where, kind] = mode.split(':');
  if (where === 'imbue' && held.includes(kind)) { // which ability the item goes into (the member picks; free to change)
    notes.push(titleCase(`Choose the ability to imbue ${kind} into.`));
    components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${IMBUESET_ID}:${member.id}:${kind}`)
      .setPlaceholder(titleCase(`Imbue ${kind} into`))
      // Echo Shard, Omnicharge Signet: non-ultimates only (the wiki)
      .addOptions(slots
        .filter((ability) => !NO_ULT_IMBUE.has(kind) || ability.slot !== 4)
        .map((ability) => ({
          label: ability.name,
          value: String(ability.slot),
          default: (record.imbues?.[kind] ?? 1) === ability.slot,
          description: ability.slot === 4 ? 'Ultimate' : `Ability ${ability.slot}`,
        })))));
    components.push(row(button(`${SHOPMODE_ID}:${member.id}:off`, 'Done')));
  } else {
    const upgradable = slots.filter((ability) => !ability.locked && ability.tier < MAX_TIER);
    if (upgradable.length) {
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${UPGRADE_ID}:${member.id}`)
        .setPlaceholder(`Spend an Ability Point: ${Math.max(0, left)} Left`)
        .addOptions(upgradable.map((ability) => ({
          label: `${ability.name}  -  Tier ${ability.tier + 1}`,
          value: String(ability.slot),
          description: `Costs ${plural(TIER_COSTS[ability.tier], 'Ability Point')}`,
        })))));
    }
    const legends = record.legendaries ?? [];
    if (legends.length > 1) { // which of its legendaries is in the legendary slot (change it at will)
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${LEGEND_ID}:${member.id}`)
        .setPlaceholder('Change Your Legendary')
        .addOptions(legends.map((itemName) => ({
          label: itemName,
          value: itemName,
          default: itemName === record.legendary,
          description: itemName === record.legendary ? 'In the legendary slot' : 'Put it in the legendary slot',
        })))));
    }
    if (imbued.length) {
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${IMBUE_ID}:${member.id}`)
        .setPlaceholder('Change What an Item Is Imbued Into')
        .addOptions(imbued.map((itemName) => ({
          label: itemName,
          value: itemName,
          description: titleCase(`Imbued into ${abilityName(record.imbues?.[itemName] ?? 1)}`),
        })))));
    }
    const buttons = [
      button(`${BACK_ID}:${member.id}`, 'Back'),
      withEmoji(button(`${SHOPMODE_ID}:${member.id}:on`, 'Item Shop'), 'curiosity_shop'),
    ];
    if (held.includes(EGG.Name)) buttons.push(button(`${HATCH_ID}:${member.id}`, 'Hatch Egg'));
    components.push(row(...buttons));
  }
  if (notes.length) heroEmbed.setDescription(notes.join('\n'));
  heroEmbed.addFields(kitFields);
  if (itemFields.length) heroEmbed.addFields(itemFields.map((field) => ({ ...field, inline: true })));
  // the corrupted item on its own full-width field: its bonuses (before -> after), then its drawback
  if (record.corrupted) heroEmbed.addFields({
    name: `Corrupted: ${record.corrupted.name}`,
    value: corruptionBlock(record.corrupted),
  });
  return {
    embeds: [heroEmbed],
    components,
    files: [soulsFile(), await heroPicture(hero), new AttachmentBuilder(card, { name: 'hero.jpg' })],
  };
}
// How many Character Unlock Tokens a member holds, and where the next one comes from (the footer of the
// switch screens).
const tokenText = (count) => (count > 0
  ? `You have ${plural(count, 'Character Unlock Token')}.`
  : 'To earn a Hero Token, you must win the Base Siege.');

module.exports = {
  pickView, targetMenu, grownField, payText, stackLines, homeView, ITEM_STAT_TEXT, itemStats, brokerLine,
  statsFor, heroView,
};
