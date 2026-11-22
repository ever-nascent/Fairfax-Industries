// Hero Farming, the member side: their farm record (hero, cooldowns, Rejuvs), and one trip. `play` claims the
// cooldown, runs the whole
// fight at once, pays the souls, and hands back snapshots the command replays as a live message..
// record (data/farm.json, per member). The member's own: { hero (the current one), bestWave: the most waves
// cleared in one run,
//   tokens: Character Unlock Tokens held, siegeTokens: [heroes whose siege win already paid a token] }
// Each hero's own (and Oct 11: "for longevity", so a member can switch heroes and keep playing): heroes: {
// <hero name>: {
// souls: its own souls (trips, roams, egg hatches and sell-backs pay into them, its items and corruption are
// bought with them; never the server balance),
//   earned: souls its trips have paid (hero level, levels.js), tiers: { <ability slot>: tier 0-3 },
// items: { weapon | vitality | spirit: [item names] } (the 12 slots), legendary (the one in the legendary
// slot), legendaries: [every legendary it
//   has got], corrupted: { name, drawback, amount } (its one corrupted item, stats.js),
// imbues: { <item name>: ability slot }, egg: souls its Golden Goose Egg has grown (wiki souls), giftTime:
// fight seconds towards the next
// Eternal Gift buff, gifts: { <buff key>: count } (Eternal Gift's permanent buffs), kept: { <item>: stacks }
// (Glass Cannon's and Trophy Collector's kill stacks, kept until the hero dies),
//   cooldowns: { <target | '<guardian | walker | waves>:<lane>' | 'siege' | 'roam'>: ms timestamp it is ready again },
// down: { '<guardian | walker>:<lane>': ms timestamp until which it stays beaten } (the lanes, below),
// clears: { <target>: times cleared },
// rejuvs, buffs: { <buff key>: how many it holds } (permanent, from roaming; buffs.js), bridge: [bridge buff
// keys held for its next fight] } }.
//   In the code the current hero's part sits on the record itself (`load` below).
// The cooldown is claimed (and the result is known) when they press Send, so a restart mid-replay never loses
// or repeats a payout.
const path = require('node:path');
const { getStore } = require('../../storage');
const { currentGuild } = require('../guildContext');
const { ASSETS } = require('../art');
const { titleCase } = require('../format');
const ledger = require('../economy/soulsLedger');
const { track } = require('../economy/quests');
const { pickRandom } = require('../random');
const { buildHero, roster } = require('./hero');
const {
  TARGETS,
  SIEGE,
  WAVES,
  WAVE,
  wavesPay,
  LANES,
  LANED,
  WALKER_STEP,
  payout,
  runStages,
  clearSouls,
  strengthen,
  CLEAR_CAP,
} = require('./targets');
const { roam, COOLDOWN: ROAM_COOLDOWN } = require('./roam');
const { progress, pointsSpent, campMultiplier, TIER_COSTS, MAX_TIER, SLOTS, MAX_ITEMS, countItems, priceFor, heldIn, rollLegendary, SIEGE_LEGENDARY_CHANCE, LEGENDARY_NAMES, SLOT_OF, ITEM_POOL, canBuy, itemsOf, sellPrice,
  brokerOpen, brokerNext, corruptible, corruptPrice, rollDrawback } = require('./levels');
const { itemByName, effectValue } = require('./stats');
const { IMBUES, NO_ULT_IMBUE, keptAfter } = require('./items');
const { abilityStacks } = require('./ability');
const { guarded } = require('./engine');
const { rollAnyBuff } = require('./buffs');
const { rankOf, FIRST: REBIRTH_FIRST } = require('./rebirth');
const { PAYOUT_SCALE } = require('./targets');
const { rollRival, rivalKit, duel, ENCOUNTER_CHANCE } = require('./encounter');
const { specialFor } = require('./haunts');
const { HAUNTS } = require('./refresh'); // the Haunt families live with the download list that fetches their pictures

const MAX_REJUVS = 3; // like the game's 3 credits per Mid-Boss kill; placeholder until decided
const FRAME_STEPS = 30; // a snapshot every 3 seconds of fight
const MAX_FRAMES = 14; // the live message plays back at most this many snapshots (3 s apart on screen)
const DESCEND_SECONDS = 300; // a /farm descend room nobody has won by then counts as lost (descent.js)

const farm = () => getStore('farm');
const blankRecord = () => ({ hero: null, heroes: {}, tokens: 0, siegeTokens: [] });
// Before the legendary slot a legendary sat in one of the 12; it moves to its own slot.
const legendaryOut = (items) =>
  Object.fromEntries(Object
    .entries(items)
    .map(([slot, names]) => [slot, names.filter((itemName) => !LEGENDARY_NAMES.includes(itemName))]));
// One hero's saved part -> the working copy, and back (empty parts are left out of the file).
const heroPart = (mine = {}) => ({
  souls: mine.souls
    ?? 0, earned: mine.earned
      ?? 0, tiers: { ...mine.tiers }, items: legendaryOut(itemsOf(mine.items)), legendary: mine.legendary
    ?? null, legendaries: mine.legendaries ?? (mine.legendary ? [mine.legendary] : []), corrupted: mine.corrupted
      ?? null,
  // (`glass`: Glass Cannon's alone, Oct 22)
  imbues: { ...mine.imbues }, egg: mine.egg
    ?? 0, giftTime: mine.giftTime ?? 0, gifts: { ...mine.gifts }, kept: { ...(mine.glass
    ? { 'Glass Cannon': mine.glass }
    : {}), ...mine.kept },
  cooldowns: { ...mine.cooldowns }, down: { ...mine.down }, clears: { ...mine.clears }, rejuvs: mine.rejuvs
    ?? 0, buffs: { ...mine.buffs }, bridge: [...(mine.bridge ?? [])],
  // has won a siege; the highest /farm descend ascension it cleared after that (Rebirth, rebirth.js)
  sieged: !!mine.sieged, rebirth: mine.rebirth ?? 0,
});
const HERO_KEYS = Object.keys(heroPart());
const savedPart = (record) =>
  Object.fromEntries(HERO_KEYS
    .map((key) => [key, record[key]])
    .filter(([key, amount]) => ['earned', 'tiers', 'items'].includes(key)
      || (amount && (typeof amount !== 'object' || Object.keys(amount).length))));
// Shared by all of a member's heroes until Oct 11, each hero's own since. What a member had then goes to Haze
// (the only hero
// anyone had played), or to their current hero if they have no Haze.
const SHARED_UNTIL_OCT_11 = ['cooldowns', 'down', 'clears', 'rejuvs', 'buffs', 'bridge'];
const OLD_OWNER = 'Haze';
// Saved record -> the one the code works with: the current hero's own part (`heroes[hero]`) is laid out on
// the record itself, so everything
// else reads and edits it there (`r.souls`, `r.items`, `r.cooldowns`...). (The storage hands out copies, so
// this may be edited freely.)
function load(saved) {
  // switchedAt: the once-a-day switch wait, gone since Oct 11
  const { earned, tiers, items, midbossKills, switchedAt, ...rest } = saved ?? {};
  const record = { ...blankRecord(), ...rest, heroes: { ...rest.heroes } };
  // records from before progress was per hero kept the current hero's level, tiers and items on the member
  if (record.hero && !record.heroes[record.hero]) record.heroes[record.hero] = { earned, tiers, items };
  const old = Object.fromEntries(SHARED_UNTIL_OCT_11.filter((key) => key in record).map((key) => [key, record[key]]));
  for (const key of SHARED_UNTIL_OCT_11) delete record[key];
  // the first version counted only the Mid-Boss
  if (midbossKills) old.clears = { ...old.clears, 'mid-boss': midbossKills };
  const owner = record.heroes[OLD_OWNER] ? OLD_OWNER : record.hero;
  if (owner && Object.keys(old).length) record.heroes[owner] = savedPart(heroPart({ ...old, ...record.heroes[owner] }));
  // siege wins from before Rebirth
  for (const [name, heroRecord] of Object.entries(record.heroes)) if (!heroRecord.sieged
    && (record.siegeTokens.includes(name) || heroRecord.clears?.siege > 0)) record.heroes[name] = {
      ...heroRecord,
      sieged: true,
    };
  return { ...record, ...heroPart(record.heroes[record.hero]) };
}
//... and back: the hero's part goes into `heroes[hero]`, the other heroes' progress is left as it was.
function unload(working) {
  const record = Object.fromEntries(Object.entries(working).filter(([key]) => !HERO_KEYS.includes(key)));
  if (record.hero) record.heroes[record.hero] = savedPart(working);
  return record;
}
const getFarmUser = async (id) => load(await farm().get(id));
// One of the member's heroes' own part (souls, level, buffs...) to read, whether or not it is the current one.
const heroOf = (record, name) => (name === record.hero ? record : heroPart(record.heroes[name]));

// Changes one member's record inside the store lock; `change(record)` edits the copy and returns what the caller wants.
async function updateFarmUser(id, change) {
  let changeResult;
  await farm().update(id, (current) => {
    const record = load(current);
    changeResult = change(record);
    return unload(record);
  });
  return changeResult;
}

// Changes one hero's own part (`change(hero, record)`), whether or not it is the current hero: a fight is
// settled on the hero that
// fought it, even if the member switched heroes while it was being played (switching takes no time since Oct 11).
const updateHero = (id, name, change) => updateFarmUser(id, (record) => {
  if (record.hero === name) return change(record, record);
  const part = heroPart(record.heroes[name]);
  const changeResult = change(part, record);
  record.heroes[name] = savedPart(part);
  return changeResult;
});

// A hero's own souls: every change is a line in the souls ledger (soulsLedger.js), tagged with the hero and
// that hero's souls after it.
const logSouls = (userId, hero, delta, reason, after) => ledger.record(userId, delta, { reason, hero }, after);

// Picks their first hero (free). Returns false if they already have one or it isn't pickable; more heroes:
// unlockHero / switchHero.
const chooseHero = (id, name) => updateFarmUser(id, (record) => {
  if (record.hero || !roster().includes(name)) return false;
  record.hero = name;
  return true;
});

// Testing switch (/farm-config): with cooldowns off every target is always Ready. Kept in memory on purpose,
// so a restart turns them back on.
let cooldownsOn = true;
const setCooldowns = (on) => { cooldownsOn = on; };
const cooldownsActive = () => cooldownsOn;

// ---- more heroes: unlock each extra one once, then switch between the unlocked ones (any time) ----
const hasHero = (record, name) => record.hero === name || !!record.heroes?.[name];
// A Character Unlock Token is only given while it can still be used ('If you have heroes to unlock'): the
// member has more heroes
// left to unlock than tokens in hand. Every source asks this: a hero's first siege win, a Descend run
// reaching TOKEN_ROOM, each ascension cleared.
const tokenUseful = (record) => roster().filter((heroName) => !hasHero(record, heroName)).length > (record.tokens ?? 0);

// Unlocks another hero with a Character Unlock Token (no souls price; a token comes from each hero's first siege win).
// It starts at level 0 with nothing (no souls, buffs or Rejuvs either) and doesn't switch.
// Returns { ok: true } or { error: 'unknown' | 'no-hero' | 'owned' | 'token' }.
const unlockHero = (userId, name) => updateFarmUser(userId, (record) => {
  if (!roster().includes(name)) return { error: 'unknown' };
  if (!record.hero) return { error: 'no-hero' };
  if (hasHero(record, name)) return { error: 'owned' };
  if (!(record.tokens > 0)) return { error: 'token' };
  record.tokens -= 1;
  record.heroes[name] = { earned: 0, tiers: {}, items: {} };
  // a rival waiting as that hero has nothing left to offer (only that one: the others keep their time)
  offers.get(who(userId))?.delete(name);
  return { ok: true };
});

// Makes an unlocked hero the current one, any time (no wait). The hero left behind keeps everything that is its own
// (souls, level, abilities, items, cooldowns, buffs, Rejuvs...) for when the member comes back.
// Returns { ok: true } or { error: 'no-hero' | 'same' | 'locked' }.
const switchHero = (userId, name) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (record.hero === name) return { error: 'same' };
  if (!record.heroes[name]) return { error: 'locked' };
  record.heroes[record.hero] = savedPart(record);
  Object.assign(record, { hero: name, ...heroPart(record.heroes[name]) });
  return { ok: true };
});

// ---- the lanes (the rules are spelled out at LANES in targets.js) ----
// A Guardian or Walker exists once per lane, so its cooldown and its "down" time are kept under
// '<key>:<lane>' (its slot); other targets under their key.
// a wave run (`/farm lane run`) is per lane too, but nothing about it is ever "down" or locked
const PER_LANE = new Set([...LANED, 'waves']);
const slotOf = (key, lane) => (PER_LANE.has(key) ? `${key}:${lane}` : key);
const isDown = (record, key, lane, now = Date.now()) => (record.down?.[`${key}:${lane}`] ?? 0) > now;
const walkersDown = (record, now = Date.now()) =>
  Object.keys(LANES).filter((lane) => isDown(record, 'walker', lane, now)).length;
// What still stands in the way of a target: 'guardian' (a Walker whose lane Guardian is up), 'walkers' (the
// siege while a Walker stands), or null.
const lockedBy = (record, key, lane, now = Date.now()) => (key === 'walker'
  && !isDown(record, 'guardian', lane, now) ? 'guardian'
  : key === 'siege' && walkersDown(record, now) < Object.keys(LANES).length ? 'walkers' : null);

const cooldownSeconds = (slot) => {
  const key = slot.split(':')[0];
  return key === 'siege'
    ? SIEGE.cooldown
    : key === 'roam' ? ROAM_COOLDOWN : key === 'waves' ? WAVES.cooldown : TARGETS[key].cooldown;
};
const cooldownLeft = (record, key, now = Date.now()) => (cooldownsOn
  ? Math.max(0, (record.cooldowns[key] ?? 0) - now)
  : 0);

const familyName = (key) => key.split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
const CAMP_SIZE = { 'small-camp': 'small', 'medium-camp': 'medium', 'large-camp': 'large' };
// Each Haunt in a camp rolls a trait (random resistances): armoured ones shrug off bullets, warded ones spirit damage.
// the trait list and its sizes are placeholders.
const TRAITS = [{ name: null, bullet: 0, spirit: 0 }, { name: 'Armored', bullet: 0.2, spirit: -0.1 }, { name: 'Warded', bullet: -0.1, spirit: 0.2 },
  { name: 'Ironclad', bullet: 0.1, spirit: 0.1 }, { name: 'Brittle', bullet: -0.1, spirit: -0.1 }];
const resistClamp = (resist) => Math.max(0, Math.min(0.9, resist));
// The Haunt families a camp can hold (the ones that come in its size).
const campFamilies = (key) =>
  Object.entries(HAUNTS).filter(([, sizes]) => sizes[CAMP_SIZE[key]]).map(([campKey]) => campKey);
const hauntFile = (family, size) => path.join(ASSETS, 'farm', 'haunts', `${family}_${size}.png`);

// Plays out `key` ('siege', 'waves' or a TARGETS key) with the member's hero at once. A wave run never
// "wins": it goes on until the hero falls,
// `cleared` is how many waves were beaten and every one of them pays. Returns the run:
//   { key, siege, hero, won, timedOut, cleared (stages beaten), stageNames, seconds, souls, rejuvsUsed, rejuvsEarned,
//     family: { key, name, size } | null (camps), frames (snapshots to replay), log: [[seconds, text]] }
// Monster Rounds' "vs. NPCs" bonuses in /farm descend, where every enemy is an NPC (halved; hero.js scaleNpc)
const DESCEND_NPC = 0.5;
function simulate(heroName, requested, {
  rng = Math.random,
  rejuvs = 0,
  buffs = {},
  bridge = [],
  boons = 0,
  items = [],
  tiers = {},
  unlocked = 4,
  corrupted = null,
  imbues = {},
  copies = null,
  kept = {},
  clears = 0,
  family: wanted,
  walkersDown: fallen = 0,
  stages: rooms = null,
  health = null,
  healthScale = 1,
  enhanced = [],
  fragile = [],
  tempered = {},
  rebirth = 0,
  tuning = 0,
  itemCd = {},
  aura = 0,
  lesson = null,
  allies = [],
  minions = [],
  ffa = false,
  flee = 0,
  maxSeconds = null,
  echo = 0,
  plotArmor = false,
  venom = false,
} = {}) {
  const rnd = (limit) => Math.floor(rng() * limit);
  const isSiege = requested === 'siege';
  const isWaves = requested === 'waves';
  // a /farm descend room (descent.js): its own `stages`, the run's health carried in (`health`, a share of
  // max)
  const isDescend = requested === 'descend';
  const key = requested;
  const target = isSiege || isWaves || isDescend ? null : TARGETS[key];
  const kit = {
    buffs,
    bridge,
    boons,
    items,
    tiers,
    unlocked,
    corrupted,
    imbues,
    copies,
    kept,
    healthScale,
    enhanced,
    fragile,
    tempered,
    rebirth,
    tuning,
    itemCd,
    aura,
    lesson,
    npcScale: isDescend ? DESCEND_NPC : 1,
  };
  // the build as the fight started (the breakdown's Your Build): kill stacks change during it
  const startKit = { ...kit, items: [...items], tiers: { ...tiers }, kept: { ...kept } };
  const hero = buildHero(heroName, kit);
  // Rejuvs are for the siege and a descent; the Mid-Boss gives them, never takes them
  hero.rejuvs = isSiege || isDescend ? rejuvs : 0;
  if (health != null) hero.health = Math.max(1, health * hero.stats.maxHealth);
  // /farm descend's hero rooms and the Rift: the Rift's hero flees instead of dying, Sinclair's Assistant,
  // Paige's Plot Armor
  if (flee) hero.fleeAt = flee;
  if (echo) hero.echo = echo;
  if (plotArmor) hero.plotArmor = true;
  if (venom) hero.venom = true; // Vyper's poisoned weapon (/farm descend)
  const size = CAMP_SIZE[key];
  // a camp's family: the one its details screen showed (`wanted`), else a random one of its size
  const family = !size ? null : campFamilies(key).includes(wanted) ? wanted : pickRandom(campFamilies(key), rnd);
  // it grows with every clear
  const grown = (stage) => ({
    ...stage,
    enemies: () => stage.enemies().map((enemyUnit) => strengthen(enemyUnit, clears, key)),
  });
  const stages = isDescend ? rooms : isWaves ? WAVES.stages : isSiege ? SIEGE.stages.map(grown) : [grown({
    name: target.name,
    enemies: () => target.enemies().map((enemyUnit) => {
      // tougher for every other Walker that is down
      if (key === 'walker' && fallen) {
        enemyUnit.stats.maxHealth += WALKER_STEP * fallen;
        enemyUnit.health = enemyUnit.stats.maxHealth;
      }
      if (family) {
        // its family's special attack (medium and large Haunts only)
        enemyUnit.stats.special = specialFor(family, enemyUnit.name === 'Small Haunt');
        const trait = pickRandom(TRAITS, rnd);
        enemyUnit.name = `${trait.name ? `${trait.name} ` : ''}${familyName(family)}`;
        enemyUnit.stats.bulletResist = resistClamp(enemyUnit.stats.bulletResist + trait.bullet);
        enemyUnit.stats.spiritResist = resistClamp(enemyUnit.stats.spiritResist + trait.spirit);
      }
      return enemyUnit;
    }),
  })];

  const log = []; // [seconds, text]
  const frames = [];
  let seen = 0; // entries of this stage's fight.log already turned into lines
  let dead = new Set();
  const kills = []; // enemies killed in each stage (legendary drops)
  let steps = 0;
  let downLogged = false;
  let lastWarp; // keep the latest dodge visible even when casts/kills fill the four-line replay
  // enemies that were asleep at any moment since the last snapshot (a sleep is shorter than a frame)
  const slept = new Set();
  const stunned = new Set(); // the same for a stun (Crushing Fists' is 0.75 s)
  // a summoned trooper (the Patron's) carries its own number; the others are numbered among themselves, so a
  // lone Patron stays "Patron"
  // a rival hero is its name (the Rift's several, Nov 6)
  const label = (fight, index) => fight.enemies[index].label ?? (fight.enemies[index].team === 'hero' ? fight.enemies[index].name
    : fight.enemies.filter((enemyUnit) => !enemyUnit.summoner).length > 1
      ? `${fight.enemies[index].name} ${index + 1}`
      : fight.enemies[index].name);
  const snapshot = (fight, stage) => ({
    t: fight.time, stage,
    hero: { hp: hero.health, max: hero.stats.maxHealth, respawning: hero.has('rejuv') }, rejuvs: hero.rejuvs,
    enemies: fight.enemies.map((enemyUnit, index) => ({
      name: label(fight, index),
      ...(enemyUnit.fled ? { fled: true } : {}),
      hp: enemyUnit.health,
      max: enemyUnit.stats.maxHealth,
      asleep: slept.has(index) || enemyUnit.has('sleep'),
      stunned: stunned.has(index) || enemyUnit.has('stun'),
      ...(guarded(enemyUnit) ? { guarded: true } : {}),
      ...(enemyUnit.summoner ? { summoned: true } : {}),
    }))
      // a fallen trooper leaves the screen (the Patron's waves would fill it)
      .filter((enemyFrame) => !(enemyFrame.summoned && enemyFrame.hp <= 0)),
    ...require('./icons').loadoutOf(hero, fight), // the abilities and items, with stacks and cooldowns
    // a recruited rival (/farm descend)
    ...(allies.length
      ? { allies: allies.map((ally) => ({ name: ally.name, hp: ally.health, max: ally.stats.maxHealth })) }
      : {}),
    // Rift Troopers, Ghouls, a Mini Turret (/farm descend)
    ...(minions.length
      ? { minions: minions.map((minion) => ({ name: minion.name, hp: minion.health, max: minion.stats.maxHealth })) }
      : {}),
    log: lastWarp && !log.slice(-4).includes(lastWarp) ? [lastWarp, ...log.slice(-3)] : log.slice(-4),
  });
  const watch = (fight, stage, phase) => {
    if (phase === 'start') {
      // a breather between two waves
      if (isWaves && stage > 0) hero.health = Math.min(
        hero.stats.maxHealth,
        hero.health + hero.stats.maxHealth * WAVE.rest,
      );
      seen = 0;
      dead = new Set();
      kills[stage] = 0;
      steps = 0;
      slept.clear();
      stunned.clear();
      frames.push(snapshot(fight, stage));
      return;
    }
    for (; seen < fight.log.length; seen++) {
      const logEntry = fight.log[seen];
      // (a rival hero’s casts are its own)
      log.push([
        logEntry.t,
        titleCase(logEntry.fled
          ? `${logEntry.who} fled the fight`
          : logEntry.warped
            ? `${logEntry.who} warped away from ${logEntry.from}'s ${logEntry.what}`
            : logEntry.reload
              ? `${logEntry.who} started reloading`
              : logEntry.interrupted
                ? `${logEntry.who}'s ${logEntry.what} was interrupted`
                : logEntry.ccBlocked
                  ? `${logEntry.who}'s ${logEntry.ccBlocked} blocked ${logEntry.what}`
                  : logEntry.parry
                    ? `${logEntry.who} parried ${logEntry.target}'s Heavy Melee`
                    : logEntry.what === 'Rejuvenated'
                      ? 'The Rejuvenator has expired.'
                      : logEntry.summon
                        ? `${logEntry.who} summoned ${logEntry.what}`
                        : logEntry.enemy
                          ? (logEntry.parried
                            ? `${hero.name} parried ${logEntry.who}'s ${logEntry.what}`
                            : logEntry.dodged
                              ? `${hero.name} dodged ${logEntry.who}'s ${logEntry.what}`
                              : logEntry.drop
                                ? `${logEntry.who} dropped a ${logEntry.what}`
                                : logEntry.special
                                  ? `${logEntry.who} used ${logEntry.what}${logEntry.note ? `: **${logEntry.note}**` : ""}`
                                  : logEntry.cc
                                    ? `${logEntry.who} **${logEntry.what}** ${hero.name}`
                                    : logEntry.verb
                                      ? `${logEntry.who} **${logEntry.verb}** ${hero.name}`
                                      : `${logEntry.who} **${logEntry.what === 'stomp' ? 'stomped' : 'cursed'}** ${hero.name}`)
                          : logEntry.melee
                            ? `${logEntry.who} landed a ${logEntry.what} on ${logEntry.target}`
                            : `${logEntry.who} used ${logEntry.what}`),
      ]);
      if (logEntry.warped) lastWarp = log.at(-1);
    }
    fight.enemies.forEach((enemyUnit, index) => {
      if (!enemyUnit.alive && !dead.has(index)) {
        dead.add(index);
        kills[stage]++;
        log.push([+fight.time.toFixed(1), titleCase(`${label(fight, index)} went down`)]);
      }
    });
    if (!hero.alive && !downLogged) {
      downLogged = true;
      log.push([+fight.time.toFixed(1), titleCase(`${hero.name} went down`)]);
    }
    fight.enemies.forEach((enemyUnit, index) => {
      if (enemyUnit.has('sleep')) slept.add(index);
      if (enemyUnit.has('stun')) stunned.add(index);
    });
    if (++steps % FRAME_STEPS === 0) { frames.push(snapshot(fight, stage)); slept.clear(); stunned.clear(); }
  };

  const stageRun = runStages(
    hero,
    stages,
    {
      rng,
      maxSecondsPerStage: isWaves
        ? WAVES.secondsPerWave
        : isSiege ? 900 : isDescend ? maxSeconds ?? DESCEND_SECONDS : 600,
      watch,
      allies,
      minions,
      ffa,
    },
  );
  frames.push(snapshot(stageRun.fight, Math.min(stageRun.stage, stages.length - 1)));
  const killed = (count) => kills.slice(0, count).reduce((sum, kill) => sum + (kill ?? 0), 0);
  const total = isWaves || isDescend ? 0 : isSiege ? SIEGE.stages.reduce((sum, st) => sum + st.souls, 0) : target.souls;
  if (isDescend) {
    return { key, descend: true, hero: heroName, won: stageRun.won, timedOut: stageRun.timedOut, cleared: stageRun.stage, stageNames: stages.map((stage) => stage.name), seconds: stageRun.time, kills: killed(stageRun.stage),
      rejuvsUsed: rejuvs - hero.rejuvs, fragileBroke: hero.fragileBroke ?? [], heroStats: Object.fromEntries(Object
        .entries(hero.stats)
        .filter(([, amount]) => typeof amount === 'number')
        .map(([statName, amount]) => [statName, +amount.toFixed(3)])), health: hero.alive
          ? hero.health / hero.stats.maxHealth
          : 0, fled: !!stageRun.fled, minionsLeft: minions.map((minion) => minion.alive),
          plotUsed: !!hero.plotUsed, kept: keptAfter(hero), stacks: abilityStacks(hero), frames: downsample(
            frames,
            MAX_FRAMES,
          ), log, damage: stageRun.damage, taken: stageRun.taken, healing: stageRun.healing, foes: stageRun.foes, kit: startKit };
  }
  if (isWaves) {
    return { key, waves: true, siege: false, hero: heroName, won: stageRun.stage > 0, timedOut: stageRun.timedOut, cleared: stageRun.stage, stageNames: stages.map((stage) => stage.name), seconds: stageRun.time,
      souls: wavesPay(stageRun.stage)
        + payout(stageRun.bonusSouls), itemSouls: payout(stageRun.bonusSouls), kills: killed(stageRun.stage), rejuvsUsed: 0,
        rejuvsEarned: 0, family: null, kept: keptAfter(hero), stacks: abilityStacks(hero), frames: downsample(
        frames,
        MAX_FRAMES,
      ), log, damage: stageRun.damage, taken: stageRun.taken, healing: stageRun.healing, foes: stageRun.foes, kit: startKit };
  }
  return {
    key, siege: isSiege, hero: heroName, won: stageRun.won, timedOut: stageRun.timedOut,
    cleared: stageRun.stage, stageNames: stages.map((stage) => stage.name), seconds: stageRun.time,
    kills: stageRun.won ? killed(stages.length) : 0, // only a won fight's kills count (legendary drops)
    // camps pay more as the hero levels, every target as it grows
    souls: stageRun.won
      ? Math.round(payout(total) * (family ? campMultiplier(boons) : 1) * clearSouls(clears))
        + payout(stageRun.bonusSouls)
      : 0,
    // what souls items (Trophy Collector, Cultist Sacrifice) added
    itemSouls: stageRun.won ? payout(stageRun.bonusSouls) : 0,
    rejuvsUsed: isSiege ? rejuvs - hero.rejuvs : 0, rejuvsEarned: stageRun.won && target ? target.rejuv || 0 : 0,
    family: family
      ? { key: family, name: familyName(family), size }
      : null, kept: keptAfter(hero), stacks: abilityStacks(hero),
    frames: downsample(
      frames,
      MAX_FRAMES,
    ), log, damage: stageRun.damage, taken: stageRun.taken, healing: stageRun.healing, foes: stageRun.foes,
    kit: startKit,
  };
}

// At most `n` snapshots, evenly spread, always keeping the first and the last.
function downsample(frames, maxFrames) {
  if (frames.length <= maxFrames) return frames;
  return Array.from(
    { length: maxFrames },
    (_, index) => frames[Math.round((index * (frames.length - 1)) / (maxFrames - 1))],
  );
}

// Sends the member's hero to `key` ('siege', 'roam' or a TARGETS key). Claims the cooldown first (in one
// locked step, so a double
// click can't run it twice), then plays it, then pays and settles Rejuvs and buffs.
// A Guardian or Walker needs its `lane` (a LANES key). Returns { error: 'no-hero' | 'lane' | 'locked' (by:
// lockedBy) | 'cooldown', left? }, or { run } (a fight) or { haul } (a roam).
// What a member's hero fights with: boons (its level), the abilities unlocked, the tiers they bought, the
// items equipped.
// Permanent buffs are the member's (roams) plus this hero's own Eternal Gift ones.
const fightKit = (record) => ({
  boons: progress(record.earned).level, unlocked: progress(record.earned).unlocks,
  points: progress(record.earned).points, tiers: record.tiers, items: [
    ...Object.values(record.items).flat(),
    ...(record.legendary ? [record.legendary] : []),
  ], corrupted: record.corrupted ?? null, imbues: record.imbues ?? {},
  buffs: Object.entries(record.gifts ?? {}).reduce((all, [key, count]) => ({
    ...all,
    [key]: (all[key] ?? 0) + count,
  }), { ...record.buffs }),
  // Sinclair copies the ultimate of one of the member's other unlocked heroes
  copies: roster().filter((heroName) => heroName !== record.hero && !!record.heroes?.[heroName]),
  kept: { ...record.kept }, // Glass Cannon's and Trophy Collector's kill stacks (kept until the hero dies)
  rebirth: rankOf(record.rebirth),
});

async function play(userId, key, { now = Date.now(), rng, family, lane } = {}) {
  if (PER_LANE.has(key) && !LANES[lane]) return { error: 'lane' };
  const slot = slotOf(key, lane);
  const claim = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    const by = lockedBy(record, key, lane, now);
    if (by) return { error: 'locked', by };
    const left = cooldownLeft(record, slot, now);
    if (left > 0) return { error: 'cooldown', left };
    if (cooldownsOn) record.cooldowns[slot] = now + cooldownSeconds(slot) * 1000;
    // a fight uses up held bridge buffs
    return {
      hero: record.hero,
      rejuvs: record.rejuvs,
      kit: {
        ...fightKit(record),
        clears: record.clears[key] ?? 0,
        walkersDown: key === 'walker' ? walkersDown(record, now) : 0,
      },
      bridge: key === 'roam' ? [] : record.bridge.splice(0),
    };
  });
  if (claim.error) return claim;
  // everything is settled on the hero that went (claim.hero), its own souls included
  const settle = (change) =>
    updateHero(userId, claim.hero, (heroRecord, record) => { change(heroRecord, record); return heroRecord.souls; });
  const paid = (souls, after) => { if (souls) logSouls(userId, claim.hero, souls, 'farm', after); };
  try {
    if (key === 'roam') {
      const haul = { ...roam(new Date(now).toISOString().slice(0, 10), rng, now), hero: claim.hero };
      paid(
        haul.souls,
        await settle((heroRecord) => {
          heroRecord.earned += haul.souls;
          heroRecord.souls += haul.souls;
          for (const buff of haul.buffs) heroRecord.buffs[buff] = (heroRecord.buffs[buff] ?? 0) + 1;
          if (haul.bridge && !heroRecord.bridge.includes(haul.bridge)) heroRecord.bridge.push(haul.bridge);
        }),
      );
      return { haul };
    }
    const run = simulate(claim.hero, key, { rng, family, rejuvs: claim.rejuvs, bridge: claim.bridge, ...claim.kit });
    if (PER_LANE.has(key)) run.lane = lane;
    // a wave run (a legendary roll per wave cleared, not per trooper): no clears, nothing goes down; the
    // member's furthest run is kept (the member's, not the hero's)
    if (run.waves) {
      paid(
        run.souls,
        await settle((heroRecord, record) => {
          Object.assign(heroRecord.kept, run.kept);
          heroRecord.earned += run.souls;
          heroRecord.souls += run.souls;
          run.best = record.bestWave = Math.max(record.bestWave ?? 0, run.cleared);
          run.legendary = dropLegendary(heroRecord, run.cleared, rng);
          afterFight(heroRecord, run, rng);
          run.rival = meet(userId, record, run, rng, now);
        }),
      );
      if (run.cleared) await track(userId, 'fight'); // quests
      return { run };
    }
    paid(run.souls, await settle((heroRecord, record) => {
      // a won siege: one 5% roll, not one per kill
      heroRecord.earned += run.souls;
      heroRecord.souls += run.souls;
      run.legendary = run.siege
        ? dropLegendary(heroRecord, run.won ? 1 : 0, rng, SIEGE_LEGENDARY_CHANCE)
        : dropLegendary(heroRecord, run.kills, rng);
      afterFight(heroRecord, run, rng);
      Object.assign(heroRecord.kept, run.kept);
      if (run.won && LANED.has(key)) heroRecord.down[slot] = now + cooldownSeconds(slot) * 1000;
      heroRecord.clears[key] = Math.max(0, Math.min(CLEAR_CAP, (heroRecord.clears[key] ?? 0) + (run.won ? 1 : -1)));
      heroRecord.rejuvs = Math.max(0, Math.min(MAX_REJUVS, heroRecord.rejuvs - run.rejuvsUsed + run.rejuvsEarned));
      if (run.siege && run.won) heroRecord.sieged = true; // unlocks Rebirth for this hero
      // each hero's first siege win, while a hero is left to unlock
      if (run.siege && run.won && !record.siegeTokens.includes(claim.hero) && tokenUseful(record)) {
        record.siegeTokens.push(claim.hero);
        record.tokens += 1;
        run.token = true;
      }
      run.rival = meet(userId, record, run, rng, now);
    }));
    if (run.won) await track(userId, 'fight'); // quests
    return { run };
  } catch (error) {
    // it didn't finish, so nothing is used up
    await updateHero(
      userId,
      claim.hero,
      (heroRecord) => {
        delete heroRecord.cooldowns[slot];
        heroRecord.bridge.push(...claim.bridge.filter((buff) => !heroRecord.bridge.includes(buff)));
      },
    );
    throw error;
  }
}

// ---- encounters (the rules are in encounter.js) ----
// After a won fight (not the siege; a roam isn't a fight) a hero the member hasn't unlocked may show up: the
// offer is kept here, in memory, for
// OFFER_MS (the rival leaves after 5 minutes; a restart just ends it). With the testing switch (cooldowns
// off) every won fight brings one.
// A member can have several rivals waiting at once, one per result message (Oct 11: one offer per member
// meant each new rival sent the last one
// away early); each message's buttons name their own rival. A rival already waiting, or already unlocked,
// never shows up again.
const OFFER_MS = 5 * 60 * 1000;
const who = (userId) => `${currentGuild()}:${userId}`; // offers are per server, like the rest of a member's progress
const offers = new Map(); // server:user id -> Map(rival -> ms timestamp it leaves)
// `${server:user id}:${rival}` -> the kit that rival will fight with (rolled when it shows up, so View Enemy
// Build shows the real one)
const rivalKits = new Map();
// The member's waiting rivals (the ones whose 5 minutes ran out are dropped).
function waiting(userId, now = Date.now()) {
  const mine = offers.get(who(userId)) ?? new Map();
  for (const [rival, until] of mine) if (until <= now) {
    mine.delete(rival);
    rivalKits.delete(`${who(userId)}:${rival}`);
  }
  if (mine.size) offers.set(who(userId), mine); else offers.delete(who(userId));
  return mine;
}
function meet(userId, record, run, rng = Math.random, now = Date.now()) {
  if (!run.won || run.siege) return null;
  const mine = waiting(userId, now);
  const rival = rollRival((name) => hasHero(record, name) || mine.has(name), rng, cooldownsOn ? ENCOUNTER_CHANCE : 1);
  if (rival) {
    offers.set(who(userId), mine.set(rival, now + OFFER_MS));
    rivalKits.set(`${who(userId)}:${rival}`, rivalKit(fightKit(record), rng, rival));
  }
  return rival;
}
// Is `rival` still waiting for this member? Returns the rival, or null.
const offerFor = (userId, rival, now = Date.now()) => (waiting(userId, now).has(rival) ? rival : null);
const rivalKitOf = (userId, rival) => rivalKits.get(`${who(userId)}:${rival}`) ?? null;
// The 5 minutes start again when the fight's result is shown (the offer is made at Send, before the replay).
// Returns the rival, or null if it is gone.
function holdOffer(userId, rival, now = Date.now()) {
  if (!offerFor(userId, rival, now)) return null;
  waiting(userId, now).set(rival, now + OFFER_MS);
  return rival;
}
// Walk Away (or the 5 minutes ran out): that rival's offer is gone. Returns the rival if it was waiting, or null.
function walkAway(userId, rival, now = Date.now()) {
  const mine = waiting(userId, now);
  const was = mine.delete(rival) ? rival : null;
  rivalKits.delete(`${who(userId)}:${rival}`);
  if (!mine.size) offers.delete(who(userId));
  return was;
}
// Fight: the duel is played at once (like a trip) and a win unlocks the rival, at level 0 with nothing; a
// loss costs nothing but the Rejuvs it used (
// the member's Rejuvs work in a duel and are used up). Uses up the offer.
// Nothing else changes: no cooldown, souls, bridge buffs or item time. Returns { run } or { error: 'gone' |
// 'owned' | 'no-hero' }.
async function fightRival(userId, rival, { rng = Math.random, now = Date.now() } = {}) {
  const rolled = rivalKitOf(userId, rival);
  if (!walkAway(userId, rival, now)) return { error: 'gone' };
  const record = await getFarmUser(userId);
  if (!record.hero) return { error: 'no-hero' };
  if (hasHero(record, rival)) return { error: 'owned' }; // unlocked meanwhile (a token)
  const kit = fightKit(record);
  const run = duel(record.hero, kit, rival, rolled ?? rivalKit(kit, rng, rival), { rng, rejuvs: record.rejuvs });
  // the Rejuvs of the hero that duelled
  if (run.won || run.rejuvsUsed || Object.keys(run.kept).length) await updateHero(
    userId,
    record.hero,
    (heroRecord, rec) => {
      Object.assign(heroRecord.kept, run.kept);
      heroRecord.rejuvs = Math.max(0, heroRecord.rejuvs - run.rejuvsUsed);
      if (run.won && !hasHero(rec, rival)) rec.heroes[rival] = { earned: 0, tiers: {}, items: {} };
    },
  );
  return { run };
}

// What a fight's time does for the hero's items (inside its record update): a Golden Goose Egg grows by its
// souls per minute, and every 15 s of fight
// time with Eternal Gift is one of its permanent buffs (Oct 28: 15 s, "165s is kinda insane to get value
// from"; the game's is 2 s).
// The buffs found are put on the run (`gifts`) for the result.
const EGG = itemByName('Golden Goose Egg');
const GIFT = itemByName('Eternal Gift');
const GIFT_EVERY = 15;
function afterFight(record, run, rng = Math.random) {
  const held = Object.values(record.items).flat();
  if (held.includes(EGG.Name)) record.egg = (record.egg ?? 0)
    + (effectValue(EGG, 'BonusGoldPerMinute') * run.seconds) / 60;
  if (!held.includes(GIFT.Name)) return;
  record.giftTime = (record.giftTime ?? 0) + run.seconds;
  run.gifts = [];
  for (; record.giftTime >= GIFT_EVERY; record.giftTime -= GIFT_EVERY) {
    const key = rollAnyBuff(rng);
    record.gifts[key] = (record.gifts[key] ?? 0) + 1;
    run.gifts.push(key);
  }
}

// Rolls the legendary drop for `kills` on a record (inside its update): one the hero hasn't got yet. The
// first goes into the legendary slot;
// later ones are kept to change to (equipLegendary). Returns { name, equipped } or null.
function dropLegendary(record, kills, rng = Math.random, chance) {
  if (!kills) return null;
  record.legendaries ??= [];
  const name = rollLegendary(kills, rng, record.legendaries, chance);
  if (!name) return null;
  record.legendaries.push(name);
  const equipped = !record.legendary;
  if (equipped) record.legendary = name;
  return { name, equipped };
}

// Puts another of the hero's legendaries in the legendary slot (at will). Returns { ok: true } or { error:
// 'no-hero' | 'missing' }.
const equipLegendary = (userId, name) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (!record.legendaries.includes(name)) return { error: 'missing' };
  record.legendary = name;
  return { ok: true };
});

// ---- the hero screen's two actions ----
// Puts an ability point into the next tier of ability `slot` (1-4). Returns { ok: true, tier } or { error:
// 'locked' | 'max' | 'points' | 'no-hero' }.
const upgradeAbility = (userId, slot) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  const levelInfo = progress(record.earned);
  const tier = record.tiers[slot] ?? 0;
  if (slot > levelInfo.unlocks) return { error: 'locked' };
  if (tier >= MAX_TIER) return { error: 'max' };
  if (levelInfo.points - pointsSpent(record.tiers) < TIER_COSTS[tier]) return { error: 'points' };
  record.tiers[slot] = tier + 1;
  return { ok: true, tier: tier + 1 };
});

// Buys one of ITEM_POOL with the hero's own souls (it sells back for half, sellItem). A hero carries 12 items
// of any kind (MAX_ITEMS).
// An item the member owns a component of costs the difference, and the component is used up (priceFor in levels.js).
// A component of an owned item can't be bought again (heldIn). Returns { ok: true, paid, used: [components]
// }, { error: 'inside', holder },
// { error: 'corrupted', item }, or { error: 'unknown' | 'no-hero' | 'owned' | 'full' | 'souls' | 'missing' }.
// `sell` (a full build asks which item to sell for the new one): that item is sold first (sellItem's rules,
// its refund counts
// towards the price), all in one go: nothing is sold unless the buy goes through. Then also { sold, refund }.
async function buyItem(userId, name, { sell = null } = {}) {
  const card = ITEM_POOL.includes(name) && itemByName(name);
  if (!card) return { error: 'unknown' };
  const slot = SLOT_OF[card.Slot];
  const sellCard = sell && itemByName(sell);
  let paid = null; // [hero, price, souls after]
  let refunded = null; // [hero, refund, souls after]
  const updateResult = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!canBuy(record.hero, name)) return { error: 'banned' };
    if (sell && !(sellCard && record.items[SLOT_OF[sellCard.Slot]]?.includes(sell))) return { error: 'missing' };
    // the build once `sell` is gone
    const items = sell
      ? Object.fromEntries(SLOTS.map((slotName) => [
        slotName,
        record.items[slotName].filter((itemName) => itemName !== sell),
      ]))
      : record.items;
    const refund = sell ? sellPrice(sellCard, record.corrupted) : 0;
    if (items[slot].includes(name)) return { error: 'owned' };
    const holder = heldIn(name, items);
    if (holder) return { error: 'inside', holder };
    const { price, used } = priceFor(card, items);
    // sell it first: an upgrade would lose the corruption
    if (record.corrupted && record.corrupted.name !== sell && used.includes(record.corrupted.name)) return {
      error: 'corrupted',
      item: record.corrupted.name,
    };
    if (countItems(items) - used.length >= MAX_ITEMS) return { error: 'full' };
    if (record.souls + refund < price) return { error: 'souls' };
    if (sell) { sellOut(record, sell, sellCard); refunded = [record.hero, refund, record.souls]; }
    record.souls -= price;
    for (const slotName of SLOTS) record.items[slotName] = record.items[slotName].filter((itemName) => !used.includes(itemName));
    for (const imbueSlot of used) delete record.imbues[imbueSlot];
    record.items[slot].push(name);
    if (IMBUES.includes(name)) record.imbues[name] = 1; // until the member picks (the shop asks right away)
    paid = [record.hero, price, record.souls];
    return {
      ok: true,
      paid: price,
      used,
      ...(IMBUES.includes(name) ? { imbue: true } : {}),
      ...(sell ? { sold: sell, refund } : {}),
    };
  });
  if (refunded) logSouls(userId, ...refunded.slice(0, 2), 'farm-shop', refunded[2]);
  if (paid) logSouls(userId, paid[0], -paid[1], 'farm-shop', paid[2]);
  return updateResult;
}

// Takes a sold item out of a hero's build (inside an update): its corruption, egg growth, kill stacks and
// imbue go with it; half its price back.
function sellOut(record, name, card) {
  const refund = sellPrice(card, record.corrupted);
  if (record.corrupted?.name === name) record.corrupted = null;
  if (name === EGG.Name) record.egg = 0; // an unhatched egg's growth goes with it
  delete record.kept[name]; // and Glass Cannon's / Trophy Collector's kill stacks
  delete record.imbues[name];
  const slot = SLOT_OF[card.Slot];
  record.items[slot] = record.items[slot].filter((itemName) => itemName !== name);
  record.souls += refund;
  return refund;
}

// Sells an item back for half its price (sellPrice), into the hero's own souls. A legendary is never in the
// 12 slots, so it can't be sold.
// Returns { ok: true, refund } or { error: 'no-hero' | 'missing' }.
async function sellItem(userId, name) {
  const card = itemByName(name);
  let paid = null;
  const sold = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    const slot = card && SLOT_OF[card.Slot];
    if (!slot || !record.items[slot].includes(name)) return { error: 'missing' };
    const refund = sellOut(record, name, card);
    paid = [record.hero, refund, record.souls];
    return { ok: true, refund };
  });
  if (paid) logSouls(userId, ...paid.slice(0, 2), 'farm-shop', paid[2]);
  return sold;
}

// ---- corruption, imbues and the egg ----
// The Broker corrupts one owned tier 3 or 4 item (one per hero) for its price again, while he is open
// (always, with the testing switch on).
// The drawback is rolled once and kept. Returns { ok: true, paid, drawback, amount } or { error: 'unknown' |
// 'closed' (opens) | 'no-hero' | 'missing' | 'one' (name) | 'souls' }.
async function corruptItem(userId, name, { now = Date.now(), rng = Math.random } = {}) {
  const card = itemByName(name);
  if (!corruptible(card)) return { error: 'unknown' };
  if (cooldownsOn && !brokerOpen(now)) return { error: 'closed', opens: brokerNext(now) };
  const slot = SLOT_OF[card.Slot];
  const price = corruptPrice(card);
  const roll = rollDrawback(card, rng);
  let paid = null;
  const updateResult = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!record.items[slot].includes(name)) return { error: 'missing' };
    if (record.corrupted) return { error: 'one', name: record.corrupted.name };
    if (record.souls < price) return { error: 'souls' };
    record.souls -= price;
    record.corrupted = { name, ...roll };
    paid = [record.hero, price, record.souls];
    return { ok: true, paid: price, ...roll };
  });
  if (paid) logSouls(userId, paid[0], -paid[1], 'farm-shop', paid[2]);
  return updateResult;
}

// Points an owned imbue item at ability `slot` (1-4). Free, any time. Returns { ok: true } or { error:
// 'no-hero' | 'missing' | 'slot' }.
const setImbue = (userId, name, slot) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (!IMBUES.includes(name) || !Object.values(record.items).flat().includes(name)) return { error: 'missing' };
  // Echo Shard, Omnicharge Signet: non-ultimates only (the wiki)
  if (!(slot >= 1 && slot <= (NO_ULT_IMBUE.has(name) ? 3 : 4))) return { error: 'slot' };
  record.imbues[name] = slot;
  return { ok: true };
});

// Hatches the hero's Golden Goose Egg: it pays its 400 + what it grew, at the trip payout scale, into the
// hero's own souls, plus one random permanent buff per 80 souls it grew in
// fights (the card: "a permanent buff per 80 souls accrued"), and is used up. Returns { ok: true, souls,
// buffs: [keys] } or { error: 'no-hero' | 'missing' }.
async function hatchEgg(userId, rng = Math.random) {
  let paid = null;
  const updated = await updateFarmUser(userId, (record) => {
    if (!record.hero) return { error: 'no-hero' };
    if (!record.items.spirit.includes(EGG.Name)) return { error: 'missing' };
    const grown = record.egg ?? 0;
    const souls = Math.round((effectValue(EGG, 'StartingGold') + grown) * PAYOUT_SCALE);
    const buffs = Array.from(
      { length: Math.floor(grown / effectValue(EGG, 'BonusBuffsPerGold')) },
      () => rollAnyBuff(rng),
    );
    for (const buff of buffs) record.buffs[buff] = (record.buffs[buff] ?? 0) + 1;
    record.items.spirit = record.items.spirit.filter((itemName) => itemName !== EGG.Name);
    delete record.imbues[EGG.Name];
    record.egg = 0;
    record.souls += souls;
    paid = [record.hero, souls, record.souls];
    return { ok: true, souls, buffs };
  });
  if (paid?.[1]) logSouls(userId, ...paid.slice(0, 2), 'farm', paid[2]);
  return updated;
}

// What a target's fight is made of for this member (View Enemy Build): { sections: [{ label?, units }], note
// }. A camp's family is the one its screen showed;
// its traits are rolled when the fight starts, so they are not shown. Everything grows with the member's
// clears and a Walker with the Walkers down, like simulate.
function targetEnemies(record, key, { family, now = Date.now() } = {}) {
  const clears = record.clears?.[key] ?? 0;
  if (key === 'siege') return {
    sections: SIEGE.stages.map((stage) => ({
      label: stage.name,
      units: stage.enemies().map((enemyUnit) => strengthen(enemyUnit, clears, key)),
    })),
    note: 'Every stage is one fight, and your health carries over between them.',
  };
  if (key === 'waves') return {
    sections: [{ label: 'Wave 1', units: WAVES.stages[0].enemies() }],
    note: 'Each wave is stronger than the last.',
  };
  const size = CAMP_SIZE[key];
  const fam = size ? (campFamilies(key).includes(family) ? family : campFamilies(key)[0]) : null;
  const fallen = key === 'walker' ? walkersDown(record, now) : 0;
  const units = TARGETS[key].enemies().map((enemyUnit) => {
    if (fallen) enemyUnit.stats.maxHealth += WALKER_STEP * fallen;
    if (fam) {
      enemyUnit.stats.special = specialFor(fam, enemyUnit.name === 'Small Haunt');
      enemyUnit.name = `${familyName(fam)} (${enemyUnit.name.split(' ')[0]})`;
    }
    return strengthen(enemyUnit, clears, key);
  });
  return {
    sections: [{ units }],
    note: fam
      ? 'Every Haunt rolls a trait when the fight starts: Armored, Warded, Ironclad, Brittle or none. The trait moves its resists.'
      : null,
  };
}

// Rebirth (rebirth.js), inside a record update: `hero` cleared /farm descend on `ascension`. Counts only once
// the hero has won a siege, from Ascension 11, and
// only above its previous best. Returns { from, to } (ranks) when the rank rose, { locked: true } when a
// siege win is missing, else null.
function noteRebirth(record, hero, ascension) {
  if (ascension < REBIRTH_FIRST) return null;
  const heroRecord = record.hero === hero ? record : heroPart(record.heroes[hero]);
  if (!heroRecord.sieged) return { locked: true };
  if (ascension <= heroRecord.rebirth) return null;
  const from = rankOf(heroRecord.rebirth);
  heroRecord.rebirth = ascension;
  if (heroRecord !== record) record.heroes[hero] = savedPart(heroRecord);
  return { from, to: rankOf(ascension) };
}

module.exports = {
  noteRebirth,
  TRAITS,
  tokenUseful,
  heroOf,
  offerFor,
  rivalKitOf,
  targetEnemies,
  holdOffer,
  walkAway,
  fightRival,
  OFFER_MS,
  cooldownsActive,
  corruptItem,
  setImbue,
  hatchEgg,
  afterFight,
  EGG,
  dropLegendary,
  equipLegendary,
  PER_LANE,
  slotOf,
  isDown,
  walkersDown,
  lockedBy,
  hasHero,
  unlockHero,
  switchHero,
  updateFarmUser,
  updateHero,
  OLD_OWNER,
  upgradeAbility,
  buyItem,
  sellItem,
  fightKit,
  setCooldowns,
  MAX_REJUVS,
  getFarmUser,
  chooseHero,
  cooldownSeconds,
  cooldownLeft,
  hauntFile,
  familyName,
  campFamilies,
  CAMP_SIZE,
  simulate,
  play,
};
