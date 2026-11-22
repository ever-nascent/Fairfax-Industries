// The fight engine's numbers and its units: hit chances, headshots, pellets, and what a hero or an enemy is in a fight.
const { stackResist } = require('../buffs');

const DT = 0.1;
const REJUV_DELAY = 3; // seconds before a Rejuv revive gets up
// Healing is capped so lifesteal, regen and heals can't stack into an unkillable hero: a hero heals from a
// pool that holds
// HEAL_POOL of its max health and refills at HEAL_RATE of it per second; healing beyond what the pool has is
// lost. Lifesteal from an NPC is
// weaker too. 12% / 25% a second and half strength are placeholders, tuned with the enemy damage (targets.js HARDNESS).
const HEAL_RATE = 0.12;
const HEAL_POOL = 0.25;
const LIFESTEAL_VS_NPC = 0.5; // a hero ability's own lifesteal (Silver, Viscous, Mo & Krill, Infernus) off an NPC
// Bullet and spirit lifesteal (the stats) off a non-hero: the wiki's Lifesteal page
const BULLET_LIFESTEAL_VS_NPC = 0.6;
const SPIRIT_LIFESTEAL_VS_NPC = 0.4;
// seconds without taking damage before out-of-combat regen starts (guess; the wiki doesn't say)
const OUT_OF_COMBAT = 5;
// Enemies hit once a second (the same damage per second as a steady stream), so items that react to a "hit" have one.
const ATTACK_EVERY = 1;
// Melee: the hero heavy-melees the front enemy when it has a reason (wantMelee). The swing takes the gun's
// time unless it is
// reloading anyway, and afterwards the hero stands close to that enemy for a moment (close-range items
// count). all placeholders.
const MELEE = { every: 1.5, busy: 0.8, closeDistance: 3, closeFor: 3 };
// Movement: the hero dash-jumps whenever it has stamina (the wiki's stamina and recharge), is airborne a
// moment after each,
// and slides now and then. the gap, air time and slide timing are placeholders.
// dodge (stamina helps dodge): a dash-jump makes the next enemy attack or blast within this many seconds miss
const MOVE = { dashGap: 1, airTime: 1, slideEvery: 6, slideTime: 1, dodge: 1 };
// Hero against hero (an encounter's duel; "half damage plus 25% miss"): heroes deal `damage` of their damage
// to each other and
// `miss` of their gun shots at a hero miss, so a duel lasts about half a minute instead of ten seconds and no
// pairing is decided before it starts.
// Nothing here touches a fight against NPCs.
const DUEL = {
  damage: 0.5, miss: 0.25,
  parryChance: 0.20, parryWithRebuttal: 0.45,
  // a missed parry locks the defender out for two melee cycles, and
  // a successful one stuns the attacker for the same two cycles.
  parryMissCooldown: MELEE.every * 2, parryStun: MELEE.every * 2,
};
// Shotguns ("shotguns have to have chances for some to miss"): each pellet of a spread shot rolls on its own.
// Standing close
// (within `full` metres, e.g. right after a melee hit) every pellet lands; the chance falls to `far` of them
// landing at `at` metres and beyond.
// A gun that deals one shot's damage however many pellets hit (Drifter) has nothing to miss. the wiki has no
// spread numbers; to tune.
const PELLETS = { full: 5, at: 15, far: 0.7 };
// Precision (a flat stat, 25 to start, +1% a point, raised by permanent buffs): a bullet is a headshot with
// `precision` percent
// chance, and every point above the base adds a percentage point to a spread pellet landing (never above all
// of them). the base adds
// nothing to pellets, so shotguns are as accurate as before until something raises it.
// Overflow: past `full` (every pellet lands at 15 m, no single shot misses, a duel's misses are gone) each
// point adds `parry` to a
// duel's parry chance on top and pushes weapon falloff out by `range` (like attack range). both amounts are
// placeholders.
// maxParry: a duel's parry chance never above it
const PRECISION = { base: 25, full: 55, parry: 0.01, range: 0.01, maxParry: 0.8 };
const overflow = (unit) => Math.max(0, unit.stat('precision') - PRECISION.full);
// Headshot Precision (its own stat)
const headshotChance = (unit) => (unit.stats?.noHeadshot ? 0 : clamp(unit.stat('headshot') / 100, 0, 1));
// A headshot's bonus bullet damage ("what's the point of building headshot builds"): +65%
// (deadlock.wiki/Headshot), each hero's own
// CritDamageBonusPercent added (Drifter -45...; the stat sheet's headshotBonus). It lands on every target,
// like the headshot items always have here
// (the game: only troopers, neutrals, Lane Guardians and heroes have a weak spot).
const HEADSHOT_BONUS = 0.65;
// Was this bullet hit a headshot? A gun shot rolls once (fireWeapon sets opts.headshot), so the bonus, the
// headshot items and abilities agree; any
// other bullet (an ability's) rolls here. A ricochet can't headshot (the wiki).
const isHeadshot = (fight, unit, shot) =>
  !shot?.opts?.ricochet && (shot?.opts?.headshot ?? fight.rng() < headshotChance(unit));
// Misses ("Single bullet guns never missing is a big problem, same with Melees"; the numbers left to me: "a
// good mix of balance and
// challenge"): a single bullet or a melee misses MISS.npc of the time against an NPC (big, slow targets) and
// MISS.hero against a hero (a duel),
// at the base Precision; each point above it takes a percentage point off. A shotgun's pellets against an NPC
// have their own spread instead.
const MISS = { npc: 0.1, hero: DUEL.miss };
const missChance = (unit, target) =>
  clamp((target.team === 'hero' ? MISS.hero : MISS.npc) - (unit.stat('precision') - PRECISION.base) / 100, 0, 1);
const pelletChance = (distance, precision = PRECISION.base) =>
  clamp(
    1
      - (1 - PELLETS.far) * clamp((distance - PELLETS.full) / (PELLETS.at - PELLETS.full), 0, 1)
      + (precision - PRECISION.base) / 100,
    0,
    1,
  );
const clamp = (amount, lo, hi) => Math.max(lo, Math.min(hi, amount));
const CC_TAGS = ['sleep', 'curse', 'stun', 'disarm', 'silence', 'immobilize'];
const STOPS = ['sleep', 'curse', 'stun']; // what interrupts a lasting ultimate
// sleep and curse are separate: both stop actions, but only sleep wakes on damage and curse cannot be
// cleansed; a stun also interrupts a cast or channel
const CANT_ACT = ['sleep', 'curse', 'stun', 'void', 'hold'];
// an enemy debuffing attack can't take more than this much of the hero's fire rate or movement from all
// enemies together
const DEBUFF_CAP = 0.5;
// /farm descend's Adaptive: every `every` s, if hurt, it picks one of three: `step` more resist against the
// damage type it took most, more parry chance, or more damage dealt (each up to its cap)
const ADAPT = { every: 3, step: 0.05, resist: 0.4, parry: 0.3, damage: 0.3 };
// heard only by the hero they are about
const OWN_EVENTS =new Set([
  'dash',
  'slide',
  'reloadStart',
  'reloadEnd',
  'cast',
  'melee',
  'unstealth',
  'heal',
  'cc',
  'ccLanded',
  'blast',
]);
const HELPLESS =['stun', 'sleep', 'immobilize']; // an enemy that can't hit back: worth walking up to and meleeing
// Ability Range: the enemies of a group stand one behind the other, SPREAD metres apart on average (each gap
// is rolled, half to one and a
// half times that), and an area ability or item only reaches the ones within its radius of the front one
// (Fight.near). Members never see the distances.
// 4 m is a placeholder; weapon falloff still uses the target's own `distance`.
const SPREAD = 4;
// Movement Speed: a hero can get out of the way of an enemy's blast (the Patron's curse, the Walker's stomp):
// a chance per m/s above
// `from`, up to `max`. A slowed enemy's blast is easier still: its slow is added. A dodged blast does nothing.
// all three numbers are placeholders.
const DODGE = { from: 6, per: 0.1, max: 0.6 };
// A slow on the hero itself (a Haunt's spores, a rival hero's slow): that much less move speed here, and
// stamina comes back that much slower (move()).
// slow resist (Enduring Speed, Juggernaut, Fleetfoot) takes its share off
const slowed = (unit) => clamp(unit.mod('slow') * (1 - clamp(unit.stat('slowResist'), 0, 1)), 0, 0.9);
// /farm descend's floor on what the hero can take off an enemy's damage (its `outputFloor`, set in
// descent.js; Nov 2): slows (fewer attacks), "deals less
// damage" and spirit power taken together leave it at least that share, like DEBUFF_CAP the other way round.
// The farm's enemies have none.
const attackRate = (unit) => Math.max(1 - slowed(unit), unit.stats.outputFloor ?? 0);
const dodgeChance = (unit, foe) =>
  clamp(
    clamp((unit.stat('moveSpeed') * (1 - slowed(unit)) - DODGE.from) * DODGE.per, 0, DODGE.max)
      + (foe ? foe.mod('slow') : 0),
    0,
    0.9,
  );
class Unit {
  /** @param stats a heroStats() sheet, or for enemies { maxHealth, dps, bulletResist, spiritResist, distance } */
  constructor({ name, team, stats, abilities = [] }) {
    this.name = name;
    this.team = team; // 'hero' | 'enemy'
    this.stats = stats;
    this.health = stats.maxHealth;
    this.abilities = abilities; // the hero's Ability objects, slot 1-4
    this.items = []; // the hero's Item objects (items.js)
    this.lastHit = -Infinity; // when it last took damage (out-of-combat regen, Fortitude)
    this.statuses = []; // { id, until, mods, tags, wakeOnDamage, barrier, regen, debuff, breakOnAttack }
    this.weapon = { clip: stats.clip, reloadLeft: 0, charge: 0 };
    this.rejuvs = 0; // revives in hand
    this.healPool = stats.maxHealth * HEAL_POOL; // how much more healing it can take right now
    this.stamina = Math.max(0, Math.floor(stats.stamina ?? 0)); // dashes in hand
    this.staminaCharge = 0; // progress towards the next one
    this.nextDash = 0;
    this.nextSlide = MOVE.slideEvery;
    this.meleeAt = 0; // when it may melee again
    this.busyUntil = 0; // a melee swing holds the gun
    this.lockedUntil = 0; // a lasting ultimate: no other ability is cast until then (ability.js lockout)
    this.close = null; // the enemy it stands next to after a melee, until closeUntil
    this.closeUntil = 0;
  }

  get alive() { return this.health > 0; }
  mod(stat) { return this.statuses.reduce((sum, total) => sum + (total.mods?.[stat] || 0), 0); }
  // A resist (bullet / spirit / melee) right now: temporary resists multiply with `base` like items do, and
  // shreds (negative mods) multiply among
  // themselves, then that total comes off the resist (the wiki: 50% resist under a 30% shred is 20%, below
  // zero it is extra damage taken).
  resistNow(key, base = this.stats[key] ?? 0) {
    let resist = base;
    let kept = 1;
    for (const status of this.statuses) {
      const bonus = status.mods?.[key] || 0;
      if (bonus > 0) resist = stackResist(resist, bonus); else if (bonus < 0) kept *= 1 + bonus;
    }
    return resist - (1 - kept);
  }
  // Shots a second right now: the permanent fire rate bonuses (items, buffs) and the temporary ones add up
  // (the wiki: fire rate increases are additive).
  fireRateNow() { return this.stats.fireRate * (1 + this.mod('fireRate') / (1 + (this.stats.fireBonus ?? 0))); }
  stat(key) { return (this.stats[key] ?? 0) + this.mod(key); } // a sheet stat plus what statuses add right now
  has(tag) { return this.statuses.some((status) => status.tags?.includes(tag)); }
  get cantAct() { return CANT_ACT.some((tag) => this.has(tag)); }
  // Enemies can't see a hero who is invisible and hasn't been revealed, flying off, or in a void.
  get targetable() {
    return !this.has('void') && !this.has('untargetable') && !(this.has('invisible') && !this.has('revealed'));
  }
  // ability range: x the radius of area abilities and items
  get range() { return (this.stats.rangeMult ?? 1) + this.mod('rangeMult'); }
  // Max health that can change mid-fight (Siphon Bullets, Cultist Sacrifice, Unstable Concoction): health
  // follows the change.
  addMaxHealth(amount) {
    this.stats.maxHealth += amount;
    this.health = amount > 0 ? this.health + amount : Math.min(this.health, this.stats.maxHealth);
  }
}
// Vyper's poisoned weapon (Nov 14): each bullet poisons for 4 s, 0.4% of the enemy's max Health a second
// (half on a boss)
const VENOM = { seconds: 4, share: 0.004 };
// a Rat's bite (the Rat King, /farm descend): that much Bullet Resist off the enemy for that long (each Rat's
// own, so several add up)
const GNAW = { shred: 0.04, seconds: 5 };
// seconds nothing hurts the hero after Paige's Plot Armor saves it ("keep you alive for a brief period"; my
// number)
const PLOT_ARMOR = { safe: 2, health: 0.25 };
const ECHO = { name: 'Spectral Assistant' }; // what the Assistant's shots count under in the Damage Breakdown

// A plain enemy for fights: health, damage per second, resists, distance in metres, health regen per second,
// dpsMaxHealthPct = extra damage per second as a share of the target's max health (the Patron's "440 + 5% HP"),
// damageType = what its attack is ('bullet' | 'spirit' | 'melee' | 'mixed' = half each): which of the hero's
// resists takes the edge off it,
// meleeRange = within this many metres its attack is melee instead (0: never),
// slam = { first, every (s), damage, maxHealthPct, dps (the damage per second those numbers belong to) }: an
// extra melee hit (the Walker's),
// blast = { every (s), damage, maxHealthPct, curse (s the hero can't act), type = 'true', what = 'curse' }:
// the Patron's cursing blast, the Walker's stomp,
// souls = what it is worth on its own (Cultist Sacrifice). A Haunt's `special` (haunts.js) is put on its
// stats by play.js.
// What put a status on: the item (ids are "<item>:<what>" or "item:<item>"), else the ability that cast it,
// else its id.
// a summoner can't be hurt while one of its summons stands
const guarded = (enemyUnit) => !!enemyUnit.summons?.some((summon) => summon.alive);
const statusName = (st) => (st.id.startsWith('item:')
  ? st.id.slice(5)
  : st.id.includes(':') ? st.id.split(':')[0] : st.from?.name ?? st.id);
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const enemy = (name, {
  maxHealth = 1000,
  dps = 20,
  bulletResist = 0,
  spiritResist = 0,
  distance = 15,
  healthRegen = 0,
  dpsMaxHealthPct = 0,
  damageType = 'bullet',
  meleeRange = 0,
  slam = null,
  blast = null,
  controls = [],
  debuffs = [],
  souls = 0,
} = {}) =>
  new Unit({
    name,
    team: 'enemy',
    stats: {
      maxHealth,
      dps,
      dpsMaxHealthPct,
      damageType,
      meleeRange,
      slam,
      blast: blast && { ...blast },
      controls: controls.map((control) => ({ ...control, tags: [...control.tags] })),
      debuffs: debuffs.map((debuff) => ({ ...debuff })),
      bulletResist,
      spiritResist,
      distance,
      healthRegen,
      lifesteal: 0,
      souls,
    },
  });

module.exports = {
  DT, REJUV_DELAY, HEAL_RATE, HEAL_POOL, LIFESTEAL_VS_NPC, BULLET_LIFESTEAL_VS_NPC, SPIRIT_LIFESTEAL_VS_NPC,
  OUT_OF_COMBAT, ATTACK_EVERY, MELEE, MOVE, DUEL, PELLETS, PRECISION, overflow, headshotChance,
  HEADSHOT_BONUS, isHeadshot, MISS, missChance, pelletChance, clamp, CC_TAGS, STOPS, DEBUFF_CAP, ADAPT,
  OWN_EVENTS, HELPLESS, SPREAD, DODGE, slowed, attackRate, dodgeChance, Unit, VENOM, GNAW, PLOT_ARMOR, ECHO,
  guarded, statusName, capital, enemy,
};
