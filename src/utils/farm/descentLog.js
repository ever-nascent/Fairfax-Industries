// The /farm descend run log: every fact that helps balance runs, nothing about who played.
// One JSON line per event goes to data/descentLog.jsonl, which git ignores.
// No member or server ids: a run is told apart only by its seed, `run`.
// Events: `start`, `fight`, `pick`, `walk`, `broker`, `end`.
// `bal` names the balance era, a hash of the numbers that shape a run,
// so lines from before a retune can be kept apart. Read the log with tools/descend-stats.js.
// Never throws: a full disk must not undo a room.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DATA_DIR } = require('../../storage/jsonAdapter');

const logPath = () => path.join(DATA_DIR, 'descentLog.jsonl');
const rotatedLogPath = () => path.join(DATA_DIR, 'descentLog.1.jsonl');
// Past this size the log is renamed to the rotated file. The stats tool reads both.
const MAX_BYTES = 50 * 1024 * 1024;

// The balance era: the first 6 hex digits of an md5 of the balance numbers.
// Worked out on the first call and kept for the rest of the process.
let cachedEra;
const balanceEra = (balanceNumbers) => {
  cachedEra ??= crypto
    .createHash('md5')
    .update(JSON.stringify(balanceNumbers))
    .digest('hex')
    .slice(0, 6);
  return cachedEra;
};

const roundToHundredths = (number) => Math.round(number * 100) / 100;

// `{ [key]: value }` when the value is truthy, else an empty object.
// Spread into a log line, it leaves an unset field off.
const fieldIfSet = (key, fieldValue) => (fieldValue ? { [key]: fieldValue } : {});

// The names of a run's corrupted items, or nothing when it has none.
// An older run holds its one corrupted item as an object, not a list.
const corruptedField = (corrupted) => {
  const corruptedItems = corrupted ? [].concat(corrupted) : [];
  return corruptedItems.length ? { corrupted: corruptedItems.map((corruptedItem) => corruptedItem.name) } : {};
};

// A foe's blast, controls and debuffing attacks as the log keeps them.
const describeBlast = (blast) => ({
  every: roundToHundredths(blast.every),
  damage: Math.round(blast.damage),
  tags: blast.tags,
});
const describeControl = (control) => ({
  id: control.id,
  every: roundToHundredths(control.every),
  duration: roundToHundredths(control.duration),
});
const describeDebuff = (debuff) => ({
  id: debuff.id,
  every: roundToHundredths(debuff.every),
  duration: debuff.duration,
});

// An enemy as it started: its numbers, and the names of its blast, controls and debuffing attacks.
const describeFoe = ({ name, stats = {} }) => ({
  name,
  hp: Math.round(stats.maxHealth),
  dps: roundToHundredths(stats.dps),
  type: stats.damageType,
  bulletResist: roundToHundredths(stats.bulletResist ?? 0),
  spiritResist: roundToHundredths(stats.spiritResist ?? 0),
  distance: stats.distance,
  ...(stats.healthRegen ? { regen: roundToHundredths(stats.healthRegen) } : {}),
  ...fieldIfSet('drain', stats.drain),
  ...fieldIfSet('antiHeal', stats.antiHeal),
  ...fieldIfSet('accuracy', stats.accuracy),
  ...(stats.blast ? { blast: describeBlast(stats.blast) } : {}),
  ...(stats.controls?.length ? { controls: stats.controls.map(describeControl) } : {}),
  ...(stats.debuffs?.length ? { debuffs: stats.debuffs.map(describeDebuff) } : {}),
  ...fieldIfSet('undying', stats.undying),
  ...(stats.adaptive ? { adaptive: true } : {}),
  ...fieldIfSet('special', stats.special?.name),
});

// One enemy group in a room: its type, and its family and affixes when it has them.
const describeGroup = (group) => ({
  type: group.type,
  ...fieldIfSet('family', group.family),
  ...fieldIfSet('affix', group.affix),
  ...fieldIfSet('affix2', group.affix2),
});

// What the hero has at a moment: level, every item, the legendary, ability tiers, permanent buffs, Rejuvs.
const build = (descent) => ({
  level: descent.level,
  items: [...descent.items.weapon, ...descent.items.vitality, ...descent.items.spirit],
  ...fieldIfSet('legendary', descent.legendary),
  tiers: descent.tiers,
  buffs: descent.buffs,
  ...(descent.enhanced?.length ? { enhanced: descent.enhanced } : {}),
  ...(descent.fragile?.length ? { fragile: descent.fragile } : {}),
  ...corruptedField(descent.corrupted),
  rejuvs: descent.rejuvs,
  health: +descent.health.toFixed(3),
});

// Appends one line to the run log: `event` is the event's name and `eventFields` its own fields.
// `balanceNumbers` are the numbers that shape a run, hashed into the line's balance era.
// Never throws: a failed write is only reported on the console.
function record(balanceNumbers, descent, event, eventFields) {
  if (!descent?.v) return; // every live run has a version; a hand-made one without it is not logged
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const isLogFull = fs.existsSync(logPath()) && fs.statSync(logPath()).size > MAX_BYTES;
    if (isLogFull) fs.renameSync(logPath(), rotatedLogPath());
    const logEntry = {
      t: Date.now(),
      e: event,
      run: descent.seed,
      bal: balanceEra(balanceNumbers),
      hero: descent.hero,
      asc: descent.ascension ?? 0,
      ...fieldIfSet('rebirth', descent.rebirth),
      ...eventFields,
    };
    fs.appendFileSync(logPath(), `${JSON.stringify(logEntry)}\n`);
  } catch (error) {
    console.error('[descent log] Could not write:', error.message);
  }
}

// The log fields for one fight, from the run as it went in, its room `spec`,
// and `run`, the engine's result from play.js simulate.
function fightData(descent, spec, run) {
  const foeUnits = (run.foes ?? []).flatMap((stage) => stage.units ?? []);
  return {
    room: spec.room,
    kind: spec.kind,
    ...(spec.final ? { final: true } : {}),
    ...fieldIfSet('boss', spec.boss),
    ...fieldIfSet('rival', spec.rival),
    ...fieldIfSet('rivals', spec.rivals),
    ...fieldIfSet('hero', spec.hero),
    ...(run.fled ? { fled: true } : {}),
    groups: (spec.groups ?? []).map(describeGroup),
    // the enemies as they started, and the hero's numbers
    foes: foeUnits.map(describeFoe),
    heroStats: run.heroStats,
    won: !!run.won,
    timedOut: !!run.timedOut,
    seconds: roundToHundredths(run.seconds ?? 0),
    cleared: run.cleared,
    stages: run.stageNames,
    hpIn: +descent.health.toFixed(3),
    hpOut: +(run.health ?? 0).toFixed(3),
    rejuvsUsed: run.rejuvsUsed ?? 0,
    ...(run.fragileBroke?.length ? { fragileBroke: run.fragileBroke } : {}),
    dealt: run.damage,
    taken: run.taken,
    healed: run.healing && {
      ...run.healing,
      by: (run.healing.by ?? []).map(({ name, healed }) => ({ name, healed })),
    },
    build: build(descent),
  };
}

module.exports = { record, fightData, build };
