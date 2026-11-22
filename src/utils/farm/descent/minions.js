// Minions that fight beside the hero: Ghouls, the Mini Turret, Rift Troopers, Rats and the Lil Helper. Also
// the Rift's flight and Ivy's rescue.
const { enemy } = require('../engine');
const { RAT_NAMES, RONNIE } = require('../ratNames');
const {
  HELPER, MINIONS, RAT, RESCUE, RIFT, ROOMS_PER_FLOOR, TUNE, dice, floorOf, hpPower, pick, power,
} = require('./tuning');
const { ARCHETYPES } = require('./enemies');
const { fragileOf } = require('./runHero');

// These live in parts that also need this one, so each is looked up the first time it is called.
const dropItem = (...args) => require('./runChanges').dropItem(...args);
const roomPassed = (...args) => require('./events').roomPassed(...args);

// ---- minions: `minions` on the run, [{ kind, count, fights? (left), floor? (a Rift's: until that floor's
// boss is beaten), rifts? }] ----
// Each one is a lane trooper of the room it fights in, at its kind's share of health and damage (a Rift
// Trooper: the wiki's bonus for the Rifts before it).
function minionUnit(minion, room, rat = null) {
  const minionKind = MINIONS[minion.kind];
  const trooperStats = ARCHETYPES.trooper.stats;
  const bonus = minion.kind === 'rift' ? 1 + Math.min(RIFT.cap, RIFT.bonus + RIFT.step * (minion.rifts ?? 0)) : 1;
  const hit = power(room) * (1 + TUNE.roomFloor * (floorOf(room) - 1));
  const strength = rat?.ronnie ? RAT.ronnie : minionKind.tiers?.[(minion.tier ?? 1) - 1] ?? 1;
  // the Lil Helper: what it was fed
  const kh = minion.kind === 'helper' ? 1 + HELPER.perTier * (minion.v ?? 0) : strength;
  const kd = minion.kind === 'helper' ? 1 + HELPER.perTier * (minion.w ?? 0) : strength;
  const fighter = enemy(minionKind.name, { maxHealth: trooperStats.maxHealth
    * TUNE.health
    * hpPower(room)
    * minionKind.health
    * bonus
    * kh, dps: trooperStats.dps
      * TUNE.dps
      * hit
      * minionKind.dps
      * bonus
      * kd, distance: trooperStats.distance, damageType: minionKind.damageType ?? 'bullet',
    ...(minion.kind === 'rift'
      ? { spiritResist: Math.min(RIFT.spiritCap, RIFT.spirit + RIFT.spiritStep * (minion.rifts ?? 0)) }
      : {}) });
  if (minion.kind === 'rift') fighter.stats.meleeResist = RIFT.melee;
  fighter.minion = minion.kind;
  if (rat) { fighter.name = rat.name; fighter.rat = true; if (rat.ronnie) fighter.ronnie = RAT.infect; }
  return fighter;
}
const minionUnits = (descent, spec) =>
  (descent.minions ?? []).flatMap((minion) => (minion.rats
    ? minion.rats.map((rat) => minionUnit(minion, spec.room, rat))
    : Array.from({ length: minion.count }, () => minionUnit(minion, spec.room))));
// After a fight: the minions still standing stay, one fight less for those lent for a few; a Rift's go once
// their floor's boss is beaten. The
// Assistant is one fight less too, and Plot Armor is gone once it saved the hero.
function afterMinions(descent, run, spec) {
  let at = 0;
  const left = run.minionsLeft ?? [];
  descent.minions = (descent.minions ?? []).map((minion) => {
    const flags = left.slice(at, (at += minion.count));
    const alive = flags.filter(Boolean).length;
    return {
      ...minion,
      count: alive,
      ...(minion.rats ? { rats: minion.rats.filter((_, ratIndex) => flags[ratIndex]) } : {}),
      ...(minion.fights ? { fights: minion.fights - 1 } : {}),
    };
  })
    .filter((minion) => minion.count > 0
      && (minion.fights == null || minion.fights > 0)
      && !(minion.floor && spec.kind === 'boss' && floorOf(spec.room) >= minion.floor));
  // a fight won with a Rat standing: one more joins
  const rats = descent.minions.find((minion) => minion.kind === 'rat');
  if (rats && rats.count < RAT.cap) { rats.rats.push(rollRat(descent, spec.room)); rats.count = rats.rats.length; }
  if (!descent.minions.length) delete descent.minions;
  if (descent.assistant && --descent.assistant.fights <= 0) delete descent.assistant;
  if (run.plotUsed) delete descent.plotArmor;
}
function rollRat(descent, room) {
  let pool = RAT_NAMES.filter((ratName) => !(descent.ratUsed ??= []).includes(ratName));
  if (!pool.length) { descent.ratUsed = []; pool = RAT_NAMES; }
  const name = pick(pool, dice(descent.seed, room, 'rat', descent.ratUsed.length));
  descent.ratUsed.push(name);
  return { name, ...(name === RONNIE ? { ronnie: true } : {}) };
}
const lend = (descent, kind, extra = {}) => {
  descent.minions = [
    ...(descent.minions ?? []).filter((minion) => minion.kind !== kind),
    { kind, count: MINIONS[kind].count, ...(MINIONS[kind].fights ? { fights: MINIONS[kind].fights } : {}), ...extra },
  ];
};
// The Rift lost: the hero fled with the health it had left (at least RIFT.flee) and gets nothing; the room is passed.
// A Rejuv, or the hero nearly dead (they broke mid-fight, hero.js), shatters the Fragile Items: after a won
// room and a fled Rift.
function shatterAfter(descent, run) {
  if (!((run.rejuvsUsed > 0 || run.fragileBroke?.length) && fragileOf(descent).length)) return;
  descent.shattered = {
    room: run.spec.room,
    names: [...fragileOf(descent)],
    why: run.fragileBroke?.length ? 'health' : 'rejuv',
  };
  for (const name of descent.shattered.names) dropItem(descent, name, true);
}
function fleeRift(descent, run) {
  const { spec } = run;
  descent.health = Math.max(RIFT.flee, run.health);
  descent.rejuvs = Math.max(0, descent.rejuvs - run.rejuvsUsed);
  shatterAfter(descent, run);
  descent.kept = { ...descent.kept, ...run.kept, ...run.stacks };
  afterMinions(descent, run, spec);
  descent.fled = { room: spec.room };
  roomPassed(descent, spec.room);
  descent.room = spec.room + 1;
  descent.phase = 'ready';
}
// Ivy's Rescue: a fight (not a boss) that would have killed the hero. Ivy takes it back to a Rest Stop
// RESCUE.back rooms earlier, but not before the start of the floor.
// Returns false when she can't (the first room of a floor has nowhere to go back to).
const canRescue = (descent, spec) =>
  !!descent.rescue && !spec.final && spec.kind !== 'boss' && spec.room % ROOMS_PER_FLOOR !== 1;
function rescue(descent, run) {
  const { spec } = run;
  const back = Math.max((floorOf(spec.room) - 1) * ROOMS_PER_FLOOR + 1, spec.room - RESCUE.back);
  descent.rejuvs = Math.max(0, descent.rejuvs - run.rejuvsUsed);
  shatterAfter(descent, run);
  afterMinions(descent, run, spec);
  delete descent.rescue;
  delete descent.offer;
  descent.rescued = (descent.rescued ?? 0) + 1;
  descent.replay = { back, until: spec.room, n: descent.rescued };
  descent.health = RESCUE.health;
  descent.room = back;
  descent.phase = 'ready';
  return { back, until: spec.room };
}

module.exports = { minionUnits, afterMinions, rollRat, lend, shatterAfter, fleeRift, canRescue, rescue };
