// Old and new descent.js must roll identical runs: rooms, events, doors-free specs, bosses and seeded dice.
const path = require('path');
const assert = require('assert');
const [backupRoot, liveRoot] = process.argv.slice(2);
const before = require(path.join(backupRoot, 'src/utils/farm/descent.js'));
const after = require(path.join(liveRoot, 'src/utils/farm/descent.js'));
const stripRoot = (text) => text.replace(/^.*[\\/]assets[\\/]/, 'assets/').replace(/\\/g, '/');
const plain = (value) => JSON.parse(JSON.stringify(value, (key, each) => (typeof each === 'function' ? 'fn' : typeof each === 'string' ? stripRoot(each) : each)));
const lost = Object.keys(before).filter((key) => !(key in after));
assert.deepStrictEqual(lost, [], 'exports lost');
for (const key of Object.keys(before)) assert.strictEqual(typeof after[key], typeof before[key], `type of ${key}`);
let compared = 0;
const same = (label, make) => { assert.deepStrictEqual(plain(make(after)), plain(make(before)), label); compared++; };
const heroes = ['Abrams', 'Haze', 'Paradox'];
for (let seed = 1; seed <= 60; seed++) {
  for (const ascension of [0, 3, 10, 18, 20]) {
    for (const version of [0, 3, 4, 5, 7, 8]) {
      same(`events ${seed}`, (mod) => mod.eventRooms(seed, ascension, version));
      same(`specials ${seed}`, (mod) => mod.specials(seed, ascension, version));
      for (let room = 1; room <= 40; room++) same(`room ${seed}/${room}/a${ascension}/v${version}`, (mod) => mod.roomSpec(seed, room, heroes[seed % 3], ascension, version));
    }
    for (const room of [5, 20, 40]) for (const key of Object.keys(after.BOSSES)) same(`boss ${key}`, (mod) => mod.bossFor(key, room, ascension, room === 20 ? 'Stunning' : null));
  }
  same('dice', (mod) => { const roll = mod.dice(seed, 'x', 3); return [roll(), roll(), roll()]; });
}
for (const name of ['ASC', 'ASCENSIONS', 'ARCHETYPES', 'TUNE', 'VISITS', 'MINIONS', 'RIFT', 'DEBUFFS', 'TIER_WEIGHTS', 'FLOOR_ENEMIES', 'FAMILIES', 'MYSTERY', 'DOOR']) same(name, (mod) => mod[name]);
console.log('descent identical over', compared, 'comparisons');
