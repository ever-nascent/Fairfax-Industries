// Hero Farming: builds a fighting hero (a Unit) from the wiki data. Each file in heroes/ is one character's own
// ability logic: `module.exports = { name: 'Haze', abilities: { 1: SleepDagger, 2:..., 3:..., 4:... } }`
// (a slot may be left out). They are loaded by hero name, like src/commands/. A hero without a file still fights with
// its gun; its abilities never fire.
const fs = require('node:fs');
const path = require('node:path');
const { Unit } = require('./engine');
const { Unimplemented, Locked } = require('./ability');
const { HEROES, ABILITIES, heroStats, cardFor, FRAGILE_BREAK } = require('./stats');
const { makeItems, NO_ULT_IMBUE } = require('./items');
const { stackResist } = require('./buffs');

const DIR = path.join(__dirname, 'heroes');
const LOGIC = Object.fromEntries(
  fs
    .readdirSync(DIR)
    .filter((fileName) => fileName.endsWith('.js'))
    .map((fileName) => require(path.join(DIR, fileName)))
    .map((heroModule) => [heroModule.name, heroModule]),
);

const heroNames = () => Object.keys(HEROES);
// Heroes a member can pick: the ones whose abilities have their own logic (a file in heroes/). The rest wait
// for theirs.
const roster = () => heroNames().filter((heroName) => LOGIC[heroName]);
const heroInfo = (name) => LOGIC[name]?.info ?? [];

// The "vs. NPCs" bonuses (Monster Rounds) at `scale` of the wiki's numbers: in /farm descend every enemy is
// an NPC, so a tier 1 item was always on (halved there).
function scaleNpc(stats, scale) {
  const weaponShare = stats.npcWeapon * (1 - scale);
  stats.weaponDamageMult -= weaponShare;
  stats.npcWeapon -= weaponShare;
  const resist = stats.npcBulletResist;
  // resists multiply, so take the item's share out of the stack and put the scaled share back
  if (resist > 0 && resist < 1) {
    stats.bulletResist = 1 - (1 - stats.bulletResist) * (1 - resist * scale) / (1 - resist);
    stats.npcBulletResist = resist * scale;
  }
}

/** @param tiers upgrades bought per slot, e.g. { 1: 2 }; @param boons level-ups; @param items item names; @param buffs permanent buffs; @param unlocked how many abilities
 *  (slots 1-4 in order) are unlocked; @param corrupted its corrupted item { name, drawback, amount } | null; @param imbues { item name: ability slot };
 *  @param copies the heroes whose ultimate Sinclair may copy: the member's other unlocked heroes (default: the whole roster, for simulations and rivals);
 *  @param kept the kill stacks it brings into the fight ({ item name: stacks }: Glass Cannon, Trophy Collector; items.js KEPT) */
function buildHero(name, {
  boons = 0,
  items = [],
  buffs = {},
  bridge = [],
  tiers = {},
  unlocked = 4,
  corrupted = null,
  enhanced = [],
  fragile = [],
  tempered = {},
  imbues = {},
  copies = null,
  kept = {},
  healthScale = 1,
  rebirth = 0,
  npcScale = 1,
  tuning = 0,
  itemCd = {},
  aura = 0,
  lesson = null,
} = {}) {
  const heroData = HEROES[name];
  if (!heroData) throw new Error(`Unknown hero: ${name}`);
  const unit = new Unit({
    name,
    team: 'hero',
    stats: heroStats(heroData, { boons, items, buffs, bridge, corrupted, enhanced, fragile, tempered, rebirth }),
  });
  // /farm descend's per-hero tuning (descent.js TUNING): this much more (or less) health and damage
  healthScale *= 1 + tuning;
  // a /farm descend ascension (A14: lower max health)
  if (healthScale !== 1) unit.health = unit.stats.maxHealth *= healthScale;
  if (tuning) unit.stats.damageDealt = (unit.stats.damageDealt ?? 0) + tuning;
  if (npcScale !== 1) scaleNpc(unit.stats, npcScale);
  // Dynamo's Lesson (Descend): damage to and from the kinds it studied (engine.js damage)
  if (lesson) unit.lesson = lesson;
  // Rem's Lil Helper (Descend): its resist while it lives
  if (aura) {
    unit.stats.bulletResist = stackResist(unit.stats.bulletResist, aura);
    unit.stats.spiritResist = stackResist(unit.stats.spiritResist, aura);
  }
  unit.boons = boons; // item numbers that scale per boon read it
  unit.copies = copies ?? roster().filter((heroName) => heroName !== name);
  unit.kept = kept;
  unit.items = makeItems(
    items.map((heroName) => cardFor(heroName, corrupted, enhanced, fragile, tempered)),
    unit,
    imbues,
  );
  // Paradox's Time Capsule (Descend): this Item's own cooldown
  for (const heldItem of unit.items) if (itemCd[heldItem.name]) heldItem.cdScale = itemCd[heldItem.name];
  // every item's name, plain-stat ones too (unit.items has only the ones with effects); the screens list them
  // (icons.js)
  unit.held = [...items];
  unit.abilities = Object.entries(heroData.BoundAbilities).map(([slot, { Key }]) => {
    const Cls = Number(slot) > unlocked ? Locked : LOGIC[name]?.abilities[slot] || Unimplemented;
    return new Cls(Number(slot), ABILITIES[Key], unit, tiers[slot] || 0);
  });
  const gone = items.filter((heroName) => fragile.includes(heroName));
  // a Fragile Item shatters the moment the hero is nearly dead (the engine asks every step): its stats and
  // effects go, the rest of the sheet stays as the fight left it
  if (gone.length) {
    unit.shatter = () => {
      if (unit.health >= unit.stats.maxHealth * FRAGILE_BREAK) return;
      unit.shatter = null;
      const sheet = (itemNames) =>
        heroStats(
          heroData,
          { boons, items: itemNames, buffs, bridge, corrupted, enhanced, fragile, tempered, rebirth },
        );
      const [before, after] = [sheet(items), sheet(items.filter((heroName) => !gone.includes(heroName)))];
      for (const key of Object.keys(after)) if (typeof after[key] === 'number'
        && key !== 'maxHealth') unit.stats[key] += after[key] - before[key];
      for (const by of [
        'weaponBy',
        'spiritBy',
        'lifestealBy',
        'spiritLifestealBy',
      ]) for (const heroName of gone) delete unit.stats[by][heroName];
      unit.addMaxHealth((after.maxHealth - before.maxHealth) * healthScale);
      unit.items = unit.items.filter((heldItem) => !gone.includes(heldItem.name));
      unit.held = unit.held.filter((heroName) => !gone.includes(heroName));
      for (const ability of unit.abilities) ability.imbues = ability.imbues.filter((heldItem) => !gone.includes(heldItem.name));
      unit.fragileBroke = gone;
    };
  }
  // (an old pick of the ultimate does nothing)
  for (const heldItem of unit.items) if (heldItem.imbueSlot
    && !(NO_ULT_IMBUE.has(heldItem.name)
      && heldItem.imbueSlot === 4)) unit.abilities.find((ability) => ability.slot === heldItem.imbueSlot)?.imbues.push(heldItem);
  return unit;
}

module.exports = {
  buildHero,
  heroNames,
  roster,
  heroInfo,
  implemented: Object.keys(LOGIC),
  logicOf: (name) => LOGIC[name],
};
