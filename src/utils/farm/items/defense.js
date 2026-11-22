// Item effects for melee, parries, changed enemy hits, and crowd control on the hero.
const { ACTIVE, PARRY_COOLDOWN, define, fireSlow, hitOnMe } = require('./core');

// ===== MELEE (the hero melees when it has a reason; a melee item's ready proc is one) =====
const meleeReady = { wantsMelee() { return this.cdLeft <= 0; } };
const onMelee = (action) => ({ on(event, fight, payload) {
  if (event === 'melee' && this.mine(payload.source)) action.call(this, fight, payload);
} });
define('Melee Lifesteal', { wantsMelee() { return this.cdLeft <= 0 && this.hurt < 0.9; } },
  // 30% off non-heroes, full off a rival hero
  onMelee(function (fight, payload) {
    if (this.fire()) fight.heal(
      this.unit,
      this.value('LifestrikeHeal') * (payload.target.team === 'hero' ? 1 : this.pct('NonHeroHealPct')),
    );
  }));
define('Lifestrike', { wantsMelee() {
  return this.cdLeft <= 0 && this.hurt < 0.9;
} }, onMelee(function (fight, payload) {
  if (!this.fire()) return;
  // 40% off non-heroes, full off a rival hero
  fight.heal(
    this.unit,
    (this.value('LifestealHeal') + this.pct('LifestealHealPercent') * payload.dealt)
      * (payload.target.team === 'hero' ? 1 : this.pct('NonHeroHealPct')),
  );
  this.slow(fight, payload.target, this.pct('SlowPercent'), this.value('SlowDuration'));
}));
define('Spirit Strike', meleeReady, onMelee(function (fight, payload) {
  if (!this.fire()) return;
  fight.damage(this.unit, payload.target, this.value('SpiritDamage'), 'spirit');
  this.debuff(
    fight,
    payload.target,
    'strike',
    this.value('AbilityDuration'),
    { spiritResist: this.pct('TechArmorDamageReduction') },
  );
}));
// Spirit Snatch: the swing also steals spirit resist and spirit power from the enemy for a while; what was
// stolen is lost when that enemy dies (the wiki).
define('Spirit Snatch', meleeReady, {
  on(event, fight, payload) {
    if (event === 'kill' && payload.target === this.from) fight.removeStatus(this.unit, `${this.name}:snatch`);
    if (event === 'melee' && this.mine(payload.source)) snatch.call(this, fight, payload);
  },
});
function snatch(fight, payload) {
  if (!this.fire()) return;
  this.from = payload.target;
  fight.damage(this.unit, payload.target, this.value('SpiritDamage'), 'spirit');
  this.debuff(
    fight,
    payload.target,
    'snatched',
    this.value('AbilityDuration'),
    { spiritResist: this.pct('TechArmorDamageReduction'), spirit: this.value('TechPowerReduction') },
  );
  this.buff(
    fight,
    'snatch',
    this.value('AbilityDuration'),
    { spiritResist: this.pct('TechArmorGain'), spirit: this.value('TechPowerGain') },
  );
}
define(
  'Melee Charge',
  meleeReady,
  { meleeBonus() { return this.cdLeft <= 0 ? this.pct('BonusHeavyMeleeDamage') : 0; } },
  onMelee(function () { this.fire(); }),
);
// Crushing Fists: a heavy melee hits harder (on its cooldown), reloads part of the clip and adds 2 stacks of
// bullet resist shred; at the most stacks it stuns.
define('Crushing Fists', meleeReady, {
  init() { this.stacks = new Map(); },
  meleeBonus() { return this.cdLeft <= 0 ? this.pct('BonusHeavyMeleeDamage') : 0; },
}, onMelee(function (fight, payload) {
  this.fire();
  const weapon = this.unit.weapon;
  weapon.clip = Math.min(
    this.unit.stats.clip,
    weapon.clip + Math.ceil(this.unit.stats.clip * this.pct('LightMeleeAmmo') * this.value('HeavyMeleeMultiplier')),
  );
  const enemyUnit = payload.target;
  let crushStacks = (this.marked(enemyUnit, 'crush') ? this.stacks.get(enemyUnit) ?? 0 : 0)
    + this.value('HeavyMeleeMultiplier');
  if (crushStacks >= this.value('MaxStacks')) {
    this.debuff(fight, enemyUnit, 'stun', this.value('StunDuration'), {}, ['stun']);
    crushStacks = 0;
  }
  this.stacks.set(enemyUnit, crushStacks);
  this.debuff(
    fight,
    enemyUnit,
    'crush',
    this.value('DebuffDuration'),
    { bulletResist: crushStacks * this.pct('BulletResistReduction') },
  );
}));
// Runed Gauntlets (a legendary): a heavy melee cuts every running ability cooldown (16%, at least 4 s).
define('Runed Gauntlets', { wantsMelee() {
  return this.cdLeft <= 0 && this.unit.abilities.some((ability) => ability.cdLeft > 4);
} }, onMelee(function () {
  if (!this.fire()) return;
  for (const ability of this.unit.abilities) if (ability.cdLeft > 0) ability.cdLeft = Math.max(
    0,
    ability.cdLeft
      - Math.max(this.value('CooldownReductionOnHitMin'), ability.cdLeft * this.pct('CooldownReductionOnHitPct')),
  );
}));
// Shadow Strike (a legendary): a dash makes the hero invisible; the melee that comes out of it steals bullet
// and spirit resist and burns.
define('Shadow Strike', {
  wantsMelee() { return this.unit.statuses.some((status) => status.id === `${this.name}:shadow`); },
  on(event, fight, payload) {
    // 3 s
    if (event === 'dash' && this.mine(payload.source)) this.buff(
      fight,
      'shadow',
      this.value('AbilityDuration'),
      {},
      ['invisible'],
      { breakOnAttack: true },
    );
    if (event !== 'unstealth'
      || !this.mine(payload.source)
      || !payload.opts.melee
      || !payload.ended.includes(`${this.name}:shadow`)) return;
    const steal = this.pct('ResistStealAmount');
    this.debuff(
      fight,
      payload.target,
      'stolen',
      this.value('StealDuration'),
      { bulletResist: -steal, spiritResist: -steal },
    );
    this.buff(fight, 'steal', this.value('StealDuration'), { bulletResist: steal, spiritResist: steal });
    this.dot(fight, payload.target, this.value('DPS'), this.value('AbilityDuration'));
  },
});
// ===== PARRIES AND HITS: CHANGE AN ENEMY'S HIT OR BLAST BEFORE IT LANDS =====
// Rebuttal: parries the front enemy's next hit on its cooldown: heals it, sends it back, then more damage for
// a while. The parry itself
// (the wiki's Parry page) stuns the attacker 2.75 s and it takes 25% more damage meanwhile (the page gives no
// length for that; taken
// as the stun's). Melee swings only, never a bullet or spirit hit (a rival's gun shots used to be parried and
// the stun lasted as long as the cooldown, so it locked the hero out for good). A duel's heavy melee has its
// own parry (engine.js melee). Walkers, the Mid-Boss, the Shrines and the Patron can't be parried.
const CURSE_STUN = 0.3; // Cursed Relic's short stun (the wiki)
const REVERB_SLOW = 2; // Mystic Reverb's slow: the wiki gives no duration
const PARRY_STUN = 2.75;
const UNPARRYABLE = new Set(['Walker', 'Mid-Boss', 'Shrine', 'Second Shrine', 'Patron', 'Weakened Patron']);
const PARRY_VULNERABLE = 0.25;
define('Rebuttal', {
  get cooldown() { return Math.max(1, PARRY_COOLDOWN - this.innate('ParryCooldownReduction')); },
  on(event, fight, hit) {
    if (!hitOnMe(this, event, hit)
      || hit.amount <= 0
      || !hit.opts.attack
      || hit.type !== 'melee'
      || hit.source !== fight.foes[0]
      || UNPARRYABLE.has(hit.source.name)
      || !this.fire()) return;
    const amount = hit.amount;
    hit.amount = 0;
    fight.heal(this.unit, amount * this.pct('ParrySuccessHealPercentage'));
    fight.damage(this.unit, hit.source, amount, hit.type === 'spirit' ? 'spirit' : 'bullet', { events: false });
    this.buff(fight, 'rebuttal', this.value('BuffDuration'), { damageDealt: this.pct('BonusDamagePercent') });
    this.debuff(fight, hit.source, 'parried', PARRY_STUN, { damageTaken: PARRY_VULNERABLE }, ['stun']);
  },
});
// Counterspell: parries the next enemy blast: no damage, no curse; heals and gives spirit power and speed.
// Oct 28: any other crowd control but a curse (a stun, silence, grapple, disarm, sleep) is parried
// COUNTER_CHANCE of the time, then cooldown.
const COUNTER_CHANCE = 0.5; // how often the parry is timed right
define('Counterspell', {
  on(event, fight, payload) {
    if (payload.target !== this.unit) return;
    if (event === 'blast' && !payload.parried && !payload.dodged && this.fire()) payload.parried = true;
    else if (event === 'cc'
      && !payload.blocked
      && !payload.status.tags?.includes('curse')
      && this.cdLeft <= 0
      && fight.rng() < COUNTER_CHANCE
      && this.fire()) { payload.blocked = true; payload.blockedBy = this.name; }
    else return;
    fight.heal(this.unit, this.value('HealOnSuccess'));
    this.buff(
      fight,
      'parry',
      this.value('BuffDuration'),
      { spirit: this.value('SpiritPower'), moveSpeed: this.value('BonusMoveSpeed') },
    );
  },
});
// a deflected bullet does nothing (an Armor Piercer one goes through: the wiki)
define(
  'Plated Armor',
  { on(event, fight, hit) {
    if (hitOnMe(this, event, hit)
      && hit.type === 'bullet'
      && !hit.opts.unavoidable
      && fight.rng() < this.pct('DeflectionPercent')) hit.amount = 0;
  } },
);
define(
  'Spellbreaker',
  { on(event, fight, hit) {
    if (hitOnMe(this, event, hit)
      && hit.type === 'spirit'
      && hit.amount >= this.value('DamageThreshold')
      && this.fire()) hit.amount *= 1 - this.pct('SpiritDamageReductionProc');
  } },
);
// Juggernaut: an enemy that shoots the holder fires slower for a while.
define(
  'Juggernaut',
  { on(event, fight, payload) {
    if (event === 'damage'
      && payload.target === this.unit
      && payload.type === 'bullet'
      && payload.opts.attack) this.debuff(
        fight,
        payload.source,
        'slowfire',
        this.value('FireRateSlowDuration'),
        fireSlow(payload.source, this.pct('FireRateSlow')),
      );
  } },
);
// Witchmail: a heavy spirit hit takes seconds off a random running ability cooldown.
define('Witchmail', {
  on(event, fight, payload) {
    if (event !== 'damage'
      || payload.target !== this.unit
      || payload.type !== 'spirit'
      || payload.amount < this.value('DamageThreshold')
      || !this.fire()) return;
    const running = this.unit.abilities.filter((ability) => ability.cdLeft > 0);
    if (running.length) {
      const ability = running[Math.floor(fight.rng() * running.length)];
      ability.cdLeft = Math.max(0, ability.cdLeft - this.value('CooldownReductionPerHit'));
    }
  },
});
// Return Fire: for a while, part of every enemy hit goes back at the attacker, counted before the holder's
// resists (the wiki: it reflects in full
// even through Metal Skin), and the holder has more bullet resist.
define('Return Fire', ACTIVE, {
  want(fight) { return fight.foes.length > 0 && this.hurt < 0.85; },
  // its bullet resist is innate since the Nov 2026 patch (the stat sheet)
  cast(fight) { this.buff(fight, 'reflect', this.value('AbilityDuration'), {}, ['reflect']); },
  on(event, fight, { source, target, amount, type }) {
    if (event !== 'damage'
      || target !== this.unit
      || source === this.unit
      || !this.unit.has('reflect')
      || !(type === 'bullet' || type === 'spirit')) return;
    fight.damage(
      this.unit,
      source,
      amount * this.pct(type === 'bullet' ? 'BulletDamageReflectedPct' : 'SpiritDamageReflectedPct'),
      type,
      { events: false },
    );
  },
});
// Weapon / Spirit Shielding: enough damage of its kind within a few seconds puts up a barrier, and resist for
// as long (even once the barrier is broken).
// Melee counts as weapon damage (the wiki).
const shielding = (kinds, resistKey, resist) => ({
  on(event, fight, { source, target, dealt, type }) {
    if (event !== 'damage' || target !== this.unit || source === this.unit || !kinds.includes(type)) return;
    if (this.cdLeft <= 0
      && this.windowed(fight, 'taken', dealt, this.value('DamageWindow')) >= this.value('DamageThreshold')) {
      this.fire();
      this.clearWindow('taken');
      this.barrier(
        fight,
        this.value('CombatBarrier'),
        this.value('BarrierDuration'),
        { [resist]: this.pct(resistKey) },
      );
    }
  },
});
define('Weapon Shielding', shielding(['bullet', 'melee'], 'BulletResist', 'bulletResist'));
define('Spirit Shielding', shielding(['spirit'], 'TechResist', 'spiritResist'));
// ===== CROWD CONTROL ON THE HERO (the only kind: an enemy blast's curse or stomp) =====
define('Cheat Death', {
  preventDeath(fight) {
    if (this.cdLeft > 0) return false;
    this.fire();
    // survives with 1 health and can't be hurt for a moment, dealing less damage and healing less meanwhile;
    // non-stun debuffs are removed
    this.buff(
      fight,
      'immune',
      this.value('DeathImmunityDuration'),
      {
        damageTaken: -1,
        damageDealt: this.pct('DeathImmunityDamageReduction'),
        healAmp: this.pct('HealAmpReceivePenaltyPercent'),
      },
    );
    fight.cleanse(this.unit, 1, { stuns: false });
    return true;
  },
});
// Cloak of Opportunity (a legendary): blocks the next curse or stomp, then Unstoppable, a barrier and speed.
define('Cloak of Opportunity', {
  on(event, fight, payload) {
    if (event !== 'cc' || payload.target !== this.unit || payload.blocked || !this.fire()) return;
    payload.blocked = true;
    payload.blockedBy = this.name;
    this.buff(fight, 'unstoppable', this.value('StatusImmuneDuration'), {}, ['unstoppable']);
    this.barrier(
      fight,
      this.value('CombatBarrier'),
      this.value('BuffDuration'),
      { moveSpeed: this.value('BonusMoveSpeed') },
    );
  },
});
// Reactive Barrier: a barrier when cursed or stomped.
define(
  'Reactive Barrier',
  { on(event, fight, payload) {
    if (event === 'ccLanded' && payload.target === this.unit && this.fire()) this.barrier(
      fight,
      this.value('VexBarrierCombatBarrier'),
      this.value('AbilityDuration'),
    );
  } },
);
// Indomitable: the next curse or stomp is cleansed before it takes hold, with a barrier and every running
// ability cooldown 20% shorter (the wiki).
define('Indomitable', {
  on(event, fight, payload) {
    if (event !== 'cc' || payload.target !== this.unit || payload.blocked || !this.fire()) return;
    payload.blocked = true;
    payload.blockedBy = this.name;
    this.barrier(fight, this.value('VexBarrierCombatBarrier'), this.value('AbilityDuration'));
    for (const ability of this.unit.abilities) ability.cdLeft *= 1 - this.pct('CooldownReductionOnProc');
  },
});
// Unstoppable: used just before a blast lands: immune to its curse or stomp for a while, and existing debuffs end.
define('Unstoppable', ACTIVE, {
  want(fight) {
    return fight.foes.some((enemyUnit) => !enemyUnit.has('silence')
      && ((enemyUnit.stats.blast && (enemyUnit.blastAt ?? Infinity) - fight.time < 1.5)
        || enemyUnit.stats.controls?.some((control) => (control.nextAt ?? Infinity)
          - fight.time < 1.5))) && !this.unit.has('unstoppable');
  },
  cast(fight) {
    this.buff(fight, 'unstoppable', this.value('AbilityDuration'), {}, ['unstoppable']);
    fight.cleanse(this.unit);
  },
});
// Frenzy: below half health, a burst of speed, fire rate and debuff resist (and existing debuffs are
// shortened by as much).
define('Frenzy', {
  tick(fight) {
    if (this.hurt >= this.value('LowHealthThreshold') / 100 || !fight.foes.length || !this.fire()) return;
    this.buff(
      fight,
      'fervor',
      this.value('AbilityDuration'),
      {
        moveSpeed: this.value('FervorMovespeed'),
        fireRate: this.pct('FervorFireRate'),
        statusResist: this.pct('FervorStatusResistancePercent'),
      },
    );
    fight.cleanse(this.unit, this.pct('FervorStatusResistancePercent'));
  },
});

module.exports = { CURSE_STUN, REVERB_SLOW };
