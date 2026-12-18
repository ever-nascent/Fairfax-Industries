// Mina's abilities (deadlock.wiki/Mina, checked Oct 2 2026). Numbers come from the wiki data through
// Ability.value(); this file is only
// what each ability does. bites on any enemy grow Nox Nostra for the rest of the fight; Sanguine Retreat
// slips an enemy's
// blast, and in fights without blasts is used when hurt.
const { Ability } = require('./../ability');
const { isBoss, npcShare } = require('./../items');

// every Love Bites proc heals her a little, a share of her max health (not on the wiki; Mina was the weakest
// hero in Descend, and
// Rake's heal needs kills that deep runs hardly ever give her). `heal.pct` is the knob.
const heal = { pct: 0.06 };

// 1. Rake: slashes the enemies in reach for spirit damage plus a share of their missing health, finishes off
// non-boss enemies left under the
// execute threshold, and heals for every kill. the missing-health share is cut against NPCs like the items'
// health shares (npcShare);
// the float isn't simulated.
class Rake extends Ability {
  want(fight) {
    return fight.foes.length > 0;
  }

  cast(fight) {
    let kills = 0;
    for (const enemyUnit of fight.near(this.value('AbilityCastRange')).slice(0, this.data.AbilityUnitTargetLimit)) {
      const missing = (enemyUnit.stats.maxHealth - enemyUnit.health)
        * (this.value('MissingHealthDamagePercentage') / 100)
        * npcShare(enemyUnit);
      fight.damage(this.unit, enemyUnit, this.value('Damage') + missing, 'spirit');
      if (enemyUnit.alive
        && !isBoss(enemyUnit)
        && enemyUnit.health < this.data.TrooperExecuteThreshold) fight.damage(
          this.unit,
          enemyUnit,
          enemyUnit.health,
          'true',
          { events: false },
        );
      if (!enemyUnit.alive) kills++;
    }
    fight.heal(this.unit, kills * this.value('RakeHealPerKill'));
  }
}

// 2. Sanguine Retreat: disperses, out of everyone's reach (and unable to act) for a moment; every recast adds
// another moment. Slips an enemy's
// blast as it lands; in a fight without blasts it is used when hurt. T1: fire rate and extra bullets after.
// T3's range does nothing here.
// the recasts follow straight on, as one longer flight.
class SanguineRetreat extends Ability {
  want(fight) {
    return fight.foes.length > 0
      && !fight.foes.some((enemyUnit) => enemyUnit.stats.blast)
      && this.unit.health < this.unit.stats.maxHealth * 0.5;
  }

  cast(fight) {
    fight.addStatus(
      this.unit,
      {
        id: 'sanguine_retreat',
        duration: this.value('AbilityDuration') * (1 + this.value('MaxRecasts')),
        tags: ['void'],
      },
    );
    const rate = this.value('BonusFireRate');
    if (rate) fight.addStatus(
      this.unit,
      { id: 'sanguine_rush', duration: this.value('BuffDuration'), mods: { fireRate: rate / 100 } },
    );
    this.unit.weapon.clip += this.value('BonusBullets');
  }

  on(event, fight, payload) {
    if (event !== 'blast' || payload.target !== this.unit || payload.parried || payload.dodged || !this.ready()) return;
    this.use();
    fight.log.push({ t: +fight.time.toFixed(1), who: this.unit.name, what: this.name });
    this.cast(fight);
    payload.dodged = true;
  }
}

// 3. Love Bites (passive): every bullet adds spirit damage. Bullets, Rake and bats fill a bar on the enemy
// (it empties after a few quiet seconds);
// a full bar is a bite of bonus spirit damage, then that enemy can't be bitten for a while. T1: the bite
// slows. T3: fire rate after a bite.
// Every bite adds bats to Nox Nostra for the rest of the fight. headshot build-up isn't modelled.
class LoveBites extends Ability {
  get passive() { return true; }

  constructor(...args) {
    super(...args);
    this.bars = new Map(); // enemy -> { n (percent), until, readyAt }
  }

  status(fight) {
    const now = fight?.time ?? 0;
    const stackCount = Math.max(
      0,
      ...[...this.bars.entries()]
        .filter(([enemyUnit, bar]) => enemyUnit.alive && bar.until > now)
        .map(([, bar]) => bar.n),
    );
    return `${Math.floor(stackCount)}% Built Up`;
  }

  build(fight, target, percent) {
    if (!target.alive) return;
    const bar = this.bars.get(target) ?? { n: 0, until: 0, readyAt: 0 };
    this.bars.set(target, bar);
    if (fight.time < bar.readyAt) return;
    bar.n = (bar.until > fight.time ? bar.n : 0) + percent;
    bar.until = fight.time + this.data.BuildUpDuration;
    if (bar.n < 100) return;
    bar.n = 0;
    fight.heal(this.unit, this.unit.stats.maxHealth * heal.pct, 'cast', 'Love Bites');
    bar.readyAt = fight.time + this.value('PerTargetCooldown');
    fight.damage(this.unit, target, this.value('BonusDamage'), 'spirit', { events: false });
    const slow = this.value('SlowPercent');
    if (slow) fight.addStatus(
      target,
      { id: 'love_bites_slow', duration: this.value('SlowDuration'), mods: { slow: slow / 100 }, debuff: true },
    );
    const rate = this.value('BonusFireRate');
    if (rate) fight.addStatus(
      this.unit,
      { id: 'love_bites_rush', duration: this.value('BuffDuration'), mods: { fireRate: rate / 100 } },
    );
    this.unit.abilities.find((ability) => ability instanceof NoxNostra)?.grow();
  }

  on(event, fight, { source, target, opts: options }) {
    if (source !== this.unit) return;
    if (event === 'bulletHit') {
      fight.damage(this.unit, target, this.value('MagicDamagePerBullet'), 'spirit', { events: false });
      this.build(fight, target, this.data.BuildUpPerShot);
    } else if (event === 'damage' && options.ability instanceof Rake) this.build(
      fight,
      target,
      this.data.BuildUpPerDagger,
    );
  }
}

// 4. Nox Nostra: a cloud of bats, so many a second, shared out over the enemies in reach: each deals spirit
// damage (full to bosses: they aren't
// "objectives" here, ), silences (a silenced boss holds its blast) and builds Love Bites. T3: each bat also
// takes a share of current health (capped on bosses).
// the bats are shared evenly; the game's lock-on isn't simulated.
class NoxNostra extends Ability {
  constructor(...args) {
    super(...args);
    this.bonus = this.carried(); // bats added by bites, this fight; a Descend run keeps them (ability.js carried)
    this.left = 0; // bats still to fly
  }

  keep() { return this.bonus; }
  stackText() { return this.bonus ? `${+this.bonus.toFixed(1)} Bats` : null; }

  // The game has no cap on bonus bats: players have passed 100, so the data's BonusBatsMax is ignored.
  grow() { this.bonus += this.data.BonusBatsPerProc; }

  want(fight) {
    return fight.foes.length > 0;
  }

  cast() {
    this.left = this.data.BatCount + this.bonus;
  }

  tick(fight, dt) {
    if (this.left <= 0) return;
    const foes = fight.near(this.value('AbilityCastRange'));
    if (!foes.length) return;
    const bats = Math.min(this.left, this.data.BatPerSecond * dt);
    this.left -= bats;
    const each = bats / foes.length;
    const bites = this.unit.abilities.find((ability) => ability instanceof LoveBites);
    for (const enemyUnit of foes) {
      const boss = isBoss(enemyUnit);
      const ofHealth = (enemyUnit.health * this.value('CurrentHealthPercent')) / 100;
      const perBat = this.value('Damage')
        + (boss ? Math.min(ofHealth, this.data.CurrentHealthDamageCapToBosses) : ofHealth);
      fight.damage(this.unit, enemyUnit, perBat * each, 'spirit');
      fight.addStatus(
        enemyUnit,
        { id: 'nox_silence', duration: this.value('DebuffDuration'), tags: ['silence'], debuff: true },
      );
      bites?.build(fight, enemyUnit, this.data.BuildUpPerBat * this.data.BatEffectiveness * each);
    }
  }
}

// What the hero pick shows: each ability's general description, in slot order (the 4th is the Ultimate). No
// pronouns, on purpose.
const info = [
  ['Rake', 'Slashes nearby enemies, hitting harder the more health they have lost. Heals for every kill.'],
  ['Sanguine Retreat', 'Disperses for a moment, out of every enemy\'s reach. Slips a blast as it lands.'],
  ['Love Bites', 'Bullets deal extra spirit damage, and hits build up to a vicious bite that heals a little.'],
  [
    'Nox Nostra',
    'Unleashes a cloud of bats that damage and silence enemies. Every bite adds bats for the rest of the fight.',
  ],
];

module.exports = { name: 'Mina', abilities: { 1: Rake, 2: SanguineRetreat, 3: LoveBites, 4: NoxNostra }, info, heal };
