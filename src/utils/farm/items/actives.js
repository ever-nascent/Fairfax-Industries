// Active Items: barriers and heals, damage and speed buffs, ones that hurt or hold enemies, escapes,
// cooldowns and charges.
const { missChance, headshotChance } = require('../engine');
const {
  ACTIVE, CONCOCTION_LEFT, LIE_LOW, PIANO_STUN, PRISM_REACH, SHRINK_EVASION, bulletHit, castByMe, define,
  fireSlow, hitOnMe, isBoss, npcShare, weaponHit,
} = require('./core');
const { CURSE_STUN } = require('./defense');

// ===== BARRIERS, HEALS AND HARDENING (actives the hero uses when hurt) =====
const barrierItem = (amountKey, durationKey, extra) => ({
  want(fight) { return fight.foes.length > 0 && this.hurt < 0.8; },
  cast(fight) { this.barrier(fight, this.value(amountKey), this.value(durationKey)); extra?.call(this, fight); },
});
define('Grit', ACTIVE, barrierItem('CombatBarrier', 'BarrierDuration'));
// Majestic Leap: a barrier and a leap (airborne a few seconds), landing with a slam that slows the enemies near.
define('Majestic Leap', ACTIVE, barrierItem('CombatBarrier', 'BarrierDuration', function (fight) {
  this.buff(fight, 'leap', 3, {}, ['airborne']);
  fight.at(3, () => { for (const e of fight.foes.length ? this.near(fight, 'SlamDownRadius') : []) this.slow(fight, e, this.pct('SlowPercent'), this.value('SlowDuration')); });
}));
define('Guardian Ward', ACTIVE, barrierItem('GuardianWardCombatBarrier', 'BuffDuration', function (fight) { this.buff(fight, 'speed', this.value('BuffDuration'), { moveSpeed: this.value('BonusMoveSpeed') }); }));
define('Divine Barrier', ACTIVE, barrierItem('CombatBarrier', 'BuffDuration', function (fight) { this.buff(fight, 'speed', this.value('BuffDuration'), { moveSpeed: this.value('BonusMoveSpeed') }); fight.cleanse(this.unit, 1, { stuns: false }); }));
const hurtActive = (hurtBelow, cast) => ({ want(fight) { return fight.foes.length > 0 && this.hurt < hurtBelow; }, cast });
// Healing actives are saved for the recovery they provide, rather than spent at the
// first scratch. a healing active starts below half health.
const healActive = (cast) => hurtActive(0.5, cast);
define('Healing Nova', ACTIVE, healActive(function (fight) { this.regen(fight, this.value('TotalHealthRegen') / this.value('RegenDuration'), this.value('RegenDuration')); }));
define('Rescue Beam', ACTIVE, healActive(function (fight) { const t = this.value('AbilityChannelTime') || 2.5; this.regen(fight, (this.pct('HealPercentAmount') * this.maxHealth) / t, t); }));
// Dispel Magic: used when something is on the hero to purge (a curse, a slow, a healing cut...); only a purge
// that removed something heals and gives
// speed (the wiki).
define('Dispel Magic', ACTIVE, {
  whileControlled: true, // usable while stunned or asleep (engine.js), never while cursed
  // a curse can't be cleansed
  purgeable(fight) { return this.unit.statuses.some((st) => st.debuff && st.until > fight.time && !st.tags.includes('curse')); },
  want(fight) { return fight.foes.length > 0 && this.purgeable(fight); },
  cast(fight) {
    const removed = this.purgeable(fight);
    fight.cleanse(this.unit);
    if (removed) { fight.heal(this.unit, this.value('HealOnActivate')); this.buff(fight, 'speed', this.value('BuffDuration'), { moveSpeed: this.value('ActiveBonusMoveSpeed') }); }
  },
});
define('Warp Stone', ACTIVE, {
  want() { return false; }, // teleport out of an incoming hit, regardless of health
  cast(fight) { this.buff(fight, 'resist', this.value('CasterBuffDuration'), { bulletResist: this.pct('BulletResist') }); },
  on(event, fight, p) {
    if (p.target !== this.unit || p.source === this.unit || !this.ready() || this.unit.has('noItems') || this.unit.has('stun') || this.unit.has('blind')) return;
    if (event === 'blast') {
      if (p.parried || p.dodged) return;
      p.dodged = p.warped = true;
    } else if (hitOnMe(this, event, p) && p.amount > 0) {
      p.amount = 0;
      p.opts.dodged = true;
    } else return;
    fight.useItem(this);
    fight.log.push({ t: +fight.time.toFixed(1), who: this.unit.name, what: p.what ?? (p.opts?.melee ? 'melee' : p.opts?.special ? p.source.stats.special?.name ?? 'attack' : 'attack'),
      from: p.source.name, warped: true });
  },
});
// Colossus: bigger: resists and melee damage, and enemies near are slowed.
define('Colossus', ACTIVE, hurtActive(0.75, function (fight) {
  this.buff(fight, 'resist', this.value('AbilityDuration'), { bulletResist: this.pct('BuffBulletResist'), spiritResist: this.pct('BuffTechResist'), meleeDamage: this.pct('BonusMeleeDamagePercent') });
  for (const e of this.near(fight, 'Radius')) this.slow(fight, e, this.pct('SlowPercent'), this.value('AbilityDuration'));
}));
// Metal Skin: immune to bullets for a while, used when hurt by an enemy that shoots.
define('Metal Skin', ACTIVE, {
  want(fight) { return this.hurt < 0.8 && fight.foes.some((e) => e.stats.damageType === 'bullet' || e.stats.damageType === 'mixed'); },
  // slower meanwhile (the wiki: -1.5 m/s)
  cast(fight) { this.buff(fight, 'metal', this.value('AbilityDuration'), { bulletTaken: -1, moveSpeed: this.value('ActiveMoveSpeedPenalty') }); },
});
// Healing Rite: a long heal over time; damage from a rival hero ends it (the game's "enemy players or
// objectives": bosses aren't objectives here).
define('Healing Rite', ACTIVE, healActive(function (fight) { this.regen(fight, this.value('TotalHealthRegen') / this.value('RegenDuration'), this.value('RegenDuration')); this.buff(fight, 'speed', this.value('RegenDuration'), { moveSpeed: this.value('BonusSprintSpeed') }); }), {
  on(event, fight, p) { if (event === 'damage' && p.target === this.unit && p.source.team === 'hero' && p.source !== this.unit) { fight.removeStatus(this.unit, `${this.name}:regen`); fight.removeStatus(this.unit, `${this.name}:speed`); } },
});
// Restorative Locket: a stack per enemy blast and per enemy spirit hit (max 25); the active heals per stack
// and gives back stamina.
define('Restorative Locket', ACTIVE, {
  init() { this.stacks = 0; },
  on(event, fight, p) {
    if ((event === 'blast' && p.target === this.unit) || (event === 'damage' && p.target === this.unit && p.type === 'spirit' && p.opts.attack)) this.stacks = Math.min(this.value('MaxStacks'), this.stacks + 1);
  },
  want(fight) { return fight.foes.length > 0 && this.stacks >= 5 && this.hurt < 0.5; },
  cast(fight) {
    fight.heal(this.unit, this.value('HealPerStack') * this.stacks);
    this.unit.stamina += Math.round((this.value('MaxStaminaRestore') * this.stacks) / this.value('MaxStacks'));
    this.stacks = 0;
  },
});
// Blood Tribute (a toggle): while healthy, health drains for fire rate, debuff resist and speed.
define('Blood Tribute', {
  init() { this.on_ = false; },
  tick(fight, dt) {
    this.on_ = fight.foes.length > 0 && (this.on_ ? this.hurt > 0.4 : this.hurt > 0.6);
    if (this.on_) this.unit.health = Math.max(1, this.unit.health - this.value('HealthDrainedPerSecond') * dt);
  },
  dynamicMods() { return this.on_ ? { fireRate: this.pct('BonusFireRate'), statusResist: this.pct('StatusResistancePercent'), moveSpeed: this.value('BonusMoveSpeed') } : null; },
});
// Diviner's Kevlar: casting the ultimate gives a barrier and spirit power.
define("Diviner's Kevlar", { on(event, fight, p) { if (castByMe(this, event, p) && p.ability?.ultimate && this.fire()) { this.barrier(fight, this.value('CombatBarrier'), this.value('BuffDuration')); this.buff(fight, 'spirit', this.value('BuffDuration'), { spirit: this.value('TechPower') }); } } });
// Celestial Blessing (a legendary): a big heal, a full cleanse, speed and quick stamina.
define('Celestial Blessing', ACTIVE, hurtActive(0.5, function (fight) {
  fight.heal(this.unit, Math.max(this.value('MinHeal'), this.pct('HealPercentAmount') * this.maxHealth));
  fight.cleanse(this.unit);
  this.buff(fight, 'blessing', this.value('BuffDuration'), { moveSpeed: this.value('BuffMoveSpeedBonus'), staminaCdr: this.pct('StaminaCooldownReduction') });
}));
// Veil Walker: the hero passes a veil every time it's ready: a heal, and invisibility with speed until it
// next attacks (the wiki: the
// speed ends with the invisibility).
define('Veil Walker', {
  tick(fight) {
    if (!fight.foes.length || !this.fire()) return;
    fight.heal(this.unit, this.value('HealOnVeil'));
    this.buff(fight, 'veil', this.value('InvisDuration'), { moveSpeed: this.value('BonusMoveSpeed') }, ['invisible'], { breakOnAttack: true });
  },
});
// Eternal Gift (a legendary): its permanent buffs come from fight time (play.js); in a fight it shortens a
// Rejuv's wait.
define('Eternal Gift', { respawnCut(fight) { return this.fire() ? -this.pct('RespawnTime') : 0; } });
// ===== ACTIVES THAT START A DAMAGE OR SPEED BUFF =====
const buffActive = (id, mods, durationKey = 'AbilityDuration') => ({ cast(fight) { this.buff(fight, id, this.value(durationKey), mods.call(this)); } });
// Fury Trance: the trance silences the hero itself (the wiki: no abilities meanwhile), so it is used when
// none of its abilities is ready.
define('Fury Trance', ACTIVE, {
  want(fight) { return fight.foes.length > 0 && !this.unit.abilities.some((a) => a.ready()); },
  cast(fight) { this.buff(fight, 'trance', this.value('AbilityDuration'), { fireRate: this.pct('ActiveBonusFireRate'), spiritResist: this.pct('TechResist'), moveSpeed: this.value('ActiveBonusMoveSpeed') }, ['silence']); },
});
// Vampiric Burst: lifesteal and fire rate for 5 s, and 75% of the clip added on top of what is loaded (past
// the clip size; a reload under way stops: the wiki).
define('Vampiric Burst', ACTIVE, {
  want(fight) { return fight.foes.length > 0 && this.hurt < 0.5; },
  cast(fight) {
    this.buff(fight, 'burst', this.value('AbilityDuration'), { lifesteal: this.pct('ActiveBonusLifesteal'), fireRate: this.pct('ActiveBonusFireRate') });
    const w = this.unit.weapon;
    w.reloadLeft = 0;
    w.clip += Math.round(this.unit.stats.clip * this.pct('ActiveReloadPercent'));
  },
});
define('Infuser', ACTIVE, buffActive('infuse', function () { return { spiritLifesteal: this.pct('AbilityLifestealPercentHero'), spirit: this.value('BonusSpirit') }; }));
define('Heroic Aura', ACTIVE, buffActive('aura', function () { return { fireRate: this.pct('BonusFireRate'), moveSpeed: this.value('ActiveBonusMoveSpeed') }; }));
define('Fleetfoot', ACTIVE, buffActive('fleet', function () { return { moveSpeed: this.value('ActiveBonusMoveSpeed'), slowResist: this.pct('SlowResistancePercent') }; }));
define('Shrink Ray', ACTIVE, buffActive('shrink', function () { return { moveSpeed: this.value('BonusMoveSpeed'), fireRate: this.pct('BonusFireRate'), evasion: SHRINK_EVASION }; }, 'ShrinkDuration'));
// Cultist Sacrifice: eats one enemy that isn't a boss (or a rival hero) outright for 170% of its souls (a won
// trip pays them), then a long buff.
define('Cultist Sacrifice', ACTIVE, {
  prey(fight) { return fight.foes.filter((e) => !isBoss(e) && e.team === 'enemy').sort((a, b) => b.health - a.health)[0]; },
  want(fight) { return !!this.prey(fight); },
  cast(fight) {
    const e = this.prey(fight);
    fight.bonusSouls += (e.stats.souls ?? 0) * this.pct('BonusSoulsPct');
    fight.damage(this.unit, e, e.health, 'true');
    this.buff(fight, 'cult', this.value('AbilityDuration'), { weaponDamage: this.pct('BaseAttackDamagePercent'), rangeMult: this.pct('TechRangeMultiplier'), bonusCharges: this.value('BonusAbilityCharges') });
    this.unit.addMaxHealth(this.value('BonusHealth'));
  },
});
// Split Shot (it was a full-damage copy that never missed): for a few seconds every shot fires up to four
// more bullets in a 45 degree
// cone (the wiki's SpreadAngleDegrees). Each reaches only an enemy inside the cone, rolls its own miss and
// headshot, and does the gun's damage at that
// range. Hitting more than one enemy stacks weapon damage (any enemy, not only heroes).
// enemies only have a depth (`offset`, 4 m apart), so the cone's width at the target's distance (2 x d x tan
// 22.5 degrees) is compared with it.
const SPLIT_CONE = 2 * Math.tan(Math.PI / 8);
define('Split Shot', ACTIVE, {
  init() { this.until = 0; this.stacks = 0; },
  want(fight) { return fight.foes.length > 1; },
  cast(fight) { this.until = fight.time + this.value('BonusShotsDuration'); },
  on(event, fight, p) {
    if (!bulletHit(this, event, p) || fight.time > this.until || p.opts.split) return;
    const hero = this.unit, width = SPLIT_CONE * fight.distance(hero, p.target);
    const others = fight.foes.filter((e) => e !== p.target && Math.abs((e.offset ?? 0) - (p.target.offset ?? 0)) <= width).slice(0, this.value('BulletSplitShot') - 1);
    let hits = 0;
    for (const e of others) {
      if (fight.rng() < missChance(hero, e)) continue;
      const headshot = fight.rng() < headshotChance(hero);
      fight.damage(hero, e, fight.shotDamage(hero, e) * (p.opts.landed ?? 1) * (headshot ? 1 + hero.stats.headshotBonus : 1), 'bullet', { split: true, events: false, headshot });
      hits++;
    }
    if (hits) { this.stacks = Math.min(this.value('MaxStacks'), this.stacks + 1); this.buff(fight, 'split', this.value('WeaponDamageBonusDuration'), { weaponDamage: this.stacks * this.pct('WeaponDamagePerStack') }); }
  },
});
// ===== ACTIVES THAT HURT, HOLD OR SILENCE ENEMIES =====
const blast = (hit, radius) => ({ cast(fight) { for (const e of radius ? this.near(fight, radius) : fight.foes) hit.call(this, fight, e); } });
define('Cold Front', ACTIVE, blast(function (fight, e) { fight.damage(this.unit, e, this.value('Damage'), 'spirit'); this.slow(fight, e, this.pct('MovementSpeedSlow'), this.value('AbilityDuration')); }, 'EndRadius'));
// Silence Wave: damage, and silenced enemies hold their blasts.
define('Silence Wave', ACTIVE, blast(function (fight, e) { fight.damage(this.unit, e, this.value('Damage'), 'spirit'); this.debuff(fight, e, 'silence', this.value('AbilityDuration'), {}, ['silence']); }));
define('Arctic Blast', ACTIVE, blast(function (fight, e) {
  fight.damage(this.unit, e, this.value('Damage'), 'spirit');
  this.debuff(fight, e, 'freeze', this.value('FreezeDuration'), {}, ['stun']);
  // the slow starts with the freeze (the wiki)
  this.slow(fight, e, this.pct('SlowPercent'), this.value('SlowDuration'));
}, 'EndRadius'));
// Nullification Burst (a legendary): 250 (+0.465 x spirit) spirit damage within 20 m, every buff taken off,
// and no healing for 7 s (the wiki).
define('Nullification Burst', ACTIVE, blast(function (fight, e) { purgeBuffs(e, false); fight.damage(this.unit, e, this.value('Damage'), 'spirit'); this.debuff(fight, e, 'null', this.value('AbilityDuration'), { healAmp: -1 }); }, 'EndRadius'));
const oneTarget = (hit, pick = (fight) => fight.foes[0]) => ({ cast(fight) { const e = pick.call(this, fight); if (e) hit.call(this, fight, e); } });
define('Phantom Strike', ACTIVE, oneTarget(function (fight, e) {
  fight.damage(this.unit, e, this.value('ImpactDamage'), 'spirit');
  this.debuff(fight, e, 'disarm', this.value('SlowDuration'), {}, ['disarm']);
  this.slow(fight, e, this.pct('SlowPercent'), this.value('SlowDuration'));
  this.unit.close = e; this.unit.closeUntil = fight.time + 3; // it teleports to the enemy
}));
// enemies are never airborne: no bonus stun
define('Knockdown', ACTIVE, oneTarget(function (fight, e) { fight.at(this.value('StunDelay'), () => { if (e.alive) this.debuff(fight, e, 'stun', this.value('StunDuration'), {}, ['stun']); }); }));
define('Disarming Hex', ACTIVE, oneTarget(function (fight, e) { this.debuff(fight, e, 'disarm', this.value('AbilityDuration'), { bulletResist: this.pct('BulletArmorReduction') }, ['disarm']); }));
// Rusted Barrel: -32% fire rate and -8% bullet resist for 5 s.
define('Rusted Barrel', ACTIVE, oneTarget(function (fight, e) { this.debuff(fight, e, 'rust', this.value('AbilityDuration'), { ...fireSlow(e, this.pct('FireRateSlow')), bulletResist: this.pct('BulletArmorReduction') }); }));
define('Slowing Hex', ACTIVE, oneTarget(function (fight, e) { this.slow(fight, e, this.pct('SlowPercent'), this.value('AbilityDuration')); }));
define('Spirit Sap', ACTIVE, oneTarget(function (fight, e) { this.debuff(fight, e, 'sap', this.value('AbilityDuration'), { spiritResist: this.pct('MagicResistReduction'), spirit: this.value('TechPowerReduction') }); }, function (fight) { return this.biggest(fight); }));
define('Decay', ACTIVE, oneTarget(function (fight, e) {
  this.dot(fight, e, this.pct('DotHealthPercent') * npcShare(e), this.value('AbilityDuration'), { ofCurrent: true, nonLethal: true });
  this.debuff(fight, e, 'heal', this.value('AbilityDuration'), { healAmp: this.pct('HealAmpReceivePenaltyPercent') });
}, function (fight) { return this.biggest(fight); }));
// Takes an enemy's buffs off (a Rejuv's wait stays); keepUlt: its ultimate's stay.
const purgeBuffs = (e, keepUlt) => {
  const ult = keepUlt ? e.abilities.filter((a) => a.ultimate).map((a) => `${a.name}:`) : [];
  e.statuses = e.statuses.filter((s) => s.debuff || s.id === 'rejuv' || ult.some((u) => s.id.startsWith(u)));
};
// Cursed Relic: the enemy with a blast (else the biggest) is stunned 0.3 s, then silenced, disarmed and can't
// use items, and loses its buffs (not its
// ultimate's; none at all if it is unstoppable: the wiki); the holder deals 25% less damage meanwhile.
define('Cursed Relic', ACTIVE, oneTarget(function (fight, e) {
  if (!e.has('unstoppable')) purgeBuffs(e, true);
  this.debuff(fight, e, 'stun', CURSE_STUN, {}, ['stun']);
  this.debuff(fight, e, 'curse', this.value('AbilityDuration'), {}, ['curse']);
  this.buff(fight, 'penalty', this.value('AbilityDuration'), { damageDealt: this.pct('OutgoingDamagePenaltyPercent') });
}, function (fight) { return fight.foes.find((e) => e.stats.blast) ?? this.biggest(fight); }));
// Focus Lens: silences the biggest enemy, then hits it with a share of all the damage it took meanwhile; its
// spirit resist and spirit power drop.
define('Focus Lens', ACTIVE, oneTarget(function (fight, e) {
  const silence = this.value('AbilityDuration');
  const before = e.health;
  this.debuff(fight, e, 'silence', silence, {}, ['silence']);
  this.debuff(fight, e, 'focus', this.value('ResistReductionDuration'), { spiritResist: this.pct('MagicResistReduction'), spirit: this.value('TechPowerReduction') });
  fight.at(silence, () => { if (e.alive) fight.damage(this.unit, e, Math.max(0, before - e.health) * this.pct('PercentDamage'), 'spirit', { proc: true }); });
}, function (fight) { return this.biggest(fight); }));
// Vortex Web: pulls the enemies near together (every area effect then reaches them all), holds them for its
// 0.5 s pull and slows them 28% for 4 s.
define('Vortex Web', ACTIVE, {
  want(fight) { return fight.foes.length > 1; },
  cast(fight) {
    const caught = this.near(fight, 'CaptureRadius');
    const spot = caught[0].offset ?? 0;
    for (const e of caught) { e.offset = spot; this.debuff(fight, e, 'pull', this.value('TetherDuration'), {}, ['immobilize']); this.slow(fight, e, this.pct('SlowPercent'), this.value('AbilityDuration')); }
  },
});
// Mystical Piano (a legendary): a moment later, enemies in the area are stunned, then dazed (slowed, disarmed
// and silenced).
define('Mystical Piano', ACTIVE, {
  cast(fight) {
    fight.at(this.value('StunDelay'), () => {
      for (const e of fight.foes.length ? this.near(fight, 'Radius') : []) {
        this.debuff(fight, e, 'stun', PIANO_STUN, {}, ['stun']);
        // dazed: slowed, disarmed, silenced, no items (the wiki)
        fight.at(PIANO_STUN, () => { if (e.alive) this.debuff(fight, e, 'daze', this.value('DazeDuration'), { slow: 0.3 }, ['disarm', 'silence', 'noItems']); });
      }
    });
  },
});
define('Scourge', ACTIVE, {
  init() { this.until = 0; },
  cast(fight) {
    this.until = fight.time + this.value('AbilityDuration');
    this.buff(fight, 'resist', this.value('AbilityDuration'), { spiritResist: this.pct('TechResist'), statusResist: this.pct('StatusResistancePercent') });
    fight.cleanse(this.unit, this.pct('StatusResistancePercent'));
  },
  tick(fight, dt) { // a share of each enemy's max health per second while it lasts
    if (fight.time >= this.until || !fight.foes.length) return;
    for (const e of this.near(fight, 'AuraRadius')) fight.damage(this.unit, e, this.pct('MaxHealthPercentAsDPS') * e.stats.maxHealth * npcShare(e) * dt, 'spirit', { events: false });
  },
});
define('Alchemical Fire', ACTIVE, {
  init() { this.start = 0; this.until = 0; },
  cast(fight) { this.start = fight.time; this.until = fight.time + this.value('AbilityDuration'); },
  // damage per second grows by DPSIncrease a 0.5 s tick up to its max (the wiki: the max at about 3 s), half
  // as strong against NPCs
  tick(fight, dt) {
    if (fight.time >= this.until || !fight.foes.length) return;
    const dps = Math.min(this.value('DPSMax'), this.value('DPS') + (this.value('DPSIncrease') / this.value('TickRate')) * (fight.time - this.start));
    for (const e of this.near(fight, 'Radius')) {
      fight.damage(this.unit, e, dps * dt * (e.team === 'hero' ? 1 : 1 - this.pct('NonHeroReductionPercent')), 'spirit', { events: false });
      this.debuff(fight, e, 'shred', 0.25, { bulletResist: this.pct('BulletArmorReduction') });
    }
  },
});
define('Torment Pulse', {
  // every 1.4 s, spirit damage to the closest two enemies that are awake (it skips sleepers: the wiki, Mar 6
  // 2026)
  tick(fight) {
    if (!fight.foes.length || !this.fire()) return;
    for (const e of this.near(fight, 'DamagePulseRadius').filter((u) => !u.has('sleep')).slice(0, 2)) fight.damage(this.unit, e, this.value('DamagePulseAmount'), 'spirit', { proc: true });
  },
});
// ===== VOID, STEALTH AND ESCAPES =====
// Ethereal Shift: when low, a few seconds where nothing can touch the hero (nor can it act), then spirit,
// spirit resist and speed.
define('Ethereal Shift', ACTIVE, hurtActive(0.35, function (fight) {
  const d = this.value('AbilityDuration');
  this.buff(fight, 'void', d, { damageTaken: -1 }, ['void']);
  fight.at(d, () => this.buff(fight, 'after', this.value('BuffDuration'), { spirit: this.value('BonusSpirit'), spiritResist: this.pct('TechResist'), moveSpeed: this.value('BonusMoveSpeed') }));
}));
// Prism Blast (a legendary): untouchable for a few seconds while lasers burn every enemy around.
define('Prism Blast', ACTIVE, {
  init() { this.until = 0; },
  want(fight) { return fight.foes.length > 0 && (this.hurt < 0.6 || fight.foes.length > 1 || isBoss(fight.foes[0])); },
  cast(fight) { this.until = fight.time + this.value('AbilityDuration'); this.buff(fight, 'void', this.value('AbilityDuration'), { damageTaken: -1 }, ['void']); },
  tick(fight, dt) { // the beams reach 30 m from the hero (x ability range)
    if (fight.time < this.until && fight.foes.length) for (const e of fight.near(PRISM_REACH * this.unit.range - fight.distance(this.unit, fight.foes[0]))) fight.damage(this.unit, e, this.value('DPS') * dt, 'spirit', { events: false });
  },
});
// Magic Carpet: when low, the hero flies off for a while: nothing can hit it and it can't shoot;
// out-of-combat regen starts. It
// comes back once healed to 70% or when the carpet's time is up.
define('Magic Carpet', ACTIVE, hurtActive(0.3, function (fight) {
  fight.at(this.value('SummonDuration'), () => { if (this.unit.alive) this.buff(fight, 'carpet', this.value('AbilityDuration'), {}, ['untargetable', 'hold', 'airborne']); });
}), { tick(fight) { if (this.hurt >= 0.7) fight.removeStatus(this.unit, `${this.name}:carpet`); } });
// Shadow Weave: when low, the hero goes invisible and lies low for a moment, then strikes out of stealth with
// an Ambush buff: weapon damage and
// spirit power, full after AmbushBuildUpDuration in stealth and that share of it before (the Nov 2026 patch:
// it was fire rate, spirit and melee).
define('Shadow Weave', ACTIVE, hurtActive(0.4, function (fight) {
  this.stealthAt = fight.time;
  this.buff(fight, 'stealth', this.value('AbilityDuration'), {}, ['invisible'], { breakOnAttack: true });
  this.buff(fight, 'lowl', Math.min(LIE_LOW, this.value('AbilityDuration')), {}, ['hold']);
}), {
  on(event, fight, p) {
    if (event === 'unstealth' && this.mine(p.source) && p.ended.includes(`${this.name}:stealth`)) {
      const share = Math.min(1, (fight.time - (this.stealthAt ?? fight.time)) / (this.value('AmbushBuildUpDuration') || 1e-9));
      this.buff(fight, 'ambush', this.value('AmbushDuration'), { weaponDamage: share * this.pct('AmbushBonusWeaponDamage'), spirit: share * this.value('AmbushBonusTechPower') });
    }
  },
});
// Unstable Concoction (a legendary): a huge buff, then the hero explodes (damage from its max health, a stun)
// and is left at
// CONCOCTION_LEFT of its max health instead of dying (it was 1 health). Used whenever enemies are in range.
define('Unstable Concoction', ACTIVE, {
  want(fight) { return this.near(fight, 'Radius').length > 0; },
  cast(fight) {
    const bonus = this.value('BonusHealth');
    const d = this.value('AbilityDuration');
    this.unit.addMaxHealth(bonus);
    this.buff(fight, 'concoction', d, { moveSpeed: this.value('BonusMoveSpeed'), spirit: this.value('TechPower'), weaponDamage: this.pct('BaseAttackDamagePercent') }, ['unstoppable']);
    fight.at(d, () => {
      if (!this.unit.alive) return;
      const damage = this.pct('MaxHPDamage') * this.maxHealth;
      for (const e of fight.foes.length ? this.near(fight, 'Radius') : []) { fight.damage(this.unit, e, damage, 'spirit'); this.debuff(fight, e, 'stun', this.value('StunDuration'), {}, ['stun']); }
      this.unit.addMaxHealth(-bonus);
      this.unit.health = this.unit.stats.maxHealth * CONCOCTION_LEFT;
    });
  },
});
// ===== COOLDOWNS AND CHARGES =====
// Refresher: every ability's cooldown and charges back (the wiki: abilities, not items).
define('Refresher', ACTIVE, {
  want(fight) { return fight.foes.length > 0 && this.unit.abilities.filter((a) => a.cdLeft > 0).length >= 2; },
  cast() { for (const a of this.unit.abilities) a.refresh(); },
});
// Recharging Rush: 200 weapon damage (bullets or melee) within a few seconds gives every charged ability (the
// wiki gives it charges, even 1) a charge back.
define('Recharging Rush', {
  on(event, fight, p) {
    if (!weaponHit(this, event, p)) return;
    if (this.windowed(fight, 'dealt', p.dealt, this.value('DamageWindow')) >= this.value('DamageThreshold') && this.fire()) {
      this.clearWindow('dealt');
      for (const a of this.unit.abilities.filter((ab) => ab.charged || ab.maxCharges > 1)) a.charges += 1;
    }
  },
});

module.exports = {  };
