// Haze's abilities (deadlock.wiki/Haze). Numbers come from the wiki data through Ability.value(); this file is only
// what each ability does.
const { Ability } = require('./../ability');

// 1. Sleep Dagger: damages and sleeps the target; a sleeper wakes shortly after being hurt. Doesn't break stealth.
class SleepDagger extends Ability {
  // any enemy still standing and awake, picked at random (not always the first one)
  pick(fight) {
    const pool = fight.enemies.filter((enemyUnit) => enemyUnit.alive && !enemyUnit.has('sleep'));
    return pool[Math.floor(fight.rng() * pool.length)];
  }

  want(fight) {
    return !!this.pick(fight);
  }

  cast(fight) {
    const target = this.pick(fight);
    if (!target) return;
    fight.damage(this.unit, target, this.value('Damage'), 'spirit', { keepsStealth: true, noWake: true });
    fight.addStatus(target, {
      id: 'sleep', duration: this.value('SleepDuration'), tags: ['sleep'],
      wakeOnDamage: this.value('SleepWakeUpDelay'),
    });
    const fixation = this.unit.abilities.find((ability) => ability instanceof Fixation);
    if (fixation && this.value('FixationStacks')) fixation.addStacks(fight, target, this.value('FixationStacks')); // T2
    const shred = this.value('BulletResistReduction'); // T1: -10% bullet resist for 6 s (starts at wake-up in game)
    if (shred) fight.addStatus(
      target,
      {
        id: 'dagger_shred',
        duration: this.value('BulletResistReductionDuration'),
        mods: { bulletResist: shred / 100 },
      },
    );
  }
}

// 2. Smoke Bomb: invisible, enemies can't target her, except those within SpottedRadius (18 m: they see
// through it). Attacking ends it (and she is
// seen for 1.5 s after being hit or attacking); using an item doesn't, and neither does Sleep Dagger. An
// escape: cast when hurt and (T1+) nobody can see
// her, she holds her fire (engine.js `hold`: no gun, daggers still fly) until she has healed to 80% or it
// runs out. T2: a second charge (ability.js
// charges). T3: dispels her debuffs on use and gives bullet lifesteal for PostInvisBuffDuration after the
// invisibility ends.
// spotting is by the enemy's own distance (a lone enemy 18 m or closer always sees her), not a per-moment check.
class SmokeBomb extends Ability {
  hiddenFrom(enemyUnit) { return (enemyUnit.stats.distance ?? 15) > this.value('SpottedRadius'); }

  want(fight) {
    const foes = fight.enemies.filter((enemyUnit) => enemyUnit.alive);
    // an escape, when hurt
    return foes.length > 0
      && this.unit.health < this.unit.stats.maxHealth * 0.5
      && (foes.every((enemyUnit) => this.hiddenFrom(enemyUnit)) || this.value('BulletLifesteal') > 0);
  }

  cast(fight) {
    if (this.value('DispelOnUse')) fight.cleanse(this.unit, 1); // T3 (a curse can't be cleansed)
    const hold = fight.enemies.every((enemyUnit) => !enemyUnit.alive || this.hiddenFrom(enemyUnit));
    // T1: faster while unseen
    fight.addStatus(
      this.unit,
      {
        id: 'smoke',
        duration: this.value('AbilityDuration'),
        tags: ['invisible'],
        spot: this.value('SpottedRadius'),
        hold,
        mods: { moveSpeed: this.value('InvisMoveSpeedMod') },
      },
    );
    this.was = true;
  }

  tick(fight) {
    const smoke = this.unit.statuses.find((status) => status.id === 'smoke');
    // healed enough: come out shooting
    if (smoke?.hold && this.unit.health >= this.unit.stats.maxHealth * 0.8) smoke.hold = false;
    if (this.was && !smoke) { // the invisibility is over (broken or run out)
      this.was = false;
      if (this.value('BulletLifesteal')) fight.addStatus(
        this.unit,
        {
          id: 'smoke_lifesteal',
          duration: this.value('PostInvisBuffDuration'),
          mods: { lifesteal: this.value('BulletLifesteal') / 100 },
        },
      );
    }
  }

  on(event, fight, { source, target, opts: options }) {
    if (event !== 'damage') return;
    // `by.card`: an item's damage doesn't break it (the wiki)
    if (source === this.unit
      && !options.keepsStealth
      && !fight.by?.card
      && this.unit.has('invisible')) this.reveal(fight);
    if (target === this.unit && this.unit.has('invisible')) this.reveal(fight);
  }

  reveal(fight) {
    fight.removeStatus(this.unit, 'smoke');
    fight.addStatus(this.unit, { id: 'revealed', duration: this.value('RevealOnDamageDuration'), tags: ['revealed'] });
  }
}

// 3. Fixation (passive): every bullet that hits adds a stack on that target (6 s, refreshed); each stack adds
// 0.2 to the bullet's own damage (the wiki's "+0.2 Weapon Damage /stack", DamageBonusFixedPerStack: a flat
// amount like a boon's
// +0.143 bullet damage; Oct 11: it was read as 0.2%, about a twentieth of the game's), raised by weapon
// damage and cut by falloff
// like the rest of the bullet. T1: every 20 stacks, spirit damage. T2: +40 max stacks, +5 s. T3: +0.11 per stack.
// headshots (3 stacks) aren't modelled, nor the wiki's BossDamageScale.
class Fixation extends Ability {
  get passive() { return true; }

  constructor(...args) {
    super(...args);
    this.stacks = new Map(); // enemy -> { n, until }
  }

  // The most stacks on any enemy right now (the live message shows it).
  status(fight) {
    const now = fight?.time ?? 0;
    const stackCount = Math.max(
      0,
      ...[...this.stacks.values()].filter((stack) => stack.until > now).map((stack) => stack.n),
    );
    return `${stackCount} Stacks`;
  }

  addStacks(fight, target, amount) {
    const targetStacks = this.stacks.get(target);
    const before = targetStacks && targetStacks.until > fight.time ? targetStacks.n : 0;
    const now = Math.min(this.value('MaxStacks'), before + amount);
    this.stacks.set(target, { n: now, until: fight.time + this.value('AbilityDuration') });
    const every = this.value('ProcDamageStackCount');
    if (every && Math.floor(now / every) > Math.floor(before / every)) {
      fight.damage(this.unit, target, this.value('ProcDamage'), 'spirit', { events: false });
    }
  }

  on(event, fight, { source, target, amount, opts: options }) {
    if (event !== 'bulletHit' || source !== this.unit || options.fixation) return;
    const targetStacks = this.stacks.get(target);
    if (targetStacks && targetStacks.until > fight.time && targetStacks.n > 0) {
      // the stacks' flat damage, multiplied like the hit was (weapon damage, falloff, a duel's half): the
      // hit's share of its own bullet damage. Resisted like any bullet.
      const bullet = this.unit.stats.bulletDamage + this.unit.mod('bulletDamage');
      const bonus = (amount * targetStacks.n * this.value('DamageBonusFixedPerStack')) / bullet;
      fight.damage(this.unit, target, bonus, 'bullet', { events: false, fixation: true });
    }
    this.addStacks(fight, target, 1);
  }
}

// 4. Bullet Dance: a 3.5 s channel (no other cast meanwhile: ability.js lockout) with +25% fire rate, +7
// bullet damage (flat per bullet, T1 +7 more:
// the wiki's table has no %), 30% evasion, never reloading, perfect accuracy, immune to Disarm; each shot
// goes to any enemy within its 16 m radius
// (engine.js fireWeapon: `spread`), and every bullet procs bullet items and Fixation like a normal one.
// the 65 degree cone isn't modelled (enemies stand in a line); no slide / channel movement.
class BulletDance extends Ability {
  want(fight) {
    // as soon as it is ready, never while she hides
    return fight.enemies.some((enemyUnit) => enemyUnit.alive) && !this.unit.statuses.some((status) => status.hold);
  }

  cast(fight) {
    fight.addStatus(this.unit, {
      id: 'bullet_dance', duration: this.value('AbilityDuration'), tags: [
        'infiniteClip',
        'perfect',
      ], spread: this.value('Radius'),
      mods: {
        fireRate: this.value('BonusFireRate') / 100, bulletDamage: this.value('WeaponDamageBonus'),
        evasion: this.value('EvasionPercent') / 100,
      },
    });
  }
}

// What the hero pick (/farm base) shows: each ability's general description, in slot order (the 4th is her Ultimate).
// written by hand from the wiki's ability text; the wiki has no short form to read. No pronouns, on purpose.
const info = [
  [
    'Sleep Dagger',
    'Throws a dagger that damages and puts the target to sleep. Throwing it does not break invisibility.',
  ],
  ['Smoke Bomb', 'Fades out of sight, invisible and faster. Attacking breaks it.'],
  ['Fixation', 'Every bullet that hits adds a stack, raising damage against that target.'],
  ['Bullet Dance', 'A short flurry of fire at nearby enemies with perfect accuracy and bonus damage.'],
];

module.exports = {
  name: 'Haze',
  abilities: { 1: SleepDagger, 2: SmokeBomb, 3: Fixation, 4: BulletDance },
  info,
  Fixation,
};
