// Running a fight for a camp, siege, wave run or rival, and what comes after it.
const path = require('node:path');
const { ASSETS } = require('../../art');
const { titleCase } = require('../../format');
const { track } = require('../../economy/quests');
const { pickRandom } = require('../../random');
const { buildHero, roster } = require('../hero');
const {
  TARGETS, SIEGE, WAVES, WAVE, wavesPay, LANES, LANED, WALKER_STEP, payout, runStages, clearSouls, strengthen,
  CLEAR_CAP,
} = require('../targets');
const { roam } = require('../roam');
const { progress, campMultiplier, rollLegendary, SIEGE_LEGENDARY_CHANCE } = require('../levels');
const { keptAfter } = require('../items');
const { abilityStacks } = require('../ability');
const { guarded } = require('../engine');
const { rankOf } = require('../rebirth');
const { specialFor } = require('../haunts');
const {
  CAMP_SIZE, DESCEND_SECONDS, FRAME_STEPS, MAX_FRAMES, MAX_REJUVS, PER_LANE, TRAITS, campFamilies,
  cooldownLeft, cooldownSeconds, cooldownsActive, familyName, lockedBy, logSouls, resistClamp, slotOf,
  tokenUseful, updateFarmUser, updateHero, walkersDown,
} = require('./records');

// These live in parts that also need this one, so each is looked up the first time it is called.
const afterFight = (...args) => require('./shop').afterFight(...args);
const meet = (...args) => require('./shop').meet(...args);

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
    ...require('../icons').loadoutOf(hero, fight), // the abilities and items, with stacks and cooldowns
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
    if (cooldownsActive()) record.cooldowns[slot] = now + cooldownSeconds(slot) * 1000;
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

module.exports = { hauntFile, simulate, fightKit, play, dropLegendary };
