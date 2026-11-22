// Hero Farming: a hero's fighting stats = the wiki's base stats + level boons + the items it holds.
// This file is the stats: the innate stat lines on the wiki's item cards (ITEM_STATS), and corruption (a
// corrupted item's card has the
// game's corrupted bonuses added, and the hero carries its one drawback). What an item does beyond its stats
// (procs, actives, buffs) is in items.js.
// Data comes from `npm run farm-data` (assets/farm/*.json)..
const path = require('node:path');
const { ASSETS } = require('../art');
const { applyBuffs, BRIDGE, KIT_BUFFS, stackResist } = require('./buffs');
const { PRECISION, HEADSHOT_BONUS } = require('./engine');
const { statMult } = require('./rebirth');

const load = (name) => require(path.join(ASSETS, 'farm', `${name}.json`));
const HEROES = load('heroes');
const ABILITIES = load('abilities');
const ITEMS = Object.values(load('items'));
const LEGENDARIES = Object.values(load('legendaries')); // Tier 5, never sold: they only drop (levels.js rollLegendary)

const itemByName = (name) => ITEMS.find((index) => index.Name.toLowerCase() === String(name).toLowerCase())
  ?? LEGENDARIES.find((index) => index.Name.toLowerCase() === String(name).toLowerCase());

// Precision on items ("add precision % increases to any item that you think should have precision, and add
// headshot precision to
// items that you personally think should have them"): flat points on the item's innate stats, written onto
// the loaded cards below so the shop
// pictures, the item pages and the stat sheet all see them. Two groups: the headshot items (Crippling
// Headshot +15 is the others
// "slightly", +5), and chosen defaults, the items whose bullet speed / zoom did nothing in fights (distance
// isn't a factor here), bigger for a higher
// tier. The base is 25 and a buff is 1. placeholder numbers apart from Crippling Headshot's.
// Oct 28: two stats, shown apart on the hero card: Precision (does the bullet land: spread pellets far away;
// chosen defaults, the bullet speed /
// zoom / range items and Lucky Shot) and Headshot Precision (the headshot chance in %; the headshot items,
// plus Sharpshooter's zoom).
// Oct 29: the headshot items give Headshot Precision only, and the most of it; an item with bullet velocity
// (its card's Bullet
// Velocity line) gives Precision, a lot (VELOCITY.precision a % of velocity: +10 for the usual +60%; +15
// until his "a bit" less), and some Headshot Precision, less than any
// headshot item (VELOCITY.headshot a %, at most VELOCITY.headshotMax). The fights have no bullet travel time,
// so this is what velocity does.
// the wiki writes distances "7m"
const numberOf = (amount) => (typeof amount === 'number' ? amount : parseFloat(amount) || 0);
const ITEM_PRECISION = { 'Long Range': 5, 'Lucky Shot': 5 }; // no bullet velocity; chosen defaults
// a set amount (none from velocity on top); Infinite Rounds 25, a legendary beats every headshot item
const ITEM_HEADSHOT = {
  'Crippling Headshot': 15,
  'Headshot Booster': 5,
  'Weakening Headshot': 5,
  Headhunter: 5,
  'Spirit Rend': 5,
  'Infinite Rounds': 25,
};
const VELOCITY = { precision: 1 / 6, headshot: 1 / 20, headshotMax: 4 }; // placeholders
const velocityOf = (card) => numberOf(Object
  .values(card)
  .filter((infoCard) => infoCard?.Type)
  .flatMap((infoCard) => [...(infoCard.Main ?? []), ...(infoCard.Alt ?? [])])
  .find((entry) => entry.Key === 'BonusBulletSpeedPercent')?.Value);
// Written (or rewritten) from the card's own velocity, so an enhanced / corrupted card with more velocity
// gets more Precision.
function setPrecision(card) {
  const innate = Object.values(card).find((infoCard) => infoCard?.Type === 'Innate');
  if (!innate) return;
  innate.Main = innate.Main.filter((entry) => entry.Key !== 'Precision' && entry.Key !== 'HeadshotPrecision');
  const velocity = velocityOf(card);
  const precision = (ITEM_PRECISION[card.Name] ?? 0) + Math.round(velocity * VELOCITY.precision);
  const headshot = ITEM_HEADSHOT[card.Name] ?? Math.min(VELOCITY.headshotMax, Math.round(velocity * VELOCITY.headshot));
  if (precision) innate.Main.push({
    Key: 'Precision',
    Value: precision,
    Label: 'Precision',
    Prefix: '{s:sign}',
    Postfix: '',
  });
  if (headshot) innate.Main.push({
    Key: 'HeadshotPrecision',
    Value: headshot,
    Label: 'Headshot Precision',
    Prefix: '{s:sign}',
    Postfix: '',
  });
}
for (const card of [...ITEMS, ...LEGENDARIES]) setPrecision(card);
// Innate item stat -> change to the stat sheet. Values are the wiki's: flat amounts, or percents (divided here).
// Anything not listed (zoom, bullet speed, gravity, footsteps, melee resist: nothing on a farm uses them) is ignored.
const ITEM_STATS = {
  BonusHealth: (stats, amount) => { stats.maxHealth += amount; },
  // Colossus: % more of the hero's own health
  BonusBaseHealth: (stats, amount) => { stats.baseHealthPct += amount / 100; },
  BonusHealthRegen: (stats, amount) => { stats.healthRegen += amount; },
  BaseAttackDamagePercent: (stats, amount) => { stats.weaponDamageMult += amount / 100; },
  // fire rate increases add up (the wiki); heroStats turns the sum into fireRate
  BonusFireRate: (stats, amount) => { stats.fireBonus += amount / 100; },
  BonusClipSizePercent: (stats, amount) => { stats.clip *= 1 + amount / 100; },
  // each resist takes its share of what the others let through
  BulletResist: (stats, amount) => { stats.bulletResist = stackResist(stats.bulletResist, amount / 100); },
  TechResist: (stats, amount) => { stats.spiritResist = stackResist(stats.spiritResist, amount / 100); },
  // only melee hits: bullet and spirit resist don't touch them
  MeleeResistPercent: (stats, amount) => { stats.meleeResist = stackResist(stats.meleeResist, amount / 100); },
  TechPower: (stats, amount) => { stats.spirit += amount; },
  SpiritPower: (stats, amount) => { stats.spirit += amount; },
  SpiritPowerInnate: (stats, amount) => { stats.spirit += amount; },
  // lifesteal stacks multiplicatively (the wiki), like resists
  BulletLifestealPercent: (stats, amount) => { stats.lifesteal = stackResist(stats.lifesteal, amount / 100); },
  CooldownReduction: (stats, amount) => { stats.cdr += amount / 100; },
  ItemCooldownReduction: (stats, amount) => { stats.itemCdr += amount / 100; },
  UltimateCooldownReduction: (stats, amount) => { stats.ultCdr += amount / 100; },
  BonusAbilityDurationPercent: (stats, amount) => { stats.durationMult += amount / 100; },
  // per second, after a few seconds without taking damage
  OutOfCombatHealthRegen: (stats, amount) => { stats.oocRegen += amount; },
  // heal from the damage its abilities and items deal
  AbilityLifestealPercentHero: (stats, amount) => {
    stats.spiritLifesteal = stackResist(stats.spiritLifesteal, amount / 100);
  },
  AbilityLifestealPercentHeroPassive: (stats, amount) => {
    stats.spiritLifesteal = stackResist(stats.spiritLifesteal, amount / 100);
  },
  TechPowerPercent: (stats, amount) => { stats.spiritMult += amount / 100; }, // % more spirit power
  MaxHealthLossPercent: (stats, amount) => { stats.healthMult += amount / 100; }, // Glass Cannon: -13
  // every farm enemy is an NPC; a rival hero is not, so a duel takes these back off (engine.js shotDamage /
  // damage; npcWeapon, npcBulletResist)
  NonPlayerBonusWeaponPower: (stats, amount) => {
    stats.weaponDamageMult += amount / 100;
    stats.npcWeapon += amount / 100;
  },
  NonPlayerBulletResist: (stats, amount) => {
    stats.bulletResist = stackResist(stats.bulletResist, amount / 100);
    stats.npcBulletResist = stackResist(stats.npcBulletResist, amount / 100);
  },
  // m/s: the chance to dodge a blast (engine.js DODGE)
  BonusMoveSpeed: (stats, amount) => { stats.moveSpeed += amount; },
  BonusSprintSpeed: (stats, amount) => { stats.moveSpeed += amount; }, // getting out of the way is a sprint
  // ability range: how far area abilities and items reach (engine.js near)
  TechRangeMultiplier: (stats, amount) => { stats.rangeMult += amount / 100; },
  // a slow on the hero is that much weaker (engine.js slowed)
  SlowResistancePercent: (stats, amount) => { stats.slowResist = stackResist(stats.slowResist, amount / 100); },
  // debuff resist: shortens an enemy blast's curse
  StatusResistancePercent: (stats, amount) => { stats.statusResist = stackResist(stats.statusResist, amount / 100); },
  InnateStatusResistancePercent: (stats, amount) => {
    stats.statusResist = stackResist(stats.statusResist, amount / 100);
  },
  HealAmpCastPercent: (stats, amount) => { stats.healAmp += amount / 100; },
  BonusMeleeDamagePercent: (stats, amount) => { stats.meleeDamage += amount / 100; },
  Stamina: (stats, amount) => { stats.stamina += amount; },
  StaminaCooldownReduction: (stats, amount) => { stats.staminaCdr += amount / 100; },
  SlideScale: (stats, amount) => { stats.slideScale += amount / 100; },
  // flat points (ITEM_PRECISION above, engine.js pelletChance)
  Precision: (stats, amount) => { stats.precision += amount; },
  // flat points, the headshot chance in % (ITEM_HEADSHOT above, engine.js headshotChance)
  HeadshotPrecision: (stats, amount) => { stats.headshot += amount; },
  BonusAttackRangePercent: (stats, amount) => { stats.attackRange += amount / 100; }, // pushes weapon falloff out
  // Golden Goose Egg: -15% damage dealt
  OutgoingDamagePenaltyPercent: (stats, amount) => { stats.damageDealt += amount / 100; },
  // charged abilities only (ability.js maxCharges)
  BonusAbilityCharges: (stats, amount) => { stats.bonusCharges += amount; },
  BonusSpiritForChargedAbilities: (stats, amount) => { stats.chargedSpirit += amount; },
  CooldownReductionOnChargedAbilities: (stats, amount) => { stats.chargedCdr += amount / 100; },
  CooldownBetweenChargeReduction: (stats, amount) => { stats.chargeGapCut += amount / 100; },
};

// Items whose Passive entry is plain stats, always on: item -> the keys of that entry to add like innate stats.
const PASSIVE_STATS = {
  'Superior Cooldown': ['CooldownReduction'], 'Transcendent Cooldown': ['CooldownReduction', 'ItemCooldownReduction'],
  'Greater Expansion': ['TechRangeMultiplier'], 'Superior Duration': ['BonusAbilityDurationPercent'],
  'Debuff Reducer': ['StatusResistancePercent'], 'Enduring Speed': ['SlowResistancePercent'],
  'Healing Booster': ['HealAmpCastPercent'], 'Heroic Aura': ['BulletResist'],
  // Mystic Conduit's aura, at full strength on its holder
  Witchmail: ['CooldownReduction'], 'Mystic Conduit': ['TechRangeMultiplier', 'CooldownReduction'],
};
// A number from an item's Passive / Active / other non-innate entries (the effect numbers).
function effectValue(card, key) {
  for (const infoCard of Object
    .keys(card)
    .filter((infoKey) => infoKey.startsWith('Info'))
    .map((infoKey) => card[infoKey])) {
    if (infoCard.Type === 'Innate') continue;
    const hit = [...infoCard.Main, ...infoCard.Alt].find((entry) => entry.Key === key);
    if (hit) return numberOf(hit.Value);
  }
  return numberOf(card.Other?.[key]?.Value);
}

// The innate stat lines of an item card: [[key, value],...].
function innateStats(card) {
  return Object.entries(card)
    .filter(([key, infoCard]) => key.startsWith('Info') && infoCard.Type === 'Innate')
    .flatMap(([, infoCard]) => [...infoCard.Main, ...infoCard.Alt])
    .filter((stats) => typeof stats.Value === 'number' || /^-?[\d.]+m$/.test(stats.Value)) // speeds are written "2.0m"
    .map((stats) => [stats.Key, parseFloat(stats.Value)]);
}

// ---- corruption (levels.js has the Broker) ----
// A corrupted item's card: the game's CorruptedUpgrades are added to the item's own numbers wherever the card
// has them (a cooldown change goes to the
// cooldown of its active, or of its proc for ProcCooldown); a key the card doesn't have becomes a new stat
// line. Kept per item name.
// Cached per card OBJECT, never per name (Nov 13, his report: "corrupting an Item should not remove its
// enhanced power"): a corrupted card is made from
// the enhanced one (and a fragile one from either), and a name-only key handed every later copy whichever
// version was built first.
const upgradedCards = new WeakMap(); // card object -> Map(field or 'fragile' -> the card made from it)
const madeFrom = (card, key) => upgradedCards.get(card)?.get(key);
const remember = (card, key, cardCopy) => {
  if (!upgradedCards.has(card)) upgradedCards.set(card, new Map());
  upgradedCards.get(card).set(key, cardCopy);
  return cardCopy;
};
function upgradedCard(card, field) {
  if (!card?.[field]) return card;
  if (madeFrom(card, field)) return madeFrom(card, field);
  const cardCopy = structuredClone(card);
  const infos = Object.keys(cardCopy).filter((key) => key.startsWith('Info')).map((key) => cardCopy[key]);
  for (const [key, delta] of Object.entries(card[field])) {
    const change = numberOf(delta);
    let found = false;
    for (const entry of infos
      .flatMap((infoCard) => [...infoCard.Main, ...infoCard.Alt])
      .concat(Object.values(cardCopy.Other ?? {}))) {
      if (entry.Key !== key) continue;
      entry.Value = typeof entry.Value === 'number' || entry.Value == null
        ? numberOf(entry.Value) + change
        : `${numberOf(entry.Value) + change}m`;
      found = true;
    }
    if (found) continue;
    if (key === 'AbilityCooldown' || key === 'ProcCooldown' || key === 'AbilityChargeUpTime') {
      const infoCard = key === 'ProcCooldown'
        ? infos.find((candidate) => candidate.Type !== 'Active' && candidate.Type !== 'Innate' && candidate.Cooldown)
        : infos.find((candidate) => candidate.Type === 'Active' && candidate.Cooldown)
          ?? infos.find((candidate) => candidate.Type !== 'Innate' && candidate.Cooldown);
      if (infoCard) { infoCard.Cooldown = Math.max(0.1, infoCard.Cooldown + change); continue; }
      if (cardCopy.Other?.AbilityCooldown) {
        cardCopy.Other.AbilityCooldown.Value = numberOf(cardCopy.Other.AbilityCooldown.Value) + change;
        continue;
      }
    }
    let innate = infos.find((index) => index.Type === 'Innate');
    if (!innate) { innate = { Type: 'Innate', Main: [], Alt: [] }; cardCopy.InfoCorrupted = innate; }
    innate.Alt.push({ Key: key, Value: change });
  }
  setPrecision(cardCopy);
  return remember(card, field, cardCopy);
}
const corruptCard = (card) => upgradedCard(card, 'CorruptedUpgrades');
const enhancedCard = (card) => upgradedCard(card, 'PropertyUpgrades');

// The one drawback a corrupted item carries (the wiki's list, by item tier: [low, high] for tier 3 and for
// tier 4). Rolled once (levels.js rollDrawback).
const DRAWBACKS = {
  cooldown: {
    name: 'Ability Cooldown', unit: '%', range: [[12, 15], [15, 20]],
    apply: (stats, amount) => { stats.cdr -= amount / 100; },
  },
  range: {
    name: 'Ability Range', unit: '%', range: [[17, 23], [22, 29]],
    apply: (stats, amount) => { stats.rangeMult -= amount / 100; },
  },
  duration: {
    name: 'Ability Duration', unit: '%', range: [[13, 18], [17, 23]],
    apply: (stats, amount) => { stats.durationMult -= amount / 100; },
  },
  spirit: {
    name: 'Spirit Power', unit: '', range: [[26, 35], [39, 52]],
    apply: (stats, amount) => { stats.spirit -= amount; },
  },
  stamina: {
    name: 'Stamina', unit: '', range: [[1, 2], [1, 2]], whole: true,
    apply: (stats, amount) => { stats.stamina -= amount; },
  },
  staminaRecovery: {
    name: 'Stamina Recovery', unit: '%', range: [[16, 24], [21, 28]],
    apply: (stats, amount) => { stats.staminaRegen -= amount / 100; },
  },
  moveSpeed: {
    name: 'Move Speed', unit: ' m/s', range: [[1.7, 2.3], [2.34, 3.16]],
    apply: (stats, amount) => { stats.moveSpeed -= amount; },
  },
  maxHealth: {
    name: 'Max Health', unit: '', range: [[298, 403], [468, 633]], whole: true,
    apply: (stats, amount) => { stats.maxHealth -= amount; },
  },
  bulletResist: {
    name: 'Bullet Resist', unit: '%', range: [[12, 17], [16, 21]],
    apply: (stats, amount) => { stats.bulletResist = stackResist(stats.bulletResist, -amount / 100); },
  },
  spiritResist: {
    name: 'Spirit Resist', unit: '%', range: [[12, 17], [16, 21]],
    apply: (stats, amount) => { stats.spiritResist = stackResist(stats.spiritResist, -amount / 100); },
  },
  weaponDamage: {
    name: 'Weapon Damage', unit: '%', range: [[34, 46], [47, 64]],
    apply: (stats, amount) => { stats.weaponDamageMult -= amount / 100; },
  },
  fireRate: {
    name: 'Fire Rate', unit: '%', range: [[22, 29], [26, 35]],
    apply: (stats, amount) => { stats.fireMult *= 1 - amount / 100; },
  },
};
const drawbackText = ({ drawback, amount }) =>
  `-${+amount.toFixed(2)}${DRAWBACKS[drawback].unit} ${DRAWBACKS[drawback].name}`;

// The card an item fights with: its corrupted card if it is the hero's corrupted item.
// `corrupted`: { name, drawback, amount }, null, or a list of them (a /farm descend run can carry several, a
// farm hero has one).
const corruptedList = (corrupted) => [].concat(corrupted ?? []);
// A Fragile Item (descent.js, the Broker's stall): the Broker's cracked gift, weaker until he mends it. Its
// innate stat lines (the
// numbers on the card's stat list) are scaled by FRAGILE; its passive and active effects are left alone.
// scale effect numbers too if this is too mild.
const FRAGILE = 0.7;
const FRAGILE_BREAK = 0.10; // a hero under this share of its health shatters its Fragile Items, mid-fight (hero.js)
function fragileCard(card) {
  if (!card) return card;
  if (madeFrom(card, 'fragile')) return madeFrom(card, 'fragile');
  const cardCopy = structuredClone(card);
  for (const infoCard of Object
    .keys(cardCopy)
    .filter((key) => key.startsWith('Info'))
    .map((key) => cardCopy[key])
    .filter((candidate) => candidate.Type === 'Innate')) {
    for (const entry of [...infoCard.Main, ...infoCard.Alt]) {
      if (typeof entry.Value === 'number') entry.Value *= FRAGILE;
      else if (/^-?[\d.]+m$/.test(entry.Value)) entry.Value = `${parseFloat(entry.Value) * FRAGILE}m`;
    }
  }
  return remember(card, 'fragile', cardCopy);
}
// A Tempered Item (Nov 13; descent.js, Infernus' Stoke the Fire): the opposite of a Fragile one. Each Stoke
// it survived adds TEMPERED to its innate
// stat lines (only the ones that help: a number above 0); its passive and active effects are left alone.
// `tempered`: { item name: Stokes }.
const TEMPERED = 0.15;
const temperedCards = new WeakMap();
function temperedCard(card, stokes) {
  if (!card || !stokes) return card;
  if (!temperedCards.has(card)) temperedCards.set(card, new Map());
  const made = temperedCards.get(card);
  if (made.has(stokes)) return made.get(stokes);
  const cardCopy = structuredClone(card);
  const scale = 1 + TEMPERED * stokes;
  for (const infoCard of Object
    .keys(cardCopy)
    .filter((key) => key.startsWith('Info'))
    .map((key) => cardCopy[key])
    .filter((candidate) => candidate.Type === 'Innate')) {
    for (const entry of [...infoCard.Main, ...infoCard.Alt]) {
      if (typeof entry.Value === 'number') { if (entry.Value > 0) entry.Value *= scale; }
      else if (/^[\d.]+m$/.test(entry.Value)) entry.Value = `${parseFloat(entry.Value) * scale}m`;
    }
  }
  made.set(stokes, cardCopy);
  return cardCopy;
}
const cardFor = (name, corrupted, enhanced = [], fragile = [], tempered = {}) => {
  let card = itemByName(name);
  if (enhanced.includes(name)) card = enhancedCard(card);
  if (fragile.includes(name)) card = fragileCard(card);
  return temperedCard(
    corruptedList(corrupted).some((corruption) => corruption.name === name) ? corruptCard(card) : card,
    tempered?.[name],
  );
};

// Guns that deal full damage at any distance: Graves' beam (the wiki: no falloff; its 17 m limit isn't
// simulated). The game data's
// falloff numbers for it only shape Essence Theft's build-up (heroes/graves.js).
const NO_FALLOFF = new Set(['Graves']);
// Pellets of a spread shot that always land: one of Rat King's two is perfectly accurate (the wiki); the
// other can miss like any shotgun pellet.
const SURE_PELLETS = { 'Rat King': 1 };

// Stat sheet for a wiki hero (an entry of heroes.json) with `boons` level-ups, a list of item names, the
// member's permanent
// buffs ({ key: count }, buffs.js) and its corrupted item ({ name, drawback, amount } | null).
function heroStats(hero, {
  boons = 0,
  items = [],
  buffs = {},
  bridge = [],
  corrupted = null,
  enhanced = [],
  fragile = [],
  tempered = {},
  rebirth = 0,
} = {}) {
  const weaponData = hero.Weapon;
  const ls = hero.LevelScaling || {};
  const stats = {
    maxHealth: hero.MaxHealth + (ls.MaxHealth || 0) * boons,
    healthRegen: hero.BaseHealthRegen || 0,
    bulletDamage: weaponData.BulletDamage + (ls.BulletDamage || 0) * boons, // per bullet
    // Drifter's 3 pellets deal one shot's damage however many hit (the wiki)
    pellets: weaponData.HitOnceAcrossAllBullets ? 1 : weaponData.BulletsPerShot,
    surePellets: SURE_PELLETS[hero.Name] ?? 0,
    fireRate: weaponData.RoundsPerSecond, // the final rate, set at the end from fireBonus and fireMult
    fireBonus: 0, // the sum of every fire rate increase (items, buffs, Warden's spirit)
    fireMult: 1, // decreases (a corrupted drawback) multiply
    clip: weaponData.ClipSize,
    reload: weaponData.ReloadTime,
    falloff: {
      start: weaponData.FalloffStartRange, end: weaponData.FalloffEndRange,
      startScale: weaponData.FalloffStartScale,
      endScale: NO_FALLOFF.has(hero.Name) ? weaponData.FalloffStartScale : weaponData.FalloffEndScale,
    },
    weaponDamageMult: 1,
    spirit: (ls.TechPower || 0) * boons,
    bulletResist: 0,
    meleeResist: 0,
    spiritResist: ((ls.TechResist || 0) * boons) / 100, // Kelvin: 0.625% a level (wiki)
    lifesteal: 0,
    spiritLifesteal: 0,
    // item -> the bonus weapon damage it gave (a fraction); spiritBy: item -> the spirit power (the Damage
    // Breakdown names them)
    weaponBy: {},
    spiritBy: {},
    lifestealBy: {}, // item -> how much of lifesteal / spiritLifesteal it gave (the Healing page names them)
    spiritLifestealBy: {},
    oocRegen: 0,
    spiritMult: 1,
    healthMult: 0,
    baseHealthPct: 0,
    cdr: 0,
    itemCdr: 0,
    ultCdr: 0,
    durationMult: 1,
    moveSpeed: hero.MaxMoveSpeed,
    rangeMult: 1,
    statusResist: 0,
    healAmp: 0,
    damageDealt: 0,
    heavyMelee: (hero.HeavyMeleeDamage || 0) + (ls.HeavyMeleeDamage || 0) * boons,
    // what an ability's "melee" scaling multiplies (Bebop's Uppercut and Grapple Arm)
    lightMelee: (hero.LightMeleeDamage || 0) + (ls.LightMeleeDamage || 0) * boons,
    meleeDamage: 0,
    stamina: hero.Stamina || 0,
    staminaCooldown: hero.StaminaCooldown || 5,
    staminaCdr: 0,
    staminaRegen: 0,
    slideScale: 0,
    attackRange: 0,
    precision: PRECISION.base, // flat points: above the base, more spread pellets landing (engine.js)
    // Headshot Precision: the headshot chance in % (engine.js headshotChance; apart from Precision)
    headshot: PRECISION.base,
    // a headshot's bonus bullet damage (engine.js HEADSHOT_BONUS)
    headshotBonus: HEADSHOT_BONUS + (hero.CritDamageBonusPercent || 0) / 100,
    // Graves: the wiki says she can't crit, her beam's data says it can // the wiki: Deadman Danny and Paige
    // can't headshot (for Danny)
    noHeadshot: hero.Weapon?.CanCrit === false || hero.Name === 'Graves',
    bonusCharges: 0,
    chargedSpirit: 0,
    chargedCdr: 0,
    chargeGapCut: 0,
    npcWeapon: 0,
    slowResist: 0,
    npcBulletResist: 0,
  };
  const baseHealth = stats.maxHealth;
  const levels = stats.spirit; // the spirit power the hero's own levels give
  for (const name of items) {
    const card = cardFor(name, corrupted, enhanced, fragile, tempered);
    if (!card) throw new Error(`Unknown item: ${name}`);
    const [bullet, spirit, weapon, power] = [
      stats.lifesteal,
      stats.spiritLifesteal,
      stats.weaponDamageMult,
      stats.spirit,
    ];
    for (const [key, statValue] of innateStats(card)) ITEM_STATS[key]?.(stats, statValue);
    for (const key of PASSIVE_STATS[name] ?? []) ITEM_STATS[key]?.(stats, effectValue(card, key));
    if (stats.lifesteal > bullet) stats.lifestealBy[name] = stats.lifesteal - bullet;
    if (stats.spiritLifesteal > spirit) stats.spiritLifestealBy[name] = stats.spiritLifesteal - spirit;
    if (stats.weaponDamageMult > weapon) stats.weaponBy[name] = stats.weaponDamageMult - weapon;
    if (stats.spirit > power) stats.spiritBy[name] = stats.spirit - power;
  }
  for (const corruption of corruptedList(corrupted)) if (items.includes(corruption.name)) DRAWBACKS[corruption.drawback]?.apply(stats, corruption.amount);
  applyBuffs(stats, buffs);
  for (const key of bridge) KIT_BUFFS[key]?.apply(stats); // the bridge buffs, and the Soul Urn's carrier (buffs.js)
  const reborn = statMult(rebirth); // Rebirth (rebirth.js): a permanent bonus to health, weapon damage and spirit power
  stats.weaponDamageMult *= reborn;
  stats.spiritMult *= reborn;
  stats.spirit *= stats.spiritMult;
  for (const name of Object.keys(stats.spiritBy)) stats.spiritBy[name] *= stats.spiritMult;
  if (levels > 0) stats.spiritBy.Levels = levels * stats.spiritMult;
  stats.maxHealth = Math.max(1, (stats.maxHealth + baseHealth * stats.baseHealthPct) * (1 + stats.healthMult) * reborn);
  // Grey Talon: +0.08 bullet damage and a little move speed per spirit power (wiki)
  stats.bulletDamage += (hero.SpiritScaling?.BulletDamage || 0) * stats.spirit;
  // sprint speed counts like move speed (Wraith: 0.05 a point)
  stats.moveSpeed += ((hero.SpiritScaling?.MaxMoveSpeed || 0) + (hero.SpiritScaling?.SprintSpeed || 0)) * stats.spirit;
  // Victor: 0.08 a second per spirit power (wiki)
  stats.healthRegen += (hero.SpiritScaling?.BaseHealthRegen || 0) * stats.spirit;
  // Warden: 0.21% fire rate per spirit power (wiki)
  stats.fireBonus += ((hero.SpiritScaling?.FireRate || 0) * stats.spirit) / 100;
  stats.fireRate = weaponData.RoundsPerSecond * (1 + stats.fireBonus) * stats.fireMult;
  // Venator: 0.12% of each per spirit power (wiki)
  for (const [
    key,
    stat,
  ] of [['BulletResist', 'bulletResist'], ['TechResist', 'spiritResist']]) stats[stat] = stackResist(
    stats[stat],
    ((hero.SpiritScaling?.[key] || 0) * stats.spirit) / 100,
  );
  // the wiki (Extended Magazine): the ammo a percentage adds is rounded up (1e-9 keeps 10 x 1.3 at 13)
  stats.clip = Math.ceil(stats.clip - 1e-9);
  // Haze: +0.5 rounds per spirit power (wiki)
  stats.clip = Math.floor(stats.clip + (hero.SpiritScaling?.ClipSize || 0) * stats.spirit);
  // shell by shell (Abrams): a pause, then ReloadTime for every round
  if (weaponData.ReloadSingle) stats.reload = weaponData.ReloadDelay + weaponData.ReloadTime * stats.clip;
  return stats;
}

module.exports = {
  HEROES,
  ABILITIES,
  ITEMS,
  LEGENDARIES,
  itemByName,
  innateStats,
  heroStats,
  ITEM_STATS,
  effectValue,
  corruptCard,
  enhancedCard,
  fragileCard,
  FRAGILE,
  FRAGILE_BREAK,
  TEMPERED,
  temperedCard,
  cardFor,
  DRAWBACKS,
  drawbackText,
};
