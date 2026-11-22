// Hero Farming: permanent buffs (the wiki's "Permanent Buffs": what Golden Statues, Sinner's Sacrifices and
// the Mid-Boss give).
// A member's record keeps how many of each they hold (`buffs: { fireRate: 2,... }`); heroStats() adds them to the hero.
// The wiki's three levels depend on match minute (L1 at 0 min, L2 after 10, L3 after 30); there is no match
// clock here, so every
// buff is level 1 for now. placeholder, there is no final design for levels yet.
//   amount  what one buff gives, in the wiki's units (percent, or flat for Max Health / Spirit Power / Move Speed)
// odds the wiki's drop rate out of 100 (Health 20, Move Speed and Ability Range 5, the rest 10); Precision
// (his, Oct 22) is 10 on top, so they add to 110 and a drop is weighted by them
//   apply   how a total of those units changes the stat sheet
// Resists multiply, they don't add (like the game): 30% and 30% make 51%, so stacking them is worth less each time.
const stackResist = (resist, more) => 1 - (1 - resist) * (1 - more);
const BUFFS = {
  fireRate: {
    name: 'Fire Rate', odds: 10, amount: 1.5, unit: '%',
    apply: (stats, amount) => { stats.fireBonus += amount / 100; },
  },
  maxAmmo: {
    name: 'Max Ammo', odds: 10, amount: 3, unit: '%',
    apply: (stats, amount) => { stats.clip *= 1 + amount / 100; },
  },
  cooldownReduction: {
    name: 'Cooldown Reduction', odds: 10, amount: 0.5, unit: '%',
    apply: (stats, amount) => { stats.cdr += amount / 100; },
  },
  weaponDamage: {
    name: 'Weapon Damage', odds: 10, amount: 3, unit: '%',
    apply: (stats, amount) => { stats.weaponDamageMult += amount / 100; },
  },
  maxHealth: {
    name: 'Max Health', odds: 20, amount: 15, unit: '',
    apply: (stats, amount) => { stats.maxHealth += amount; },
  },
  spiritPower: {
    name: 'Spirit Power', odds: 10, amount: 2, unit: '',
    apply: (stats, amount) => { stats.spirit += amount; },
  },
  bulletResist: {
    name: 'Bullet Resist', odds: 10, amount: 0.5, unit: '%',
    apply: (stats, amount) => { stats.bulletResist = stackResist(stats.bulletResist, amount / 100); },
  },
  spiritResist: {
    name: 'Spirit Resist', odds: 10, amount: 0.5, unit: '%',
    apply: (stats, amount) => { stats.spiritResist = stackResist(stats.spiritResist, amount / 100); },
  },
  moveSpeed: {
    name: 'Move Speed', odds: 5, amount: 0.1, unit: ' m/s',
    apply: (stats, amount) => { stats.moveSpeed += amount; },
  },
  abilityRange: {
    name: 'Ability Range', odds: 5, amount: 0.25, unit: '%',
    apply: (stats, amount) => { stats.rangeMult += amount / 100; },
  },
  // (not one of the wiki's ten); since the Oct 28 split it raises both, as it did
  precision: {
    name: 'Precision', odds: 10, amount: 1, unit: '',
    apply: (stats, amount) => { stats.precision += amount; stats.headshot += amount; },
  },
};

// "+3% Weapon Damage" for `count` buffs of `key` (one buff: count 1).
const buffText = (key, count = 1) => {
  const buff = BUFFS[key];
  return `+${+(buff.amount * count).toFixed(2)}${buff.unit} ${buff.name}`;
};

// Adds a member's buffs ({ key: count }) to a stat sheet.
function applyBuffs(stats, buffs = {}) {
  for (const [key, count] of Object.entries(buffs)) BUFFS[key]?.apply(stats, BUFFS[key].amount * count);
}

// The buffs on the map today (they rotate every day). A UTC date picks DAILY_BUFFS of the 11 types, the same
// for everyone.
// how many are on the map, and whether the rotation should work differently, are placeholders.
const DAILY_BUFFS = 4;
function dailyBuffs(day) {
  let seed = [...day].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) % 2147483647, 7) || 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const keys = Object.keys(BUFFS);
  for (let index = keys.length - 1; index > 0; index--) {
    const innerIndex = Math.floor(rnd() * (index + 1));
    [keys[index], keys[innerIndex]] = [keys[innerIndex], keys[index]];
  }
  return keys.slice(0, DAILY_BUFFS);
}

// One buff from `pool`, weighted by the wiki's drop rates among them.
function pickBuff(pool, rng = Math.random) {
  let roll = rng() * pool.reduce((sum, buffKey) => sum + BUFFS[buffKey].odds, 0);
  for (const buffKey of pool) { roll -= BUFFS[buffKey].odds; if (roll < 0) return buffKey; }
  return pool[pool.length - 1];
}
// One buff drop from today's buffs (a roam).
const rollBuff = (day, rng = Math.random) => pickBuff(dailyBuffs(day), rng);
// One of all eleven (Eternal Gift, a hatched Golden Goose Egg: their own tables are these, with the same odds).
const rollAnyBuff = (rng = Math.random) => pickBuff(Object.keys(BUFFS), rng);

// Bridge buffs (the wiki's "Powerups"): temporary, four types, one on the map each UTC hour (the same for
// everyone). A roam may find the
// current one (roam.js); the member holds it until their next fight, which uses it up. At most one per type.
// Early (level 1) values.
// the wiki's 160 s timer isn't used (a fight is shorter), and Movement's stamina isn't simulated (its sprint
// speed counts as move speed).
const BRIDGE = {
  casting: {
    name: 'Casting', text: '+15 Spirit Power, +12% Cooldown Reduction',
    apply: (stats) => { stats.spirit += 15; stats.cdr += 0.12; },
  },
  gun: {
    name: 'Gun', text: '+12% Fire Rate, +35% Max Ammo',
    apply: (stats) => { stats.fireBonus += 0.12; stats.clip *= 1.35; },
  },
  movement: {
    name: 'Movement', text: '+2 Stamina, +1.5 m/s Sprint Speed',
    apply: (stats) => { stats.moveSpeed += 1.5; },
  },
  survival: {
    name: 'Survival', text: '+200 Max Health, +4 Health Regen',
    apply: (stats) => { stats.maxHealth += 200; stats.healthRegen += 4; },
  },
};
// The Soul Urn's carrier (/farm descend's Urn event, Nov 4; the wiki's Soul Urn page): +2 m/s move speed, +1
// stamina, +25% stamina regen, 100% slow
// resist, no parry (+10% dash distance isn't simulated). Not a bridge buff (never found or held), so it is
// apart from BRIDGE; stats.js applies both.
const URN_CARRIER = {
  name: 'Soul Urn',
  text: '+2 m/s Move Speed, +1 Stamina, +25% Stamina Regen, Slow Immunity, No Parry',
  apply: (stats) => {
    stats.moveSpeed += 2;
    stats.stamina += 1;
    stats.staminaRegen += 0.25;
    stats.slowResist = 1;
    stats.noParry = true;
  },
};
const KIT_BUFFS = { ...BRIDGE, urn: URN_CARRIER };
const HOUR = 3600 * 1000;
const bridgeNow = (now = Date.now()) => Object.keys(BRIDGE)[Math.floor(now / HOUR) % 4];

module.exports = {
  URN_CARRIER,
  KIT_BUFFS,
  stackResist,
  BUFFS,
  BRIDGE,
  DAILY_BUFFS,
  buffText,
  applyBuffs,
  dailyBuffs,
  rollBuff,
  rollAnyBuff,
  bridgeNow,
};
