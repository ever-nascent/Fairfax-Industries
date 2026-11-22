// Event rooms: the Rest Stop, the crates, the Soul Urn, the Wounded Rival, the Dealer, the Patron's Favor and
// the Teleporter.
const { roster } = require('../hero');
const { ITEM_POOL, canBuy, SLOTS, heldIn, MAX_LEVEL } = require('../levels');
const { itemByName } = require('../stats');
const { BRIDGE, rollAnyBuff } = require('../buffs');
const {
  ALLY_FIGHTS, BREATHER, BREATHER_HEAL, CAPSULE, EVENT_KINDS, PATRON_GIFTS, REST_HEAL, ROOMS_PER_FLOOR,
  TELEPORT_TO, TINKER_CHANCE, URN_BUFFS, URN_ROOMS, dice, pick,
} = require('./tuning');
const { between } = require('./rooms');
const { otherPatron, patronOf, specOf, stallsLeft } = require('./doors');
const { corruptedOf, fragileOf, rivalKitFor } = require('./runHero');
const { NO_RUN_ITEMS, rollOffer } = require('./offers');
const { dropItem, fusedParts, plain } = require('./runChanges');

// These live in parts that also need this one, so each is looked up the first time it is called.
const visitAct = (...args) => require('./deals').visitAct(...args);

// ---- event rooms (pure, like the rest: on a run d) ----
// Passing one: +1 level, and (EVENT_PICK) the room's pick of 3 like a won room's, so an event never costs the
// run an item (Nov 4 sim, Ascension 20:
// without the pick, events made runs harder, 25% cleared against 32% with no events). `what` happened is kept
// on the run for the pick screen.
const EVENT_PICK = process.env.EVENT_PICK !== '0';
const passEvent = (descent, details, spec = specOf(descent)) => {
  // Ivy's Rescue: the Rest Stop she set the hero down in gives no Level and no pick
  if (descent.replay && spec.room < descent.replay.until) {
    descent.replayed = { room: spec.room, ...details };
    roomPassed(descent, spec.room);
    descent.room = spec.room + 1;
    return;
  }
  descent.level = Math.min(MAX_LEVEL, descent.level + 1);
  descent.event = { room: spec.room, ...details };
  if (EVENT_PICK && !spec.noPick) { descent.offer = rollOffer(descent, spec, 0); descent.phase = 'offer'; }
  roomPassed(descent, spec.room);
  descent.room = spec.room + 1;
};
// Every room passed (won, an event, a stall left, a rival fled) brings the Soul Urn a room closer: when its
// count runs out it is delivered for
// URN_BUFFS permanent buffs (kept as `delivered` for the screens).
function roomPassed(descent, room) {
  if (descent.doorway?.room < room) delete descent.doorway; // the Doorway closes once the run is past the room after it
  // Vyper's poison wears off a room at a time
  if (descent.venom && room > descent.venom.from && --descent.venom.left <= 0) delete descent.venom;
  // its floor's boss is beaten
  if (descent.lesson && room >= descent.lesson.floor * ROOMS_PER_FLOOR) delete descent.lesson;
  if (descent.capsule && room >= descent.capsule.back) releaseCapsule(descent, room);
  if (!descent.urn || --descent.urn.left > 0) return;
  const rng = dice(descent.seed, room, 'urn-delivered');
  const buffs = Array.from({ length: URN_BUFFS }, () => rollAnyBuff(rng));
  for (const key of buffs) descent.buffs[key] = (descent.buffs[key] ?? 0) + 1;
  descent.urn = null;
  descent.delivered = { room, buffs };
}
// Paradox's capsule comes back: the Item returns to its slot (or the legendary slot) with its state, its
// cooldown CAPSULE.perRoom shorter a room it was held
// (a legendary: a roll from CAPSULE.legendary, better or worse, whatever the time). `returned` is kept for
// the pick screen.
function releaseCapsule(descent, room) {
  const capsule = descent.capsule;
  delete descent.capsule;
  const rooms = capsule.back - capsule.from;
  const rng = dice(descent.seed, capsule.from, 'capsule-roll');
  const mult = capsule.legendary
    ? +(CAPSULE.legendary[0] + rng() * (CAPSULE.legendary[1] - CAPSULE.legendary[0])).toFixed(2)
    : Math.max(0.2, +(1 - CAPSULE.perRoom * rooms).toFixed(2));
  if (capsule.legendary) descent.legendary ??= capsule.item;
  else descent.items[capsule.slot].push(capsule.item);
  if (capsule.enhanced && !(descent.enhanced ??= []).includes(capsule.item)) descent.enhanced.push(capsule.item);
  if (capsule.fragile && !fragileOf(descent).includes(capsule.item)) (descent.fragile ??= []).push(capsule.item);
  if (capsule.corrupted) descent.corrupted = [...corruptedOf(descent), capsule.corrupted];
  (descent.itemCd ??= {})[capsule.item] = mult;
  descent.returned = { room, item: capsule.item, rooms, mult, legendary: !!capsule.legendary };
}
// The held items a rest stop can try to enhance: not yet enhanced, not Fragile, not corrupted, not the legendary.
// (an item with no enhanced bonuses has nothing to gain)
const tinkerables = (descent) =>
  [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))].filter((itemName) => !(descent.enhanced
    ?? []).includes(itemName)
    && !fragileOf(descent).includes(itemName)
    && !corruptedOf(descent).includes(itemName)
    && Object.keys(itemByName(itemName)?.PropertyUpgrades ?? {}).length > 0);
// The rest stop: 'rest' heals REST_HEAL, 'tinker' tries to enhance item `name` (TINKER_CHANCE, from the run's
// seed). Either way +1 level and on.
function restStop(descent, action, name) {
  if (descent.phase !== 'ready' || specOf(descent).kind !== 'rest') return { error: 'none' };
  if (action === 'tinker') {
    if (!tinkerables(descent).includes(name)) return { error: 'item' };
    const enhanced = dice(descent.seed, descent.room, 'tinker')() < TINKER_CHANCE;
    const replay = !!descent.replay && descent.room < descent.replay.until; // Ivy's Rescue: no Level
    if (enhanced) (descent.enhanced ??= []).push(name);
    passEvent(descent, { action, name, enhanced });
    return { ok: true, action, name, enhanced, replay };
  }
  const before = descent.health;
  const replay = !!descent.replay && descent.room < descent.replay.until;
  descent.health = Math.min(1, descent.health + REST_HEAL);
  passEvent(descent, { action: 'rest', healed: descent.health - before });
  return { ok: true, action: 'rest', healed: descent.health - before, replay };
}
// The quiet corner: the crates and the Golden Statue give one find (from the run's seed), then +1 level and on.
function breakCrates(descent) {
  if (descent.phase !== 'ready' || specOf(descent).kind !== 'breather') return { error: 'none' };
  const rng = dice(descent.seed, descent.room, 'breather');
  const roll = rng();
  const bridges = Object.keys(BRIDGE).filter((key) => !(descent.bridge ?? []).includes(key));
  let find;
  if (roll < BREATHER.buff) {
    const key = rollAnyBuff(rng);
    descent.buffs[key] = (descent.buffs[key] ?? 0) + 1;
    find = { kind: 'little', key };
  }
  else if (roll < BREATHER.buff + BREATHER.heal || !bridges.length) {
    const before = descent.health;
    descent.health = Math.min(1, descent.health + BREATHER_HEAL);
    find = { kind: 'heal', healed: descent.health - before };
  }
  else { const key = pick(bridges, rng); (descent.bridge ??= []).push(key); find = { kind: 'big', key }; }
  passEvent(descent, { action: 'break', find });
  return { ok: true, find };
}
// The Curiosity Dealer's trades: the held items he takes (not the legendary), and the 3 a tier up in the same
// slot a swap of `name` offers (from the seed).
// a fusion is not for sale; once each: a Violet replica is a second copy (dropdown values must differ)
const dealerItems = (descent) => [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))]
  .filter((itemName) => !fusedParts(descent).includes(itemName));
function swapChoices(descent, name) {
  const card = itemByName(name);
  if (!card || card.Tier >= 4) return [];
  const held = SLOTS.flatMap((slot) => descent.items[slot]);
  const pool = ITEM_POOL.filter((itemName) => {
    const otherCard = itemByName(itemName);
    return otherCard.Slot === card.Slot
      && otherCard.Tier === card.Tier + 1
      && !NO_RUN_ITEMS.has(itemName)
      && canBuy(descent.hero, itemName)
      && !held.includes(itemName)
      && !heldIn(itemName, descent.items);
  });
  const rng = dice(descent.seed, descent.room, 'dealer', name);
  const swaps = [];
  while (swaps.length < 3 && swaps.length < pool.length) {
    const itemName = pick(pool, rng);
    if (!swaps.includes(itemName)) swaps.push(itemName);
  }
  return swaps;
}
// Every other event's choice (pure, on a run d). 'leave' passes any event room. Returns { ok,... } or { error }.
function eventAct(descent, action, name) {
  const spec = specOf(descent);
  if (descent.phase !== 'ready'
    || !(EVENT_KINDS.includes(spec.kind) || spec.kind === 'visit' || spec.kind === 'rift')) return { error: 'none' };
  // leaving Infernus with an Item in his fire takes it back
  if (spec.kind === 'visit' && spec.deal === 'stoke' && action === 'leave') {
    if (descent.stoke?.n) return visitAct(descent, spec, 'done');
    delete descent.stoke;
  }
  if (spec.kind === 'visit' && action !== 'leave') return visitAct(descent, spec, action, name);
  if (spec.kind === 'rift' && action !== 'leave') return { error: 'none' }; // the Rift is fought (Fight) or walked past
  if (action === 'rest' || action === 'tinker') return restStop(descent, action, name);
  if (action === 'break') return breakCrates(descent);
  if (action === 'leave') {
    passEvent(
      descent,
      { action, kind: spec.kind, ...(spec.kind === 'visit' ? { hero: spec.hero, deal: spec.deal } : {}) },
    );
    delete descent.replicaPick;
    delete descent.upgradePick;
    delete descent.tinkerPick;
    delete descent.fusePick;
    return { ok: true, action, kind: spec.kind, ...(spec.hero ? { hero: spec.hero } : {}) };
  }
  if (spec.kind === 'urn' && action === 'urn') { // pick up the Soul Urn (one at a time)
    if (descent.urn) return { error: 'carrying' };
    const rooms = between(URN_ROOMS, dice(descent.seed, spec.room, 'urn'));
    passEvent(descent, { action, rooms });
    descent.urn = { left: rooms, from: spec.room }; // after passEvent: this room doesn't count
    return { ok: true, action, rooms };
  }
  // the rival joins for a random number of fights; its kit is set now
  if (spec.kind === 'wounded' && action === 'recruit') {
    if (descent.ally) return { error: 'ally' };
    const fights = between(ALLY_FIGHTS, dice(descent.seed, spec.room, 'ally'));
    descent.ally = { hero: spec.rival, kit: rivalKitFor(spec, descent), left: fights };
    passEvent(descent, { action, hero: spec.rival, fights });
    return { ok: true, action, hero: spec.rival, fights };
  }
  if (spec.kind === 'dealer' && (action === 'swap' || action === 'sell')) {
    const heldItem = plain(name); // (name may be Violet's copy)
    if (!dealerItems(descent).includes(heldItem)) return { error: 'item' };
    if (action === 'sell') { // sold for a full heal
      dropItem(descent, name);
      const healed = 1 - descent.health;
      descent.health = 1;
      passEvent(descent, { action, name: heldItem, healed });
      return { ok: true, action, name: heldItem, healed };
    }
    const choices = swapChoices(descent, heldItem);
    if (!choices.length) return { error: 'none-higher' };
    dropItem(descent, name);
    passEvent(descent, { action, name: heldItem });
    // the swap's 3 are the pick
    descent.offer = { kind: 'items', choices, enhanced: [], room: spec.room, roll: 0, dealer: heldItem };
    descent.phase = 'offer';
    return { ok: true, action, name: heldItem, choices };
  }
  // the other Patron's blessing, the member's pick of four
  if (spec.kind === 'patron' && PATRON_GIFTS.includes(action)) {
    const by = otherPatron(patronOf(descent) ?? 'archmother');
    if (action === 'bless') descent.blessing = by; // weaken the bottom's Patrons
    else if (action === 'heal') descent.health = 1;
    // EMPOWER more health, weapon damage and spirit power for the rest of the run (runKit)
    else if (action === 'empower') descent.empowered = by;
    else { // 'ally': it sends a hero to fight beside you, like a recruited rival
      if (descent.ally) return { error: 'ally' };
      const hero = pick(
        roster().filter((heroName) => heroName !== descent.hero),
        dice(descent.seed, spec.room, 'patron-ally'),
      );
      const fights = between(ALLY_FIGHTS, dice(descent.seed, spec.room, 'ally'));
      descent.ally = { hero, kit: rivalKitFor({ ...spec, rival: hero }, descent), left: fights };
      passEvent(descent, { action, by, hero, fights });
      return { ok: true, action, by, hero, fights };
    }
    passEvent(descent, { action, by });
    return { ok: true, action, by };
  }
  // lands in a random no-fight room, this same room number (the Urn's carrier can't, the wiki)
  if (spec.kind === 'teleporter' && action === 'step') {
    if (descent.urn) return { error: 'carrying' };
    const kind = pick(
      TELEPORT_TO.filter((kind) => kind !== 'broker' || stallsLeft(descent)),
      dice(descent.seed, spec.room, 'teleport'),
    );
    descent.teleported = { room: spec.room, kind };
    if (kind === 'broker' && descent.v >= 8) descent.stalls = (descent.stalls ?? 0) + 1;
    return { ok: true, action, kind };
  }
  return { error: 'none' };
}

module.exports = {
  passEvent, roomPassed, tinkerables, restStop, breakCrates, dealerItems, swapChoices, eventAct,
};
