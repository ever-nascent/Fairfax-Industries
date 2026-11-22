// The run's hero and the fight itself: the kit, rivals and allies, the units of a room and the fight's result.
const path = require('node:path');
const { buildHero } = require('../hero');
const { SLOTS, UNLOCKS, POINTS, pointsSpent } = require('../levels');
const { rivalKit } = require('../encounter');
const { ASSETS } = require('../../art');
const { simulate } = require('../play');
const { BONUS: REBIRTH_BONUS } = require('../rebirth');
const {
  ALLY_HEALTH, ASC, ASSISTANT, BLESSING, EMPOWER, RIFT, dice, floorOf, on, rules,
} = require('./tuning');
const { BOSSES, PATRON_KEYS, bossFor } = require('./enemies');
const { escorted, finalKeys, unitsOf } = require('./doors');

// These live in parts that also need this one, so each is looked up the first time it is called.
const minionUnits = (...args) => require('./minions').minionUnits(...args);
const helperAura = (...args) => require('./deals').helperAura(...args);

// ---- the run's hero ----
// Each hero's Descend tuning ("balance the modes once and for all, so Ascension 20 is beatable for all
// characters"): this much more (or
// less) health and damage in every run, so every hero's runs end about as often. Measured, never typed: `node
// tools/descend-tuning.js` plays good-pick
// runs at Ascension 20 and saves assets/farm/descendTuning.json; re-run it after changing heroes, items,
// enemies or ascensions.
let TUNING = {};
try { TUNING = require(path.join(ASSETS, 'farm', 'descendTuning.json')).heroes ?? {}; } catch {}
const tuningOf = (hero) => TUNING[hero] ?? 0;
// What the run's hero fights with (the same shape as play.js fightKit).
const runKit = (descent) => ({
  healthScale: rules(descent).healthScale, tuning: tuningOf(descent.hero), rebirth: (descent.rebirth ?? 0)
    + (descent.empowered
      ? EMPOWER / REBIRTH_BONUS
      : 0), boons: descent.level, unlocked: UNLOCKS(descent.level), points: POINTS(descent.level), tiers: descent.tiers,
  // the Lil Helper's resist while it lives; Paradox's capsule: the Items' own shorter or longer cooldowns;
  // the Soul Urn's carrier buffs while carrying it (buffs.js URN_CARRIER)
  items: [
    ...SLOTS.flatMap((slot) => descent.items[slot]),
    ...(descent.legendary ? [descent.legendary] : []),
  ], enhanced: descent.enhanced
    ?? [], fragile: fragileOf(descent), tempered: descent.tempered
      ?? {}, corrupted: corruptedOf(descent), buffs: descent.buffs, bridge: [
    ...(descent.bridge ?? []),
    ...(descent.urn ? ['urn'] : []),
  ], imbues: descent.imbues, kept: descent.kept, itemCd: descent.itemCd
    ?? {}, aura: helperAura(descent), lesson: lessonNow(descent),
});
// The run's corrupted items: a list ({ name, drawback, amount }); a run saved while the Broker held one at a
// time has an object.
const corruptedOf = (descent) => [].concat(descent.corrupted ?? []);
// The run's Fragile Items (the Broker's stall): names, at most one at a time. Weaker than the real thing
// (stats.js fragileCard) until the
// Broker mends one into an Enhanced item at a later stall; a Rejuv used in a won fight shatters them (afterWin).
const fragileOf = (descent) => descent.fragile ?? [];
const pointsLeft = (descent) => POINTS(descent.level) - pointsSpent(descent.tiers);
// A rival rolls its kit around the hero's (encounter.js) but RIVAL.levels lower and with RIVAL.health of its
// health: a fair duel would end half the runs.
// Ascensions: 1 level closer from A18.
const RIVAL = { levels: 2, health: 0.7 };
// A10 (after 1 Reroll a Floor hit too hard): rivals, the Rift's heroes and recruited allies a level closer
// and at ASC.heroHealth.
// A10 a level closer, A18 one more (never above yours)
const rivalLevels = (ascension) =>
  Math.max(0, RIVAL.levels - (on(ascension, 10) ? 1 : 0) - (on(ascension, 18) ? 1 : 0));
const rivalHealth = (ascension = 0) => (on(ascension, 10) ? ASC.heroHealth : RIVAL.health);
const allyHealth = (ascension = 0) => (on(ascension, 10) ? ASC.heroHealth : ALLY_HEALTH);
function rivalKitFor(spec, descent, kit = runKit(descent)) {
  const lower = rivalLevels(descent.ascension ?? 0);
  return rivalKit(
    {
      ...kit,
      boons: Math.max(0, kit.boons - lower),
      points: POINTS(Math.max(0, descent.level - lower)),
      unlocked: UNLOCKS(Math.max(0, descent.level - lower)),
    },
    dice(descent.seed, spec.room, 'rival'),
    spec.rival,
  );
}
// A recruited wounded rival (`ally` on the run: { hero, kit, left }): it fights on the hero's side with
// ALLY_HEALTH of its health, fresh each fight.
function allyUnit(ally, ascension = 0) {
  const unit = buildHero(ally.hero, ally.kit);
  unit.stats.maxHealth *= allyHealth(ascension);
  unit.health = unit.stats.maxHealth;
  return unit;
}
function rivalFor(spec, descent, kit) {
  const unit = buildHero(spec.rival, rivalKitFor(spec, descent, kit));
  unit.stats.maxHealth *= rivalHealth(descent.ascension ?? 0);
  unit.health = unit.stats.maxHealth;
  return unit;
}
const escort = (spec) => (escorted(spec)
  ? unitsOf({ room: spec.room, ascension: spec.ascension, groups: [{ type: 'swarm' }] })
  : []);
// A boss of the bottom room: A20's two openers (the Base Guardian and the Shrine) come with ASC.siege of
// their health (Nov 14: the level alone took 10 points off the clear rate).
const finalBoss = (key, spec) => {
  const enemyUnit = bossFor(key, spec.room, spec.ascension);
  if (spec.siege && !PATRON_KEYS.has(key)) {
    enemyUnit.stats.maxHealth *= ASC.siege;
    enemyUnit.health = enemyUnit.stats.maxHealth;
    enemyUnit.stats.healthRegen *= ASC.siege;
  }
  return enemyUnit;
};
const bossesOf = (spec) => (spec.final
  ? finalKeys(spec).map((key) => finalBoss(key, spec))
  : [bossFor(spec.boss, spec.room, spec.ascension, spec.affix), ...escort(spec)]);
const enemiesOf = (descent, spec) => (spec.kind === 'rival' ? {
  rival: spec.rival,
  kit: rivalKitFor(spec, descent),
  health: rivalHealth(descent.ascension ?? 0),
}
  : { units: spec.kind === 'boss' ? bossesOf(spec) : unitsOf(spec) });
// Plays room `spec` with the run `d` (nothing saved). Returns play.js simulate's run, with `spec`.
function fightRoom(descent, spec, rng = Math.random) {
  const kit = runKit(descent);
  const enemies = spec.kind === 'boss' ? () => bossesOf(spec)
    : spec.kind === 'rival' ? () => [rivalFor(spec, descent, kit)]
      : () => unitsOf(spec);
  // the Patron's Favor: the bottom's Patrons fight with BLESSING less health and damage
  const blessed = (key, enemyUnit) => {
    if (!descent.blessing || !PATRON_KEYS.has(key)) return enemyUnit;
    enemyUnit.stats.maxHealth *= 1 - BLESSING;
    enemyUnit.health = enemyUnit.stats.maxHealth;
    enemyUnit.stats.dps *= 1 - BLESSING;
    if (enemyUnit.stats.blast) enemyUnit.stats.blast = {
      ...enemyUnit.stats.blast,
      damage: enemyUnit.stats.blast.damage * (1 - BLESSING),
    };
    return enemyUnit;
  };
  const rift = spec.kind === 'rift';
  // in one go, health carried
  const stages = spec.final ? finalKeys(spec).map((key) => ({
    name: BOSSES[key].name,
    enemies: () => [blessed(key, finalBoss(key, spec))],
  }))
    : rift ? [{
      name: 'The Rift',
      enemies: () =>
        spec.rivals.map((name) => Object.assign(
          rivalFor({ rival: name, room: `${spec.room}:rift:${name}` }, descent, kit),
          { flee: RIFT.rivalFlee },
        )),
    }]
      : [{ name: `Room ${spec.room}`, enemies }];
  const run = simulate(descent.hero, 'descend', {
    rng, stages, health: descent.health, rejuvs: descent.rejuvs, ...kit, allies: descent.ally
      ? [allyUnit(descent.ally, descent.ascension ?? 0)]
      : [],
    // what the hero rooms lent
    minions: minionUnits(
      descent,
      spec,
    ), echo: descent.assistant ? ASSISTANT.echo : 0, plotArmor: !!descent.plotArmor, venom: !!descent.venom,
    ...(rift ? { ffa: true, flee: RIFT.flee, maxSeconds: RIFT.seconds } : {}),
  });
  return {
    ...run,
    spec,
    ...(spec.kind === 'rival'
      ? { theirs: rivalKitFor(spec, descent, kit), theirHealth: rivalHealth(descent.ascension ?? 0) }
      : {}),
  };
}
const lessonNow = (descent) => (descent.lesson && floorOf(descent.room) === descent.lesson.floor
  ? { kinds: [descent.lesson.kind], deal: descent.lesson.power, take: descent.lesson.power }
  : null);

module.exports = {
  TUNING, tuningOf, runKit, corruptedOf, fragileOf, pointsLeft, RIVAL, rivalLevels, rivalHealth, allyHealth,
  rivalKitFor, enemiesOf, fightRoom, lessonNow,
};
