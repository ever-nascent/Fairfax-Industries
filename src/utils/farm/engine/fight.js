// The Fight class: one fight from the first second to the last.
const { MELEE, SPREAD, attackRate, guarded } = require('./units');

class Fight {
  // `minions`: units that fight on the heroes' side (/farm descend: Rift Troopers, Graves' Ghouls, McGinnis'
  // Mini Turret). Each hits the
  // front enemy once a second; enemies may pick one to attack instead of the hero. `ffa`: every rival hero
  // among the enemies fights everyone (the Rift).
  constructor({ heroes, enemies, minions = [], ffa = false, rng = Math.random, time = 0 }) {
    this.heroes = heroes;
    this.enemies = enemies;
    this.minions = minions;
    for (const minion of minions) minion.team = 'minion';
    this.rng = rng;
    this.time = time; // a siege's next stage carries on from the last one's clock
    this.queue = []; // [{ t, fn }] delayed effects
    this.log = []; // [{ t, who, what }] casts, for tests and later a recap
    this.dealt = new Map(); // unit -> damage it dealt
    // hero -> Map(what dealt it: 'Gun' | 'Heavy Melee' | an ability or item name -> damage) (the Damage
    // Breakdown button)
    this.breakdown = new Map();
    // NPC enemy -> Map(what it dealt the hero with: 'Attack' | its blast | its special -> damage) (the
    // breakdown's Enemy Damage)
    this.taken = new Map();
    // hero -> Map(ability or item -> health it cost the hero) (Victor's Aura of Suffering on Enemy Damage)
    this.self = new Map();
    this.enemyMove = null; // the special an NPC is using right now (what its damage is counted under)
    this.healed = new Map(); // hero -> Map(what healed it -> health) (the breakdown's Healing)
    // hero -> Map(what -> Map(the item or ability behind a lifesteal heal -> health)): the lines under Bullet
    // / Spirit Lifesteal
    this.healedBy = new Map();
    // hero -> Map(what dealt it -> Map(item or 'Base' -> damage)): the lines under Gun and under
    // spirit-scaled abilities and items
    this.madeOf = new Map();
    // [{ t (whole seconds), unit, what, amount }]: when each heal landed (one entry per source per second;
    // plain regen left out)
    this.healLog = [];
    // the ability or item whose hook, tick, cast or delayed effect is running right now (what its damage is
    // counted under)
    this.by = null;
    this.bonusSouls = 0; // souls items earned in this fight (wiki souls; a won trip pays them at the payout scale)
    this.casting = null; // the ability whose effect is running right now (its damage is tagged with it)
    // Who acts in this fight, and what each sees. A member's hero sees the fight as it is. A rival hero among
    // the enemies (an encounter) sees it mirrored:
    // it is the hero and the member's heroes are its enemies, so its abilities and items work unchanged. Both
    // share the clock, queue, log and dice.
    this.views = new Map(heroes.map((hero) => [hero, this]));
    const rivals = enemies.filter((enemyUnit) => enemyUnit.team === 'hero');
    if (ffa) { // a free-for-all: each rival sees everyone else as its enemy, in its own order (who it goes for first)
      for (const rival of rivals) {
        const mirror = Object.create(this);
        const others = [...heroes, ...rivals.filter((otherRival) => otherRival !== rival)];
        for (let index = others.length - 1; index > 0; index--) {
          const innerIndex = Math.floor(rng() * (index + 1));
          [others[index], others[innerIndex]] = [others[innerIndex], others[index]];
        }
        Object.assign(mirror, { heroes: [rival], enemies: others, casting: null, by: null, bonusSouls: 0 });
        this.views.set(rival, mirror);
      }
    } else if (rivals.length) {
      const mirror = Object.create(this);
      Object.assign(mirror, { heroes: rivals, enemies: heroes, casting: null, by: null, bonusSouls: 0 });
      for (const rival of rivals) this.views.set(rival, mirror);
    }
    let at = 0; // where each enemy stands behind the front one, in metres (a lone enemy rolls nothing)
    enemies.forEach((enemyUnit, index) => { enemyUnit.offset = index ? (at += SPREAD * (0.5 + rng())) : 0; });
  }

  asMove(name, action) {
    const before = this.enemyMove;
    this.enemyMove = name;
    try { return action(); } finally { this.enemyMove = before; }
  }
  // a delayed effect counts for what scheduled it
  at(delay, action) { const by = this.by; this.queue.push({ t: this.time + delay, fn: () => this.as(by, action) }); }
  // Runs `fn` with `by` (an ability or item) as what deals its damage.
  as(by, action) {
    const before = this.by;
    this.by = by;
    try { return action(); } finally { this.by = before; }
  }

  // enemies still standing (and in sight: a rival hero can hide; a summoner behind its summons can't be
  // reached)
  get foes() {
    return this.enemies.filter((enemyUnit) => enemyUnit.alive
      && !enemyUnit.fled
      && enemyUnit.targetable
      && !guarded(enemyUnit));
  }
  // The enemies an area of `radius` metres reaches: the front one (the hero is on it) and those standing
  // close enough behind it.
  near(radius) {
    const foes = this.foes;
    return foes.filter((enemyUnit) => (enemyUnit.offset ?? 0) - (foes[0].offset ?? 0) <= radius);
  }
  // A dash-jump in the last MOVE.dodge seconds dodges this hit, and is used up by it (a hero that can't act
  // isn't dodging anything).
  dashDodge(unit) {
    if (!(unit.dodgeUntil > this.time) || unit.cantAct) return false;
    unit.dodgeUntil = 0;
    return true;
  }

  // How far the hero is from a target: right next to it for a moment after meleeing it, else where it stands.
  distance(hero, target) {
    return hero.close === target && hero.closeUntil > this.time ? MELEE.closeDistance : target.stats.distance ?? 15;
  }

  // The source's damage multiplier: its own "deals more / less damage", and for an enemy's spirit damage the
  // spirit power taken from it (1% less a point,
  // ); never under the enemy's `outputFloor` together with its slowed attacks (attackRate).
  output(source, type, options = {}) {
    let multiplier = Math.max(0, 1 + (source.stats.damageDealt ?? 0) + source.mod('damageDealt'));
    if (type === 'spirit' && source.team === 'enemy') multiplier *= Math.max(0, 1 + source.mod('spirit') / 100);
    const floor = source.stats.outputFloor;
    return floor ? Math.max(multiplier, options.attack ? floor / attackRate(source) : floor) : multiplier;
  }

  // Runs until `seconds` pass or one side is dead.
  run(seconds) {
    const end = this.time + seconds;
    while (this.time < end
      && this.heroes.some((hero) => hero.alive)
      && this.enemies.some((enemyUnit) => enemyUnit.alive)) this.step();
    return {
      time: this.time,
      won: this.enemies.every((enemyUnit) => !enemyUnit.alive),
      heroesAlive: this.heroes.filter((hero) => hero.alive).length,
    };
  }
}
// The rest of Fight's methods live in ./fight, grouped by what they do. Adding them here makes them work
// exactly as if they were written in the class above.
const METHOD_FILES = [
  require('./fight/statuses'),
  require('./fight/damage'),
  require('./fight/healing'),
  require('./fight/weapons'),
  require('./fight/steps'),
];
for (const methods of METHOD_FILES) {
  for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(methods))) {
    Object.defineProperty(Fight.prototype, name, { ...descriptor, enumerable: false });
  }
}

module.exports = { Fight };
