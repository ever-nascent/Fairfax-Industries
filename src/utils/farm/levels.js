// Hero Farming: hero levels (boons), ability points and the 12 item slots.
// A hero levels up from the souls its trips have paid out (`earned` on the member's farm record), at the
// game's own thresholds (the wiki's
// Boon page) scaled by the same PAYOUT_SCALE as the payouts, so a level takes about as many trips as it takes
// a match's worth of farming.
// Each level is one boon (stats: heroStats `boons`). Ability unlocks and points follow the game's table.
const { PAYOUT_SCALE } = require('./targets');
const { ITEMS, LEGENDARIES, DRAWBACKS } = require('./stats');

// total souls (the game's scale) for level 0, 1, 2... 35. Level 0 is the 600 souls every player starts a match with.
const THRESHOLDS = [600, 800, 1100, 1500, 2000, 2600, 3200, 3800, 4500, 5200, 5900, 6600, 7400, 8200, 9000, 9800, 10700, 11600, 12500, 13400,
  14400, 15500, 16700, 18000, 19500, 21200, 23100, 25200, 27500, 30000, 32700, 35600, 38700, 42000, 45500, 49200];
const MAX_LEVEL = THRESHOLDS.length - 1;
const START = THRESHOLDS[0];
// levels 0, 2, 4 and 7 unlock an ability
const UNLOCKS = (level) => (level >= 7 ? 4 : level >= 4 ? 3 : level >= 2 ? 2 : 1);
// total ability points at a level (32 at the max)
const POINTS = (level) => (level >= 8 ? level - 3 : [0, 1, 1, 2, 2, 3, 4, 4][level]);
const TIER_COSTS = [1, 2, 5]; // points to buy tier 1, 2, 3 of an ability
const MAX_TIER = TIER_COSTS.length;

// Camps pay more as the hero levels. +3% per level (x2 at the max) is a placeholder, not final.
const CAMP_BONUS_PER_LEVEL = 0.03;
const campMultiplier = (level) => 1 + CAMP_BONUS_PER_LEVEL * level;

// Where a hero stands, from the souls its trips have earned.
// Returns { level, unlocks, points (total), into, needed (souls of this level, in earned-souls units), max }.
function progress(earned = 0) {
  const total = earned / PAYOUT_SCALE + START;
  let level = 0;
  while (level < MAX_LEVEL && total >= THRESHOLDS[level + 1]) level++;
  const max = level === MAX_LEVEL;
  return {
    level, unlocks: UNLOCKS(level), points: POINTS(level), max,
    into: max ? 1 : (total - THRESHOLDS[level]) * PAYOUT_SCALE,
    needed: max ? 1 : (THRESHOLDS[level + 1] - THRESHOLDS[level]) * PAYOUT_SCALE,
  };
}

// Points already put into abilities: tiers = { <slot>: tier 0-3 }.
const pointsSpent = (tiers = {}) =>
  Object.values(tiers).reduce((sum, tier) => sum
    + TIER_COSTS.slice(0, tier).reduce((total, addend) => total + addend, 0), 0);

// The level at which the nth ability unlocks (for "Unlocks at level N").
const unlockLevel = (slot) => [0, 0, 2, 4, 7][slot];

// ---- items: 12 slots for any mix of weapon, vitality and spirit items, like the game; wiki prices, paid
// from the server balance ----
// The pool is every shop item: each one's card is in fights (stats.js stats, items.js effects).
const SLOTS = ['weapon', 'vitality', 'spirit'];
const MAX_ITEMS = 12;
const countItems = (items) => SLOTS.reduce((total, slot) => total + (items[slot]?.length ?? 0), 0);
const SLOT_OF = { Weapon: 'weapon', Armor: 'vitality', Tech: 'spirit' }; // the wiki's slot names
const SELL_BACK = 0.5; // an item sells for half its price, like the game (changing a build costs souls)
// A corrupted item sells for half of what it cost: its price and the corruption's.
const sellPrice = (card, corrupted = null) =>
  Math.round(card.Cost * (corrupted?.name === card.Name ? 2 : 1) * SELL_BACK);
// in the wiki data but taken out of the game's shop (deadlock-api.com); the wiki's Tier 5 items are Street
// Brawl only, not in its data. Silencer was
// here Oct 2 - Oct 22 (disabled in the game then; back since, to sell it again).
const RETIRED = new Set();
const POOL = Object.fromEntries(SLOTS.map((slot) => [slot, ITEMS
  .filter((card) => SLOT_OF[card.Slot] === slot && card.Cost > 0 && !RETIRED.has(card.Name))
  .sort((left, right) => left.Tier - right.Tier || left.Cost - right.Cost || left.Name.localeCompare(right.Name))
  .map((card) => card.Name)]));
const ITEM_POOL = SLOTS.flatMap((slot) => POOL[slot]);
// Items a hero can't buy (the wiki: Deadman Danny can't buy Ricochet). Shop, buyItem, Descend's offers and a
// rival's kit all ask canBuy.
// Headshot Booster: neither can deal critical damage (the wiki)
const NO_BUY = { 'Deadman Danny': new Set(['Ricochet', 'Headshot Booster']), Graves: new Set(['Headshot Booster']) };
const canBuy = (hero, name) => !NO_BUY[hero]?.has(name);

// ---- corruption: The Broker corrupts one owned tier 3 or 4 item per hero, for its price again, while he is open ----
// Open 30 minutes every 3 hours (UTC: 00:00-00:30, 03:00-03:30...), the same for everyone.
const BROKER = { every: 3 * 3600 * 1000, open: 30 * 60 * 1000 };
const brokerOpen = (now = Date.now()) => now % BROKER.every < BROKER.open;
// when it next opens (now if open)
const brokerNext = (now = Date.now()) => (brokerOpen(now) ? now : now - (now % BROKER.every) + BROKER.every);
const brokerCloses = (now = Date.now()) => now - (now % BROKER.every) + BROKER.open;
const corruptible = (card) => !!card?.CorruptedUpgrades;
const corruptPrice = (card) => card.Cost;
// Items the wiki says can't roll a drawback of a kind (their own effect would undo it).
const NO_DRAWBACK = { 'Cursed Relic': ['cooldown'], 'Plated Armor': ['bulletResist'] };
// The one drawback: a random kind, a random amount in the item's tier range. Returns { drawback, amount }.
function rollDrawback(card, rng = Math.random) {
  const kinds = Object.keys(DRAWBACKS).filter((drawbackKind) => !NO_DRAWBACK[card.Name]?.includes(drawbackKind));
  const drawback = kinds[Math.floor(rng() * kinds.length)];
  const drawbackData = DRAWBACKS[drawback];
  const [lo, hi] = drawbackData.range[card.Tier >= 4 ? 1 : 0];
  const amount = drawbackData.whole ? lo + Math.floor(rng() * (hi - lo + 1)) : +(lo + rng() * (hi - lo)).toFixed(2);
  return { drawback, amount };
}

// Upgrade paths, like the game: an item's price includes its components, so a member who owns one pays the
// difference and the
// component is used up (its slot is the new item's). A held lower component counts even when an intermediate
// component is missing (for example,
// Compress Cooldown -> Transcendent Cooldown). priceFor gives { price, used: [component names owned] } for a
// member's items.
const BY_KEY = new Map(ITEMS.map((card) => [card.Key, card]));
const componentsOf = (card) => (card.Components ?? []).map((key) => BY_KEY.get(key)).filter(Boolean);
function priceFor(card, items) {
  const held = (component) => SLOTS.some((slot) => items[slot]?.includes(component.Name));
  const ownedComponent = (component) => (held(component)
    ? [component]
    : componentsOf(component).flatMap(ownedComponent));
  const used = componentsOf(card).flatMap(ownedComponent);
  return {
    price: card.Cost - used.reduce((sum, component) => sum + component.Cost, 0),
    used: used.map((component) => component.Name),
  };
}
// The owned item that already holds `name` as a component, at any depth (an upgrade keeps its components'
// stats, so a second copy is refused;
// ), or undefined.
const BY_NAME = new Map(ITEMS.map((component) => [component.Name, component]));
const builtFrom = (card, name) =>
  componentsOf(card).some((component) => component.Name === name || builtFrom(component, name));
function heldIn(name, items) {
  return SLOTS
    .flatMap((slot) => items[slot] ?? [])
    .find((owned) => BY_NAME.has(owned) && builtFrom(BY_NAME.get(owned), name));
}
// Whether two items are in one upgrade line (either is built from the other, at any depth): no build holds both.
const sameLine = (firstName, secondName) =>
  BY_NAME.has(firstName)
    && BY_NAME.has(secondName)
    && (builtFrom(BY_NAME.get(firstName), secondName) || builtFrom(BY_NAME.get(secondName), firstName));

// Legendaries: all 17 of the game's Tier 5 items (Street Brawl's) can drop. Every enemy killed in a fight the hero wins
// (a wave run: the waves it cleared) has a 0.5% chance; a legendary can't be sold.
// The legendary slot: a 13th slot of its own, not one of the 12, that shows once the hero has a legendary and
// always holds
// one (record `legendary`, the one equipped). Every legendary the hero gets is kept (`legendaries`, each at
// most once per hero), and the member
// can change which one is in the slot at will (play.js equipLegendary).
const LEGENDARY_CHANCE = 0.005;
const SIEGE_LEGENDARY_CHANCE = 0.05; // a won siege rolls this once instead of the per-kill chance
const LEGENDARY_NAMES = LEGENDARIES.map((card) => card.Name);
// The legendary `kills` kills bring (one roll of `chance` each), never one in `owned`, or null.
function rollLegendary(kills, rng = Math.random, owned = [], chance = LEGENDARY_CHANCE) {
  const pool = LEGENDARY_NAMES.filter((count) => !owned.includes(count));
  if (!pool.length) return null;
  for (let candidate = 0; candidate < kills; candidate++) if (rng() < chance) return pool[Math.floor(rng()
    * pool.length)];
  return null;
}

// A member's items as { weapon: [names], vitality: [...], spirit: [...] } (older records may hold a single
// name per slot).
const itemsOf = (items = {}) =>
  Object.fromEntries(SLOTS.map((slot) => [slot, [].concat(items[slot] ?? []).filter(Boolean)]));

module.exports = {
  THRESHOLDS, MAX_LEVEL, TIER_COSTS, MAX_TIER, SLOTS, MAX_ITEMS, countItems, priceFor, heldIn, sameLine,
  LEGENDARY_NAMES, rollLegendary, SIEGE_LEGENDARY_CHANCE, SLOT_OF, sellPrice, POOL, ITEM_POOL, canBuy,
  itemsOf,
  BROKER, brokerOpen, brokerNext, brokerCloses, corruptible, corruptPrice, rollDrawback,
  progress, pointsSpent, unlockLevel, campMultiplier, UNLOCKS, POINTS,
};
