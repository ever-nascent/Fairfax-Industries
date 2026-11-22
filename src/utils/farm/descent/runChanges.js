// What changes a run: gaining and losing Items, taking, skipping and rerolling a pick, spending points, and
// winning a room.
const {
  SLOTS, SLOT_OF, countItems, priceFor, TIER_COSTS, MAX_TIER, MAX_LEVEL, UNLOCKS,
} = require('../levels');
const { itemByName } = require('../stats');
const { rollAnyBuff } = require('../buffs');
const { IMBUES, NO_ULT_IMBUE } = require('../items');
const { ALLY_FIGHTS, LEGEND_SKIP_BUFFS, ROOMS_PER_FLOOR, dice, rules } = require('./tuning');
const { between } = require('./rooms');
const { specOf } = require('./doors');
const { corruptedOf, fragileOf, pointsLeft } = require('./runHero');
const { afterMinions, lend, shatterAfter } = require('./minions');
const { rollFind, rollOffer } = require('./offers');

// These live in parts that also need this one, so each is looked up the first time it is called.
const roomPassed = (...args) => require('./events').roomPassed(...args);

// ---- the run's changes (pure: on a run d, inside a record update or in the simulations) ----
// One copy of `name` leaves the build (`all`: every copy). Violet's replica is the only way to hold two:
// while a copy stays, its
// state (Enhanced, Fragile, imbue, stacks) stays too, and only the leaving copy's corruption goes.
// A give-up dropdown names Violet's copy as '<item> (Replica)': dropping that takes her copy (its paint)
// instead of the original.
const REPLICA = ' (Replica)';
const plain = (itemName) => (itemName?.endsWith(REPLICA) ? itemName.slice(0, -REPLICA.length) : itemName);
// Victor's fusions: `d.fused` = pairs of held Items stitched into one. Both stay in the build and both work;
// the pair takes one slot
// (`slotsUsed`) and the picture shows them as one. Losing a part ends the fusion (the other stays on its own).
const fusedOf = (descent) => descent.fused ?? [];
// the capsule keeps its Item's slot
const slotsUsed = (descent) =>
  countItems(descent.items) - fusedOf(descent).length + (descent.capsule && !descent.capsule.legendary ? 1 : 0);
const fusedParts = (descent) => fusedOf(descent).flat();
// a fusion's chance is this minus 10% per tier of the two Items (Tier 1 + 1 = 90%, Tier 4 + 4 = 30%); a
// placeholder
const FUSE_CHANCE = 1.1;
const fuseChance = (firstItem, secondItem) =>
  Math.max(0.2, FUSE_CHANCE - 0.1 * (tierOf(firstItem) + tierOf(secondItem)));
function dropItem(descent, name, all = false) {
  const replica = name.endsWith(REPLICA);
  name = plain(name);
  const slot = SLOTS.find((eachSlot) => descent.items[eachSlot].includes(name));
  if (slot && all) descent.items[slot] = descent.items[slot].filter((itemName) => itemName !== name);
  else if (slot) descent.items[slot].splice(descent.items[slot].indexOf(name), 1);
  if (slot && descent.items[slot].includes(name)) {
    const corruptions = corruptedOf(descent);
    if (corruptions.filter((corruption) => corruption.name === name).length > 1) {
      corruptions.splice(corruptions.findIndex((corruption) => corruption.name === name), 1);
      descent.corrupted = corruptions;
    }
    if (replica && descent.replicas?.includes(name)) descent.replicas.splice(descent.replicas.indexOf(name), 1);
    return;
  }
  delete descent.imbues[name];
  delete descent.kept[name];
  if (descent.itemCd) delete descent.itemCd[name];
  // the fusion ends, the other part stays
  if (descent.fused) {
    descent.fused = descent.fused.filter((pair) => !pair.includes(name));
    if (!descent.fused.length) delete descent.fused;
  }
  if (descent.replicas) descent.replicas = descent.replicas.filter((itemName) => itemName !== name);
  descent.enhanced = (descent.enhanced ?? []).filter((itemName) => itemName !== name);
  if (descent.tempered) delete descent.tempered[name];
  // an upgrade (or a swap) of a Fragile Item loses its chance of a free mend
  descent.fragile = fragileOf(descent).filter((itemName) => itemName !== name);
  // an upgrade (or a swap) loses the corruption, like selling it on the farm
  if (descent.corrupted) descent.corrupted = corruptedOf(descent).filter((corruption) => corruption.name !== name);
}
// An Item given up to make room: a fused part takes its partner with it (the pair held one slot, so one part
// alone would free none).
function giveUp(descent, name) {
  const partner = fusedOf(descent)
    .find((pair) => pair.includes(plain(name)))
    ?.find((itemName) => itemName !== plain(name));
  dropItem(descent, name);
  if (partner) dropItem(descent, partner);
}
// Puts item `name` in the build: an upgrade of a held item replaces it in place; with 12 items anything else
// needs `replace` (lost, no sell-back).
// Returns { ok: true, used: [components replaced], replaced } or { error: 'full' | 'missing' }.
function addItem(descent, name, replace = null, enhanced = false) {
  const card = itemByName(name);
  const { used } = priceFor(card, descent.items);
  // an upgrade of an enhanced item stays enhanced
  if (used.some((usedName) => descent.enhanced?.includes(usedName))) enhanced = true;
  let replaced = null;
  // the enhanced copy of a held item: yours becomes enhanced, nothing added
  if (enhanced && SLOTS.some((slot) => descent.items[slot].includes(name))) {
    if (!(descent.enhanced ??= []).includes(name)) descent.enhanced.push(name);
    return { ok: true, used: [], replaced, enhancedHeld: true };
  }
  if (!used.length && slotsUsed(descent) >= rules(descent).maxItems) {
    if (!replace) return { error: 'full' };
    if (!SLOTS.some((slot) => descent.items[slot].includes(plain(replace)))) return { error: 'missing' };
    giveUp(descent, replace);
    replaced = plain(replace);
  }
  // an upgrade of a fused part takes its place in the fusion (both parts used up: the fusion is gone)
  const touched = fusedOf(descent).filter((pair) => pair.some((usedName) => used.includes(usedName)));
  // an upgrade of a Tempered Item keeps its temper
  const heat = Math.max(0, ...used.map((usedName) => descent.tempered?.[usedName] ?? 0));
  for (const usedName of used) dropItem(descent, usedName);
  descent.items[SLOT_OF[card.Slot]].push(name);
  if (heat) (descent.tempered ??= {})[name] = Math.max(heat, descent.tempered?.[name] ?? 0);
  for (const pair of touched) {
    const rest = pair.filter((usedName) => !used.includes(usedName));
    if (rest.length === 1) (descent.fused ??= []).push([rest[0], name]);
  }
  if (enhanced && !(descent.enhanced ??= []).includes(name)) descent.enhanced.push(name);
  // An imbue item is not useful until its owner chooses the ability. The pick screen
  // holds the run here instead of silently putting every item into ability one.
  return { ok: true, used, replaced };
}
function beginImbues(descent, names) {
  const imbues = names.filter((itemName) => IMBUES.includes(itemName));
  if (!imbues.length) return false;
  descent.pendingImbues = [...(descent.pendingImbues ?? []), ...imbues];
  descent.imbuing = descent.pendingImbues.shift();
  descent.phase = 'imbue';
  return true;
}
// Takes choice `index` of the offer. Returns { ok, kind, name, used, replaced } or { error: 'none' | 'full' |
// 'missing' }.
function takeChoice(descent, index, replace = null) {
  const name = descent.offer?.choices[index];
  if (descent.phase !== 'offer' || !name) return { error: 'none' };
  let extra = {};
  const enhanced = descent.offer.enhanced?.includes(name) ?? false;
  if (descent.offer.kind === 'buffs') {
    extra = { stacks: rules(descent).bossBuffs };
    descent.buffs[name] = (descent.buffs[name] ?? 0) + extra.stacks;
  }
  else if (descent.offer.kind === 'legendaries') {
    descent.enhanced = (descent.enhanced ?? []).filter((itemName) => itemName !== descent.legendary);
    descent.legendary = name;
    if (enhanced && !descent.enhanced.includes(name)) descent.enhanced.push(name);
  } else {
    const next = structuredClone(descent);
    extra = addItem(next, name, replace, enhanced);
    if (extra.error) return extra;
    const bonus = descent.offer.bonuses?.[index];
    if (bonus) {
      if (!addItem(next, bonus).error) extra.bonus = bonus; // no room (an offer made before t): just the upgrade
    }
    // what addItem deleted on the copy (a fusion that ended) must go here too
    for (const key of Object.keys(descent)) if (!(key in next)) delete descent[key];
    Object.assign(descent, next);
  }
  if (enhanced) descent.enhancedChance = rules(descent).enhanced;
  const { kind } = descent.offer;
  descent.offer = null;
  if (!beginImbues(descent, [name, extra.bonus].filter(Boolean))) descent.phase = 'ready';
  return { ...extra, ok: true, kind, name, ...(enhanced ? { enhanced: true } : {}) };
}
// Billy's Smash and Grab: every Item on the pick, each Fragile. `need` = how many Items a full build must
// give up first (upgrades and Items already held take no slot).
const smashOpen = (descent) =>
  !!descent.smash && descent.phase === 'offer' && descent.offer?.kind === 'items' && !descent.offer.rival;
const smashNeed = (descent) =>
  Math.max(
    0,
    descent.offer.choices.filter((itemName) => !priceFor(itemByName(itemName), descent.items).used.length
      && !held(descent).includes(itemName)).length
      - (rules(descent).maxItems - slotsUsed(descent)),
  );
function takeAll(descent, drop = []) {
  if (!smashOpen(descent)) return { error: 'none' };
  const loose = [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))];
  if (drop.length !== smashNeed(descent)
    || new Set(drop).size !== drop.length
    || drop.some((itemName) => !loose.includes(plain(itemName)))) return { error: 'full' };
  for (const itemName of drop) giveUp(descent, itemName);
  const { choices } = descent.offer;
  const taken = [];
  for (const itemName of choices) {
    if (addItem(descent, itemName, null, descent.offer.enhanced?.includes(itemName)).error) continue;
    taken.push(itemName);
    if (!fragileOf(descent).includes(itemName)) (descent.fragile ??= []).push(itemName);
  }
  delete descent.smash;
  descent.offer = null;
  if (!beginImbues(descent, taken)) descent.phase = 'ready';
  return {
    ok: true,
    kind: 'items',
    name: taken[0],
    taken,
    lost: choices.filter((itemName) => !taken.includes(itemName)),
    dropped: drop,
  };
}
// Finishes the mandatory ability choice for an imbue item. A bonus can also be an
// imbue item, so keep a small queue rather than dropping a second choice.
function setImbue(descent, slot) {
  const name = descent.imbuing;
  if (descent.phase !== 'imbue' || !name || !IMBUES.includes(name)) return { error: 'none' };
  if (!(slot >= 1 && slot <= UNLOCKS(descent.level))) return { error: 'locked' };
  if (NO_ULT_IMBUE.has(name) && slot === 4) return { error: 'ultimate' };
  descent.imbues[name] = slot;
  descent.imbuing = descent.pendingImbues?.shift() ?? null;
  // a hero room's upgrade may need an imbue before its pick
  if (!descent.imbuing) {
    delete descent.imbuing;
    delete descent.pendingImbues;
    descent.phase = descent.pendingBonus ? 'bonus' : descent.offer ? 'offer' : 'ready';
  }
  return { ok: true, name, slot, more: descent.imbuing };
}
// The primary upgrade is always taken first. At a full build, its extra BONUS item
// gets its own replacement choice, so an upgrade never masquerades as a swap.
function takeBonus(descent, replace) {
  const pending = descent.pendingBonus;
  if (descent.phase !== 'bonus' || !pending?.name) return { error: 'none' };
  const added = addItem(descent, pending.name, replace);
  if (added.error) return added;
  delete descent.pendingBonus;
  if (!beginImbues(descent, [pending.name])) descent.phase = 'ready';
  return { ...added, ok: true, name: pending.name, bonus: true };
}
function rerollChoice(descent) {
  // a rival's stash is what it carried
  if (descent.phase !== 'offer' || descent.offer?.kind !== 'items' || descent.offer.rival) return { error: 'none' };
  descent.rerolls ??= rules(descent).rerolls; // runs already in progress when this shipped receive this floor's three
  if (descent.rerolls <= 0) return { error: 'empty' };
  descent.rerolls--;
  const spec = specOf(descent, descent.offer.room);
  descent.offer = rollOffer(descent, spec, (descent.offer.roll ?? 0) + 1);
  return { ok: true };
}
// Recruit the rival just beaten instead of taking its item or skipping: it fights beside you for a few
// fights, then leaves with no gift.
function recruitDefeated(descent) {
  const recruit = descent.phase === 'offer' && descent.offer?.recruit;
  if (!recruit) return { error: 'none' };
  if (descent.ally) return { error: 'ally' };
  const fights = between(ALLY_FIGHTS, dice(descent.seed, descent.offer.room, 'ally'));
  descent.ally = { hero: recruit.hero, kit: recruit.kit, left: fights, noGift: true };
  descent.offer = null;
  descent.phase = 'ready';
  return { ok: true, hero: recruit.hero, fights };
}
function skipChoice(descent) {
  if (descent.phase !== 'offer') return { error: 'none' };
  const rng = dice(descent.seed, descent.offer.room, 'skip-buffs');
  // a boss's buff pick is already worth 3 stacks of one buff: skipping it for 3 random ones plus a heal would
  // beat taking it, so it only heals
  const legend = descent.offer.kind === 'legendaries';
  const buffs = descent.offer.kind === 'buffs'
    ? []
    : Array.from({ length: legend ? LEGEND_SKIP_BUFFS : rules(descent).skipBuffs }, () => rollAnyBuff(rng));
  descent.buffs ??= {};
  for (const key of buffs) descent.buffs[key] = (descent.buffs[key] ?? 0) + 1;
  const before = descent.health;
  if (!legend) descent.health = Math.min(1, descent.health + rules(descent).skipHeal);
  descent.offer = null;
  descent.phase = 'ready';
  return { ok: true, buffs, healed: descent.health - before };
}
// One ability point into ability `slot`. Returns { ok, tier } or { error: 'locked' | 'max' | 'points' }.
function spendPoint(descent, slot) {
  const tier = descent.tiers[slot] ?? 0;
  if (!(slot >= 1 && slot <= UNLOCKS(descent.level))) return { error: 'locked' };
  if (tier >= MAX_TIER) return { error: 'max' };
  if (pointsLeft(descent) < TIER_COSTS[tier]) return { error: 'points' };
  descent.tiers[slot] = tier + 1;
  return { ok: true, tier: tier + 1 };
}
// After a won room: a level, the health it has left (plus the breather, 5% since Nov 2; a boss heals back up,
// full or 80% from A13), Rejuvs used (a boss gives one), kill stacks, and the offer.
function afterWin(descent, run) {
  const { spec } = run;
  const runRules = rules(descent);
  // Ivy's Rescue: a room cleared before, no Level, no find, no pick
  const replayed = !!descent.replay && spec.room < descent.replay.until;
  if (!(runRules.deniedSouls && spec.kind === 'boss') && !replayed) descent.level = Math.min(
    MAX_LEVEL,
    descent.level + 1,
  );
  descent.health = Math.min(1, run.health + runRules.rest);
  if (spec.kind === 'boss') descent.health = Math.max(descent.health, runRules.bossHeal);
  descent.rejuvs = Math.min(
    runRules.maxRejuvs,
    Math.max(0, descent.rejuvs - run.rejuvsUsed) + (spec.kind === 'boss' ? 1 : 0),
  );
  shatterAfter(descent, run);
  // the items' kill stacks and the abilities' (they last the run)
  descent.kept = { ...descent.kept, ...run.kept, ...run.stacks };
  afterMinions(descent, run, spec);
  // the Rift won: its troopers, for the rest of the floor
  if (spec.kind === 'rift') {
    lend(descent, 'rift', { floor: spec.floor, rifts: descent.riftsWon ?? 0 });
    descent.riftsWon = (descent.riftsWon ?? 0) + 1;
  }
  if (spec.kind === 'boss') descent.bridge = []; // the Bridge buffs helped against this floor's boss; they expire now
  if (spec.room % ROOMS_PER_FLOOR === 0) descent.rerolls = runRules.rerolls;
  descent.find = replayed ? null : rollFind(descent, spec);
  if (descent.find?.kind === 'little') descent.buffs[descent.find.key] = (descent.buffs[descent.find.key] ?? 0) + 1;
  else if (descent.find?.kind === 'big') (descent.bridge ??= []).push(descent.find.key);
  // shown in a window of its own once the pick is done; the buff itself is already counted
  if (descent.find) descent.finding = descent.find;
  else delete descent.finding;
  // a recruited rival's last fight: it leaves, and its gift is the pick (any 1 item of its build)
  const leaving = descent.ally && --descent.ally.left <= 0 ? descent.ally : null;
  // a defeated rival recruited for a while (recruitDefeated) leaves without a gift
  if (leaving) {
    descent.ally = null;
    if (!leaving.noGift && !replayed) descent.allyLeft = { room: spec.room, hero: leaving.hero };
  }
  const gift = leaving && !leaving.noGift && !replayed;
  descent.offer = spec.final || replayed
    ? null
    : gift
      ? rollOffer(descent, { ...spec, kind: 'rival', rival: leaving.hero }, 0, leaving.kit)
      : rollOffer(descent, spec, 0, run.theirs);
  // a beaten rival can be recruited instead of looted
  if (descent.offer && spec.kind === 'rival' && run.theirs && !gift) descent.offer.recruit = {
    hero: spec.rival,
    kit: run.theirs,
  };
  roomPassed(descent, spec.room);
  descent.room = spec.room + 1;
  if (descent.replay && spec.room >= descent.replay.until) delete descent.replay;
  // 'done': the last room is beaten (the run is then taken off the record)
  descent.phase = spec.final ? 'done' : replayed ? 'ready' : 'offer';
}
// ---- hero rooms' deals (VERSION 4; pure, on a run d) ----
const held = (descent) => SLOTS.flatMap((slot) => descent.items[slot]);
const tierOf = (name) => Math.min(4, itemByName(name).Tier);

module.exports = {
  REPLICA, plain, fusedOf, slotsUsed, fusedParts, FUSE_CHANCE, fuseChance, dropItem, giveUp, addItem,
  beginImbues, takeChoice, smashOpen, smashNeed, takeAll, setImbue, takeBonus, rerollChoice, recruitDefeated,
  skipChoice, spendPoint, afterWin, held, tierOf,
};
