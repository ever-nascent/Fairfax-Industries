// Old and new engine must fight identical fights. Every random number comes from one seeded stream, reset per fight.
const path = require('path');
const assert = require('assert');
const [backupRoot, liveRoot] = process.argv.slice(2);
const load = (root) => ({
  descent: require(path.join(root, 'src/utils/farm/descent.js')),
  engine: require(path.join(root, 'src/utils/farm/engine.js')),
});
const before = load(backupRoot);
const after = load(liveRoot);
const lost = Object.keys(before.engine).filter((key) => !(key in after.engine));
assert.deepStrictEqual(lost, [], 'engine exports lost');

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;
const BACKSLASH = String.fromCharCode(92);
const tidyPath = (text) => {
  const forward = text.split(BACKSLASH).join('/');
  const at = forward.indexOf('/assets/');
  return at === -1 ? forward : forward.slice(at + 1);
};
const plain = (value) => JSON.parse(JSON.stringify(value, (key, each) => {
  if (typeof each === 'function') return 'fn';
  return typeof each === 'string' ? tidyPath(each) : each;
}));
// One run fought room after room with every pick taken, so builds, Items, bosses and rivals all get fought.
function playRun(mod, hero, seed, ascension) {
  Math.random = seeded(seed * 7919 + ascension);
  const run = mod.descent.newRun(hero, seed, ascension);
  const fights = [];
  for (let guard = 0; guard < 60 && run.room <= mod.descent.LAST_ROOM; guard++) {
    const spec = mod.descent.specOf(run);
    if (mod.descent.NO_FIGHT.has(spec.kind)) { run.room += 1; continue; }
    const result = mod.descent.fightRoom(run, spec, seeded(seed + run.room));
    fights.push({ room: run.room, kind: spec.kind, won: result.won, time: result.time, frames: result.frames?.length, log: result.frames?.at(-1), taken: result.taken, dealt: result.dealt });
    if (!result.won) break;
    mod.descent.afterWin(run, result);
    if (run.offer) mod.descent.takeChoice(run, 0);
    if (run.phase === 'offer') mod.descent.skipChoice(run);
  }
  return plain({ fights, level: run.level, items: run.items, health: run.health });
}
let fought = 0;
try {
  for (const hero of ['Haze', 'Abrams', 'Paradox', 'Infernus', 'Lady Geist', 'Seven', 'Graves', 'Mo & Krill']) {
    for (const seed of [11, 222, 3333]) for (const ascension of [0, 12, 20]) {
      const expected = playRun(before, hero, seed, ascension);
      const actual = playRun(after, hero, seed, ascension);
      assert.deepStrictEqual(actual, expected, `${hero} seed ${seed} A${ascension}`);
      fought += expected.fights.length;
    }
  }
} finally {
  Math.random = realRandom;
}
console.log('fights identical:', fought, 'rooms fought on each side');
