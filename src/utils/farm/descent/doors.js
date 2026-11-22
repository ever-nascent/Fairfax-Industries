// Two Doors, and what a run's room is once doors, replays, held deals and allies are counted.
const { enemy } = require('../engine');
const { roster } = require('../hero');
const { specialFor } = require('../haunts');
const {
  ASC, BROKER_FROM, BROKER_MAX, CURSE_STUN, EVENT_FROM, HARROW, LAST_ROOM, OUTPUT_FLOOR, ROOMS_PER_FLOOR,
  SILENCE_DISARM, TUNE, dice, faster, floorOf, hpPower, longer, on, pick, power, warded,
} = require('./tuning');
const {
  AFFIXES, ARCHETYPES, BOSSES, FINAL, PATRONS, affixTag, groupName, groupPicture, groupPlural,
} = require('./enemies');
const { fightGroups, riftRivals, roomSpec, visitOf, woundedRival } = require('./rooms');

// ---- Two Doors (VERSION 8; "Two Doors") ----
// After a room, the next one is a choice of doors (DOORS of them); a Floor's boss and the bottom are the only
// way forward. A door is a Fight Room (its
// enemies shown), a Mystery Room (a Rival, a hero's deal, a Wounded Rival or the Broker; the Soul Urn and a
// Teleporter can hide there too; what is
// inside is not shown) or a named door (OWN_DOORS). Two doors are never the same kind, unless both are
// fights. The door taken is kept on the run
// (`path`), so the room stays what it was when the run's state moves on. every room still gives its Level
// (Level 35 is always reached);
// a named door gives no pick (`noPick`), a Mystery Room and a fight do. Every number is (placeholder value)
// Nov 16: off ("remove the door system, make it random again"): new runs walk the rooms the seed rolls, like
// VERSION 7. The code below is kept for the runs that were mid-way.
const DOORS_ON = false;
const DOORS = 2;
const DOOR = { fight: 0.64, mystery: 0.18 }; // a door's chance to be a fight / a Mystery Room; the rest is a named door
const OWN_DOORS = ['rift', 'rest', 'breather', 'urn', 'dealer', 'teleporter'];
// what a Mystery Room holds, by weight
const MYSTERY = { rival: 1, visit: 1, wounded: 1, broker: 0.75, urn: 0.35, teleporter: 0.35 };
// A door run counts the Broker's stalls it enters (`stalls`), however it got there: he gives no Level, so at
// most BROKER_MAX a run (older runs: always true).
const stallsLeft = (descent) => (descent.v ?? 0) < 8 || (descent.stalls ?? 0) < BROKER_MAX;
const hasDoors = (descent, room) =>
  DOORS_ON
    && (descent.v ?? 0) >= 8
    && !descent.path?.[room]
    && room % ROOMS_PER_FLOOR !== 0
    && room !== LAST_ROOM
    && descent.teleported?.room !== room;
function mysteryOf(descent, base, rng) {
  const { room } = base;
  const visit = visitOf(descent.seed, room, descent.hero, 'visit', heldDeals(descent), descent.v);
  const can = {
    rival: descent.path?.[room - 1]?.kind !== 'rival',
    visit: !!visit,
    wounded: !descent.ally,
    broker: room >= BROKER_FROM && stallsLeft(descent),
    urn: !descent.urn,
    teleporter: !descent.urn,
  };
  const kinds = Object.keys(MYSTERY).filter((candidate) => can[candidate]);
  let at = rng() * kinds.reduce((total, candidate) => total + MYSTERY[candidate], 0);
  const kind = kinds.find((candidate) => (at -= MYSTERY[candidate]) < 0) ?? 'rival';
  const others = roster().filter((heroName) => heroName !== descent.hero);
  return {
    ...base,
    mystery: true,
    ...(kind === 'visit' ? visit : { kind }),
    ...(kind === 'rival'
      ? { rival: pick(others, rng) }
      : kind === 'wounded' ? { rival: woundedRival(descent.seed, room, descent.hero) } : {}),
  };
}
function doorsOf(descent, room = descent.room) {
  const ascension = descent.ascension ?? 0;
  const base = { room, floor: floorOf(room), ascension, side: pick(PATRONS, dice(descent.seed, 'patron')) };
  const own = OWN_DOORS.filter((kind) => !descent.urn || (kind !== 'urn' && kind !== 'teleporter'));
  const doors = [];
  const kindOf = (door) => (door.mystery ? 'mystery' : door.kind);
  for (let doorIndex = 0; doorIndex < DOORS; doorIndex++) {
    const rng = dice(descent.seed, room, 'door', doorIndex);
    const doorRoll = rng();
    let kind = room < EVENT_FROM || doorRoll < DOOR.fight
      ? 'fight'
      : doorRoll < DOOR.fight + DOOR.mystery ? 'mystery' : pick(own, rng);
    if (doors.some((door) => kindOf(door) === kind)) kind = 'fight';
    let groups = kind === 'fight' ? fightGroups(room, ascension, rng) : null;
    // two Fight Rooms never hold the same enemies
    for (let attempt = 0; groups
      && attempt < 6
      && doors.some((door) => door.kind === 'fight'
        && roomLine(door) === roomLine({ kind, groups })); attempt++) groups = fightGroups(room, ascension, rng);
    doors.push(kind === 'fight' ? { ...base, kind, groups } : kind === 'mystery' ? mysteryOf(descent, base, rng)
      : {
        ...base,
        kind,
        noPick: true,
        ...(kind === 'rift' ? { rivals: riftRivals(descent.seed, room, descent.hero) } : {}),
      });
  }
  // Mirage's Traveler in a door run: the room she sends you to is one more door.
  if (descent.extraDoor?.room === room) doors.push({
    ...base,
    kind: descent.extraDoor.kind,
    noPick: true,
    travel: true,
    ...(descent.extraDoor.kind === 'wounded' ? { rival: woundedRival(descent.seed, room, descent.hero) } : {}),
  });
  return doors.map((door) => withoutAlly(descent, door));
}
// Take door `index` of the room the run stands before. Returns { ok, spec } or { error: 'none' }.
function chooseDoor(descent, index) {
  const spec = specOf(descent);
  const door = descent.phase === 'ready' && spec.kind === 'doors' ? spec.doors[index] : null;
  if (!door) return { error: 'none' };
  descent.path ??= {};
  // only the last few rooms are ever asked for again
  for (const room of Object.keys(descent.path)) if (room < spec.room - 8) delete descent.path[room];
  descent.path[spec.room] = door;
  if (door.kind === 'broker') descent.stalls = (descent.stalls ?? 0) + 1;
  delete descent.extraDoor;
  // the doors left behind stay open
  if (descent.doorway === true && spec.doors.length > 1) descent.doorway = {
    room: spec.room,
    doors: spec.doors.filter((_, otherIndex) => otherIndex !== index),
  };
  else if (descent.doorway?.room < spec.room) delete descent.doorway; // walked on: it closes
  return { ok: true, spec: door };
}
// The Doorman's Doorway (my idea): a held promise (`doorway: true`). At the next choice of doors the ones not
// taken are kept
// (`doorway: { room, doors }`); once that room is done the run can step back through one of them and play it
// too, under the same room number, or
// walk on (the Doorway then closes). One use. `doorwayOpen`: the doors that can be stepped back through right now.
const doorwayOpen = (descent) => (descent.doorway?.doors
  && descent.phase === 'ready'
  && descent.room === descent.doorway.room + 1
  && !descent.replay
  && !descent.path?.[descent.room] ? descent.doorway.doors : []);
function stepBack(descent, index) {
  const door = doorwayOpen(descent)[index];
  if (!door) return { error: 'none' };
  descent.room = descent.doorway.room;
  // (the first room there was a Teleporter's landing)
  if (descent.teleported?.room === descent.room) delete descent.teleported;
  descent.path[descent.room] = { ...door, doorway: true };
  if (door.kind === 'broker') descent.stalls = (descent.stalls ?? 0) + 1;
  delete descent.doorway;
  return { ok: true, spec: descent.path[descent.room] };
}
// A room after the Teleporter sent you on (`teleported` on the run): the room it landed you in, in place of
// the Teleporter's.
// Ivy's Rescue: the rooms from where she set the hero down to the one it lost. The first is a Rest Stop; the
// others are fights again, rolled fresh (a new seed
// per rescue, the first that comes out as a fight: no events, stalls or hero rooms to farm twice), keeping
// the run's side.
function replaySpec(descent, room) {
  const { back, n: replayCount } = descent.replay;
  const base = roomSpec(descent.seed, room, descent.hero, descent.ascension ?? 0, descent.v ?? 0);
  if (room === back) return { ...base, kind: 'rest' };
  let fresh;
  for (let attempt = 1; attempt <= 50 && fresh?.kind !== 'fight'; attempt++) fresh = roomSpec(
    `${descent.seed}~${replayCount}~${attempt}`,
    room,
    descent.hero,
    descent.ascension ?? 0,
    descent.v ?? 0,
  );
  return { ...fresh, ...(base.side ? { side: base.side } : {}) };
}
const specOf = (descent, room = descent.room) => {
  if (descent.replay && room >= descent.replay.back && room <= descent.replay.until) return replaySpec(descent, room);
  if (hasDoors(descent, room)) return {
    room,
    floor: floorOf(room),
    ascension: descent.ascension ?? 0,
    kind: 'doors',
    doors: doorsOf(descent, room),
  };
  const spec = descent.path?.[room]
    ?? roomSpec(descent.seed, room, descent.hero, descent.ascension ?? 0, descent.v ?? 0);
  const to = descent.teleported?.room === room ? descent.teleported.kind : null;
  // A held deal re-rolls only rooms still to come (and not the one mid-way through Graves' Ghouls): a room
  // already passed, or the one being
  // resolved, keeps its deal, or accepting Plot Armor would turn its own room into a rival's.
  const open = room >= descent.room
    && !((descent.ghoulFrom != null || descent.harrowFrom != null) && room === descent.room);
  return withoutAlly(
    descent,
    (open ? (shownSpec) => withoutHeld(descent, shownSpec) : (shownSpec) => shownSpec)(to
      ? {
        ...spec,
        kind: to,
        teleported: true,
        ...(to === 'wounded' ? { rival: woundedRival(descent.seed, room, descent.hero) } : {}),
      }
      : spec),
  );
};
// The deals the hero still has running (Paige's Plot Armor, Sinclair's Assistant, Graves' Ghouls and
// McGinnis' Turret are not offered
// again until they are used up). An interaction whose deal is held becomes another deal, or a rival when none is left.
const floorBoss = (room) => floorOf(room) * ROOMS_PER_FLOOR;
const buffTotal = (descent) => Object.values(descent.buffs ?? {}).reduce((total, addend) => total + addend, 0);
const heldDeals = (descent) =>
  [
    descent.venom && 'venom',
    ...(descent.urn || descent.replay ? ['burrow'] : []),
    ...(buffTotal(descent) < HARROW.cost ? ['harrow'] : []),
    descent.doorway && 'doorway',
    descent.smash && 'smash',
    descent.plotArmor && 'plot',
    ...(descent.rescue || descent.plotArmor || descent.urn || descent.replay ? ['rescue'] : []),
    ...(descent.rescue ? ['plot'] : []),
    descent.assistant && 'assistant',
    descent.capsule && 'capsule',
    descent.lesson && 'lesson',
    ...(descent.minions ?? []).map((minion) => ({
      ghoul: 'ghouls',
      turret: 'turret',
      helper: 'helper',
      rat: 'rats',
    })[minion.kind]),
  ].filter(Boolean);
function withoutHeld(descent, spec) {
  const held = heldDeals(descent);
  if (spec.kind !== 'visit' || !held.includes(spec.deal)) return spec;
  const again = visitOf(descent.seed, spec.room, descent.hero, 'visit', held, descent.v ?? 0);
  if (again) return { ...spec, ...again };
  const { hero, deal, ...rest } = spec;
  return {
    ...rest,
    kind: 'rival',
    rival: pick(roster().filter((heroName) => heroName !== descent.hero), dice(descent.seed, spec.room, 'not-held')),
  };
}
// The hero fighting beside you (`ally`) never shows up anywhere else while it is with you: a rival, a wounded
// hero or one of the
// Rift's heroes who would be it is another hero (from the room's own dice), an interaction with it is a rival
// room instead.
function withoutAlly(descent, spec) {
  const ally = descent.ally?.hero;
  if (!ally) return spec;
  const other = (taken) =>
    pick(
      roster().filter((heroName) => heroName !== descent.hero && !taken.includes(heroName)),
      dice(descent.seed, spec.room, 'not-ally'),
    );
  if ((spec.kind === 'rival' || spec.kind === 'wounded') && spec.rival === ally) return {
    ...spec,
    rival: other([ally]),
  };
  if (spec.kind === 'rift' && spec.rivals.includes(ally)) return {
    ...spec,
    rivals: spec.rivals.map((heroName) => (heroName === ally ? other(spec.rivals) : heroName)),
  };
  if (spec.kind === 'visit' && spec.hero === ally) {
    const { hero, deal, ...rest } = spec;
    return { ...rest, kind: 'rival', rival: other([ally]) };
  }
  return spec;
}
const affixesOf = (group) => [group.affix, group.affix2].filter(Boolean);
// The bottom room's bosses, in order (A20 puts a floor boss first).
const finalKeys = (spec) => {
  const patron = spec.patron ? [spec.patron, `${spec.patron}-weak`] : FINAL;
  return spec.siege ? ['base-guardian', 'shrine', ...patron] : spec.first ? [spec.first, ...patron] : patron;
};
// The run's Patron at the bottom (VERSION 3): 'archmother' | 'hidden-king'; null before.
const patronOf = (descent) => specOf(descent, LAST_ROOM).patron ?? null;
const otherPatron = (key) => (key === 'archmother' ? 'hidden-king' : 'archmother');
// The enemy units of a fight room.
const unitsOf = (spec) => spec.groups.flatMap((group) => {
  const archetype = ARCHETYPES[group.type];
  const asc = spec.ascension ?? 0;
  const affixes = affixesOf(group);
  const elite = affixes.length > 0;
  const damageScale = power(spec.room);
  const champ = elite && on(asc, 11) ? 1 + ASC.elite : 1;
  const health = hpPower(spec.room) * (on(asc, 2) ? 1 + ASC.room : 1) * champ;
  // room enemies hit harder each floor ("you can only die to bosses and never to troopers": a kitted hero
  // healed through them)
  const hit = damageScale * (1 + TUNE.roomFloor * (floorOf(spec.room) - 1)) * (on(asc, 6) ? 1 + ASC.room : 1) * champ;
  return Array.from({ length: archetype.count ?? 1 }, () => {
    const baseStats = archetype.stats;
    const enemyUnit = enemy(
      [...affixes.map((affix) => affixTag(affix)), groupName(group)].join(' '),
      {
        ...baseStats,
        maxHealth: baseStats.maxHealth * TUNE.health * health,
        dps: baseStats.dps * TUNE.dps * hit,
        blast: baseStats.blast && { ...baseStats.blast, damage: baseStats.blast.damage * TUNE.dps * hit },
      },
    );
    if (archetype.special) enemyUnit.stats.special = archetype.special;
    enemyUnit.kind = group.type; // what Dynamo's Lesson studies (engine.js damage)
    enemyUnit.stats.accuracy = TUNE.accuracy;
    enemyUnit.stats.outputFloor = OUTPUT_FLOOR;
    // its family's special attack (medium and large only)
    if (group.family) enemyUnit.stats.special = specialFor(group.family, archetype.size === 'small');
    for (const affix of affixes) AFFIXES[affix].apply(enemyUnit);
    warded(enemyUnit, asc);
    if (on(asc, 17)) faster(enemyUnit);
    if (on(asc, 17)) longer(enemyUnit, CURSE_STUN);
    if (on(asc, 18)) longer(enemyUnit, SILENCE_DISARM);
    return enemyUnit;
  });
});
// "2 Swarmlings, 1 Plated Brute, 1 Hexer": a room's enemies in a line (the telegraph before the fight).
function roomLine(spec) {
  if (spec.final) return finalKeys(spec).map((key) => `the ${BOSSES[key].name}`).join(', then ');
  if (spec.kind === 'boss') return `the ${bossName(spec)}${escorted(spec) ? ' and 2 Swarmlings' : ''}`;
  if (spec.kind === 'rival') return spec.rival;
  if (spec.kind === 'broker') return "the Broker's stall";
  if (spec.kind === 'rest') return 'a rest stop';
  if (spec.kind === 'breather') return 'a quiet corner';
  if (spec.kind === 'urn') return 'the Soul Urn';
  if (spec.kind === 'wounded') return `a wounded ${spec.rival}`;
  if (spec.kind === 'dealer') return 'the Curiosity Dealer';
  if (spec.kind === 'patron') return "a Patron's favor";
  if (spec.kind === 'teleporter') return 'a Teleporter';
  if (spec.kind === 'visit') return spec.hero;
  if (spec.kind === 'rift') return `the Rift: ${spec.rivals.join(', ')}`;
  if (spec.kind === 'doors') return `${spec.doors.length} doors`;
  const counts = new Map();
  for (const group of spec.groups) {
    const key = [...affixesOf(group), group.type, group.family].join(' ');
    const seen = counts.get(key) ?? { g: group, n: 0 };
    seen.n += ARCHETYPES[group.type].count ?? 1;
    counts.set(key, seen);
  }
  return [...counts.values()]
    .map(({ g: group, n: count }) => [
      count,
      ...affixesOf(group).map((affix) => affixTag(affix)),
      count === 1 ? groupName(group) : groupPlural(group),
    ].join(' '))
    .join(', ');
}
const bossName = (spec, plain = false) =>
  [spec.affix && affixTag(spec.affix, plain), BOSSES[spec.boss].name].filter(Boolean).join(' ');
// The picture for a room (`stage`: the last room's second fight): the boss, its first enemy's (a trooper
// render or a Haunt), or (a rival) null: the views draw the rival's face.
const roomPicture = (spec, stage = 0) => (spec.final
  ? BOSSES[finalKeys(spec)[stage] ?? 'patron'].icon
  : spec.kind === 'boss'
    ? BOSSES[spec.boss].icon
    : spec.kind === 'fight' ? groupPicture(spec.groups[0], spec.side) : null);
// What room `spec` holds, for View Enemy Build: { units } (the enemies, as the fight will build them) or {
// rival, kit, health } (a rival hero's kit is rolled from the run's seed, so it is the one it fights with).
// A4: from floor 5 a floor boss (not the bottom) fights with 2 Swarmlings; A10: from floor 2 it gets back up
// once (fightRoom; Nov 2 reshape).
const escorted = (spec) => !spec.final && on(spec.ascension ?? 0, 4) && spec.room > 20;

module.exports = {
  DOORS_ON, DOORS, DOOR, OWN_DOORS, MYSTERY, stallsLeft, doorsOf, chooseDoor, doorwayOpen, stepBack, specOf,
  floorBoss, buffTotal, heldDeals, finalKeys, patronOf, otherPatron, unitsOf, roomLine, bossName, roomPicture,
  escorted,
};
