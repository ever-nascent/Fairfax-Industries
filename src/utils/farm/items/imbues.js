// Imbue Items, and building a hero's Items for a fight.
const { SPIRIT_LIFESTEAL_VS_NPC } = require('../engine');
const { ACTIVE, FX, bulletHit, castByMe, define, num } = require('./core');
const { REVERB_SLOW } = require('./defense');

// ===== IMBUES (the member picks the ability; `imbue` is what it adds to it) =====
define('Mystic Expansion', { get imbue() { return { range: this.pct('TechRangeMultiplier') }; } });
define('Compress Cooldown', { get imbue() { return { cdr: this.pct('CooldownReduction') }; } });
define('Duration Extender', { get imbue() { return { duration: this.pct('BonusAbilityDurationPercent') }; } });
// Omnicharge Signet (a legendary): +4 charges for a charged ability, +2 for one without (which then counts as
// charged); not an ultimate (the wiki).
define(
  'Omnicharge Signet',
  { get imbue() {
    return { charges: this.value('BonusAbilityCharges'), chargesNonCharge: this.value('BonusAbilityChargesNonCharge') };
  } },
);
// Surge of Power: spirit power for the ability, and using it gives fire rate and speed.
define('Surge of Power', {
  get imbue() { return { spirit: this.value('ImbuedTechPower') }; },
  on(event, fight, payload) {
    if (castByMe(this, event, payload)
      && payload.ability
      && payload.ability === this.imbued
      && this.fire()) this.buff(
        fight,
        'surge',
        this.value('MovementSpeedBonusDuration'),
        { fireRate: this.pct('FireRateBonus'), moveSpeed: this.value('BonusMoveSpeed') },
      );
  },
});
// Ballistic Enchantment: range for the ability; each enemy it hits while the buff lasts gives weapon damage:
// a rival hero 20%, an NPC 5% (up to 8 NPCs).
define('Ballistic Enchantment', {
  init() { this.hit = new Set(); },
  get imbue() { return { range: this.pct('TechRangeMultiplier') }; },
  on(event, fight, payload) {
    if (event !== 'damage' || !this.mine(payload.source) || !this.fromImbued(payload)) return;
    if (!this.marked(this.unit, 'ballistic')) this.hit.clear();
    this.hit.add(payload.target);
    const heroes = [...this.hit].filter((hitUnit) => hitUnit.team === 'hero').length;
    const npcs = Math.min(this.value('NonHeroStackLimit'), this.hit.size - heroes);
    this.buff(
      fight,
      'ballistic',
      this.value('AbilityDuration'),
      { weaponDamage: heroes * this.pct('WeaponPowerPerStack') + npcs * this.pct('WeaponPowerPerStackNonHero') },
    );
  },
});
// Quicksilver Reload / Mercurial Magnum: charged up over time, the imbued ability reloads the gun, gives fire
// rate and hits for extra spirit damage;
// Mercurial Magnum's bullets also deal spirit damage until the next reload. The fire rate lasts a fixed 12 s
// (the wiki: ability duration doesn't stretch
// it), and the extra damage only goes on the hit of the cast that used the charge (a cast while it is still
// charging adds nothing).
const quicksilver = {
  init() { this.armed = false; this.magnum = false; },
  on(event, fight, payload) {
    // Mercurial Magnum's bullets: after any imbued cast, charged or not (the wiki)
    if (castByMe(this, event, payload) && payload.ability && payload.ability === this.imbued) {
      this.armed = false;
      this.magnum = !!this.entries.BulletsBonusMagicDamage;
    }
    if (castByMe(this, event, payload) && payload.ability && payload.ability === this.imbued && this.fire()) {
      const weapon = this.unit.weapon;
      weapon.clip = this.unit.stats.clip; weapon.reloadLeft = 0;
      this.buff(fight, 'quick', num(this.entries.BuffDuration.Value), { fireRate: this.pct('BonusFireRate') });
      this.armed = true;
    }
    if (event === 'damage' && this.mine(payload.source) && this.armed && this.fromImbued(payload)) {
      this.armed = false;
      fight.damage(this.unit, payload.target, this.value('Damage'), 'spirit', { proc: true });
    }
    // Mercurial Magnum's bullets: 20% (+0.38% x spirit) of the gun's base bullet damage as spirit damage,
    // each pellet that landed (the game's
    // tooltip: "+20% Base Bullet Damage"; Oct 28, his report "Merc Mag is BROKEN": it was a flat 20 (+0.38 x
    // spirit) a bullet, several times too much)
    // landed: the share of the pellets
    if (bulletHit(this, event, payload) && this.magnum) fight.damage(
      this.unit,
      payload.target,
      (this.unit.stats.bulletDamage
        * (this.unit.stats.pellets ?? 1)
        * (payload.opts?.landed ?? 1)
        * this.value('BulletsBonusMagicDamage')) / 100,
      'spirit',
      { proc: true },
    );
    if (event === 'reloadStart' && this.mine(payload.source)) this.magnum = false;
  },
};
define(['Quicksilver Reload', 'Mercurial Magnum'], quicksilver);
// Echo Shard: resets the imbued non-ultimate ability's cooldown (a charged one gets one charge back); its own
// cooldown is 30 s plus that ability's (the wiki).
define('Echo Shard', ACTIVE, {
  get cooldown() { return this.cd('active') + (this.imbued?.cooldown ?? 0); },
  want(fight) {
    const imbuedAbility = this.imbued;
    return fight.foes.length > 0
      && !!imbuedAbility
      && !imbuedAbility.ultimate
      && (imbuedAbility.maxCharges > 1 ? imbuedAbility.charges < imbuedAbility.maxCharges : imbuedAbility.cdLeft > 5);
  },
  cast() {
    const imbuedAbility = this.imbued;
    if (imbuedAbility.maxCharges > 1) imbuedAbility.charges += 1; else {
      imbuedAbility.cdLeft = 0;
      imbuedAbility.gapLeft = 0;
    }
  },
});
// Mystic Reverb: the imbued ability's spirit and weapon damage (not melee or pure damage) heals 22% (stacking
// with spirit lifesteal multiplicatively;
// the reverb too: the wiki), and its first hit echoes 3 s later onto the enemies near: 50% of that hit before
// resists, and a slow.
const reverbHeal = (heldItem, fight, payload) =>
  fight.heal(
    heldItem.unit,
    payload.dealt
      * heldItem.pct('ImbueAbilityLifesteal')
      * (1 - heldItem.unit.stat('spiritLifesteal'))
      * (payload.target.team === 'hero' ? 1 : SPIRIT_LIFESTEAL_VS_NPC),
    'lifesteal',
  );
define('Mystic Reverb', {
  on(event, fight, payload) {
    if (event !== 'damage'
      || !this.mine(payload.source)
      || !this.fromImbued(payload)
      || payload.opts.reverb
      || payload.type === 'melee'
      || payload.type === 'true') return;
    reverbHeal(this, fight, payload);
    if (!this.fire()) return;
    const echo = payload.amount * this.pct('TechDamagePercent');
    fight.at(this.value('DelayDuration'), () => {
      for (const enemyUnit of fight.foes.length ? this.near(fight, 'Radius') : []) {
        const dealt = fight.damage(this.unit, enemyUnit, echo, 'spirit', { reverb: true, events: false });
        reverbHeal(this, fight, { dealt, target: enemyUnit });
        this.slow(fight, enemyUnit, this.pct('MovementSpeedSlow'), REVERB_SLOW);
      }
    });
  },
});
// Frostbite Charm (a legendary): cooldown and spirit power for the ability; its hits freeze and add damage
// (each enemy at most every 10 s).
define('Frostbite Charm', {
  init() { this.frozen = new Map(); },
  get imbue() { return { cdr: this.pct('ImbuedCooldownReduction'), spirit: this.value('ImbuedTechPower') }; },
  on(event, fight, payload) {
    if (event !== 'damage'
      || !this.mine(payload.source)
      || !this.fromImbued(payload)
      || !payload.target.alive
      || (this.frozen.get(payload.target) ?? -Infinity) > fight.time) return;
    this.frozen.set(payload.target, fight.time + this.cooldown);
    this.debuff(fight, payload.target, 'freeze', this.value('FreezeDuration'), {}, ['stun']);
    fight.damage(this.unit, payload.target, this.value('Damage'), 'spirit', { proc: true });
  },
});
// Items with an imbue: buying one asks which ability.
const IMBUES = Object
  .keys(FX)
  .filter((name) => Object.getOwnPropertyDescriptor(FX[name].prototype, 'imbue')
    || ['Quicksilver Reload', 'Mercurial Magnum', 'Echo Shard', 'Mystic Reverb'].includes(name));
// The item objects for a hero (an item without effects of its own is just stats and needs none). `cards` are
// the cards it fights with
// (stats.js cardFor: a corrupted one has its bonuses); `imbues` = { item name: ability slot }.
const makeItems = (cards, unit, imbues = {}) => cards.filter((card) => FX[card.Name]).map((card) => {
  const heldItem = new FX[card.Name](card, unit);
  if (IMBUES.includes(card.Name)) heldItem.imbueSlot = imbues[card.Name] ?? 1;
  return heldItem;
});
// Imbues that can't go into an ultimate (the wiki: "non-ultimate").
const NO_ULT_IMBUE = new Set(['Echo Shard', 'Omnicharge Signet']);

module.exports = { IMBUES, makeItems, NO_ULT_IMBUE };
