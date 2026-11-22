// Rival offers, Legendary drops, and spending Souls on items, upgrades and imbues.
const { TARGETS, SIEGE, WAVES, WALKER_STEP, strengthen } = require('../targets');
const {
  progress, pointsSpent, TIER_COSTS, MAX_TIER, SLOTS, MAX_ITEMS, countItems, priceFor, heldIn, SLOT_OF,
  ITEM_POOL, canBuy, sellPrice, brokerOpen, brokerNext, corruptible, corruptPrice, rollDrawback,
} = require('../levels');
const { itemByName, effectValue } = require('../stats');
const { IMBUES, NO_ULT_IMBUE } = require('../items');
const { rollAnyBuff } = require('../buffs');
const { rankOf, FIRST: REBIRTH_FIRST } = require('../rebirth');
const { PAYOUT_SCALE } = require('../targets');
const { rollRival, rivalKit, duel, ENCOUNTER_CHANCE } = require('../encounter');
const { specialFor } = require('../haunts');
const {
  CAMP_SIZE, campFamilies, cooldownsActive, familyName, getFarmUser, hasHero, heroPart, logSouls, offers,
  savedPart, updateFarmUser, updateHero, walkersDown, who,
} = require('./records');
const { fightKit } = require('./fights');

// ---- encounters (the rules are in encounter.js) ----
// After a won fight (not the siege; a roam isn't a fight) a hero the member hasn't unlocked may show up: the
// offer is kept here, in memory, for
// OFFER_MS (the rival leaves after 5 minutes; a restart just ends it). With the testing switch (cooldowns
// off) every won fight brings one.
// A member can have several rivals waiting at once, one per result message (Oct 11: one offer per member
// meant each new rival sent the last one
// away early); each message's buttons name their own rival. A rival already waiting, or already unlocked,
// never shows up again.
const OFFER_MS = 5 * 60 * 1000;
// `${server:user id}:${rival}` -> the kit that rival will fight with (rolled when it shows up, so View Enemy
// Build shows the real one)
const rivalKits = new Map();
// The member's waiting rivals (the ones whose 5 minutes ran out are dropped).
function waiting(userId, now = Date.now()) {
  const mine = offers.get(who(userId)) ?? new Map();
  for (const [rival, until] of mine) if (until <= now) {
    mine.delete(rival);
    rivalKits.delete(`${who(userId)}:${rival}`);
  }
  if (mine.size) offers.set(who(userId), mine); else offers.delete(who(userId));
  return mine;
}
function meet(userId, record, run, rng = Math.random, now = Date.now()) {
  if (!run.won || run.siege) return null;
  const mine = waiting(userId, now);
  const rival = rollRival((name) => hasHero(record, name) || mine.has(name), rng, cooldownsActive() ? ENCOUNTER_CHANCE : 1);
  if (rival) {
    offers.set(who(userId), mine.set(rival, now + OFFER_MS));
    rivalKits.set(`${who(userId)}:${rival}`, rivalKit(fightKit(record), rng, rival));
  }
  return rival;
}
// Is `rival` still waiting for this member? Returns the rival, or null.
const offerFor = (userId, rival, now = Date.now()) => (waiting(userId, now).has(rival) ? rival : null);
const rivalKitOf = (userId, rival) => rivalKits.get(`${who(userId)}:${rival}`) ?? null;
// The 5 minutes start again when the fight's result is shown (the offer is made at Send, before the replay).
// Returns the rival, or null if it is gone.
function holdOffer(userId, rival, now = Date.now()) {
  if (!offerFor(userId, rival, now)) return null;
  waiting(userId, now).set(rival, now + OFFER_MS);
  return rival;
}
// Walk Away (or the 5 minutes ran out): that rival's offer is gone. Returns the rival if it was waiting, or null.
function walkAway(userId, rival, now = Date.now()) {
  const mine = waiting(userId, now);
  const was = mine.delete(rival) ? rival : null;
  rivalKits.delete(`${who(userId)}:${rival}`);
  if (!mine.size) offers.delete(who(userId));
  return was;
}
// Fight: the duel is played at once (like a trip) and a win unlocks the rival, at level 0 with nothing; a
// loss costs nothing but the Rejuvs it used (
// the member's Rejuvs work in a duel and are used up). Uses up the offer.
// Nothing else changes: no cooldown, souls, bridge buffs or item time. Returns { run } or { error: 'gone' |
// 'owned' | 'no-hero' }.
async function fightRival(userId, rival, { rng = Math.random, now = Date.now() } = {}) {
  const rolled = rivalKitOf(userId, rival);
  if (!walkAway(userId, rival, now)) return { error: 'gone' };
  const record = await getFarmUser(userId);
  if (!record.hero) return { error: 'no-hero' };
  if (hasHero(record, rival)) return { error: 'owned' }; // unlocked meanwhile (a token)
  const kit = fightKit(record);
  const run = duel(record.hero, kit, rival, rolled ?? rivalKit(kit, rng, rival), { rng, rejuvs: record.rejuvs });
  // the Rejuvs of the hero that duelled
  if (run.won || run.rejuvsUsed || Object.keys(run.kept).length) await updateHero(
    userId,
    record.hero,
    (heroRecord, rec) => {
      Object.assign(heroRecord.kept, run.kept);
      heroRecord.rejuvs = Math.max(0, heroRecord.rejuvs - run.rejuvsUsed);
      if (run.won && !hasHero(rec, rival)) rec.heroes[rival] = { earned: 0, tiers: {}, items: {} };
    },
  );
  return { run };
}
// What a fight's time does for the hero's items (inside its record update): a Golden Goose Egg grows by its
// souls per minute, and every 15 s of fight
// time with Eternal Gift is one of its permanent buffs (Oct 28: 15 s, "165s is kinda insane to get value
// from"; the game's is 2 s).
// The buffs found are put on the run (`gifts`) for the result.
const EGG = itemByName('Golden Goose Egg');
const GIFT = itemByName('Eternal Gift');
const GIFT_EVERY = 15;
function afterFight(record, run, rng = Math.random) {
  const held = Object.values(record.items).flat();
  if (held.includes(EGG.Name)) record.egg = (record.egg ?? 0)
    + (effectValue(EGG, 'BonusGoldPerMinute') * run.seconds) / 60;
  if (!held.includes(GIFT.Name)) return;
  record.giftTime = (record.giftTime ?? 0) + run.seconds;
  run.gifts = [];
  for (; record.giftTime >= GIFT_EVERY; record.giftTime -= GIFT_EVERY) {
    const key = rollAnyBuff(rng);
    record.gifts[key] = (record.gifts[key] ?? 0) + 1;
    run.gifts.push(key);
  }
}
// Puts another of the hero's legendaries in the legendary slot (at will). Returns { ok: true } or { error:
// 'no-hero' | 'missing' }.
const equipLegendary = (userId, name) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (!record.legendaries.includes(name)) return { error: 'missing' };
  record.legendary = name;
  return { ok: true };
});
// ---- the hero screen's two actions ----
// Puts an ability point into the next tier of ability `slot` (1-4). Returns { ok: true, tier } or { error:
// 'locked' | 'max' | 'points' | 'no-hero' }.
const upgradeAbility = (userId, slot) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  const levelInfo = progress(record.earned);
  const tier = record.tiers[slot] ?? 0;
  if (slot > levelInfo.unlocks) return { error: 'locked' };
  if (tier >= MAX_TIER) return { error: 'max' };
  if (levelInfo.points - pointsSpent(record.tiers) < TIER_COSTS[tier]) return { error: 'points' };
  record.tiers[slot] = tier + 1;
  return { ok: true, tier: tier + 1 };
});
// Buys one of ITEM_POOL with the hero's own souls (it sells back for half, sellItem). A hero carries 12 items
// of any kind (MAX_ITEMS).
// An item the member owns a component of costs the difference, and the component is used up (priceFor in levels.js).
// A component of an owned item can't be bought again (heldIn). Returns { ok: true, paid, used: [components]
// }, { error: 'inside', holder },
// { error: 'corrupted', item }, or { error: 'unknown' | 'no-hero' | 'owned' | 'full' | 'souls' | 'missing' }.
// `sell` (a full build asks which item to sell for the new one): that item is sold first (sellItem's rules,
// its refund counts
// towards the price), all in one go: nothing is sold unless the buy goes through. Then also { sold, refund }.
async function buyItem(userId, name, { sell = null } = {}) {
  const card = ITEM_POOL.includes(name) && itemByName(name);
  if (!card) return { error: 'unknown' };
  const slot = SLOT_OF[card.Slot];
  const sellCard = sell && itemByName(sell);
  let paid = null; // [hero, price, souls after]
  let refunded = null; // [hero, refund, souls after]
  const updateResult = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!canBuy(record.hero, name)) return { error: 'banned' };
    if (sell && !(sellCard && record.items[SLOT_OF[sellCard.Slot]]?.includes(sell))) return { error: 'missing' };
    // the build once `sell` is gone
    const items = sell
      ? Object.fromEntries(SLOTS.map((slotName) => [
        slotName,
        record.items[slotName].filter((itemName) => itemName !== sell),
      ]))
      : record.items;
    const refund = sell ? sellPrice(sellCard, record.corrupted) : 0;
    if (items[slot].includes(name)) return { error: 'owned' };
    const holder = heldIn(name, items);
    if (holder) return { error: 'inside', holder };
    const { price, used } = priceFor(card, items);
    // sell it first: an upgrade would lose the corruption
    if (record.corrupted && record.corrupted.name !== sell && used.includes(record.corrupted.name)) return {
      error: 'corrupted',
      item: record.corrupted.name,
    };
    if (countItems(items) - used.length >= MAX_ITEMS) return { error: 'full' };
    if (record.souls + refund < price) return { error: 'souls' };
    if (sell) { sellOut(record, sell, sellCard); refunded = [record.hero, refund, record.souls]; }
    record.souls -= price;
    for (const slotName of SLOTS) record.items[slotName] = record.items[slotName].filter((itemName) => !used.includes(itemName));
    for (const imbueSlot of used) delete record.imbues[imbueSlot];
    record.items[slot].push(name);
    if (IMBUES.includes(name)) record.imbues[name] = 1; // until the member picks (the shop asks right away)
    paid = [record.hero, price, record.souls];
    return {
      ok: true,
      paid: price,
      used,
      ...(IMBUES.includes(name) ? { imbue: true } : {}),
      ...(sell ? { sold: sell, refund } : {}),
    };
  });
  if (refunded) logSouls(userId, ...refunded.slice(0, 2), 'farm-shop', refunded[2]);
  if (paid) logSouls(userId, paid[0], -paid[1], 'farm-shop', paid[2]);
  return updateResult;
}
// Takes a sold item out of a hero's build (inside an update): its corruption, egg growth, kill stacks and
// imbue go with it; half its price back.
function sellOut(record, name, card) {
  const refund = sellPrice(card, record.corrupted);
  if (record.corrupted?.name === name) record.corrupted = null;
  if (name === EGG.Name) record.egg = 0; // an unhatched egg's growth goes with it
  delete record.kept[name]; // and Glass Cannon's / Trophy Collector's kill stacks
  delete record.imbues[name];
  const slot = SLOT_OF[card.Slot];
  record.items[slot] = record.items[slot].filter((itemName) => itemName !== name);
  record.souls += refund;
  return refund;
}
// Sells an item back for half its price (sellPrice), into the hero's own souls. A legendary is never in the
// 12 slots, so it can't be sold.
// Returns { ok: true, refund } or { error: 'no-hero' | 'missing' }.
async function sellItem(userId, name) {
  const card = itemByName(name);
  let paid = null;
  const sold = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    const slot = card && SLOT_OF[card.Slot];
    if (!slot || !record.items[slot].includes(name)) return { error: 'missing' };
    const refund = sellOut(record, name, card);
    paid = [record.hero, refund, record.souls];
    return { ok: true, refund };
  });
  if (paid) logSouls(userId, ...paid.slice(0, 2), 'farm-shop', paid[2]);
  return sold;
}
// ---- corruption, imbues and the egg ----
// The Broker corrupts one owned tier 3 or 4 item (one per hero) for its price again, while he is open
// (always, with the testing switch on).
// The drawback is rolled once and kept. Returns { ok: true, paid, drawback, amount } or { error: 'unknown' |
// 'closed' (opens) | 'no-hero' | 'missing' | 'one' (name) | 'souls' }.
async function corruptItem(userId, name, { now = Date.now(), rng = Math.random } = {}) {
  const card = itemByName(name);
  if (!corruptible(card)) return { error: 'unknown' };
  if (cooldownsActive() && !brokerOpen(now)) return { error: 'closed', opens: brokerNext(now) };
  const slot = SLOT_OF[card.Slot];
  const price = corruptPrice(card);
  const roll = rollDrawback(card, rng);
  let paid = null;
  const updateResult = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!record.items[slot].includes(name)) return { error: 'missing' };
    if (record.corrupted) return { error: 'one', name: record.corrupted.name };
    if (record.souls < price) return { error: 'souls' };
    record.souls -= price;
    record.corrupted = { name, ...roll };
    paid = [record.hero, price, record.souls];
    return { ok: true, paid: price, ...roll };
  });
  if (paid) logSouls(userId, paid[0], -paid[1], 'farm-shop', paid[2]);
  return updateResult;
}
// Points an owned imbue item at ability `slot` (1-4). Free, any time. Returns { ok: true } or { error:
// 'no-hero' | 'missing' | 'slot' }.
const setImbue = (userId, name, slot) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (!IMBUES.includes(name) || !Object.values(record.items).flat().includes(name)) return { error: 'missing' };
  // Echo Shard, Omnicharge Signet: non-ultimates only (the wiki)
  if (!(slot >= 1 && slot <= (NO_ULT_IMBUE.has(name) ? 3 : 4))) return { error: 'slot' };
  record.imbues[name] = slot;
  return { ok: true };
});
// Hatches the hero's Golden Goose Egg: it pays its 400 + what it grew, at the trip payout scale, into the
// hero's own souls, plus one random permanent buff per 80 souls it grew in
// fights (the card: "a permanent buff per 80 souls accrued"), and is used up. Returns { ok: true, souls,
// buffs: [keys] } or { error: 'no-hero' | 'missing' }.
async function hatchEgg(userId, rng = Math.random) {
  let paid = null;
  const updated = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!record.items.spirit.includes(EGG.Name)) return { error: 'missing' };
    const grown = record.egg ?? 0;
    const souls = Math.round((effectValue(EGG, 'StartingGold') + grown) * PAYOUT_SCALE);
    const buffs = Array.from(
      { length: Math.floor(grown / effectValue(EGG, 'BonusBuffsPerGold')) },
      () => rollAnyBuff(rng),
    );
    for (const buff of buffs) record.buffs[buff] = (record.buffs[buff] ?? 0) + 1;
    record.items.spirit = record.items.spirit.filter((itemName) => itemName !== EGG.Name);
    delete record.imbues[EGG.Name];
    record.egg = 0;
    record.souls += souls;
    paid = [record.hero, souls, record.souls];
    return { ok: true, souls, buffs };
  });
  if (paid?.[1]) logSouls(userId, ...paid.slice(0, 2), 'farm', paid[2]);
  return updated;
}
// What a target's fight is made of for this member (View Enemy Build): { sections: [{ label?, units }], note
// }. A camp's family is the one its screen showed;
// its traits are rolled when the fight starts, so they are not shown. Everything grows with the member's
// clears and a Walker with the Walkers down, like simulate.
function targetEnemies(record, key, { family, now = Date.now() } = {}) {
  const clears = record.clears?.[key] ?? 0;
  if (key === 'siege') return {
    sections: SIEGE.stages.map((stage) => ({
      label: stage.name,
      units: stage.enemies().map((enemyUnit) => strengthen(enemyUnit, clears, key)),
    })),
    note: 'Every stage is one fight, and your health carries over between them.',
  };
  if (key === 'waves') return {
    sections: [{ label: 'Wave 1', units: WAVES.stages[0].enemies() }],
    note: 'Each wave is stronger than the last.',
  };
  const size = CAMP_SIZE[key];
  const fam = size ? (campFamilies(key).includes(family) ? family : campFamilies(key)[0]) : null;
  const fallen = key === 'walker' ? walkersDown(record, now) : 0;
  const units = TARGETS[key].enemies().map((enemyUnit) => {
    if (fallen) enemyUnit.stats.maxHealth += WALKER_STEP * fallen;
    if (fam) {
      enemyUnit.stats.special = specialFor(fam, enemyUnit.name === 'Small Haunt');
      enemyUnit.name = `${familyName(fam)} (${enemyUnit.name.split(' ')[0]})`;
    }
    return strengthen(enemyUnit, clears, key);
  });
  return {
    sections: [{ units }],
    note: fam
      ? 'Every Haunt rolls a trait when the fight starts: Armored, Warded, Ironclad, Brittle or none. The trait moves its resists.'
      : null,
  };
}
// Rebirth (rebirth.js), inside a record update: `hero` cleared /farm descend on `ascension`. Counts only once
// the hero has won a siege, from Ascension 11, and
// only above its previous best. Returns { from, to } (ranks) when the rank rose, { locked: true } when a
// siege win is missing, else null.
function noteRebirth(record, hero, ascension) {
  if (ascension < REBIRTH_FIRST) return null;
  const heroRecord = record.hero === hero ? record : heroPart(record.heroes[hero]);
  if (!heroRecord.sieged) return { locked: true };
  if (ascension <= heroRecord.rebirth) return null;
  const from = rankOf(heroRecord.rebirth);
  heroRecord.rebirth = ascension;
  if (heroRecord !== record) record.heroes[hero] = savedPart(heroRecord);
  return { from, to: rankOf(ascension) };
}

module.exports = {
  OFFER_MS, meet, offerFor, rivalKitOf, holdOffer, walkAway, fightRival, EGG, afterFight, equipLegendary,
  upgradeAbility, buyItem, sellItem, corruptItem, setImbue, hatchEgg, targetEnemies, noteRebirth,
};
