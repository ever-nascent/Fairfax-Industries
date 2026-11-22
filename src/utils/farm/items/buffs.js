// Item effects that start buffs on a reload, cast, dash, slide or heal, and the Spirit damage effects.
const { ACTIVE_RELOAD_CHANCE, castByMe, define, npcShare, spiritHit } = require('./core');

// ===== RELOADS, CASTS, DASHES, SLIDES AND HEALS START BUFFS =====
define('Active Reload', {
  on(event, fight, { source }) {
    if (event !== 'reloadEnd' || !this.mine(source) || this.cdLeft > 0 || fight.rng() >= ACTIVE_RELOAD_CHANCE) return;
    this.fire();
    this.buff(
      fight,
      'active',
      this.value('AbilityDuration'),
      {
        fireRate: this.pct('BonusFireRate'),
        lifesteal: this.pct('BulletLifestealPercent'),
        moveSpeed: this.value('BonusMoveSpeed'),
      },
    );
  },
});
define('Spellslinger', {
  init() { this.stacks = 0; this.until = 0; },
  tick(fight) { if (fight.time > this.until) this.stacks = 0; },
  on(event, fight, { source }) {
    if (event !== 'cast' || !this.mine(source) || !fight.foes.length) return;
    this.stacks = Math.min(this.value('MaxStacks'), this.stacks + 1);
    this.until = fight.time + this.value('BuffDuration');
  },
  // -10% reload time a stack
  dynamicMods() {
    return this.stacks
      ? {
        fireRate: this.stacks * this.pct('BonusFireRate'),
        reloadSpeed: 1 / Math.max(0.1, 1 + this.stacks * this.pct('ReloadSpeedMultipler')) - 1,
      }
      : null;
  },
});
// Kinetic Dash: a dash-jump gives fire rate and extra rounds until the next reload (or 7 s); another dash
// refreshes it, the rounds don't add up.
define('Kinetic Dash', {
  on(event, fight, payload) {
    if (event === 'dash' && this.mine(payload.source)) {
      if (!this.unit.statuses.some((st) => st.id === `${this.name}:kinetic`)) this.unit.weapon.clip += this.value('BonusClipSize');
      this.buff(fight, 'kinetic', this.value('AbilityDuration'), { fireRate: this.pct('BonusFireRate') });
    }
    if (event === 'reloadStart' && this.mine(payload.source)) fight.removeStatus(this.unit, `${this.name}:kinetic`);
  },
});
// Arcane Surge: after a dash-jump, the next ability cast within 7 s gets +12% range, +15% duration and +20
// spirit power, which that cast keeps
// for as long as it lasts (the wiki: locked in when used; items and passives get none). Here it stays on the
// ability until its next cast.
define('Arcane Surge', {
  init() { this.until = -Infinity; this.held = new Map(); },
  on(event, fight, payload) {
    if (event === 'dash' && this.mine(payload.source)) this.until = fight.time + this.value('AbilityDuration');
    if (!castByMe(this, event, payload) || !payload.ability) return;
    const old = this.held.get(payload.ability);
    if (old) {
      payload.ability.imbues.splice(payload.ability.imbues.indexOf(old), 1);
      this.held.delete(payload.ability);
    }
    if (fight.time > this.until) return;
    this.until = -Infinity;
    const surge = { imbue: {
      range: this.pct('TechRangeMultiplierBuff'),
      duration: this.pct('BonusAbilityDurationPercent'),
      spirit: this.value('SpiritPower'),
    } };
    payload.ability.imbues.push(surge); // (spliced, not reassigned: Silver's wolf shares the list)
    this.held.set(payload.ability, surge);
  },
});
// Electric Slippers (a legendary): while sliding, bullets miss more and the gun fires faster, and enemies
// around take damage (each at most every 0.3 s).
define('Electric Slippers', {
  init() { this.zapped = new Map(); },
  dynamicMods() {
    return this.unit.has('sliding')
      ? { evasion: this.pct('EvasionWhileSliding'), fireRate: this.pct('FireRateWhileSliding') }
      : null;
  },
  tick(fight) {
    if (!this.unit.has('sliding')) return;
    for (const enemyUnit of this.near(fight, 'Radius')) {
      if ((this.zapped.get(enemyUnit) ?? -Infinity) + this.value('ProcCooldown') > fight.time) continue;
      this.zapped.set(enemyUnit, fight.time);
      fight.damage(this.unit, enemyUnit, this.value('Damage'), 'spirit');
    }
  },
});
// Seraphim Wings (a legendary): more damage dealt, less taken, while airborne (its stamina recharge keeps the
// hero dashing, so in the air a lot).
define(
  'Seraphim Wings',
  { dynamicMods() {
    return this.unit.has('airborne')
      ? { damageDealt: this.pct('AirBonusDamageGiven'), damageTaken: this.pct('AirBonusDamageTaken') }
      : null;
  } },
);
// Healing Tempo: a heal from an ability or item gives fire rate and move speed.
define(
  'Healing Tempo',
  { on(event, fight, payload) {
    if (event === 'heal' && payload.target === this.unit && this.fire()) this.buff(
      fight,
      'tempo',
      this.value('BuffDuration'),
      { fireRate: this.pct('BonusFireRate'), moveSpeed: this.value('BonusMoveSpeed') },
    );
  } },
);
// ===== SPIRIT DAMAGE: DEBUFFS, HEALS AND EXTRA DAMAGE THAT FOLLOW THE HOLDER'S SPIRIT DAMAGE =====
define(
  'Mystic Vulnerability',
  { on(event, fight, payload) {
    if (spiritHit(this, event, payload)) this.debuff(
      fight,
      payload.target,
      'vuln',
      this.value('AbilityDuration'),
      { spiritResist: this.pct('TechArmorDamageReduction') },
    );
  } },
);
// Escalating Exposure: spirit damage takes 8% spirit resist (Mystic Vulnerability's part) and adds a 4.5%
// spirit amp stack, at most one every 0.7 s,
// up to 12; each refreshes the 12 s, and the stacks are gone once it runs out (the wiki).
define('Escalating Exposure', {
  init() { this.stacks = new Map(); },
  on(event, fight, payload) {
    if (!spiritHit(this, event, payload)) return;
    const duration = this.value('AbilityDuration');
    this.debuff(
      fight,
      payload.target,
      'vuln',
      duration,
      { spiritResist: this.innate('TechArmorDamageReduction') / 100 },
    );
    if (!this.fire()) return;
    const stackCount = Math.min(
      this.value('MaxStacks'),
      (this.marked(payload.target, 'amp') ? this.stacks.get(payload.target) ?? 0 : 0) + 1,
    );
    this.stacks.set(payload.target, stackCount);
    this.debuff(fight, payload.target, 'amp', duration, { spiritAmp: stackCount * this.pct('MagicIncreasePerStack') });
  },
});
// Mystic / Radiant Regeneration: spirit damage gives regen for 7 s, one stack per enemy damaged (the wiki:
// "stacks when dealing damage to different heroes").
const regenId = (heldItem, target) => {
  heldItem.per ??= new Map();
  if (!heldItem.per.has(target)) heldItem.per.set(target, heldItem.per.size);
  return `${heldItem.name}:regen:${heldItem.per.get(target)}`;
};
define(
  'Mystic Regeneration',
  { on(event, fight, payload) {
    if (spiritHit(this, event, payload)) fight.regen(
      this.unit,
      regenId(this, payload.target),
      this.value('Regeneration'),
      this.value('RegenerationDuration'),
    );
  } },
);
define('Radiant Regeneration', {
  on(event, fight, payload) {
    if (spiritHit(this, event, payload)) fight.addStatus(
      this.unit,
      {
        id: regenId(this, payload.target),
        duration: this.value('RegenerationDuration'),
        regen: this.value('Regeneration'),
      },
    );
    if (castByMe(this, event, payload) && this.proc()) {
      fight.heal(this.unit, this.value('HealingPerCast'));
      this.buff(fight, 'speed', this.value('AbilityDuration'), { moveSpeed: this.value('BonusMoveSpeed') });
    }
  },
});
define(
  'Mystic Slow',
  { on(event, fight, payload) {
    if (spiritHit(this, event, payload)) this.slow(
      fight,
      payload.target,
      this.pct('MovementSpeedSlow'),
      this.value('AbilityDuration'),
    );
  } },
);
// Healbane: spirit damage cuts the enemy's healing; an enemy that dies with it on heals the holder.
define('Healbane', {
  on(event, fight, payload) {
    if (spiritHit(this, event, payload) && payload.target.alive) this.debuff(
      fight,
      payload.target,
      'bane',
      this.value('AbilityDuration'),
      { healAmp: this.pct('HealAmpReceivePenaltyPercent') },
    );
    if (event === 'kill' && this.mine(payload.source) && this.marked(payload.target, 'bane')) fight.heal(
      this.unit,
      this.value('HealOnKill'),
    );
  },
});
// Mystic Burst / Tankbuster: charge up over 14 s; the next ability spirit hit above a minimum (before amps
// and resists: the wiki) deals extra
// damage (Tankbuster's ignores spirit resist and adds a share of the enemy's current health).
const burst = (extra) => ({
  on(event, fight, payload) {
    if (!spiritHit(this, event, payload)
      || !payload.opts.ability
      || payload.amount <= this.value('MinimumDamage')
      || !payload.target.alive
      || !this.fire()) return;
    extra.call(this, fight, payload.target);
  },
});
define(
  'Mystic Burst',
  burst(function (fight, target) {
    fight.damage(this.unit, target, this.value('Damage'), 'spirit', { events: false });
  }),
);
define(
  'Tankbuster',
  burst(function (fight, target) {
    fight.damage(
      this.unit,
      target,
      this.value('Damage') + this.pct('CurrentHealthDamage') * target.health * npcShare(target),
      'spirit',
      { events: false, ignoreSpiritResist: true },
    );
  }),
);
// Spirit Burn: 500 spirit damage to one enemy within 5 s sets off an explosion and a burn that cuts its
// healing; half against NPCs, once per 20 s per enemy.
define('Spirit Burn', {
  init() { this.taken = new Map(); this.immune = new Map(); },
  on(event, fight, payload) {
    if (!spiritHit(this, event, payload)
      || payload.opts.burn
      || !payload.target.alive
      || (this.immune.get(payload.target) ?? -Infinity) > fight.time) return;
    const recentHits = (this.taken.get(payload.target) ?? []).filter(([hitTime]) => fight.time
      - hitTime <= this.value('DamageThresholdDuration'));
    recentHits.push([fight.time, payload.dealt]);
    this.taken.set(payload.target, recentHits);
    if (recentHits.reduce((total, [, amount]) => total + amount, 0) < this.value('DamageThreshold')) return;
    this.taken.delete(payload.target);
    this.immune.set(payload.target, fight.time + this.value('ImmunityDuration'));
    const half = payload.target.team === 'hero' ? 1 : this.pct('DamagePctVsNonHeroes'); // half on non-heroes (the wiki)
    fight.damage(this.unit, payload.target, this.value('ExplosionDamage') * half, 'spirit', { burn: true });
    this.dot(fight, payload.target, this.value('DPS') * half, this.value('DebuffDuration'));
    this.debuff(
      fight,
      payload.target,
      'burn',
      this.value('DebuffDuration'),
      { healAmp: this.pct('HealAmpReceivePenaltyPercent') },
    );
  },
});
// Lightning Scroll: the ultimate's damage slows each enemy it hits, then stuns it and deals bonus spirit
// damage a moment later (once per cast per enemy).
define('Lightning Scroll', {
  init() { this.struck = new Set(); },
  on(event, fight, payload) {
    if (castByMe(this, event, payload) && payload.ability?.ultimate) this.struck.clear();
    // Mystic Slow's part (the wiki: its tooltip includes it); never weaker than the ultimate's slow
    if (spiritHit(this, event, payload) && payload.target.alive && !payload.opts.ability?.ultimate) {
      const held = payload.target.statuses.find((st) => st.id === `${this.name}:slow`);
      const share = this.innate('MovementSpeedSlow') / 100;
      if (!held || held.mods.slow <= share) this.slow(fight, payload.target, share, this.value('AbilityDuration'));
    }
    if (event !== 'damage'
      || !this.mine(payload.source)
      || !payload.opts.ability?.ultimate
      || this.struck.has(payload.target)) return;
    const enemyUnit = payload.target;
    this.struck.add(enemyUnit);
    this.slow(fight, enemyUnit, this.pct('SlowPercent'), this.value('AbilityDuration'));
    fight.at(
      this.value('DelayBeforeStun'),
      () => {
        if (!enemyUnit.alive) return;
        this.debuff(fight, enemyUnit, 'stun', this.value('StunDuration'), {}, ['stun']);
        fight.damage(this.unit, enemyUnit, this.value('Damage'), 'spirit', { proc: true });
      },
    );
  },
});
// Mystic Conduit (a legendary): its aura is stats (stats.js); dealing 300 damage within 5 s heals 700, every 25 s.
define('Mystic Conduit', {
  on(event, fight, payload) {
    if (event !== 'damage' || !this.mine(payload.source)) return;
    if (this.windowed(
      fight,
      'dealt',
      payload.dealt,
      this.value('DamageThresholdDuration'),
    ) >= this.value('DamageThreshold')
      && this.fire()) { this.clearWindow('dealt'); fight.heal(this.unit, this.value('HealAmount')); }
  },
});

module.exports = {  };
