// Item effects on weapon damage: range, health and streak bonuses, and bullet procs.
const { ACTIVE, bulletHit, define, fireSlow, npcShare, spiritHit, weaponHit } = require('./core');

// ===== WEAPON DAMAGE THAT DEPENDS ON RANGE, HEALTH OR A STREAK =====
define(
  'Battle Vest',
  { dynamicMods() {
    return this.hurt >= this.value('LifeThreshold') / 100
      ? { weaponDamage: this.pct('BaseAttackDamagePercent'), fireRate: this.pct('BonusFireRate') }
      : null;
  } },
);
define(
  "Enchanter's Emblem",
  { dynamicMods() {
    return this.hurt >= this.value('LifeThreshold') / 100
      ? { spirit: this.value('TechPower'), cdr: this.pct('CooldownReduction') }
      : null;
  } },
);
define('Hollow Point', {
  dynamicMods() {
    return this.hurt >= this.value('LifeThreshold') / 100
      ? { weaponDamage: this.pct('BaseAttackDamagePercent') }
      : null;
  },
  on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.hurt >= this.value('LifeThreshold') / 100) this.debuff(
      fight,
      payload.target,
      'shred',
      this.value('DebuffDuration'),
      { bulletResist: this.pct('BulletArmorReduction') },
    );
  },
});
define(
  'Opening Rounds',
  { weaponBonus(fight, target) {
    return target.health > target.stats.maxHealth * (this.value('EnemyLifeThreshold') / 100)
      ? this.pct('BaseAttackDamagePercentBonus')
      : 0;
  } },
);
const close = { weaponBonus(fight, target) {
  return fight.distance(this.unit, target) <= this.value('CloseRangeBonusDamageRange')
    ? this.pct('CloseRangeBonusWeaponPower')
    : 0;
} };
define('Close Quarters', close);
define(
  'Point Blank',
  close,
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload)
      && fight.distance(this.unit, payload.target) <= this.value('CloseRangeBonusDamageRange')) this.slow(
        fight,
        payload.target,
        this.pct('SlowPercent'),
        this.value('SlowDuration'),
      );
  } },
);
define(
  ['Long Range', 'Sharpshooter'],
  { weaponBonus(fight, target) {
    return fight.distance(this.unit, target) >= this.value('LongRangeBonusWeaponPowerMinRange')
      ? this.pct('LongRangeBonusWeaponPower')
      : 0;
  } },
);
define('Intensifying Magazine', {
  init() { this.shooting = 0; },
  tick(fight, dt) { this.shooting = this.unit.weapon.reloadLeft > 0 || !fight.foes.length ? 0 : this.shooting + dt; },
  weaponBonus() {
    return this.pct('BaseAttackDamagePercentAtMaxDuration')
      * Math.min(1, this.shooting / this.value('ShootDurationForMax'));
  },
});
define('Berserker', {
  init() { this.stacks = 0; this.taken = 0; this.until = 0; },
  tick(fight) { if (fight.time > this.until) this.stacks = 0; },
  // damage before resists counts (the wiki), not while the holder can't be hurt (Ethereal Shift, Cheat Death)
  on(event, fight, { source, target, amount }) {
    if (event !== 'damage'
      || target !== this.unit
      || source === this.unit
      || this.unit.mod('damageTaken') <= -1) return;
    this.taken += amount;
    while (this.taken >= this.value('DamageToStack')) {
      this.taken -= this.value('DamageToStack');
      this.stacks = Math.min(this.value('MaxStacks'), this.stacks + 1);
      this.until = fight.time + this.value('DamageDuration');
    }
  },
  weaponBonus() { return this.stacks * this.pct('WeaponPowerPerStack'); },
});
// Kill stacks kept on the hero from fight to fight until it dies (Glass Cannon "perma until death", Trophy
// Collector "trophy stacks
// disappear on death"): item name -> the item's stack field. `kept` on the hero's record (play.js); a death,
// even one a Rejuv gets the hero up from,
// loses them all.
const KEPT = { 'Glass Cannon': 'kills', 'Trophy Collector': 'stacks' };
const keptAtStart = (heldItem) => Math.min(heldItem.value('MaxStacks'), heldItem.unit.kept?.[heldItem.name] ?? 0);
// the hit that killed it (a Rejuv is up)
const diedHere = (heldItem, event, { target, dealt }) =>
  event === 'damage' && target === heldItem.unit && dealt > 0 && heldItem.unit.statuses.some((st) => st.id === 'rejuv');
// What a fight leaves on the hero: { item name: stacks } for the kept-stack items it holds (none if it went down).
const keptAfter = (hero) =>
  Object.fromEntries(hero.items
    .filter((heldItem) => KEPT[heldItem.name])
    .map((heldItem) => [heldItem.name, hero.alive ? heldItem[KEPT[heldItem.name]] : 0]));
// Glass Cannon: each kill is +7% fire rate, up to 8, kept until death (above).
define('Glass Cannon', {
  init() { this.kills = keptAtStart(this); },
  on(event, fight, payload) {
    if (event === 'kill' && this.mine(payload.source)) this.kills = Math.min(this.value('MaxStacks'), this.kills + 1);
    if (diedHere(this, event, payload)) this.kills = 0;
  },
  dynamicMods() { return this.kills ? { fireRate: this.kills * this.pct('FireRatePerKill') } : null; },
  stackText() {
    return this.kills
      ? `${this.kills} / ${this.value('MaxStacks')} Kills: +${+(this.kills * this.value('FireRatePerKill')).toFixed(1)}% Fire Rate`
      : null;
  },
});
define('Escalating Resilience', {
  init() { this.stacks = 0; this.until = 0; },
  tick(fight) { if (fight.time > this.until) this.stacks = 0; },
  // MaxArmorStacks is the most bullet resist (30%, the wiki), so 15 stacks
  on(event, fight, payload) {
    if (bulletHit(this, event, payload)) {
      this.stacks = Math.min(this.value('MaxArmorStacks') / this.value('BulletResistPerStack'), this.stacks + 1);
      this.until = fight.time + this.value('BulletResistDuration');
    }
  },
  dynamicMods() { return this.stacks ? { bulletResist: this.stacks * this.pct('BulletResistPerStack') } : null; },
});
// Bullet / Spirit Resilience: below half health the item's own 30% becomes 45% (the wiki: one unified bonus,
// not 30% and 15% stacked), so the extra is
// what turns its share of the hero's stacked resist from 30% into 45%.
const resilience = (stat, innateKey, extraKey) => ({
  dynamicMods() {
    if (this.hurt >= this.value('HealthThreshold') / 100) return null;
    const own = this.innate(innateKey) / 100;
    return { [stat]: 1 - (1 - own - this.pct(extraKey)) / (1 - own) };
  },
});
define('Bullet Resilience', resilience('bulletResist', 'BulletResist', 'BulletResistBelowThreshold'));
define('Spirit Resilience', resilience('spiritResist', 'TechResist', 'TechResistBelowThreshold'));
define('Fortitude', {
  tick(fight, dt) {
    if (fight.time - this.unit.lastHit >= this.value('RestoreDelay') && this.hurt < 1) fight.heal(
      this.unit,
      this.pct('HealLifePercentOutOfCombat') * this.maxHealth * dt,
      'regen',
    );
  },
  dynamicMods() {
    return this.hurt >= this.value('HealthThreshold') / 100 ? { moveSpeed: this.value('BonusMoveSpeed') } : null;
  },
});
// Trophy Collector: every kill is a stack (max 16): sprint, ability range, and souls per minute (they go into
// a won trip's pay);
// kept until death (above).
define('Trophy Collector', {
  init() { this.stacks = keptAtStart(this); },
  on(event, fight, payload) {
    if (event === 'kill' && this.mine(payload.source)) this.stacks = Math.min(this.value('MaxStacks'), this.stacks + 1);
    if (diedHere(this, event, payload)) this.stacks = 0;
  },
  tick(fight, dt) {
    if (fight.foes.length) fight.bonusSouls += (this.stacks * this.value('StackingGoldPerMinute') * dt) / 60;
  },
  dynamicMods() {
    return this.stacks
      ? {
        moveSpeed: this.stacks * this.value('StackingBonusSprintSpeed'),
        rangeMult: this.stacks * this.pct('StackingTechRangeMultiplier'),
      }
      : null;
  },
  stackText() {
    const stackCount = this.stacks;
    return stackCount
      ? `${stackCount} / ${this.value('MaxStacks')} kills: +${+(stackCount * this.value('StackingBonusSprintSpeed')).toFixed(2)} m/s, +${+(stackCount * this.value('StackingTechRangeMultiplier')).toFixed(2)}% Ability Range, ${+(stackCount * this.value('StackingGoldPerMinute')).toFixed(1)} souls a minute`
      : null;
  },
});
// ===== BULLET PROCS =====
define(
  'Mystic Shot',
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.fire()) fight.damage(
      this.unit,
      payload.target,
      this.value('ProcBonusMagicDamage'),
      'spirit',
      { proc: true },
    );
  } },
);
define('Express Shot', {
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload) || !this.fire()) return;
    fight.damage(
      this.unit,
      payload.target,
      payload.amount * this.pct('ProcBaseAttackDamagePercent'),
      'bullet',
      { events: false },
    );
    // it eats extra ammo
    this.unit.weapon.clip = Math.max(0, this.unit.weapon.clip - (this.value('ProcAmmoConsumed') - 1));
  },
});
// the wiki: the bonus follows the hero's falloff
define(
  'Headshot Booster',
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.cdLeft <= 0 && this.headshot(fight, payload)) {
      this.fire();
      fight.damage(
        this.unit,
        payload.target,
        this.value('HeadShotBonusDamage') * fight.falloffScale(this.unit, payload.target),
        'bullet',
        { events: false },
      );
    }
  } },
);
define('Headhunter', {
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload) || this.cdLeft > 0 || !this.headshot(fight, payload)) return;
    this.fire();
    fight.damage(this.unit, payload.target, this.value('HeadShotBonusDamage'), 'bullet', { events: false });
    fight.heal(this.unit, this.pct('HealPercentPerHeadshot') * this.maxHealth);
    this.buff(fight, 'speed', this.value('MovementSpeedBonusDuration'), { moveSpeed: this.value('BonusMoveSpeed') });
  },
});
define(
  'Weakening Headshot',
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.headshot(fight, payload)) this.debuff(
      fight,
      payload.target,
      'shred',
      this.value('DebuffDuration'),
      { bulletResist: this.pct('BulletResistReduction') },
    );
  } },
);
define('Crippling Headshot', {
  on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.headshot(fight, payload)) {
      this.debuff(
        fight,
        payload.target,
        'shred',
        this.value('DebuffDuration'),
        {
          bulletResist: this.pct('BulletResistReduction'),
          spiritResist: this.pct('MagicResistReduction'),
          healAmp: this.pct('HealAmpRegenPenaltyPercent'),
        },
      );
    }
  },
});
// the bonus can't be evaded (the wiki)
define(
  'Lucky Shot',
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && fight.rng() < this.pct('ProcChance')) fight.damage(
      this.unit,
      payload.target,
      payload.amount * this.pct('CritDamagePercent'),
      'bullet',
      { events: false, noEvade: true },
    );
  } },
);
// Ricochet: the bounce is a bullet too, so other bullet items proc on it (but it doesn't bounce again, can't
// headshot, and Tesla Bullets, Capacitor and
// Siphon Bullets skip it: the wiki). Bullets bounce off bosses, Walkers and Shrines too: the wiki's "no
// bounce off objectives" doesn't apply, they aren't objectives.
define('Ricochet', {
  on(event, fight, payload) {
    // a bullet that pierces bounces off the first target only (the wiki)
    if (!bulletHit(this, event, payload) || payload.opts.ricochet || payload.opts.pierced) return;
    const others = fight.foes.filter((enemyUnit) => enemyUnit !== payload.target
      && Math.abs((enemyUnit.offset ?? 0) - (payload.target.offset ?? 0)) <= this.value('RicochetRadius'));
    for (const other of others.slice(0, this.value('RicochetTargets'))) fight.damage(
      this.unit,
      other,
      payload.amount * this.pct('RicochetDamagePercent'),
      'bullet',
      { ricochet: true },
    );
  },
});
// Tesla Bullets / Capacitor: a chance to shock, jumping to enemies near the target.
const chain = {
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload)
      || payload.opts.ricochet
      || this.procLeft > 0
      || fight.rng() >= this.pct('ProcChance')) return;
    this.proc();
    const reach = this.value('ChainRadius') * this.unit.range;
    const others = fight.foes.filter((enemyUnit) => enemyUnit !== payload.target
      && Math.abs((enemyUnit.offset ?? 0) - (payload.target.offset ?? 0)) <= reach);
    for (const other of [payload.target, ...others].slice(0, this.value('ChainCount'))) fight.damage(
      this.unit,
      other,
      this.value('DamagePerChain'),
      'spirit',
      { proc: true },
    );
  },
};
define('Tesla Bullets', chain);
define('Capacitor', chain, ACTIVE, {
  cast(fight) {
    const enemyUnit = fight.foes[0];
    fight.damage(this.unit, enemyUnit, this.value('Damage'), 'spirit');
    this.slow(fight, enemyUnit, this.pct('MaxSlowPercent'), this.value('SlowDuration'));
  },
});
// Armor Piercer / Infinite Rounds: ProcChance of the bullets ignore bullet resist, evasion and barriers (the
// wiki) and pierce on to the enemy behind
// (once a bullet, whichever of the two the hero holds).
const piercing = {
  shotOpts(fight) {
    const pierce = fight.rng() < this.pct('ProcChance');
    return { ignoreBulletResist: pierce, unavoidable: pierce, pierce };
  },
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload) || !payload.opts.pierce || payload.opts.pierced) return;
    payload.opts.pierced = true;
    const behind = fight.foes.find((enemyUnit) => enemyUnit !== payload.target
      && (enemyUnit.offset ?? 0) >= (payload.target.offset ?? 0));
    if (behind) fight.damage(
      this.unit,
      behind,
      payload.amount,
      'bullet',
      { ignoreBulletResist: true, unavoidable: true, events: false },
    );
  },
};
define('Armor Piercer', piercing);
// Infinite Rounds (a legendary): never reloads, and pierces like Armor Piercer.
define('Infinite Rounds', piercing, {
  tick(fight) {
    if (!this.unit.statuses.some((st) => st.id === `${this.name}:ammo`)) this.buff(
      fight,
      'ammo',
      Infinity,
      {},
      ['infiniteClip'],
    );
  },
});
// The wiki: the cooldown starts on the next bullet fired, hit or not (Graves and a transformed Silver start
// it only on a hit). A rival hero heals more.
define('Restorative Shot', {
  on(event, fight, payload) {
    const onHit = this.unit.name === 'Graves' || this.unit.abilities.some((ability) => ability.wolf);
    if (event === 'shot' && this.mine(payload.source) && !onHit && this.fire()) this.primedAt = fight.time;
    if (!bulletHit(this, event, payload)) return;
    if (onHit ? !this.fire() : this.primedAt !== fight.time) return;
    this.primedAt = -1;
    fight.heal(this.unit, this.value(payload.target.team === 'hero' ? 'HealFromHero' : 'HealFromNPC'));
  },
});
define(
  'Burst Fire',
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.fire()) this.buff(
      fight,
      'burst',
      this.value('AbilityDuration'),
      { fireRate: this.pct('ActivatedFireRate'), moveSpeed: this.value('BonusMoveSpeed') },
    );
  } },
);
define(
  'Suppressor',
  { on(event, fight, payload) {
    if (spiritHit(this, event, payload)) this.debuff(
      fight,
      payload.target,
      'suppress',
      this.value('AbilityDuration'),
      fireSlow(payload.target, this.pct('FireRateSlow')),
    );
  } },
);
define(
  'Bullet Resist Shredder',
  { on(event, fight, payload) {
    if (spiritHit(this, event, payload)) this.debuff(
      fight,
      payload.target,
      'shred',
      this.value('AbilityDuration'),
      { bulletResist: this.pct('BulletArmorReduction') },
    );
  } },
);
define("Hunter's Aura", {
  tick(fight) { // every enemy close enough loses bullet resist and fire rate; doubled against a lone enemy
    const soloFactor = fight.foes.length === 1 ? 2 : 1;
    for (const enemyUnit of this.near(fight, 'Radius')) this.debuff(
      fight,
      enemyUnit,
      'aura',
      0.25,
      {
        bulletResist: soloFactor * this.pct('BulletArmorReduction'),
        ...fireSlow(enemyUnit, soloFactor * this.pct('FireRateSlow')),
      },
    );
  },
});
const shredder = { on(event, fight, payload) {
  if (weaponHit(this, event, payload)) this.debuff(
    fight,
    payload.target,
    'spirit',
    this.value('DebuffDuration'),
    { spiritResist: this.pct('TechArmorDamageReduction'), spiritLifestealOn: this.pct('AbilityLifestealPercentHero') },
  );
} };
define('Spirit Shredder', shredder);
define('Spirit Rend', {
  init() { this.stacks = new Map(); },
  on(event, fight, payload) {
    shredder.on.call(this, event, fight, payload);
    // a headshot adds a stack of spirit resist shred, at most every 2 s, up to 4; each refreshes all
    if (!bulletHit(this, event, payload) || !this.headshot(fight, payload) || !this.proc()) return;
    const stackCount = Math.min(
      this.value('MaxStacks'),
      (this.marked(payload.target, 'rend') ? this.stacks.get(payload.target) ?? 0 : 0) + 1,
    );
    this.stacks.set(payload.target, stackCount);
    this.debuff(
      fight,
      payload.target,
      'rend',
      this.value('DebuffDuration'),
      { spiritResist: stackCount * this.pct('MagicResistReduction') },
    );
  },
});
// Siphon Bullets: a hit that deals damage steals 2.5% of the enemy's (current) max health, and deals as much
// as flat damage that no resist changes
// (the wiki); a share of it against NPCs. Everything stolen from one enemy comes back 17 s after the last
// steal from it (each steal refreshes it).
define('Siphon Bullets', {
  init() { this.stolen = new Map(); },
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload) || payload.opts.ricochet || !(payload.dealt > 0) || !this.fire()) return;
    const foe = payload.target;
    const steal = this.pct('HealthStealPctHero') * foe.stats.maxHealth * npcShare(foe);
    foe.addMaxHealth(-steal);
    this.unit.addMaxHealth(steal);
    fight.damage(this.unit, foe, steal, 'true', { events: false });
    const held = this.stolen.get(foe) ?? { amount: 0 };
    held.amount += steal;
    held.until = fight.time + this.value('StealDuration');
    this.stolen.set(foe, held);
    fight.at(this.value('StealDuration'), () => {
      if (fight.time + 1e-9 < held.until || this.stolen.get(foe) !== held) return; // stolen again since
      this.stolen.delete(foe);
      if (foe.alive) foe.addMaxHealth(held.amount);
      this.unit.addMaxHealth(-held.amount);
    });
  },
});
// Haunting Shot (a legendary): every few seconds a bullet curses its target (and the one behind): less
// damage, less healing, slowed, and spirit damage
// from its current health.
define('Haunting Shot', {
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload) || !this.fire()) return;
    const behind = fight.foes.find((enemyUnit) => enemyUnit !== payload.target
      && (enemyUnit.offset ?? 0) >= (payload.target.offset ?? 0));
    for (const enemyUnit of [payload.target, behind].filter(Boolean)) {
      this.debuff(
        fight,
        enemyUnit,
        'haunt',
        this.value('DebuffDuration'),
        {
          damageDealt: this.pct('OutgoingDamagePenaltyPercent'),
          healAmp: this.pct('HealAmpReceivePenaltyPercent'),
          slow: this.pct('MovementSpeedSlow'),
        },
      );
      fight.damage(
        this.unit,
        enemyUnit,
        this.pct('HealthPctDamage') * enemyUnit.health * npcShare(enemyUnit),
        'spirit',
        { proc: true },
      );
    }
  },
});
// Bullets build up on a target; a full bar (100) triggers the effect. The card's build-up per shot is scaled
// by each hero's gun (the wiki's Toxic
// Bullets table, checked Oct 3 2026: Haze 7.4% a bullet, Abrams 3.4% a pellet x 9, Mina 15.7%, Celeste 28.7%,
// Paige 22.3%, Apollo 21.5%, Bebop 6.1%, Billy 6.1%, Calico 1.5% a pellet x 9, The Doorman 28.7%, Drifter 8%
// a pellet x 3, Dynamo 16.2%, Graves 7.2%, Grey Talon 29.3%, Holliday 25.1%, Infernus 7.4%, Ivy 5.3% and
// Kelvin 16.2%, where the card says 1.28%).
// a hero missing here builds up at the middle of them; add its row from that table when it gets a file in heroes/.
// Baba: 6.2% a pellet x 3, Rat King: 6.5% a pellet x 2, Solomon 26% (table checked Oct 10); Danny 15.6% an
// uncharged shot; Nurse Harrow 21.5%, Violet 30.8%; table re-checked Oct 22: Paige 26%, The Doorman 30.2%,
// Nurse Harrow 21.5% (were 22.3, 28.7, 7.4)
const BUILD_UP = {
  Haze: 7.4 / 1.28,
  Abrams: (3.4 * 9) / 1.28,
  Mina: 15.7 / 1.28,
  Celeste: 28.7 / 1.28,
  Paige: 26.0 / 1.28,
  Apollo: 21.5 / 1.28,
  Bebop: 6.1 / 1.28,
  Billy: 6.1 / 1.28,
  Calico: (1.5 * 9) / 1.28,
  'The Doorman': 30.2 / 1.28,
  Drifter: (8 * 3) / 1.28,
  Dynamo: 16.2 / 1.28,
  Graves: 7.2 / 1.28,
  'Grey Talon': 29.3 / 1.28,
  Holliday: 25.1 / 1.28,
  Infernus: 7.4 / 1.28,
  Ivy: 5.3 / 1.28,
  Kelvin: 16.2 / 1.28,
  'Lady Geist': 25.1 / 1.28,
  Lash: 11.4 / 1.28,
  McGinnis: 6.1 / 1.28,
  Mirage: 21.0 / 1.28,
  'Mo & Krill': (3.1 * 4) / 1.28,
  Paradox: 9.1 / 1.28,
  Pocket: (3.8 * 7) / 1.28,
  Rem: 16.1 / 1.28,
  Seven: 11.4 / 1.28,
  Shiv: (4.6 * 6) / 1.28,
  Silver: (5.1 * 7) / 1.28,
  Sinclair: 21.0 / 1.28,
  Venator: 8.7 / 1.28,
  Victor: 11.4 / 1.28,
  Vindicta: 14.7 / 1.28,
  Viscous: 13.6 / 1.28,
  Vyper: 5.1 / 1.28,
  Warden: 16.2 / 1.28,
  Wraith: 6.7 / 1.28,
  Yamato: (4.6 * 5) / 1.28,
  Baba: (6.2 * 3) / 1.28,
  'Rat King': (6.5 * 2) / 1.28,
  Solomon: 26.0 / 1.28,
  'Deadman Danny': 15.6 / 1.28,
  'Nurse Harrow': 21.5 / 1.28,
  Violet: 30.8 / 1.28,
};
// The cards' build-up numbers don't compare across items: the wiki's own per-hero tables have Slowing Bullets
// building 1.83x as fast as Toxic
// Bullets for every hero (Weighted Shots the same), though their cards say 0.7 to Toxic's 1.28. So an item's
// card number is scaled to match its table.
// Weighted Shots: Slowing Bullets' table; Spiritual Overflow 1.188x, Silencer 1.23x, Inhibitor 1.662x Toxic
// (their tables, Oct 22)
const BUILD_SCALE = {
  'Slowing Bullets': (1.83 * 1.28) / 0.7,
  'Weighted Shots': (1.83 * 1.28) / 0.7,
  'Spiritual Overflow': (1.188 * 1.28) / 1.08,
  Silencer: (1.23 * 1.28) / 1.04,
  Inhibitor: (1.662 * 1.28) / 0.77,
};
const buildUpPerShot = (heldItem) =>
  heldItem.value('BuildUpPerShot') * (BUILD_UP[heldItem.unit.name] ?? 15 / 1.28) * (BUILD_SCALE[heldItem.name] ?? 1);
const buildUp = (apply) => ({
  init() { this.bars = new Map(); },
  on(event, fight, payload) {
    if (!bulletHit(this, event, payload)) return;
    // a shotgun's missed pellets build nothing (the wiki)
    const bar = (this.bars.get(payload.target) ?? 0) + buildUpPerShot(this) * (payload.opts.landed ?? 1);
    if (bar >= 100) { this.bars.set(payload.target, 0); apply.call(this, fight, payload.target); } else this.bars.set(
      payload.target,
      bar,
    );
  },
});
// NPCs take half (DotMultiplerTroopers); bleeding enemies heal less
define('Toxic Bullets', buildUp(function (fight, target) {
  this.dot(
    fight,
    target,
    this.pct('DotHealthPercent') * target.stats.maxHealth * npcShare(target),
    this.value('DotDuration'),
  );
  this.debuff(fight, target, 'heal', this.value('DotDuration'), { healAmp: this.pct('HealAmpReceivePenaltyPercent') });
}));
// Inhibitor: a full bar cuts the enemy's damage 30% and its healing 40% for 5 s; while it lasts each hit
// refreshes it (the wiki).
const inhibit = function (fight, target) {
  this.debuff(
    fight,
    target,
    'inhibit',
    this.value('DebuffDuration'),
    { damageDealt: this.pct('OutgoingDamagePenaltyPercent'), healAmp: this.pct('HealAmpReceivePenaltyPercent') },
  );
};
const inhibitor = buildUp(inhibit);
define(
  'Inhibitor',
  inhibitor,
  { on(event, fight, payload) {
    if (bulletHit(this, event, payload) && this.marked(payload.target, 'inhibit')) inhibit.call(
      this,
      fight,
      payload.target,
    ); else inhibitor.on.call(this, event, fight, payload);
  } },
);
// Silencer (back in the shop): every bullet cuts the enemy's spirit damage 25% for 6 s; bullets build up to a
// 2.5 s silence (a
// silenced enemy holds its blast), then that enemy can't be built up for 10 s after it ends (the wiki).
const silencer = buildUp(function (fight, target) {
  this.debuff(fight, target, 'silence', this.value('SilenceDuration'), {}, ['silence']);
  this.immune.set(target, fight.time + this.value('SilenceDuration') + this.value('ImmunityDuration'));
});
define('Silencer', silencer, {
  init() { silencer.init.call(this); this.immune = new Map(); },
  on(event, fight, payload) {
    if (bulletHit(this, event, payload)) this.debuff(
      fight,
      payload.target,
      'suppress',
      this.value('DebuffDuration'),
      { spiritDealt: this.pct('TechDamageReduction') },
    );
    if ((this.immune.get(payload.target) ?? -Infinity) <= fight.time) silencer.on.call(this, event, fight, payload);
  },
});
define(
  ['Slowing Bullets', 'Weighted Shots'],
  buildUp(function (fight, target) { this.slow(fight, target, this.pct('SlowPercent'), this.value('SlowDuration')); }),
);
// Spiritual Overflow: bullets build up on each enemy; a full bar gives fire rate, spirit power and spirit
// lifesteal for 15 s, and nothing builds while it runs.
const overflow = buildUp(function (fight) {
  this.buff(
    fight,
    'overflow',
    this.value('AbilityDuration'),
    {
      fireRate: this.pct('BonusFireRate'),
      spirit: this.value('BonusSpirit'),
      spiritLifesteal: this.pct('BonusSpiritLifesteal'),
    },
  );
});
define(
  'Spiritual Overflow',
  overflow,
  { on(event, fight, payload) {
    if (!this.marked(this.unit, 'overflow')) overflow.on.call(this, event, fight, payload);
  } },
);
// Stalker: weapon or melee damage at close range (8 m, grown by ability range) wounds the target: spirit
// damage over time and less bullet resist.
define('Stalker', {
  on(event, fight, payload) {
    if (!weaponHit(this, event, payload)
      || fight.distance(this.unit, payload.target) > this.value('ProcRadius') * this.unit.range
      || !this.fire()) return;
    this.dot(fight, payload.target, this.value('DPS'), this.value('DebuffDuration'));
    this.debuff(
      fight,
      payload.target,
      'wound',
      this.value('DebuffDuration'),
      { bulletResist: this.pct('BulletResistReduction') },
    );
    this.buff(fight, 'speed', this.value('AbilityDuration'), { moveSpeed: this.value('BonusMoveSpeed') });
  },
});

module.exports = { KEPT, keptAfter };
