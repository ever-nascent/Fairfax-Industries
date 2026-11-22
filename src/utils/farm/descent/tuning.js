// Descend's numbers: room counts, chances, the hero deals' values, the Ascension rules, enemy strength and
// the seeded dice.
const { MAX_ITEMS } = require('../levels');
const { MAX_REJUVS } = require('../play');

const ROOMS_PER_FLOOR = 5; // 4 fights and a boss
const FLOORS = 8;
const LAST_ROOM = FLOORS * ROOMS_PER_FLOOR; // the Patron, then the Weakened Patron
const TOKEN_ROOM = 25; // the end of floor 5: a Character Unlock Token, once per member
const SKIP_HEAL = 0.25; // skipping a pick heals this share of max health
const SKIP_BUFFS = 3; // every skipped reward also grants three permanent buffs
// a legendary pick follows a boss (already a full heal), so skipping it gives 6 buffs and no heal
const LEGEND_SKIP_BUFFS = 6;
// the breather after a won room: 15% until Oct 29 ("unless you kill a medic, you dont get a passive heal"), 0
// until Nov 2, 5% until Nov 5 (after a run died in room 39), 0 again Nov 5 (more difficulty); a Medic
// Trooper's pack, Skip, bosses and items heal on top
const REST = 0;
const BOSS_BUFFS = 3; // a boss's buff pick gives this many of that permanent buff
const LITTLE_BUFF_CHANCE = 0.10; // a won fight or rival may turn up one permanent stack
const BIG_BUFF_CHANCE = 0.05; // a Bridge buff for the rest of this floor
const REROLLS_PER_FLOOR = 3;
const ENHANCED_CHANCE = 0.10; // each displayed item; +3 points after a row with none, reset when one is picked
const ENHANCED_STEP = 0.03;
const RIVAL_FROM = 3; // rivals show up from this room (never on a boss room)
const RIVAL_CHANCE = 0.15;
const BROKER_FROM = 6; // the Broker's stall can replace a fight room from here (floor 2: tier 3 items start turning up)
const BROKER_CHANCE = 0.05; // (placeholder value)
// stalls a run: 39 rooms before the Patron minus 3 still reaches level 35, and 29 pick rooms fill 12 items
const BROKER_MAX = 3;
// Event rooms ("more random events that are deadlock like, and give breathing room"; "Descend events"). Runs from
// VERSION 3 on. A floor holds at most one, from EVENT_FROM, never on a boss room, beside a rival or a stall.
// Passing one is +1 level (39 rooms
// minus up to 8 events and 3 stalls must still reach level 35), no item pick. every number here is (placeholder value)
const EVENT_FROM = 3;
// a floor's chance of an event room (EVENT_CHANCE=0 in the sims: the runs without events, to compare)
const EVENT_CHANCE = Number(process.env.EVENT_CHANCE ?? 0.5);
const EVENT_KINDS = ['rest', 'breather', 'urn', 'wounded', 'dealer', 'patron', 'teleporter'];
// The second batch ("add everything we discussed"; in "Descend events"):
const URN_ROOMS = [2, 4]; // the Soul Urn is carried a random number of rooms in this range, then delivered
const URN_BUFFS = 4; // delivering it pays 4 permanent buffs (the game's 4 Golden Statue buffs, the wiki)
const ALLY_FIGHTS = [2, 4]; // a recruited wounded rival fights beside you a random number of fights in this range
const ALLY_HEALTH = 0.7; // its health, like a rival's
// the Patron's Favor, Weaken: both of the bottom's Patrons fight with this much less health and damage (a
// default, his "you choose")
const BLESSING = 0.2;
// The Patron's Favor is a pick of four: 'heal' (full health now), 'bless' (weaken the bottom's Patrons),
// 'empower' (EMPOWER more
// health, weapon damage and spirit power for the rest of the run, as Rebirth ranks; my number) and 'ally' (a
// random hero fights beside you, like a recruit).
const PATRON_GIFTS = ['heal', 'bless', 'empower', 'ally'];
const EMPOWER = 0.1; // 0.2 until Nov 6 (too strong)
// the Teleporter only lands in no-fight rooms
const TELEPORT_TO = ['broker', 'rest', 'breather', 'urn', 'wounded', 'dealer'];
// Hero rooms. From VERSION 4 a room that rolls a rival holds a hero who is, a third each, a rival
// to fight (as before), a wounded hero to assist (the Wounded room: recruit them as an ally; any hero), or a
// hero interaction (an offer);
// accepting or turning them down passes the room like an event (+1 level and a pick). Interactions are only
// his approved ones so far
// (`VISITS[hero]` = its deal, or a list of deals rolled evenly: McGinnis' upgrade or her Mini Turret).
const VISITS = {
  Violet: 'replica',
  Graves: 'ghouls',
  McGinnis: ['upgrade', 'turret'],
  Solomon: 'castling',
  Sinclair: 'assistant',
  Paige: 'plot',
  Victor: 'fuse',
  Paradox: 'capsule',
  Mirage: 'travel',
  Rem: 'helper',
  Dynamo: 'lesson',
  Ivy: 'rescue',
  Infernus: 'stoke',
  Billy: 'smash',
  'Mo & Krill': 'burrow',
  'Nurse Harrow': 'harrow',
  Vyper: 'venom',
  'Rat King': 'rats',
};
// Infernus' Stoke the Fire (my idea from Inscryption's campfire): hand him an Item; each Stoke tempers it
// (stats.js TEMPERED a Stoke),
// the first is safe, each one after burns the Item to ash at STOKE.burn (the Stoke about to be pressed). Take
// It Back keeps what it has. Placeholders.
const STOKE = { burn: [0, 0.25, 0.5, 0.75] };
// the run VERSION a hero's deal came in: an older run's rooms stay as they were
const DEAL_SINCE = { Ivy: 6, Infernus: 8, Billy: 9, 'Mo & Krill': 9, 'Nurse Harrow': 9, Vyper: 9, 'Rat King': 9 };
// every number below is (placeholder value)
// Violet's copy, by the item's tier (the better the item, the lower the chance)
const REPLICA_CHANCE = [0.9, 0.7, 0.5, 0.3];
const UPGRADE_COST = 0.1; // McGinnis' upgrade costs this share of the current health, win or fail (placeholder)
const MCGINNIS_CHANCE = [0.8, 0.65, 0.5]; // McGinnis' upgrade of a Tier 1 / 2 / 3 item (a fail makes it Fragile)
// each Ghoul Graves lends costs this share of the hero's current health; up to MINIONS.ghoul.count of them
const GHOUL_COST = 0.05;
// Paradox's Time Capsule (and calls, Nov 7): a held Item with a cooldown is sealed away and comes back at a
// random room before the floor ends, its
// cooldown CAPSULE.perRoom shorter for every room it was held (permanently, `itemCd`). A legendary shatters
// out and rerolls its cooldown altogether (x low..high).
const CAPSULE = { perRoom: 0.1, legendary: [0.5, 1.3] }; // placeholders
// Dynamo's Lesson (and calls, Nov 7): he coaches the hero on one kind of enemy of the NEXT floor and grades
// how well the hero has done so far (the health it
// has kept: `min` of the health share). The grade sets how much it helps, automatically, for that whole
// floor: damage taken from that kind cut and damage dealt to it
// raised by `power`. Placeholders.
const GRADES = [
  { letter: 'A', min: 0.8, power: 0.35 },
  { letter: 'B', min: 0.6, power: 0.28 },
  { letter: 'C', min: 0.4, power: 0.2 },
  { letter: 'D', min: 0.2, power: 0.12 },
  { letter: 'F', min: 0, power: 0.06 },
];
// Ivy's Air Drop (and calls, Nov 7): a promise held until a fight (not a boss, not the Patron) would kill the
// hero. She plucks it out and takes it RESCUE.back rooms back
// (never past the start of the floor), at RESCUE.health, to a Rest Stop. The rooms from there to the one that
// was lost are fought again, fresh enemies, with no Level and no pick
// (the room that was lost pays as usual). Once. Placeholders.
const RESCUE = { back: 3, health: 0.25 };
// Sinclair's Spectral Assistant: each landed shot is followed by one at half its damage, for 3 fights
const ASSISTANT = { echo: 0.5, fights: 4 };
// Minions that fight beside you, sized off a lane trooper of the room they fight in: Graves' Ghouls (up to 3,
// until they fall or this floor's boss is beaten), McGinnis'
// Mini Turret (1, for 3 fights), the Rift's Rift Troopers (5, for the rest of the floor, its boss included).
// One that falls is gone.
const MINIONS = {
  // no `fights`: they stay until they fall or the floor's boss is beaten
  ghoul: { name: 'Ghoul', health: 0.8, dps: 1, damageType: 'melee', count: 3 },
  // stays until it falls or the floor's boss is beaten; the Item given sets its strength (`tiers`: x health
  // and damage by Tier 1 / 2; placeholder)
  turret: { name: 'Mini Turret', health: 0.7, dps: 1.5, count: 1, tiers: [1, 1.6] },
  rift: { name: 'Rift Trooper', health: 1, dps: 1, count: 5 },
  // the Rat King's: named rats, one more after each fight won with one standing, until the Floor's boss is
  // beaten; `rats` on the entry holds each one's name
  rat: { name: 'Rat', health: 0.25, dps: 0.3, count: 1 },
  // Rem's: stays until it falls; the Items it is fed set its stats (HELPER)
  helper: { name: 'Lil Helper', health: 0.4, dps: 0.5, count: 1 },
};
// Rem's Lil Helper (and calls, Nov 7): feed it an Item to take it (the Item is gone), then any Item you are
// offered but not taking, on every pick screen.
// An Item's slot picks the stat (Weapon: its damage, Vitality: its health, Spirit: the resist it gives you)
// and its tier sets how much, perTier a tier (
// "each tier is 2%"). The aura is capped (a resist that never ends would make the run unloseable). Placeholders.
// No limit on feeding, and none on the resist ("we don't have a limit"): the resist compounds, so it keeps
// growing but a plain 100% is never reached.
// Nurse Harrow ("3 perma buffs per heal, you can hit it as long as you have buffs, and you can choose to
// leave at any time"): each heal costs `cost`
// Perma-Buff stacks (from the biggest pile) and restores `heal` of Max Health . Mo & Krill's Burrow needs
// BURROW_MIN rooms to dig past.
const HARROW = { heal: 0.3, cost: 3 };
const BURROW_MIN = 2;
const VENOM_ROOMS = 3; // Vyper's poisoned weapon: rooms it lasts; the poison itself is `VENOM` in engine.js
// The Rat King's rats: Rabies Ronnie is `ronnie` x a Rat's health and damage and his bites may give an enemy
// rabies (`infect` a bite; the engine's `rabid`: it fights
// the other enemies, for good, never a boss or a hero). A Rat's bite takes Bullet Resist off an enemy (`GNAW`
// in engine.js). Up to `cap` Rats. Placeholders but .
const RAT = { cap: 6, ronnie: 4, infect: 0.25 };
const HELPER = { perTier: 0.02, aura: 0.02 };
// The Rift: you and 1-6 rival heroes, everyone against everyone. Win it and 5 Rift Troopers fight with you
// for the rest of the floor.
// Lose it and your hero flees (never dies here) with the health it had left, at least `flee`, and gets
// nothing. Rift Troopers, the wiki
// (Unstable Rift / Trooper, Nov 6): larger, black, +100% health and damage over a normal trooper, +20% more
// for each Rift before it (at most +160%),
// 25% melee resist, 30% spirit resist (+5% a Rift, at most 45%). The rivals are rolled like a rival room's (a
// level or two lower, 70% health).
// With a Rejuv in hand the hero fights on below `flee` (it dies and gets back up instead). A rival may flee too:
// once at `rivalFlee.at` of its health it has one `chance` to run, and is out of the Rift (placeholders, to tune).
const RIFT = {
  heroes: [1, 6],
  flee: 0.1,
  seconds: 120,
  rivalFlee: { at: 0.3, chance: 0.4 },
  bonus: 1,
  step: 0.2,
  cap: 1.6,
  melee: 0.25,
  spirit: 0.3,
  spiritStep: 0.05,
  spiritCap: 0.45,
};
const REST_HEAL = 0.35; // the rest stop's Rest
// the rest stop's Tinker enhancing the item ("more often than not"); a failed one does nothing and gives no
// heal
const TINKER_CHANCE = 0.60;
// what the crates and the Golden Statue give: a permanent buff, else a heal, else a bridge buff
const BREATHER = { buff: 0.5, heal: 0.3 };
const BREATHER_HEAL = 0.30;
const SLOT_ROOMS = [20, 30]; // Ascension 8+: 10 item slots, one more after each of these rooms
const BROKER_COST = 0.10; // corrupting costs a small share of max health, not souls
const AFFIX_FROM = 4; // enemies may roll an affix from this room, more often deeper
// affixed groups a fight room holds at most, one more from A18 (Nov 2: from floor 5 a third of the rooms had
// 3-5)
const MAX_AFFIXED = 2;
const MAX_UNITS = 6; // enemies in one room (the live message has a field per enemy)
const UPGRADE_CHANCE = 0.35; // each pick slot offers an upgrade of a held item this often, when there is one
const STALE_MS = 60 * 1000; // a 'fighting' claim older than this (the bot stopped mid-fight) can be fought again
// Ascensions (20 levels, unlocked per member, picked on the start screen and fixed once the run starts). Each
// level keeps
// every level below it. Clearing the descent at level N unlocks N + 1 for all of the member's heroes.
// Redesigned Oct 29 ("focus more on our game and less so being a carbon copy of slay the spire's, and to
// actually increase difficulty"; his
// calls: no names, just "Ascension N"; A17-A19 kept).
// "Elites" are affixed enemies; "room enemies" are a fight room's (not bosses or rivals).
// the sizes in ASC are placeholders (Oct 29: before room fights were made to hurt, 4 / 1 / 2 of 56 good-pick
// runs cleared A12 / A16 / A20;
// after, about half clear A0 and 4 / 28 A4); he says when it is too hard.
const MAX_ASCENSION = 20;
// Sim only: ASC_ONLY=n turns on rule n alone (tools/farm-sim.js --only=n), at any ascension >= n; unset,
// rules stack as usual.
const ONLY = Number(process.env.ASC_ONLY) || 0;
const on = (ascension, level) => (ONLY ? level === ONLY && ascension >= level : ascension >= level);
// Oct 29 retune ("adjust the ascensions appropriately"; good picks cleared nothing from A5 up): A3 rivals no
// longer a level closer, A5 half a
// floor behind instead of a whole one, A11 elites +10% instead of +20%, A14 1 Rejuv (after a day at 2), A15
// from floor 5 instead of 3, A16 +5% resist
// instead of +10%, floor 1-2 bosses a little softer (EARLY_BOSS); then A1 +1 threat point instead of 2, A2 / A6
// +5% instead of +10%, A7 cuts healing 10% instead of 20%; then A17 / A19 10% more often (was 25%) and 0.5 s
// longer (was 1 s), A18 rivals 1 level
// below you (was your level).
// Nov 2 reshape ("balance the modes once and for all"; measured rule by rule, each from full health along the
// same runs: A1 +25% health lost,
// A9 +25%, A18 +21%, A11 +12%, while A3, A10, A19 and A20 cost 0-1%): A1 from floor 6 (was floor 3), A4 from
// floor 5 (was 4), A8 10 slots (was 9), A9
// only floors 5-7's bosses, A10 from floor 2 at 40% (was floor 5 at 30%), A11 +5% (was 10%), A13 90% / 20%
// (was 80% / 15%), A18 half again as many
// affixes (was twice) and the second affix from floor 6. Each level now adds a similar step.
// Nov 6: the Oct 29 redesign's numbers were put back ("re-add all of the ascension difficulties"), undone Nov
// 7 ("revert the ascension
// difficulties to as they were before"), and put back again Nov 13 ("re-add the difficulty that was removed
// before"; he picked the Nov 6 numbers):
// the retune and the Nov 2 reshape above are NOT in force. A10 stays tougher heroes, A14 1 Rejuv, at most 2
// affixed groups a room (3 from A18).
// Nov 6: A10's boss revive ("floor bosses get back up once at 40% health") is gone; A10 was 1 Reroll a Floor
// for a few hours (too hard), now tougher heroes.
// Nov 16: every percentage here is 0.5 points harder (room / elite / boss 5.5%, wards 2.5%, healbane 10.5%,
// walk cost 10.5%, rivals 50.5% more often, A17 10.5% more often, A19 5.5% sooner, rival health 85.5%).
const ASC = {
  room: 0.055,
  elite: 0.055,
  boss: 0.055,
  wards: 0.025,
  healbane: 0.105,
  faster: 0.895,
  bossFaster: 0.945,
  siege: 0.45,
  longer: 0.4,
  walkCost: 0.105,
  heroHealth: 0.855,
  rivalOften: 1.505,
};
const asPercent = (fraction) => +(fraction * 100).toFixed(1); // 0.055 -> 5.5
const ASCENSIONS = [
  null,
  { text: 'From Floor 6, fight rooms bring one more enemy.' },
  { text: `Room enemies have ${asPercent(ASC.room)}% more health.` },
  { text: `Rivals show up ${asPercent(ASC.rivalOften - 1)}% more often; Walk Away costs ${asPercent(ASC.walkCost)}% health.` },
  { text: 'From Floor 5, Floor bosses fight with 2 Swarmlings.' },
  { text: 'Item picks lean half a Floor behind.' },
  { text: `Room enemies deal ${asPercent(ASC.room)}% more damage.` },
  { text: `Every enemy hit cuts your healing ${asPercent(ASC.healbane)}% for 3 s.` },
  { text: '10 item slots; one more opens after the bosses of Floors 4 and 6.' },
  { text: 'The bosses of Floors 5, 6 and 7 give no level.' },
  // (1 Reroll a Floor, which replaced the boss revive that day, hit too hard)
  { text: `Rival, Rift and recruited heroes are a level closer and have ${asPercent(ASC.heroHealth)}% health, not ${ALLY_HEALTH * 100}%.` },
  { text: `Affixed enemies have ${asPercent(ASC.elite)}% more health and damage.` },
  { text: `Bosses have ${asPercent(ASC.boss)}% more health and damage.` },
  { text: 'Skip heals 20% instead of 25%; bosses heal you back to 90% instead of full.' },
  { text: 'Carry at most 2 Rejuvs.' },
  { text: 'You can only choose **2** Items rather than **3**.' },
  { text: `Room enemies resist ${asPercent(ASC.wards)}% more bullet and spirit damage.` },
  { text: `Enemies curse, control, debuff and heal 10.5% more often; their curses and stuns last ${ASC.longer} s longer.` },
  { text: `More affixes, two on each from Floor 7; rivals a level closer; silences and disarms ${ASC.longer} s longer.` },
  { text: `Bosses use blasts, controls, debuffs and specials ${asPercent(1 - ASC.bossFaster)}% sooner; their stuns and curses ${ASC.longer} s longer.` },
  // the two openers fight with ASC.siege of their health
  { text: 'Room 40 is the Base Guardian, the Shrine, the Patron and the Weakened Patron in one fight.' },
];
// The run's own numbers at its ascension (`d.ascension`, 0 for runs from before ascensions).
function rules(descent) {
  const at = (level) => on(descent?.ascension ?? 0, level);
  const room = descent?.room ?? 1;
  return {
    ascension: descent?.ascension ?? 0,
    rest: REST,
    bossHeal: at(13) ? 0.9 : 1, // a won boss heals back up to this
    skipHeal: at(13) ? 0.2 : SKIP_HEAL, // A13 was "the breather heals 10%" until the breather went
    startHealth: 1,
    maxItems: at(8) ? MAX_ITEMS - SLOT_ROOMS.filter((slotRoom) => room <= slotRoom).length : MAX_ITEMS,
    // the rooms after which the locked item slots open (the build card's locks)
    lockedSlots: at(8) ? SLOT_ROOMS.filter((slotRoom) => room <= slotRoom) : [],
    // 1 from Oct 29; 2 since Nov 14 (alone it took 14 points off the clear rate, the most of any level)
    maxRejuvs: at(14) ? 2 : MAX_REJUVS,
    enhanced: ENHANCED_CHANCE, enhancedStep: ENHANCED_STEP, bossBuffs: BOSS_BUFFS, healthScale: 1,
    little: LITTLE_BUFF_CHANCE, big: BIG_BUFF_CHANCE, skipBuffs: SKIP_BUFFS, rerolls: REROLLS_PER_FLOOR,
    slowFarm: at(5), shortStock: at(15), deniedSouls: at(9) && room > 20 && room < LAST_ROOM, walkCost: at(3)
      ? ASC.walkCost
      : 0,
  };
}
// A16: room enemies resist more (Oct 29: on bosses too no hero cleared A16 in 56 runs); A7: every enemy cuts healing.
function warded(enemyUnit, ascension, boss = false) {
  if (on(ascension, 16) && !boss) {
    enemyUnit.stats.bulletResist = resist(enemyUnit.stats.bulletResist + ASC.wards);
    enemyUnit.stats.spiritResist = resist(enemyUnit.stats.spiritResist + ASC.wards);
  }
  if (on(ascension, 7) && !(enemyUnit.stats.antiHeal?.cut > ASC.healbane)) enemyUnit.stats.antiHeal = {
    cut: ASC.healbane,
    seconds: 3,
  };
}
// Blasts, controls, debuffing attacks and specials come `ASC.faster` as far apart (A17 for room enemies, A19
// for bosses).
function faster(enemyUnit, rate = ASC.faster) {
  if (enemyUnit.stats.blast) enemyUnit.stats.blast = {
    ...enemyUnit.stats.blast,
    every: enemyUnit.stats.blast.every * rate,
  };
  enemyUnit.stats.controls = (enemyUnit.stats.controls ?? []).map((control) => ({
    ...control,
    every: control.every * rate,
  }));
  enemyUnit.stats.debuffs = (enemyUnit.stats.debuffs ?? []).map((debuff) => ({
    ...debuff,
    every: debuff.every * rate,
  }));
  if (enemyUnit.stats.special?.chance) enemyUnit.stats.special = {
    ...enemyUnit.stats.special,
    chance: Math.min(1, enemyUnit.stats.special.chance / rate),
  };
}
// The hero's crowd control with one of `tags` lasts `ASC.longer` seconds more (A17 room enemies' and A19
// bosses' curses and stuns
// (a grapple is a stun), A18 room enemies' silences and disarms).
const CURSE_STUN = ['curse', 'stun'];
const SILENCE_DISARM = ['silence', 'disarm'];
function longer(enemyUnit, tags) {
  const hits = (tagList) => tagList.some((tag) => tags.includes(tag));
  const blast = enemyUnit.stats.blast;
  // the engine's default blast tag
  if (blast?.curse > 0 && hits(blast.tags ?? ['sleep'])) enemyUnit.stats.blast = {
    ...blast,
    curse: blast.curse + ASC.longer,
  };
  enemyUnit.stats.controls = (enemyUnit.stats.controls ?? []).map((control) => (control.duration > 0
    && hits(control.tags)
    ? { ...control, duration: control.duration + ASC.longer }
    : control));
}
// How strong a room's enemies are: room 1 at TUNE, then TUNE.growth more every room, compounding (a kitted
// hero is many times a fresh one, like waves).
// Oct 29 (twice: room fights too easy, then "make all enemies hit harder and more accurately"): dps 1 -> 1.3
// (rooms and bosses), room enemies
// +10% damage a floor, and every Descend enemy's `accuracy` (engine.js: the share of hits a dodge or evasion
// would take that land anyway).
// What the hero can take off a Descend enemy's damage at most, slows and damage cuts together (engine.js
// attackRate / output; Nov 2): uncapped, the heroes
// and items that slow or weaken (Graves, Solomon, Lady Geist, Juggernaut, Suppressor...) left a boss 17-40%
// of its damage and carried every run.
const OUTPUT_FLOOR = 0.5;
// health 0.85 -> 1.0 again // 0.9 -> 1.0 (it felt too easy) // health 1 -> 0.85 and hpLate below: (enemy
// health cut, enemy damage kept) // enemy damage lower, twice (1.1 -> 1.0 -> 0.9; 10 good-pick Venator runs:
// A0 6 cleared, A10 2, A20 2)
const TUNE = { health: 1.0, dps: 1.0,
 // late and hpLate 0.066 -> 0.05 (every hero above 45% at every ascension; Ascension 20 runs ended on Floors
 // 7 and 8)
 growth: 0.14, knee: 15, late: 0.05, hpLate: 0.05, roomFloor: 0.1, accuracy: 0.5 };
// `growth` a room up to room `knee`, then `late` a room: steep where a build's picks start to tell, gentler
// towards the bottom
// Nov 4 ("a bit too easy again"): the full `late` growth again on every room to the end; from Nov 2 rooms
// 36-40 grew half as fast.
const lateRooms = (room) => Math.max(0, room - TUNE.knee);
const power = (room) => (1 + TUNE.growth) ** (Math.min(room, TUNE.knee) - 1) * (1 + TUNE.late) ** lateRooms(room);
// Enemy health grows a little slower than enemy damage past the knee (`hpLate` instead of `late`; 6.6% ->
// 5.5% a room). back to 6.6% (same as damage).
const hpPower = (room) => (1 + TUNE.growth) ** (Math.min(room, TUNE.knee) - 1) * (1 + TUNE.hpLate) ** lateRooms(room);
const floorOf = (room) => Math.ceil(room / ROOMS_PER_FLOOR);
// threat points a fight room spends on enemies
const budgetOf = (room, ascension = 0) =>
  Math.min(10, 5 + Math.floor(room / 4)) + (on(ascension, 1) && room > 25 ? 1 : 0);
// Seeded dice: one stream per (seed, room, what).
function dice(...parts) {
  let hash = 2166136261;
  for (const character of parts.join(':')) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (options, rng) => options[Math.floor(rng() * options.length)];
const take = (options, count, rng) => {
  const remaining = [...options];
  const picked = [];
  while (picked.length < count && remaining.length) picked.push(remaining.splice(
    Math.floor(rng() * remaining.length),
    1,
  )[0]);
  return picked;
};
// Affixes (the Isaac "champion" idea): the four camp traits plus a few the engine already knows (regen,
// lifesteal, a heal cut, a curse, more health).
// Berserk from the plan still needs engine work; left out until needed. Armor-breaking is Eroding.
const resist = (amount) => Math.max(0, Math.min(0.9, amount));
// 9: Billy's Smash and Grab; 8: Two Doors; 7: hero rooms are spaced against hero rooms only, never the same
// outcome three times in a row; 6: Ivy's Rescue; 3: event rooms; 4: hero rooms and the Rift; 5: a kind that
// just came is less likely next (`specials`)
const VERSION = 9;

module.exports = {
  ROOMS_PER_FLOOR, FLOORS, LAST_ROOM, TOKEN_ROOM, SKIP_HEAL, SKIP_BUFFS, LEGEND_SKIP_BUFFS, REST, BOSS_BUFFS,
  LITTLE_BUFF_CHANCE, BIG_BUFF_CHANCE, REROLLS_PER_FLOOR, ENHANCED_CHANCE, ENHANCED_STEP, RIVAL_FROM,
  RIVAL_CHANCE, BROKER_FROM, BROKER_CHANCE, BROKER_MAX, EVENT_FROM, EVENT_CHANCE, EVENT_KINDS, URN_ROOMS,
  URN_BUFFS, ALLY_FIGHTS, ALLY_HEALTH, BLESSING, PATRON_GIFTS, EMPOWER, TELEPORT_TO, VISITS, STOKE,
  DEAL_SINCE, REPLICA_CHANCE, UPGRADE_COST, MCGINNIS_CHANCE, GHOUL_COST, CAPSULE, GRADES, RESCUE, ASSISTANT,
  MINIONS, HARROW, BURROW_MIN, VENOM_ROOMS, RAT, HELPER, RIFT, REST_HEAL, TINKER_CHANCE, BREATHER,
  BREATHER_HEAL, BROKER_COST, AFFIX_FROM, MAX_AFFIXED, MAX_UNITS, UPGRADE_CHANCE, STALE_MS, MAX_ASCENSION, on,
  ASC, ASCENSIONS, rules, warded, faster, CURSE_STUN, SILENCE_DISARM, longer, OUTPUT_FLOOR, TUNE, power,
  hpPower, floorOf, budgetOf, dice, pick, take, resist, VERSION,
};
