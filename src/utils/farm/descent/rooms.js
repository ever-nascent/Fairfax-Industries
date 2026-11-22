// What each room of a run holds, rolled from the seed alone: fights, bosses, rivals, the Broker's stalls,
// events and hero rooms.
const { roster } = require('../hero');
const {
  AFFIX_FROM, ASC, BROKER_CHANCE, BROKER_FROM, BROKER_MAX, BURROW_MIN, DEAL_SINCE, EVENT_CHANCE, EVENT_FROM,
  EVENT_KINDS, FLOORS, LAST_ROOM, MAX_AFFIXED, MAX_UNITS, RIFT, RIVAL_CHANCE, RIVAL_FROM, ROOMS_PER_FLOOR,
  VERSION, VISITS, budgetOf, dice, floorOf, on, pick, take,
} = require('./tuning');
const {
  AFFIXES, ARCHETYPES, FAMILIES, FLOOR_BOSSES, FLOOR_ENEMIES, PATRONS, affixChance,
} = require('./enemies');

// What room `room` of a run holds (from the seed and the ascension alone, so it can be shown before the fight):
// { room, floor, ascension, kind: 'fight', groups: [{ type, affix, affix2? }] } | { kind: 'boss', boss,
// affix?, final?, first? } | { kind: 'rival', rival }
// (the rolls an ascension adds come after the others, so a room at ascension 0 is the same as before ascensions)
// Whether room `room` rolls a rival (the room's first roll, `rng` its dice when given), and whether it is
// one: never right after a rival room
// ("hero fights should not be back to back"; the room then holds a fight instead).
const rivalRolled = (seed, room, ascension, rng = dice(seed, room, 'room')) =>
  room >= RIVAL_FROM
    && room % ROOMS_PER_FLOOR !== 0
    && room !== LAST_ROOM
    && rng() < RIVAL_CHANCE * (on(ascension, 3) ? ASC.rivalOften : 1);
const rivalRoom = (seed, room, ascension) =>
  room >= RIVAL_FROM && rivalRolled(seed, room, ascension) && !rivalRoom(seed, room - 1, ascension);
// The Broker's stall: a room with no fight that replaces one now and then, never beside a rival or another
// stall, and at most
// BROKER_MAX a run (a stall gives no level and no pick, so a run must still be able to reach level 35 and a
// full build). It has its own dice,
// so a room that is not a stall is exactly what it was before. The stalls of a run, in order (from the seed
// and the ascension alone).
const stallRooms = (seed, ascension) => {
  const stalls = [];
  for (let room = BROKER_FROM; room < LAST_ROOM && stalls.length < BROKER_MAX; room++) {
    if (room % ROOMS_PER_FLOOR === 0 || dice(seed, room, 'broker')() >= BROKER_CHANCE) continue;
    if (rivalRoom(seed, room, ascension) || rivalRoom(seed, room - 1, ascension) || stalls.includes(room - 1)) continue;
    stalls.push(room);
  }
  return stalls;
};
// The event rooms of a run (VERSION 3 on): { room: kind }. Their own dice, after the rivals and stalls, so no
// other room changes. The Rift joins them from VERSION 4.
// Where a run's event rooms are, and each one's kind roll: { room: u } with u in [0, 1).
function eventSlots(seed, ascension) {
  const rollByRoom = {};
  const stalls = stallRooms(seed, ascension);
  const busy = (room) => rivalRoom(seed, room, ascension) || stalls.includes(room);
  for (let floor = 1; floor <= FLOORS; floor++) {
    const rng = dice(seed, floor, 'event');
    if (rng() >= EVENT_CHANCE) continue;
    const first = (floor - 1) * ROOMS_PER_FLOOR + 1;
    const rooms = [0, 1, 2, 3]
      .map((offset) => first + offset)
      .filter((room) => room >= EVENT_FROM && room < LAST_ROOM && !busy(room) && !busy(room - 1) && !busy(room + 1));
    if (!rooms.length) continue;
    rollByRoom[pick(rooms, rng)] = rng();
  }
  return rollByRoom;
}
const eventRooms = (seed, ascension, version = VERSION) => {
  if (version >= 5) return specials(seed, ascension, version).events;
  const kinds = version >= 4 ? [...EVENT_KINDS, 'rift'] : EVENT_KINDS;
  const kindByRoom = {};
  for (const [room, kindRoll] of Object.entries(eventSlots(seed, ascension))) {
    const kind = kinds[Math.floor(kindRoll * kinds.length)];
    // one Patron's Favor a run
    kindByRoom[room] = kind === 'patron' && Object.values(kindByRoom).includes('patron') ? 'rest' : kind;
  }
  return kindByRoom;
};
// The repeat rule (VERSION 5): the run's special rooms (hero rooms' three outcomes, the Broker's stalls,
// event rooms) in order, each
// one's kind chosen with the kind that came last made less likely: x EVENT_REPEAT, once more for each time in
// a row it came. A different kind coming
// puts the old one back to normal. A wounded hero is one kind whether a hero room or an event room held it.
// Same rooms as before, only the kinds move.
const EVENT_REPEAT = 0.7; // (placeholder value)
// VERSION 7 ("you shouldn't just get back to back to back rival fights"): the hero rooms are chosen against
// the hero rooms only, so an event or a
// stall between two of them no longer breaks a run of rivals, and the same outcome never comes a third time
// in a row (HERO_REPEAT_MAX).
const HERO_REPEAT_MAX = 2;
function specials(seed, ascension, version = VERSION) {
  const slots = eventSlots(seed, ascension);
  const stalls = stallRooms(seed, ascension);
  const events = {}, heroes = {};
  let last = null, streak = 0, heroLast = null, heroStreak = 0;
  const choose = (options, roll) => {
    const weight = options.map((candidate) => (candidate === last ? EVENT_REPEAT ** streak : 1));
    let at = roll * weight.reduce((total, addend) => total + addend);
    return options.find((_, index) => (at -= weight[index]) < 0) ?? options[options.length - 1];
  };
  for (let room = 1; room < LAST_ROOM; room++) {
    let kind;
    if (rivalRoom(seed, room, ascension)) {
      if (version >= 7) { // against the hero rooms alone
        const weight = HERO_ROOM.map((candidate) => (candidate !== heroLast
          ? 1
          : heroStreak >= HERO_REPEAT_MAX ? 0 : EVENT_REPEAT ** heroStreak));
        let at = dice(seed, room, 'visit')() * weight.reduce((total, addend) => total + addend);
        kind = heroes[room] = HERO_ROOM.find((_, index) => (at -= weight[index]) < 0)
          ?? HERO_ROOM[HERO_ROOM.length - 1];
        heroStreak = kind === heroLast ? heroStreak + 1 : 1;
        heroLast = kind;
      } else kind = heroes[room] = choose(HERO_ROOM, dice(seed, room, 'visit')());
    }
    else if (stalls.includes(room)) kind = 'broker';
    // one Patron's Favor a run
    else if (slots[room] !== undefined) kind = events[room] = choose(
      [...EVENT_KINDS, 'rift'].filter((candidate) => candidate !== 'patron'
        || !Object.values(events).includes('patron')),
      slots[room],
    );
    else continue;
    streak = kind === last ? streak + 1 : 1;
    last = kind;
  }
  return { events, heroes };
}
// The wounded rival an event room holds (any hero but the run's), from the room's own dice.
const woundedRival = (seed, room, hero) =>
  pick(roster().filter((heroName) => heroName !== hero), dice(seed, room, 'wounded'));
const between = ([lo, hi], rng) => lo + Math.floor(rng() * (hi - lo + 1));
// room kinds with nothing to fight (the Rift is fought)
const NO_FIGHT = new Set(['broker', 'visit', 'doors', ...EVENT_KINDS]);
// A hero room (VERSION 4): null (a rival, as before), { kind: 'wounded', rival } (a wounded hero to assist)
// or { kind: 'visit', hero, deal } (an interaction).
// `kind` is the room's outcome (VERSION 5 takes it from `specials`, which spaces repeats out; before, a third
// each from the room's own roll);
// `held` are deals the hero already has (`heldDeals`), which are not offered again.
const HERO_ROOM = ['rival', 'wounded', 'visit'];
function visitOf(seed, room, hero, kind = HERO_ROOM[Math.floor(dice(seed, room, 'visit')()
  * 3)], held = [], version = VERSION) {
  if (kind === 'rival') return null;
  if (kind === 'wounded') return { kind: 'wounded', rival: woundedRival(seed, room, hero) };
  // (Mirage: the next room is the boss; Dynamo: there is no next floor)
  const open = (heroName) =>
    []
      .concat(VISITS[heroName])
      .filter((deal) => !held.includes(deal)
        && !(deal === 'travel' && room % ROOMS_PER_FLOOR === ROOMS_PER_FLOOR - 1)
        && !(deal === 'lesson' && floorOf(room) >= FLOORS)
        && !(deal === 'burrow' && floorOf(room) * ROOMS_PER_FLOOR - room - 1 < BURROW_MIN));
  const pool = Object
    .keys(VISITS)
    .filter((heroName) => heroName !== hero
      && version >= (DEAL_SINCE[heroName] ?? 0)
      && roster().includes(heroName)
      && open(heroName).length);
  if (!pool.length) return null;
  const who = pick(pool, dice(seed, room, 'visit-hero'));
  return { kind: 'visit', hero: who, deal: pick(open(who), dice(seed, room, 'visit-deal')) };
}
// The Rift's rival heroes: 1-6, any but the run's, from the room's own dice.
const riftRivals = (seed, room, hero) => {
  const rng = dice(seed, room, 'rift');
  return take(roster().filter((heroName) => heroName !== hero), between(RIFT.heroes, rng), rng);
};
// A19: a quarter more health on top of A12 would be too much
const BOSS_AFFIXES = Object.keys(AFFIXES).filter((affixName) => affixName !== 'Bulwarked');
function roomSpec(seed, room, hero, ascension = 0, version = 0) {
  const rng = dice(seed, room, 'room');
  // side: the Patron this run fights (its troopers' pictures, the bottom)
  const base = {
    room,
    floor: floorOf(room),
    ascension,
    ...(version >= 3 ? { side: pick(PATRONS, dice(seed, 'patron')) } : {}),
  };
  if (room === LAST_ROOM) return {
    ...base,
    kind: 'boss',
    boss: 'patron',
    final: true,
    ...(on(ascension, 20) ? { siege: true } : {}),
    ...(version >= 3 ? { patron: pick(PATRONS, dice(seed, 'patron')) } : {}),
  };
  if (room % ROOMS_PER_FLOOR === 0) {
    const boss = pick(FLOOR_BOSSES, rng);
    return { ...base, kind: 'boss', boss };
  }
  const rivals = roster().filter((heroName) => heroName !== hero);
  if (rivalRolled(seed, room, ascension, rng) && !rivalRoom(seed, room - 1, ascension) && rivals.length) {
    const rival = pick(rivals, rng);
    const visit = version >= 4
      && visitOf(
        seed,
        room,
        hero,
        version >= 5 ? specials(seed, ascension, version).heroes[room] : undefined,
        [],
        version,
      );
    return visit ? { ...base, ...visit } : { ...base, kind: 'rival', rival };
  }
  if (stallRooms(seed, ascension).includes(room)) return { ...base, kind: 'broker' };
  const event = version >= 3 && eventRooms(seed, ascension, version)[room];
  if (event) return {
    ...base,
    kind: event,
    ...(event === 'wounded'
      ? { rival: woundedRival(seed, room, hero) }
      : event === 'rift' ? { rivals: riftRivals(seed, room, hero) } : {}),
  };
  return { ...base, kind: 'fight', groups: fightGroups(room, ascension, rng) };
}
// A fight room's enemy groups: the room's threat budget spent on its Floor's enemies (`rng`: the room's dice,
// or a door's).
function fightGroups(room, ascension, rng) {
  let budget = budgetOf(room, ascension);
  let units = 0;
  let affixed = 0;
  const groups = [];
  for (;;) {
    const can = FLOOR_ENEMIES[Math.min(FLOORS, floorOf(room))
      - 1].filter((archetypeKey) => ARCHETYPES[archetypeKey].cost <= budget
      && units + (ARCHETYPES[archetypeKey].count ?? 1) <= MAX_UNITS);
    if (!can.length) break;
    const type = pick(can, rng);
    budget -= ARCHETYPES[type].cost;
    units += ARCHETYPES[type].count ?? 1;
    const size = ARCHETYPES[type].size;
    // A18 no longer adds a third affixed group (Nov 14: the level alone took 10 points off the clear rate)
    const affix = room >= AFFIX_FROM && rng() < affixChance(room, on(ascension, 18) ? 1 : 0) && affixed < MAX_AFFIXED
      ? pick(Object.keys(AFFIXES), rng)
      : null;
    if (affix) affixed += 1;
    groups.push({ type, ...(size ? { family: pick(FAMILIES[size], rng) } : {}), affix });
  }
  if (on(ascension, 18) && room > 30) for (const group of groups) if (group.affix) group.affix2 = pick(
    Object.keys(AFFIXES).filter((affixName) => affixName !== group.affix),
    rng,
  );
  return groups;
}

module.exports = {
  eventRooms, EVENT_REPEAT, specials, woundedRival, between, NO_FIGHT, visitOf, riftRivals, roomSpec,
  fightGroups,
};
