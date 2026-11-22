// Descend's enemies: the archetypes, their debuffing attacks and affixes, and the bosses sized to the depth.
const path = require('node:path');
const { TARGETS, SIEGE } = require('../targets');
const { ASSETS } = require('../../art');
const { TRAITS, hauntFile, familyName } = require('../play');
const { SPECIALS } = require('../haunts');
const { HAUNTS } = require('../refresh');
const {
  AFFIX_FROM, ASC, CURSE_STUN, OUTPUT_FLOOR, ROOMS_PER_FLOOR, TUNE, faster, floorOf, hpPower, longer, on,
  power, resist, warded,
} = require('./tuning');

// ---- the enemies ----
// A medic heals everyone standing: a chance each second (the engine's `special`, like a Haunt's).
const MEND = {
  name: 'Mend',
  text: 'heals every enemy for 6% of its health.',
  chance: 0.3,
  use(fight) {
    for (const enemyUnit of fight.enemies) if (enemyUnit.alive
      && enemyUnit.team === 'enemy') enemyUnit.health = Math.min(
      enemyUnit.stats.maxHealth,
      enemyUnit.health + enemyUnit.stats.maxHealth * 0.06,
    );
  },
};
// A Medic Trooper drops a Medic Pack as it dies, like in the game. The game's heals over 2 s for a share of
// missing health plus a flat
// part (the sources disagree on the numbers); here it heals at once, so the last Medic of a room still heals.
// 15% of missing + 5% of max
// health is a placeholder.
const MEDIC_PACK = { missing: 0.15, flat: 0.05 };
const MEDIC = {
  ...MEND,
  deathName: 'Medic Pack',
  onDeath(fight, medic, hero) {
    fight.heal(
      hero,
      (hero.stats.maxHealth - hero.health) * MEDIC_PACK.missing + hero.stats.maxHealth * MEDIC_PACK.flat,
      'cast',
      'Medic Pack',
    );
  },
};
// Debuffing attacks ("attacks that apply debuffs, resist reduction, bullet slowing, DoT poison"; engine.js
// `debuffs`): every `every` s
// a hit worth `hit` s of its damage that, unless dodged, leaves `mods` on the hero for `duration` s (a `dot`
// share of its damage a second is poison).
// every number is a placeholder; tune if it proves too much.
const DEBUFFS = {
  shred: {
    id: 'shred', name: 'Eroding Round', note: '-10% bullet and spirit resist', every: 7, hit: 1, duration: 10,
    mods: { bulletResist: -0.1, spiritResist: -0.1 },
  },
  pierce: {
    id: 'pierce', name: 'Piercing Round', note: '-20% bullet resist', every: 8, hit: 1.5, duration: 10,
    mods: { bulletResist: -0.2 },
  },
  hex: {
    id: 'hex', name: 'Weakening Hex', note: '-20% spirit resist', every: 9, hit: 1, type: 'spirit',
    duration: 10, mods: { spiritResist: -0.2 },
  },
  chill: {
    id: 'chill', name: 'Slowing Round', note: '25% slower and -20% fire rate', every: 7, hit: 1, duration: 8,
    mods: { slow: 0.25, fireRate: -0.2 },
  },
  cripple: {
    id: 'cripple', name: 'Crippling Blow', note: '20% slower and -15% fire rate', every: 9, hit: 1.5,
    type: 'melee', duration: 6, mods: { slow: 0.2, fireRate: -0.15 },
  },
  // dot 0.6 -> 0.25 (Nov 2: always running, it was +66% damage)
  poison: {
    id: 'poison', name: 'Poison', note: 'poisoned', every: 8, hit: 0.5, type: 'spirit', duration: 8,
    dot: 0.25,
  },
  // 0.5 -> 0.2
  burn: {
    id: 'burn', name: 'Flame Round', note: 'burning', verb: 'sets you on fire', every: 8, hit: 0.5,
    type: 'spirit', duration: 6, dot: 0.2,
  },
  // 0.5 -> 0.2
  venom: {
    id: 'venom', name: 'Venom Bite', note: 'poisoned', every: 6, hit: 0.5, type: 'spirit', duration: 6,
    dot: 0.2,
  },
};
const ICONS = path.join(ASSETS, 'farm', 'icons');
// The archetypes a fight room's budget is spent on (room 1 numbers): cost in threat points, count per pick,
// picture (the trooper renders).
// Costs re-set from measured threat (Nov 2; health each takes off 4 heroes per point, rooms 10-30):
// Sharpshooter 3 -> 5, Bruiser 3 -> 4, Hexer 4 -> 5,
// Large Haunt 4 -> 5, Melee Trooper 2 -> 3 (they took 1.3-2x the average), Brute 3 -> 2, Medic 3 -> 2, Medic
// Trooper 3 -> 2, Disruptor 4 -> 2,
// Grappler 4 -> 3 (0-0.7x). 2 is the least, so a room never fills up on a free enemy.
const ARCHETYPES = {
  tank: {
    name: 'Brute', plural: 'Brutes', cost: 2, icon: 'trooper-melee',
    stats: { maxHealth: 900, dps: 10, distance: 8, bulletResist: 0.1 }, text: 'lots of health, little damage',
  },
  swarm: {
    name: 'Swarmling', plural: 'Swarmlings', cost: 2, count: 2, icon: 'trooper',
    stats: { maxHealth: 150, dps: 6, distance: 12, debuffs: [DEBUFFS.venom] }, text: 'small and many',
  },
  glass: {
    name: 'Sharpshooter', plural: 'Sharpshooters', cost: 5, icon: 'trooper',
    stats: { maxHealth: 260, dps: 24, distance: 30, debuffs: [DEBUFFS.pierce] },
    text: 'hits hard from far away, little health',
  },
  healer: {
    name: 'Medic', plural: 'Medics', cost: 2, icon: 'trooper-medic',
    stats: { maxHealth: 350, dps: 5, distance: 18 }, special: MEND, text: 'heals the others',
  },
  bruiser: {
    name: 'Bruiser', plural: 'Bruisers', cost: 4, icon: 'trooper-melee',
    stats: { maxHealth: 600, dps: 18, distance: 4, debuffs: [DEBUFFS.cripple] }, text: 'close in, hits hard',
  },
  caster: {
    name: 'Hexer', plural: 'Hexers', cost: 5, icon: 'trooper-medic',
    stats: {
      maxHealth: 400,
      dps: 10,
      distance: 18,
      damageType: 'spirit',
      blast: { every: 8, damage: 70, maxHealthPct: 0, curse: 1, type: 'spirit', tags: ['curse'] },
      debuffs: [DEBUFFS.hex],
    },
    text: 'spirit damage and a curse',
  },
  disruptor: {
    name: 'Disruptor', plural: 'Disruptors', cost: 2, icon: 'trooper-medic',
    stats: {
      maxHealth: 420,
      dps: 11,
      distance: 18,
      controls: [{ id: 'silence', every: 9, duration: 1.2, tags: ['silence'], verb: 'silenced' }],
    },
    text: 'silences abilities',
  },
  grappler: {
    name: 'Grappler', plural: 'Grapplers', cost: 3, icon: 'trooper-melee',
    stats: {
      maxHealth: 550,
      dps: 14,
      distance: 5,
      controls: [{ id: 'grapple', every: 10, duration: 1, tags: ['stun', 'immobilize'], verb: 'grappled' }],
    },
    text: 'grapples and interrupts',
  },
  // /farm's enemies: the lane troopers and the camp Haunts (about 150 health and 4-5 damage a threat point;
  // a Haunt's special is on top). Oct 29: room fights made to hurt, the archetypes +60% damage too. A Haunt
  // group rolls a family (its name, picture and in-game special, haunts.js);
  // small Haunts have no special, like in the game.
  trooper: {
    name: 'Ranged Trooper', plural: 'Ranged Troopers', cost: 2, icon: 'trooper',
    stats: { maxHealth: 300, dps: 8, distance: 15 }, text: 'a lane trooper with a gun',
  },
  meleeTrooper: {
    name: 'Melee Trooper', plural: 'Melee Troopers', cost: 3, icon: 'trooper-melee',
    stats: { maxHealth: 350, dps: 9, distance: 4, damageType: 'melee', debuffs: [DEBUFFS.cripple] },
    text: 'charges in and swings',
  },
  medicTrooper: {
    name: 'Medic Trooper', plural: 'Medic Troopers', cost: 2, icon: 'trooper-medic',
    stats: { maxHealth: 400, dps: 4, distance: 18 }, special: MEDIC,
    text: 'heals the others; killing it drops a Medic Pack that heals you',
  },
  small: {
    name: 'Small Haunt', size: 'small', cost: 2, stats: { maxHealth: 300, dps: 10, distance: 10 },
    text: 'a small camp Haunt, no special attack',
  },
  medium: {
    name: 'Medium Haunt', size: 'medium', cost: 3, stats: { maxHealth: 450, dps: 12, distance: 10 },
    text: 'a camp Haunt',
  },
  large: {
    name: 'Large Haunt', size: 'large', cost: 5, stats: { maxHealth: 600, dps: 16, distance: 10 },
    text: 'a big camp Haunt',
  },
};
for (const archetype of Object.values(ARCHETYPES)) if (archetype.icon) archetype.icon = path.join(
  ICONS,
  `${archetype.icon}.png`,
);
// What each floor's fight rooms are made of: 1 the lanes (troopers), 2 Tier 1 camps (small Haunts), 3 Tier 2
// (medium and small),
// 4 Tier 3 (large and medium), 5 every camp and the troopers, 6 the base (the archetypes above), 7 the
// Shrines (the archetypes and the troopers), 8 everything.
const TROOPERS = ['trooper', 'meleeTrooper', 'medicTrooper'];
const CAMPS = ['small', 'medium', 'large'];
const BASE = ['tank', 'swarm', 'glass', 'healer', 'bruiser', 'caster', 'disruptor', 'grappler'];
const FLOOR_ENEMIES = [
  TROOPERS,
  ['small'],
  ['medium', 'small'],
  ['large', 'medium'],
  [...CAMPS, ...TROOPERS],
  BASE,
  [...BASE, ...TROOPERS],
  [...BASE, ...TROOPERS, ...CAMPS],
];
const FLOOR_NAMES = [
  'The Lanes',
  'Tier 1 Camps',
  'Tier 2 Camps',
  'Tier 3 Camps',
  'The Camps',
  'The Base',
  'The Shrines',
  'The Patron',
];
const FAMILIES = Object.fromEntries(CAMPS.map((size) => [
  size,
  Object.keys(HAUNTS).filter((family) => HAUNTS[family][size]),
]));
// A group's name, plural, line and picture (a Haunt's come from its family: "Medium Past Due").
const sizeWord = (size) => size[0].toUpperCase() + size.slice(1);
const groupName = (group) => (group.family
  ? `${sizeWord(ARCHETYPES[group.type].size)} ${familyName(group.family)}`
  : ARCHETYPES[group.type].name);
const groupPlural = (group) => (group.family ? `${groupName(group)}s` : ARCHETYPES[group.type].plural);
// A group's special attack, for the room screen (a debuffing attack is shown as the enemy's special attack): a Haunt's
// family special (medium and large), else the archetype's debuffing attack. "Piercing Round: -20% bullet
// resist for 10 s".
const debuffText = (debuff) =>
  `${debuff.name}: ${debuff.dot || debuff.dotMax ? debuff.verb ?? 'poisons you' : debuff.note} for ${debuff.duration} s`;
const groupSpecial = (group) => (group.family ? (ARCHETYPES[group.type].size !== 'small' && SPECIALS[group.family]
  ? `${SPECIALS[group.family].name}: ${SPECIALS[group.family].text}`
  : null)
  : ARCHETYPES[group.type].stats.debuffs?.length
    ? ARCHETYPES[group.type].stats.debuffs.map(debuffText).join('; ')
    : null);
// The Hidden King's troopers (Nov 4: his own picture, cut out): a run that fights him (`side` on the room,
// VERSION 3) meets his amber troopers; the
// renders the archetypes carry are the Archmother's blue ones.
const AMBER = {
  trooper: 'trooper-amber',
  'trooper-melee': 'trooper-amber-melee',
  'trooper-medic': 'trooper-amber-medic',
};
const sided = (file, side) => {
  const key = path.basename(file, '.png');
  return side === 'hidden-king' && AMBER[key] ? path.join(ICONS, `${AMBER[key]}.png`) : file;
};
const groupPicture = (group, side = null) => (group.family
  ? hauntFile(group.family, ARCHETYPES[group.type].size)
  : sided(ARCHETYPES[group.type].icon, side));
// The camp traits are named for Descend here; /farm keeps its own names (TRAITS in play.js).
const TRAIT_NAMES = { Armored: 'Plated', Warded: 'Hexproof', Ironclad: 'Stalwart', Brittle: 'Brittle' };
// What a camp trait does to damage, as the line shown beside the affix.
const traitText = (trait) => {
  if (trait.bullet > 0 && trait.spirit > 0) return 'resists everything';
  if (trait.bullet > 0) return 'resists bullets';
  if (trait.spirit > 0) return 'resists spirit';
  return 'takes more of everything';
};
// A camp trait as an affix entry: its Descend name, then its text and what it does to an enemy.
const traitAffix = (trait) => [TRAIT_NAMES[trait.name], {
  text: traitText(trait),
  apply(enemyUnit) {
    enemyUnit.stats.bulletResist = resist(enemyUnit.stats.bulletResist + trait.bullet);
    enemyUnit.stats.spiritResist = resist(enemyUnit.stats.spiritResist + trait.spirit);
  },
}];
const AFFIXES = {
  ...Object.fromEntries(TRAITS.filter((trait) => trait.name).map((trait) => traitAffix(trait))),
  Restorative: {
    text: 'heals itself',
    apply(enemyUnit) { enemyUnit.stats.healthRegen += enemyUnit.stats.maxHealth * 0.015; },
  },
  Vampiric: { text: 'heals from its hits', apply(enemyUnit) { enemyUnit.stats.drain = 0.2; } },
  Blighting: { text: 'its hits cut healing', apply(enemyUnit) {
    enemyUnit.stats.antiHeal = { cut: 0.25, seconds: 3 };
  } },
  Cursing: {
    text: 'curses now and then',
    apply(enemyUnit) {
      enemyUnit.stats.blast ??= {
        every: 9,
        damage: enemyUnit.stats.dps * 2,
        maxHealthPct: 0,
        curse: 1,
        type: 'spirit',
        tags: ['curse'],
      };
    },
  },
  Stunning: {
    text: 'stuns now and then',
    apply(enemyUnit) {
      enemyUnit.stats.controls.push({ id: 'stun', every: 10, duration: 0.8, tags: ['stun'], verb: 'stunned' });
    },
  },
  // 1 s -> 2.5 s (Nov 2: 1 s cost no hero anything)
  Silencing: {
    text: 'silences abilities',
    apply(enemyUnit) {
      enemyUnit.stats.controls.push({ id: 'silence', every: 10, duration: 2.5, tags: ['silence'], verb: 'silenced' });
    },
  },
  Seizing: {
    text: 'seizes and interrupts',
    apply(enemyUnit) {
      enemyUnit.stats.controls.push({
        id: 'grapple',
        every: 11,
        duration: 1,
        tags: ['stun', 'immobilize'],
        verb: 'seized',
      });
    },
  },
  // and numbers, Oct 28
  Disarming: {
    text: 'disarms: no shooting for a moment',
    apply(enemyUnit) {
      enemyUnit.stats.controls.push({ id: 'disarm', every: 10, duration: 1.5, tags: ['disarm'], verb: 'disarmed' });
    },
  },
  Lulling: {
    text: 'lulls you to sleep; damage wakes you',
    apply(enemyUnit) {
      enemyUnit.stats.controls.push({
        id: 'sleep',
        every: 14,
        duration: 1.5,
        tags: ['sleep'],
        wake: 0.2,
        verb: 'put to sleep',
      });
    },
  },
  Eroding: {
    text: 'Eroding Round: -10% bullet and spirit resist for 10 s',
    apply(enemyUnit) { enemyUnit.stats.debuffs.push({ ...DEBUFFS.shred }); },
  },
  Slowing: {
    text: 'Slowing Round: slows you and your fire rate for 8 s',
    apply(enemyUnit) { enemyUnit.stats.debuffs.push({ ...DEBUFFS.chill }); },
  },
  Poisonous: {
    text: 'poisons you: damage over time for 8 s',
    apply(enemyUnit) { enemyUnit.stats.debuffs.push({ ...DEBUFFS.poison }); },
  },
  Enflamed: {
    text: 'Flame Round: sets you on fire for 6 s',
    apply(enemyUnit) { enemyUnit.stats.debuffs.push({ ...DEBUFFS.burn }); },
  },
  Bulwarked: {
    text: 'a quarter more health',
    apply(enemyUnit) { enemyUnit.stats.maxHealth *= 1.25; enemyUnit.health = enemyUnit.stats.maxHealth; },
  },
  Undying: {
    text: 'cheats death once and gets back up with 30% health',
    apply(enemyUnit) { enemyUnit.stats.undying = 0.3; },
  },
  Adaptive: {
    text: 'adapts to the damage it takes: slowly gains resist, parries, or hits harder',
    apply(enemyUnit) { enemyUnit.stats.adaptive = true; },
  },
};
// An affixed enemy's name shows its affixes in brackets, bold where Discord renders it: "**[Plated]** Brute";
// `plain` for titles and buttons.
const affixTag = (affix, plain = false) => (plain ? `[${affix}]` : `**[${affix}]**`);
const affixChance = (room, ascension = 0) => (ascension >= 1
  ? Math.min(0.8, 1.25 * (0.15 + 0.03 * (room - AFFIX_FROM)))
  : Math.min(0.6, 0.15 + 0.03 * (room - AFFIX_FROM)));
// The bosses (his plan: chosen at random from the real ones), their identity kept (resists, damage type,
// stomp / curse, sustain, picture) and
// their health and damage set by the depth.
const BOSS = { health: 1800, dps: 15, resist: 0.2 }; // resist: the average resist `health` is meant for
// 0.85 -> 1.0 (no softer early bosses); floors 1-2's bosses' health (Oct 29: the floor 2 boss ended most runs
// of the weaker heroes, the Doorman, Sinclair, Abrams...)
const EARLY_BOSS = 1.0;
const BOSSES = {
  guardian: { name: 'Guardian', icon: TARGETS.guardian.icon, make: () => TARGETS.guardian.enemies()[0] },
  walker: { name: 'Walker', icon: TARGETS.walker.icon, make: () => TARGETS.walker.enemies()[0] },
  'mid-boss': { name: 'Mid-Boss', icon: TARGETS['mid-boss'].icon, make: () => TARGETS['mid-boss'].enemies()[0] },
  'base-guardian': { name: 'Base Guardian', icon: SIEGE.stages[0].icon, make: () => SIEGE.stages[0].enemies()[0] },
  shrine: { name: 'Shrine', icon: SIEGE.stages[1].icon, make: () => SIEGE.stages[1].enemies()[0] },
  patron: { name: 'Patron', icon: SIEGE.stages[3].icon, make: () => SIEGE.stages[3].enemies()[0] },
  'weakened-patron': { name: 'Weakened Patron', icon: SIEGE.stages[4].icon, make: () => SIEGE.stages[4].enemies()[0] },
  // From VERSION 3 the bottom's Patron is one of the two, rolled for each run: the same fight as the Patron,
  // its own name and picture.
  // Pictures with no background: the Archmother keeps his Oct 3 pictures; the wiki has none for the Hidden
  // King's weakened form, so his icon.
  archmother: { name: 'Archmother', icon: SIEGE.stages[3].icon, make: () => SIEGE.stages[3].enemies()[0] },
  'archmother-weak': { name: 'Weakened Archmother', icon: SIEGE.stages[4].icon, make: () =>
    SIEGE.stages[4].enemies()[0] },
  'hidden-king': { name: 'Hidden King', icon: path.join(ICONS, 'hidden-king.png'), make: () =>
    SIEGE.stages[3].enemies()[0] },
  'hidden-king-weak': {
    name: 'Weakened Hidden King', icon: path.join(ICONS, 'hidden-king-weak.png'),
    make: () => SIEGE.stages[4].enemies()[0],
  },
};
const PATRONS = ['archmother', 'hidden-king'];
const PATRON_KEYS = new Set([
  'patron',
  'weakened-patron',
  'archmother',
  'archmother-weak',
  'hidden-king',
  'hidden-king-weak',
]);
// the Patron waits at the bottom (LAST_ROOM)
const FLOOR_BOSSES = ['guardian', 'walker', 'mid-boss', 'base-guardian', 'shrine'];
const FINAL = ['patron', 'weakened-patron'];
// The Patrons' troopers come sooner here: his room 40 fights took 15-55 s for both forms, so the siege's
// first wave at 15 s would often never come.
// placeholders, to tune.
// ("fewer waves"): every 15 s instead of 10. Good-pick runs, 10 each: Paradox A0 2 -> 6 cleared (20 s also
// 6), Haze A0 6 -> 8; Paradox
// A12 unchanged (those runs end on floor 7).
// PATRON_EVERY=n in the sims: another wave timing, to compare
const PATRON_WAVES = { first: 3, every: Number(process.env.PATRON_EVERY ?? 15) };
function bossFor(key, room, ascension = 0, affix = null) {
  const enemyUnit = BOSSES[key].make();
  if (enemyUnit.stats.summon) enemyUnit.stats.summon = { ...enemyUnit.stats.summon, ...PATRON_WAVES };
  enemyUnit.name = affix ? `${affixTag(affix)} ${BOSSES[key].name}` : BOSSES[key].name;
  const healthScale = hpPower(room) * (on(ascension, 12) ? 1 + ASC.boss : 1);
  const hit = on(ascension, 12) ? 1 + ASC.boss : 1;
  // the same health behind its resists for every boss
  const tough = (1 - (enemyUnit.stats.bulletResist + enemyUnit.stats.spiritResist) / 2) / (1 - BOSS.resist);
  const health = BOSS.health * TUNE.health * healthScale * tough * (room <= 2 * ROOMS_PER_FLOOR ? EARLY_BOSS : 1);
  // a boss that curses (the Walker's stomp, the Shrine) hits softer; +10% a floor like the room enemies (Nov
  // 2: bosses had fallen behind them, a floor 5-7 boss cost 0-5% health)
  const dps = BOSS.dps
    * TUNE.dps
    * power(room)
    * (1 + TUNE.roomFloor * (floorOf(room) - 1))
    * hit
    * (enemyUnit.stats.blast ? 1 - enemyUnit.stats.blast.curse / enemyUnit.stats.blast.every : 1);
  const grew = dps / (enemyUnit.stats.dps || dps); // the share of its own numbers it fights with here
  enemyUnit.stats.healthRegen *= health / enemyUnit.stats.maxHealth;
  enemyUnit.stats.maxHealth = health;
  enemyUnit.health = health;
  enemyUnit.stats.dps = dps;
  enemyUnit.stats.accuracy = TUNE.accuracy;
  enemyUnit.stats.outputFloor = OUTPUT_FLOOR;
  // a share of the hero's max health already grows with the hero: it grows with the depth only up to the
  // boss's own share (Nov 2: deep down it was
  // grown twice, the Walker's stomp 33% of max health at room 40 against the wiki's 15%, and the Walker, the
  // Shrine and the Patron ended most deep runs)
  const pctGrew = Math.min(1, grew);
  enemyUnit.stats.dpsMaxHealthPct = Math.min(0.05, enemyUnit.stats.dpsMaxHealthPct * pctGrew);
  if (enemyUnit.stats.blast) enemyUnit.stats.blast = {
    ...enemyUnit.stats.blast,
    damage: enemyUnit.stats.blast.damage * grew,
    maxHealthPct: Math.min(0.4, enemyUnit.stats.blast.maxHealthPct * pctGrew),
  };
  if (on(ascension, 19)) faster(enemyUnit, ASC.bossFaster);
  if (affix) AFFIXES[affix].apply(enemyUnit);
  warded(enemyUnit, ascension, true);
  if (on(ascension, 19)) longer(enemyUnit, CURSE_STUN); // after the affix, so a Stunning boss's stun lasts longer too
  return enemyUnit;
}

module.exports = {
  MEDIC_PACK, DEBUFFS, ARCHETYPES, FLOOR_ENEMIES, FLOOR_NAMES, FAMILIES, sizeWord, groupName, groupPlural,
  groupSpecial, groupPicture, AFFIXES, affixTag, affixChance, BOSS, BOSSES, PATRONS, PATRON_KEYS,
  FLOOR_BOSSES, FINAL, PATRON_WAVES, bossFor,
};
