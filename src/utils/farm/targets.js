// Hero Farming (/farm base, /farm jungle, /farm lane, /farm siege): what a hero can farm (his list and
// timings, Oct 1). Wiki numbers are read from assets/farm/npcs.json
// (`npm run farm-data`); camp makeups, Mid-Boss rewards and the Patron's beam are from the wiki pages (Haunts,
// Crates, Sinner's Sacrifice, Mid-Boss, Shrine, Patron, Base Guardian), copied here..
//
// How it limits itself: no daily cap. Each target has a per-member `cooldown` (seconds between attempts), and
// the real blocker is dying: an attempt that fails leaves the target at full health, so a build that can't clear it
// without dying gets nothing. A target is `{ name, cooldown, souls, enemies(), rejuv? }`; `souls` is the wiki's worth.
// Tier 1 camp 1 h, Tier 2 camp 3 h, Tier 3 camp 6 h, each lane's Guardian 12 h and Walker 24 h (LANES below),
// the base siege 1 day.
// `/farm jungle roam` is its own thing (roam.js): every 30 minutes, a haul of Crates, Sinner's Sacrifices and
// buffs. The Mid-Boss is once every 12 hours.
// The base siege (`siege()`) is one continuous run: Base Guardians, both Shrines, the Patron and the weakened
// Patron, with
// the hero's health carried through. One death and it all restarts (nothing is paid, nothing is kept).
// The Mid-Boss doesn't revive anyone: a hero who dies against it stays dead. Killing it drops a Rejuv
// (`rejuv: 1`), which
// the member keeps and spends later to get back up once, e.g. in the siege.
//
// Payout: PAYOUT_SCALE x the wiki's souls (a match is 30-40 minutes, so the wiki's amounts are too rich for a server
// where /urn pays 1,000-2,200 a day and Shop prices are 8,000-64,000). The Mid-Boss and the siege pay double
// that (HARD_PAY).
const path = require('node:path');
const { ASSETS } = require('../art');
const { Fight, enemy, damageBreakdown, enemyDamage, healBreakdown } = require('./engine');
const { SCALE } = require('../economy/economy');

const { npcs, objectives } = require(path.join(ASSETS, 'farm', 'npcs.json'));
const ICONS = path.join(ASSETS, 'farm', 'icons'); // wiki icons, `npm run farm-data` (credits: assets/CREDITS.txt)
// 50% of the wiki's souls at SCALE 10 (the wiki's amounts are for a 30-40 minute match)
const PAYOUT_SCALE = 0.05 * SCALE;
const HOUR = 3600;
// The Mid-Boss and the siege pay double the wiki's worth (the hardest targets paid less per hour than the Walker).
const HARD_PAY = 2;
const pct = (percent) => (percent || 0) / 100;

// placeholder damage numbers, the wiki's NpcData has no plain DPS for creeps or Crates (their attacks are
// abilities). Replace with real numbers when we flesh those targets out.
const creep = (key, name, dps, controls = []) => () => {
  const npcData = npcs[key];
  const mods = npcData.IntrinsicModifiers[0];
  return enemy(name, {
    maxHealth: npcData.MaxHealth, dps, distance: 10, meleeRange: npcData.MeleeAttemptRange, controls,
    souls: npcData.GoldReward,
    bulletResist: pct(mods.BULLET_DAMAGE_REDUCTION_PERCENT), spiritResist: pct(mods.ABILITY_DAMAGE_REDUCTION_PERCENT),
  });
};
const small = creep('neutral_trooper_weak', 'Small Haunt', 6);
const medium = creep(
  'neutral_trooper_normal',
  'Medium Haunt',
  12,
  [{ id: 'silence', every: 12, duration: 1, tags: ['silence'], verb: 'silenced' }],
);
const large = creep(
  'neutral_trooper_strong',
  'Large Haunt',
  25,
  [{ id: 'grapple', every: 10, duration: 1.2, tags: ['stun', 'immobilize'], verb: 'grappled' }],
);
const camp = (...makers) => () => makers.map((maker) => maker());
const soulsOf = (key) => npcs[key].GoldReward;

// A boss or structure: one enemy with the wiki's health, bullet resist and damage per second. `soloResist` is the
// enemy-scaling bullet resist of base structures (starts at `extra`, loses `perHero` for each hero nearby;
// one hero here).
const resistWith = (base, extra) => 1 - (1 - base) * (1 - extra); // resists multiply, they don't add
// Bosses resist every kind of damage (a stack of one kind of item shouldn't walk through them): the wiki
// gives bullet resists, and spirit
// resists mostly 0, so these fill the gaps. `cc` is how much of a stun / sleep / disarm it shrugs off (1 =
// immune, engine.js addStatus).
// all placeholders, in one table.
// What each enemy's attack is (the wiki, checked Oct 2 2026): Haunts' basic attacks, both Guardians and the
// Mid-Boss deal weapon damage (bullet resist);
// every Walker attack is spirit damage (spirit resist), and so is the beam that defends the Shrines. The
// Patron and the weakened Patron (
// Oct 3, from the game) deal half weapon and half spirit damage, and a blast of true damage (no resist helps)
// curses the hero at the Shrines and at
// the weakened Patron.
const BOSS_RESISTS = {
  npc_boss_tier1: { spirit: 0.25, cc: 0.5 }, npc_boss_tier2: { spirit: 0.35, cc: 0.5 },
  npc_super_neutral: { spirit: 0.3, bullet: 0.1, cc: 0.75 },
  npc_barrack_boss: { spirit: 0.3, cc: 0.5 }, destroyable_building: { spirit: 0.4, cc: 1 },
  npc_boss_tier3: { spirit: 0.35, bullet: 0.2, cc: 0.75 },
};
const boss = (key, name, {
  health,
  dps,
  regen = 0,
  dpsMaxHealthPct = 0,
  extraResist = 0,
  damageType = 'bullet',
  slam = null,
  blast = null,
  controls = [],
}) => () => {
  const npcData = npcs[key];
  const mods = npcData.IntrinsicModifiers?.[0] || {};
  const resists = BOSS_RESISTS[key] ?? {};
  const enemyUnit = enemy(name, {
    maxHealth: health
      ?? npcData.MaxHealth, dps, dpsMaxHealthPct, damageType, meleeRange: npcData.MeleeAttemptRange, slam, blast, controls, distance: 20, healthRegen: regen,
    bulletResist: resistWith(resistWith(pct(mods.BULLET_ARMOR_DAMAGE_RESIST), extraResist), resists.bullet || 0),
    spiritResist: resistWith(pct(mods.ABILITY_DAMAGE_REDUCTION_PERCENT), resists.spirit || 0),
  });
  enemyUnit.stats.ccResist = resists.cc || 0;
  return [enemyUnit];
};

const baseGuardianResist = () => {
  const modifier = npcs.npc_barrack_boss.BackdoorBulletResistModifier;
  return pct(modifier.BulletResist - modifier.BulletResistReductionPerHero); // one hero nearby
};
const shrineResist = () => {
  const modifier = npcs.destroyable_building.BackdoorBulletResistModifier;
  return pct(modifier.BulletResist - modifier.BulletResistReductionPerHero);
};

// How hard each target hits, as a share of the wiki-based damage numbers below (a fully kitted hero must be
// able to siege the
// base, and each target opens up as the hero levels). Found by simulation (`node tools/farm-sim.js tune`):
// the multiplier at which Haze, with the kit a member
// would have at that point (level 0 / 6 / 12 / 18 / 24 / 28 / 35, abilities and tiers spent in order, 0-12
// items, 0-24 permanent buffs, 3 Rejuvs
// for the siege, items picked at random) clears the target 55% of the time. Other heroes use the same numbers
// and may find them easier. Re-run the
// tuning if hero levels, items or enemy numbers change.
// Oct 28 ('a good mix of balance and challenge', after misses and stamina dodges): the bosses and the siege
// moved halfway (geometric) to farm-sim retune's roster-wide 55% (guardian 0.876, walker 0.574, mid-boss
// 1.577, siege 0.529; it was 0.405 / 0.415 / 0.667 / 0.265); the camps set to Haze's own 55% (tune: 2.379 /
// 0.577, were 2.724 / 0.687; retune's roster-wide x1.4-1.65 left the starter Haze at 0%). Oct 3 (late):
// retuned for every item in fights, melee, dashes and once-a-second enemy hits; Oct 2 (evening): Silencer
// left the shop (retired in the game); all retuned Oct 3 for ability range, dodging, the Walker's stomp and
// the 9 items they brought into the shop // Oct 2: `farm-sim.js tune` with Haze, 120 fights per number,
// typical kits win 55%
const HARDNESS = {
  'small-camp': 1,
  'medium-camp': 2.379,
  'large-camp': 0.577,
  guardian: 0.596,
  walker: 0.488,
  'mid-boss': 1.026,
  siege: 0.374,
};
// A failed attempt takes one clear back off (play.js), so a target settles at a size the member can still
// beat instead of locking them out
// (simulated: a typical kit of the target's own level settles at 1-4 clears, winning a quarter to half of its
// attempts).
// Every target grows each time a member clears it, up to a cap (enemies scale on their own, not with the
// hero): more health, damage and
// regen, a little more bullet and spirit resist, and a little more souls. +2-4% per clear (GROWTH), +0.3%
// resist per clear and +5% souls are
// placeholders (win rate falls off a cliff past a point, resists matter more than health). Simulated
// (`farm-sim.js growth`): at 10 clears a typical kit of the
// target's own level wins only 4-33% of the time (which is why a loss shrinks it back), and the next stage's
// kit still wins almost always.
const CLEAR_CAP = 10;
// health, damage and regen added per clear, by target (tuned by simulation, see the note above)
const GROWTH = {
  'small-camp': 0.03,
  'medium-camp': 0.02,
  'large-camp': 0.02,
  guardian: 0.02,
  walker: 0.03,
  'mid-boss': 0.04,
  siege: 0.04,
};
const CLEAR_RESIST = 0.003;
const CLEAR_SOULS = 0.05;
// The siege's sustain: every Base Guardian, Shrine and Patron heals for a share of the damage it deals
// (`drain`), and each of
// its hits cuts the hero's healing for a moment (`antiHeal`: lifesteal, regen and heal items). Both grow with
// every siege win, up to CLEAR_CAP wins:
// 15% lifesteal +2% a win (35% at 10), 25% heal cut +3% a win (55% at 10). Engine side: engine.js damage().
const SIEGE_DRAIN = { base: 0.15, perClear: 0.02 };
const SIEGE_ANTIHEAL = { base: 0.25, perClear: 0.03, seconds: 3 };
const siegeSustain = (enemyUnit, clears = 0) => {
  enemyUnit.stats.drain = SIEGE_DRAIN.base + SIEGE_DRAIN.perClear * clearsOf(clears);
  enemyUnit.stats.antiHeal = {
    cut: Math.min(1, SIEGE_ANTIHEAL.base + SIEGE_ANTIHEAL.perClear * clearsOf(clears)),
    seconds: SIEGE_ANTIHEAL.seconds,
  };
  return enemyUnit;
};
const clearsOf = (clears = 0) => Math.min(CLEAR_CAP, Math.max(0, clears || 0));
const clearPower = (clears, key) => 1 + (GROWTH[key] ?? 0.05) * clearsOf(clears); // health, damage, regen
const clearSouls = (clears) => 1 + CLEAR_SOULS * clearsOf(clears);
function strengthen(enemyUnit, clears, key) {
  const scale = clearPower(clears, key);
  enemyUnit.stats.maxHealth *= scale;
  enemyUnit.health = enemyUnit.stats.maxHealth;
  enemyUnit.stats.dps *= scale;
  enemyUnit.stats.healthRegen *= scale;
  enemyUnit.stats.bulletResist = Math.min(0.9, enemyUnit.stats.bulletResist + CLEAR_RESIST * clearsOf(clears));
  enemyUnit.stats.spiritResist = Math.min(0.9, enemyUnit.stats.spiritResist + CLEAR_RESIST * clearsOf(clears));
  if (key === 'siege') siegeSustain(enemyUnit, clears); // its lifesteal and heal cut grow too
  return enemyUnit;
}
const scaled = (factor, make) => () => make().map((enemyUnit) => {
  enemyUnit.stats.dps *= factor;
  enemyUnit.stats.dpsMaxHealthPct *= factor;
  if (enemyUnit.stats.blast) { enemyUnit.stats.blast.damage *= factor; enemyUnit.stats.blast.maxHealthPct *= factor; }
  return enemyUnit;
});

// The three lanes, named like their in-game signs (his picture, Oct 3: York, Broadway, Park; the wiki calls
// the green one Greenwich and notes the game's
// zipline signs still say Park). Each has its badge in assets/farm/icons/lane-<key>.png, cut from that
// picture. each lane has its own Guardian and Walker. A Guardian that is
// beaten stays down for its cooldown (12 h); a Walker can only be fought while its own lane's Guardian is
// down, and stays down 24 h; the siege only
// opens while all three Walkers are down. Nothing comes back early (not even after a siege win), so a day
// still holds 6 Guardian and 3 Walker
// kills, the same souls as when there was one of each on 4 h / 8 h. All Guardians are alike (the wiki: their
// health never changes); a Walker
// has WALKER_STEP more health for every other Walker that is down (the wiki: 6000 / 9000 / 12000). The rules
// are in play.js.
const LANES = {
  york: { name: 'York', color: 'Yellow' },
  broadway: { name: 'Broadway', color: 'Blue' },
  park: { name: 'Park', color: 'Green' },
};
for (const [key, lane] of Object.entries(LANES)) lane.icon = path.join(ICONS, `lane-${key}.png`);
const LANED = new Set(['guardian', 'walker']); // the targets that exist once per lane
const WALKER_STEP = 3000;

// Waves (`/farm lane wave`): an endless run down one lane, once a day per lane. Wave after wave of lane
// troopers, each wave a little
// stronger than the last, until the hero falls; every wave cleared pays (nothing is lost on falling), and
// health carries from wave to wave.
// Wiki facts used (Data:NpcData.json): a ranged trooper has 300 health, a medic 350, a melee one 400, each
// deals 28 a second to a hero and takes
// 25% more damage from heroes (VSPlayer); a wave is 3 ranged + 1 medic for the first 5 minutes (10 waves at
// one every 30 s), then 2 ranged +
// 1 melee + 1 medic. the medic's healing isn't simulated (it is one more trooper).
// WAVE (stronger per wave, their damage, the breather) and the pay are placeholders tuned with `node
// tools/farm-sim.js waves`: the pay is small on purpose
// (about 100 for the first wave, +8.5 a wave: 1,400 for 10 waves, 2,400 for 15), so three good runs a day add
// about what the three Walkers do.
// growth: how much more health and damage each wave has than the one before; hardness: their damage, as a
// share of the wiki's 28 a second (in a match the
// lane's own troopers take most of it); rest: the share of max health the hero gets back between two waves (a
// breather; no wave timer here).
// Tuned Oct 3 with Haze: typical kits clear about 2 / 5 / 10 / 15 waves at level 0 / 12 / 24 / 35 (Abrams a
// wave or two more).
const WAVE = { growth: 0.2, hardness: 0.15, rest: 0.15 };
const WAVE_PAY = 10 * SCALE; // souls for wave 1
const WAVE_PAY_STEP = 0.85 * SCALE; // more for every wave after it
const wavePay = (wave) => Math.round(WAVE_PAY + WAVE_PAY_STEP * (wave - 1));
const wavesPay = (cleared) =>
  Array.from({ length: cleared }, (_, index) => wavePay(index + 1)).reduce((total, addend) => total + addend, 0);
const TROOPER_SOULS = 100; // the wiki: a trooper is worth 100 souls (, waves); NpcData has no number for them
const trooper = (key, name) => (wave) => {
  const npc = npcs[key];
  // compounding: a kitted hero is many times a fresh one, so a straight line never catches up
  const scale = (1 + WAVE.growth) ** (wave - 1);
  const resist = pct(npc.VSPlayer.DamageResist); // -25%: heroes hurt troopers more
  const melee = key === 'trooper_melee'; // charges in and only swings (the game data's MeleeChargeRange)
  return enemy(
    name,
    {
      maxHealth: npc.MaxHealth * scale,
      dps: npc.VSPlayer.BaseDPS * WAVE.hardness * scale,
      distance: melee ? npc.MeleeHitRange : 15,
      damageType: melee ? 'melee' : 'bullet',
      meleeRange: npc.MeleeAttemptRange,
      bulletResist: resist,
      spiritResist: resist,
      souls: TROOPER_SOULS,
    },
  );
};
const [ranged, medic, melee] = [
  trooper('trooper_normal', 'Ranged Trooper'),
  trooper('trooper_medic', 'Medic Trooper'),
  trooper('trooper_melee', 'Melee Trooper'),
];
const WAVES = {
  cooldown: 24 * HOUR, early: 10, max: 60, secondsPerWave: 120,
  // wave 1, 2, 3... as stages for runStages
  stages: Array.from(
    { length: 60 },
    (_, index) => ({
      name: `Wave ${index + 1}`,
      enemies: () =>
        (index < 10 ? [ranged, ranged, ranged, medic] : [ranged, ranged, melee, medic]).map((make) => make(index + 1)),
    }),
  ),
};

// The Walker's stomp (wiki NpcData: 350 + 15% of max health, a 2 s stun, a 6 s cooldown), spirit damage like
// all its attacks. A hero can dodge it (engine.js DODGE).
// in the game it only reaches heroes within 12 m; the fight has no hero position, so every hero is in reach.
const walkerData = npcs.npc_boss_tier2;
// The Walker's melee slam: the game data's MeleeDamage, 300 + 10% of the hero's max health. The data gives no cooldown;
// every 6 s like the Stomp, half a cycle after it, so the two take turns (default; change as needed).
const WALKER_DPS = walkerData.BoundAbilities.ESlot_Signature_2.AbilityProperties.DPS; // its laser
const WALKER_SLAM = {
  first: 3,
  every: 6,
  damage: walkerData.MeleeDamage,
  maxHealthPct: walkerData.MeleeDamageHealthPct / 100,
  dps: WALKER_DPS,
};
const WALKER_STOMP = {
  every: walkerData.BoundAbilities.ESlot_Signature_3.AbilityProperties.AbilityCooldown,
  damage: walkerData.StompDamage,
  maxHealthPct: walkerData.StompDamageMaxHealthPercent / 100,
  curse: walkerData.StunDuration,
  type: 'spirit',
  what: 'stomp',
  tags: ['stun'],
};
const TARGETS = {
  'small-camp': {
    name: 'Tier 1 Camp: 3 Small Haunts', cooldown: 1 * HOUR, souls: 3 * soulsOf('neutral_trooper_weak'),
    enemies: scaled(HARDNESS['small-camp'], camp(small, small, small)),
  },
  // the wiki lists 6 medium makeups; this is its changelog example (2 normal, 3 weak)
  'medium-camp': {
    name: 'Tier 2 Camp: 2 Medium + 3 Small Haunts', cooldown: 3 * HOUR,
    souls: 2 * soulsOf('neutral_trooper_normal') + 3 * soulsOf('neutral_trooper_weak'),
    enemies: scaled(HARDNESS['medium-camp'], camp(medium, medium, small, small, small)),
  },
  'large-camp': {
    name: 'Tier 3 Camp: 3 Large Haunts', cooldown: 6 * HOUR, souls: 3 * soulsOf('neutral_trooper_strong'),
    enemies: scaled(HARDNESS['large-camp'], camp(large, large, large)),
  },
  guardian: {
    name: 'Guardian', cooldown: 12 * HOUR, souls: objectives.Tier1GoldKill,
    enemies: scaled(
      HARDNESS.guardian,
      boss(
        'npc_boss_tier1',
        'Guardian',
        {
          dps: npcs.npc_boss_tier1.PlayerDPS,
          controls: [{ id: 'stun', every: 10, duration: 1, tags: ['stun'], verb: 'stunned' }],
        },
      ),
    ),
  },
  // base health only; the wiki's 9000 / 12000 are for after other Walkers have fallen
  walker: {
    name: 'Walker', cooldown: 24 * HOUR, souls: objectives.Tier2GoldKill,
    enemies: scaled(
      HARDNESS.walker,
      boss(
        'npc_boss_tier2',
        'Walker',
        { damageType: 'spirit', blast: WALKER_STOMP, slam: WALKER_SLAM, dps: WALKER_DPS },
      ),
    ),
  },
  // Mid-Boss (once every 12 hours): 13000 HP (+195 per minute after it spawns, not scaled yet), regenerates
  // 15 HP/s, 3000 souls (+50/min). No revive
  // during the fight; a kill drops a Rejuv (the wiki gives up to 3 credits per kill to a team, 1 for a lone hero here).
  'mid-boss': {
    name: 'Mid-Boss', cooldown: 12 * HOUR, souls: HARD_PAY * 3000, rejuv: 1,
    enemies: scaled(
      HARDNESS['mid-boss'],
      boss(
        'npc_super_neutral',
        'Mid-Boss',
        {
          health: npcs.npc_super_neutral.StartingHealth,
          dps: 100,
          regen: npcs.npc_super_neutral.IntrinsicModifiers[0].HEALTH_REGEN_PER_SECOND,
          controls: [{ id: 'grapple', every: 11, duration: 1.2, tags: ['stun', 'immobilize'], verb: 'grappled' }],
        },
      ),
    ),
  },
};

for (const [key, target] of Object.entries(TARGETS)) target.icon = path.join(ICONS, `${key}.png`);

// The base siege, in order. Shrines can't be hurt until a pair of Base Guardians is down, the Patron can't be
// hurt until
// both Shrines are. Shrines "attack" with the Patron's beam (the wiki: it defends any Shrine under attack,
// 440 + 5% of the
// target's max health per second); the second Shrine grows to 10000 HP. The weakened Patron: 300 + 20% max
// health every 4 s.
// souls for the Base Guardians are 1000 each (the wiki page says "Total Souls 1000", unclear if per unit or per
// pair), the Patron pays nothing on the wiki and so nothing here; two Base Guardians (one lane's pair) are fought.
// as it defends a Shrine; the Patron's own is 'mixed' (below)
const PATRON_BEAM = { dps: 440, dpsMaxHealthPct: 0.05, damageType: 'spirit' };
// The blast (the wiki's Shrine Defense and Pit Explosion: 300 + 20% of max health): true damage, and it curses.
// The wiki gives no interval and no curse length: every 8 s and 1.5 s cursed are HARDNESS.siege was retuned for them.
const PATRON_BLAST = { every: 8, damage: 300, maxHealthPct: 0.2, curse: 1.5, tags: ['curse'] };
// The Patron's troopers ("Patrons summon enemies and can't be hurt until those are dead, in Descend and in
// /farm siege"; built Nov 6):
// both forms call in a wave of 2 Troopers and a Medic Trooper `first` s in, then every `every` s, at most
// `cap` standing; while one stands the Patron
// can't be hurt (engine.js summon / guarded). Each trooper is a share of the Patron's own health and damage,
// so the siege's hardness and clears and
// /farm descend's depth, ascension and the Patron's Favor size them too. The Medic mends the other troopers,
// never the Patron.
// Nov 6, measured with a strong level 35 kit (20 sieges each): 8% health a trooper every 20 s took Haze,
// Abrams and Seven from 20/20 wins to 0-1/20 (the
// Patron was behind troopers most of the fight); 4% every 30 s gives Haze 20, Abrams 13, Seven 20. every
// number here is (placeholder value)
const MEND_TROOPERS = {
  name: 'Mend',
  chance: 0.3,
  use(fight, medic) {
    for (const summon of medic.summoner?.summons ?? []) if (summon.alive) summon.health = Math.min(
      summon.stats.maxHealth,
      summon.health + summon.stats.maxHealth * 0.06,
    );
  },
};
const PATRON_TROOPER = { name: 'Ranged Trooper', health: 0.04, dps: 0.15, distance: 15 };
const PATRON_SUMMON = {
  first: 15,
  every: 30,
  cap: 6,
  wave: [
    PATRON_TROOPER,
    PATRON_TROOPER,
    { name: 'Medic Trooper', health: 0.04, dps: 0.05, distance: 18, special: MEND_TROOPERS },
  ],
};
const summoning = (make) =>
  () => make().map((enemyUnit) => { enemyUnit.stats.summon = PATRON_SUMMON; return enemyUnit; });
const SIEGE = {
  cooldown: 24 * HOUR,
  stages: [
    { name: 'Base Guardians', icon: 'base-guardian', souls: 2 * objectives.BaseGuardiansGoldKill,
      enemies: () =>
        [0, 1].flatMap(() => boss(
          'npc_barrack_boss',
          'Base Guardian',
          {
            dps: npcs.npc_barrack_boss.PlayerDPS,
            extraResist: baseGuardianResist(),
            controls: [{ id: 'grapple', every: 12, duration: 0.8, tags: ['stun', 'immobilize'], verb: 'grappled' }],
          },
        )()) },
    { name: 'Shrine', icon: 'shrine', souls: objectives.ShrinesGoldKill,
      enemies: boss(
        'destroyable_building',
        'Shrine',
        {
          health: npcs.destroyable_building.MaxHealthGenerator,
          ...PATRON_BEAM,
          blast: { ...PATRON_BLAST, tags: ['silence'], what: 'silence', verb: 'silenced' },
          extraResist: shrineResist(),
        },
      ) },
    { name: 'Second Shrine', icon: 'shrine', souls: objectives.ShrinesGoldKill,
      enemies: boss(
        'destroyable_building',
        'Second Shrine',
        {
          health: npcs.destroyable_building.MaxHealthGeneratorSecond,
          ...PATRON_BEAM,
          blast: { ...PATRON_BLAST, tags: ['silence'], what: 'silence', verb: 'silenced' },
          extraResist: shrineResist(),
        },
      ) },
    // a curse, not a sleep
    {
      name: 'Patron', icon: 'patron', souls: 0,
      enemies: summoning(boss(
        'npc_boss_tier3',
        'Patron',
        {
          ...PATRON_BEAM,
          damageType: 'mixed',
          regen: 0,
          controls: [{ id: 'curse', every: 10, duration: 1, tags: ['curse'], verb: 'cursed' }],
        },
      )),
    },
    {
      name: 'Weakened Patron', icon: 'patron-weakened', souls: 0,
      enemies: summoning(boss(
        'npc_boss_tier3',
        'Weakened Patron',
        { health: npcs.npc_boss_tier3.Phase2Health, dps: 75, damageType: 'mixed', blast: PATRON_BLAST },
      )),
    },
  ],
};

for (const stage of SIEGE.stages) {
  stage.icon = path.join(ICONS, `${stage.icon}.png`);
  const make = scaled(HARDNESS.siege, stage.enemies);
  // lifesteal and heal cut from the first try (strengthen() grows them with wins)
  stage.enemies = () => make().map((enemyUnit) => siegeSustain(enemyUnit));
  stage.souls *= HARD_PAY;
}

const payout = (souls) => Math.round(souls * PAYOUT_SCALE);

// Runs `stages` ([{ enemies() }]) in order with one hero; health, cooldowns and the clock carry from stage to
// stage. Stops at the
// first stage the hero doesn't clear. `watch(fight, stageIndex, phase)` is called at each stage's 'start' and
// after every 'step'
// (the live message records snapshots with it). Returns { won, stage (how many were cleared), time, fight,
// timedOut, bonusSouls (what souls items earned, wiki souls),
// damage (the hero's, by source), taken (each enemy's, by move), healing (what healed the hero, and when),
// foes (the enemies of the last 5 stages fought as they started: the breakdown's Enemy Build) }.
// A unit as it started the fight, for the breakdown's Enemy Build (enemyBuild.js unitLines reads only its
// name and stats).
const snapUnit = (summon) => ({
  name: summon.name,
  stats: {
    ...summon.stats,
    blast: summon.stats.blast && { ...summon.stats.blast },
    controls: (summon.stats.controls ?? []).map((control) => ({ ...control })),
  },
});
// `allies`: units fighting on the hero's side (/farm descend's recruited rival); the fight still ends when
// the hero falls.
// `minions` fight on the hero's side (engine.js); `ffa`: the rivals fight each other too (the Rift); a hero
// with `fleeAt` (the Rift) can't die: it's out
// once its health drops to that share of max (`fled`).
function runStages(hero, stages, {
  rng,
  maxSecondsPerStage = 600,
  watch,
  allies = [],
  minions = [],
  ffa = false,
} = {}) {
  let time = 0;
  let fight;
  let bonusSouls = 0;
  const fights = [];
  const foes = [];
  const report = () => ({
    damage: damageBreakdown(hero, fights),
    taken: enemyDamage(fights),
    healing: healBreakdown(hero, fights),
    foes: foes.slice(-5),
  });
  for (const [index, stage] of stages.entries()) {
    fight = new Fight({
      heroes: [hero, ...allies.filter((ally) => ally.alive)],
      enemies: stage.enemies(),
      minions: minions.filter((minion) => minion.alive),
      ffa,
      rng,
      time,
    });
    fights.push(fight);
    foes.push({
      label: stages.length > 1 ? stage.name : null,
      units: fight.enemies.filter((enemyUnit) => enemyUnit.team === 'enemy').map(snapUnit),
    });
    watch?.(fight, index, 'start');
    const end = time + maxSecondsPerStage;
    // with a Rejuv in hand it fights on
    const fled = () => hero.fleeAt && !(hero.rejuvs > 0) && hero.health <= hero.fleeAt * hero.stats.maxHealth;
    // (a rival that fled the Rift is out of it)
    const standing = () => fight.enemies.some((enemyUnit) => enemyUnit.alive && !enemyUnit.fled);
    while (fight.time < end && hero.alive && !fled() && standing()) {
      fight.step();
      watch?.(fight, index, 'step');
    }
    time = fight.time;
    bonusSouls += fight.bonusSouls;
    if (standing()) return {
      won: false,
      stage: index,
      time,
      fight,
      timedOut: hero.alive && !fled(),
      fled: !!fled(),
      bonusSouls,
      ...report(),
    };
  }
  return { won: true, stage: stages.length, time, fight, timedOut: false, bonusSouls, ...report() };
}

// One attempt: `hero` (from buildHero) against a target. Souls are paid only for a win; a lost fight leaves the target
// untouched. `rejuvs` is how many Rejuvs the member may use here (a death uses one: back up at full health after 3 s).
function attempt(hero, key, { maxSeconds = 600, rng, rejuvs = 0 } = {}) {
  const target = TARGETS[key];
  if (!target) throw new Error(`Unknown target: ${key}`);
  hero.rejuvs = rejuvs;
  const stageRun = runStages(hero, [target], { rng, maxSecondsPerStage: maxSeconds });
  return {
    ...stageRun,
    heroesAlive: hero.alive ? 1 : 0,
    souls: stageRun.won ? payout(target.souls) : 0,
    rejuvsEarned: stageRun.won ? target.rejuv || 0 : 0,
    rejuvsLeft: hero.rejuvs,
  };
}

// The base siege: every stage in one go with the same hero. Any death, or running out of time, ends it with
// nothing paid.
// `stage` is how many stages were cleared (so the index of the one the hero fell at).
function siege(hero, { maxSecondsPerStage = 900, rng, rejuvs = 0 } = {}) {
  hero.rejuvs = rejuvs;
  const stageRun = runStages(hero, SIEGE.stages, { rng, maxSecondsPerStage });
  const souls = stageRun.won ? payout(SIEGE.stages.reduce((total, st) => total + st.souls, 0)) : 0;
  return {
    won: stageRun.won,
    stage: stageRun.stage,
    stageName: stageRun.won ? null : SIEGE.stages[stageRun.stage].name,
    souls,
    rejuvsLeft: hero.rejuvs,
  };
}

module.exports = {
  PATRON_SUMMON,
  SIEGE_DRAIN,
  SIEGE_ANTIHEAL,
  WAVES,
  WAVE,
  wavePay,
  wavesPay,
  LANES,
  LANED,
  WALKER_STEP,
  CLEAR_CAP,
  GROWTH,
  clearsOf,
  clearPower,
  clearSouls,
  strengthen,
  TARGETS,
  SIEGE,
  HARDNESS,
  PAYOUT_SCALE,
  payout,
  runStages,
  attempt,
  siege,
};
