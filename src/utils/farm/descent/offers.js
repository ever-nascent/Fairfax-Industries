// The picks after a room: Item, Buff and Legendary offers, and the Buff a won fight may turn up.
const path = require('node:path');
const { POOL, canBuy, SLOTS, SLOT_OF, priceFor, heldIn, sameLine, LEGENDARY_NAMES } = require('../levels');
const { itemByName } = require('../stats');
const { BUFFS, BRIDGE, rollAnyBuff } = require('../buffs');
const { ASSETS } = require('../../art');
const { UPGRADE_CHANCE, dice, floorOf, pick, rules, take } = require('./tuning');

// These live in parts that also need this one, so each is looked up the first time it is called.
const slotsUsed = (...args) => require('./runChanges').slotsUsed(...args);

// ---- offers ----
// Items that need souls or the farm record are left out of a run (the plan): souls items pay nothing here.
// Nov 2: Blood Tribute and Cursed Relic too, the two items that made every hero worse in a run
// (tools/descend-values.js: Blood Tribute's drain while
// hurt costs health that carries to the next room; Cursed Relic's own penalty outweighs cursing one enemy of
// a room of 3-6). Neither is part of an upgrade.
const NO_RUN_ITEMS = new Set([
  'Golden Goose Egg',
  'Trophy Collector',
  'Cultist Sacrifice',
  'Blood Tribute',
  'Cursed Relic',
]);
const NO_RUN_LEGENDARIES = new Set(['Eternal Gift']); // its permanent buffs come from fight time on the farm record
// The chance of each tier (1-4) in an item offer, by floor (the last row for every floor past it).
const TIER_WEIGHTS = [
  [60, 40, 0, 0],
  [20, 50, 30, 0],
  [5, 40, 45, 10],
  [0, 20, 50, 30],
  [0, 5, 45, 50],
  [0, 0, 35, 65],
];
const OFFER_ORDER = ['vitality', 'weapon', 'spirit']; // left, top, right of the pick screen, like Street Brawl's
// Offers lean towards what helps the hero (Nov 2; Brotato's and Isaac's character pools): an item is still
// drawn at random within its kind and tier, weighted
// by its place in that hero's measured values (tools/descend-values.js, assets/farm/descendValues.json): the
// best of the pool 1.1, the worst 0.1 + 1/n.
// A hero with no values yet draws evenly.
let VALUES = {};
try { VALUES = require(path.join(ASSETS, 'farm', 'descendValues.json')); } catch {}
function fitPick(options, hero, rng) {
  const itemValues = VALUES[hero];
  if (!itemValues || options.length < 2) return pick(options, rng);
  const ranked = [...options].sort((left, right) => (itemValues[left] ?? 0) - (itemValues[right] ?? 0));
  const weights = ranked.map((_, rank) => 0.1 + (rank + 1) / ranked.length);
  let roll = rng() * weights.reduce((total, addend) => total + addend, 0);
  return ranked[weights.findIndex((weight) => (roll -= weight) < 0)] ?? ranked.at(-1);
}
// 3 items, one of each kind, for room `room` cleared; `bonus` raises the tiers a floor (a beaten rival's stash).
function itemOffer(descent, rng, bonus = 0, room = descent.room) {
  const row = (floorIndex) => TIER_WEIGHTS[Math.max(0, Math.min(TIER_WEIGHTS.length - 1, floorIndex))];
  const at = floorOf(room) - 1 + bonus;
  // A5: half this floor's odds, half the floor before's
  const weights = rules(descent).slowFarm
    ? row(at).map((weight, tierIndex) => (weight + row(at - 1)[tierIndex]) / 2)
    : row(at);
  const top = weights.findLastIndex((weight) => weight > 0) + 1;
  const owned = SLOTS.flatMap((slot) => descent.items[slot]);
  const { maxItems } = rules(descent);
  const canOffer = (itemName) =>
    canBuy(descent.hero, itemName)
      && !NO_RUN_ITEMS.has(itemName)
      && !owned.includes(itemName)
      && !heldIn(itemName, descent.items);
  const tierRoll = () => {
    let roll = rng() * weights.reduce((total, addend) => total + addend, 0);
    return weights.findIndex((weight) => (roll -= weight) < 0) + 1 || top;
  };
  const choices = OFFER_ORDER.map((kind) => {
    const upgrades = POOL[kind].filter((itemName) => canOffer(itemName)
      && itemByName(itemName).Tier <= top
      && priceFor(itemByName(itemName), descent.items).used.length);
    if (upgrades.length && rng() < UPGRADE_CHANCE) return fitPick(upgrades, descent.hero, rng);
    const tier = tierRoll();
    for (const nearTier of [
      tier,
      ...[1, 2, 3, 4]
        .filter((otherTier) => otherTier !== tier)
        .sort((left, right) => Math.abs(left - tier) - Math.abs(right - tier)),
    ]) {
      const pool = POOL[kind].filter((itemName) => canOffer(itemName) && itemByName(itemName).Tier === nearTier);
      if (pool.length) return fitPick(pool, descent.hero, rng);
    }
    return null;
  }).filter(Boolean);
  const bonuses = {};
  choices.forEach((name, choiceIndex) => {
    const card = itemByName(name);
    const { used } = priceFor(card, descent.items);
    // a BONUS only comes with room left once the upgrade is in
    if (!used.length || slotsUsed(descent) - used.length + 1 >= maxItems) return;
    // never a part of the upgrade it comes with
    const pool = POOL[SLOT_OF[card.Slot]].filter((itemName) => canOffer(itemName)
      && !choices.includes(itemName)
      && itemByName(itemName).Tier < card.Tier
      && !sameLine(itemName, name));
    if (pool.length) bonuses[choiceIndex] = pick(pool, rng);
  });
  return { choices, bonuses };
}
// The reward for room `spec` just cleared: a boss gives 1 of 3 permanent buffs (or on odd floors from 3, 1 of
// 3 legendaries), a beaten rival any
// one of its own items (`theirs`: the kit it fought with), anything else 3 items.
function rollOffer(descent, spec, roll = 0, theirs = null) {
  if (spec.kind === 'rival' && theirs) {
    const owned = SLOTS.flatMap((slot) => descent.items[slot]);
    // an enhanced copy of an item you hold (not yet enhanced) is offered too: it replaces yours in place
    const upgradesMine = (itemName) =>
      owned.includes(itemName) && theirs.enhanced?.includes(itemName) && !descent.enhanced?.includes(itemName);
    const choices = [...new Set(theirs.items)].filter((itemName) => !NO_RUN_ITEMS.has(itemName)
      && (upgradesMine(itemName) || (!owned.includes(itemName) && !heldIn(itemName, descent.items))));
    // its enhanced items stay enhanced // none it can take: the usual 3, a tier up
    if (choices.length) return {
      kind: 'items',
      rival: spec.rival,
      theirs,
      choices,
      enhanced: choices.filter((itemName) => theirs.enhanced?.includes(itemName)),
      room: spec.room,
      roll,
    };
  }
  const rng = dice(descent.seed, spec.room, 'offer', roll, ...(spec.doorway ? ['doorway'] : []));
  const decorate = (offer) => {
    if (offer.kind === 'buffs') return offer;
    const { enhanced, enhancedStep } = rules(descent);
    offer.enhanced = offer.choices.filter(() => rng() < (descent.enhancedChance ?? enhanced));
    if (!offer.enhanced.length) descent.enhancedChance = Math.min(
      1,
      (descent.enhancedChance ?? enhanced) + enhancedStep,
    );
    // An upgrade of an enhanced held item shows as enhanced too (addItem carries it over).
    if (offer.kind === 'items') {
      const upgradesEnhancedItem = (itemName) => priceFor(itemByName(itemName), descent.items).used
        .some((usedName) => descent.enhanced?.includes(usedName));
      const newlyEnhanced = offer.choices
        .filter((itemName) => !offer.enhanced.includes(itemName) && upgradesEnhancedItem(itemName));
      offer.enhanced.push(...newlyEnhanced);
    }
    return offer;
  };
  if (spec.kind === 'boss') {
    const legends = LEGENDARY_NAMES.filter((itemName) => !NO_RUN_LEGENDARIES.has(itemName)
      && itemName !== descent.legendary);
    if (spec.floor >= 3 && spec.floor % 2 && legends.length >= 3) return decorate({
      kind: 'legendaries',
      choices: take(legends, 3, rng),
      room: spec.room,
      roll,
    });
    return { kind: 'buffs', choices: take(Object.keys(BUFFS), 3, rng), room: spec.room };
  }
  let { choices, bonuses } = itemOffer(descent, rng, spec.kind === 'rival' ? 1 : 0, spec.room);
  if (rules(descent).shortStock && choices.length > 2) {
    const droppedIndex = Math.floor(rng() * choices.length);
    bonuses = Object.fromEntries(Object
      .entries(bonuses)
      .filter(([choiceIndex]) => +choiceIndex !== droppedIndex)
      .map(([choiceIndex, bonus]) => [+choiceIndex > droppedIndex ? +choiceIndex - 1 : +choiceIndex, bonus]));
    choices = choices.filter((_, choiceIndex) => choiceIndex !== droppedIndex);
  }
  return decorate({ kind: 'items', choices, bonuses, room: spec.room, roll });
}
// A won fight or rival may uncover one buff. The room's drop stream is fixed by the run seed, even across restarts.
function rollFind(descent, spec) {
  if (spec.kind !== 'fight' && spec.kind !== 'rival') return null;
  const rng = dice(descent.seed, spec.room, 'drop', ...(spec.doorway ? ['doorway'] : []));
  const chance = rng();
  const { little, big } = rules(descent);
  if (chance < little) return { kind: 'little', key: rollAnyBuff(rng), room: spec.room };
  if (chance < little + big) {
    const available = Object.keys(BRIDGE).filter((key) => !(descent.bridge ?? []).includes(key));
    if (available.length) return { kind: 'big', key: pick(available, rng), room: spec.room };
  }
  return null;
}

module.exports = { NO_RUN_ITEMS, NO_RUN_LEGENDARIES, TIER_WEIGHTS, itemOffer, rollOffer, rollFind };
