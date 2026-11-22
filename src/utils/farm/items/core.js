// The Item class, the FX table every Item effect is registered on, and the helpers the effects share.
const { MIN_COOLDOWN } = require('../ability');
const { isHeadshot } = require('../engine');

// Effects that take a share of an enemy's max health are weaker against NPCs: half against camp creeps (the
// wiki's own DotMultiplerTroopers 0.5 for Toxic
// Bullets), and far less against bosses. the boss share is a guess, so a 13,000 health Mid-Boss doesn't lose
// a quarter of it to one item.
const BOSS_HEALTH = 3000;
const isBoss = (unit) => unit.stats.maxHealth > BOSS_HEALTH;
const npcShare = (target) => (isBoss(target) ? 0.15 : 0.5);
// Monster Rounds' "+X% weapon damage vs. NPCs" also reaches the hero's summons (the wiki's list: Graves'
// Deadheads and Ghouls, McGinnis' turrets); a rival hero takes none of it.
const summonScale = (unit, target) => (target.team === 'hero' ? 1 : 1 + (unit.stats.npcWeapon ?? 0));
const ACTIVE_RELOAD_CHANCE = 0.7;
// placeholders for what the cards don't say: how long Shadow Weave lies low before striking,
// Shrink Ray's evasion. Not in our copy of the legendaries' cards (deadlock-api.com has them, Oct 22):
// Mystical Piano's 2 s stun,
// Prism Blast's 30 m beam.
const PARRY_COOLDOWN = 4.5; // the wiki's Parry page: a missed parry waits 4.5 s (Rebuttal's -1.75 makes it 2.75)
const LIE_LOW = 4;
const SHRINK_EVASION = 0.2;
const PIANO_STUN = 6; // 2 s -> 6 s (three times as long, to make it viable)
const PRISM_REACH = 30;
// Unstable Concoction leaves the hero at this share of max health (it left 1 health and was useless)
const CONCOCTION_LEFT = 0.5;
// durations the hero's duration bonus doesn't stretch (timers, not effects)
const KEEP = new Set(['ImmunityDuration', 'BuildUpDuration', 'DamageThresholdDuration', 'InvisFadeToDuration', 'SummonDuration', 'DelayDuration', 'ShrinkDuration']);
const num = (v) => (typeof v === 'number' ? v : parseFloat(v) || 0);
class Item {
  constructor(card, unit) {
    this.card = card;
    this.unit = unit;
    this.name = card.Name;
    this.cdLeft = 0;
    this.procLeft = 0; // a second cooldown, for items with a proc and an active (Capacitor) or a per-proc timer
    this.imbueSlot = null; // the ability slot it is imbued into (imbue items; buildHero sets it)
    this.dots = []; // damage over time this item put on enemies: { target, until, perSecond, ofCurrent }
    this.entries = {};
    this.infos = Object.keys(card).filter((k) => k.startsWith('Info')).map((k) => card[k]).filter((i) => i.Type !== 'Innate');
    for (const info of this.infos) for (const e of [...info.Main, ...info.Alt]) this.entries[e.Key] ??= e;
    for (const [k, e] of Object.entries(card.Other || {})) this.entries[k] ??= e;
    this.init?.(); // per-item state (maps, lists) is made here, never on the shared prototype
  }

  // A number from the card with its scaling: x spirit power, or per boon (hero level); a duration also by the
  // hero's duration bonus.
  value(key) {
    const e = this.entries[key];
    if (!e) return 0;
    let v = num(e.Value);
    let spirit = 0;
    for (const sc of [].concat(e.Scale ?? [])) {
      if (sc.Type === 'spirit') spirit += sc.Value * (this.unit.stats.spirit + this.unit.mod('spirit') * (this.unit.stats.spiritMult ?? 1));
      else if (sc.Type === 'power_increase') v += sc.Value * (this.unit.boons || 0);
    }
    v += spirit;
    // the share of a damage number that is spirit power (the Damage Breakdown's lines)
    if (spirit || /Damage/.test(key)) this.sShare = v > 0 ? spirit / v : 0;
    if (key.endsWith('Duration') && !KEEP.has(key)) v *= this.unit.stat('durationMult');
    return v;
  }
  innate(key) {
    const line = Object.entries(this.card).filter(([k, i]) => k.startsWith('Info') && i.Type === 'Innate').flatMap(([, i]) => [...i.Main, ...i.Alt]).find((s) => s.Key === key);
    return num(line?.Value);
  }

  pct(key) { return this.value(key) / 100; }
  // The cooldown of the card's active, or of its passive proc; less item cooldown reduction (Transcendent Cooldown).
  cd(kind) {
    const info = kind === 'active' ? this.infos.find((i) => i.Type === 'Active' && i.Cooldown) : this.infos.find((i) => i.Type !== 'Active' && i.Cooldown);
    // a charge-up item's timer is its charge-up (Mercurial Magnum 14 s; its data's AbilityCooldown says 15)
    const base = info?.Cooldown ?? this.infos.find((i) => i.Cooldown)?.Cooldown ?? this.infos.find((i) => i.ChargeUp)?.ChargeUp ?? this.value('AbilityCooldown');
    // not a charge-up item (the wiki); cdScale: Paradox's Time Capsule
    return (this.cdScale ?? 1) * (this.infos.some((i) => i.ChargeUp) ? base : base * Math.max(MIN_COOLDOWN, 1 - this.unit.stat('itemCdr')));
  }
  get cooldown() { return this.cd(this.active ? 'active' : 'proc'); }
  get active() { return false; }
  get imbue() { return null; }
  get maxHealth() { return this.unit.stats.maxHealth; }
  get hurt() { return this.unit.health / this.maxHealth; }
  get imbued() { return this.unit.abilities.find((a) => a.slot === this.imbueSlot); } // the ability it is imbued into
  fromImbued(p) { return !!p.opts?.ability && p.opts.ability === this.imbued; }

  ready() { return this.cdLeft <= 0 && !this.unit.cantAct; }
  // Uses a proc: true if it was ready (its cooldown starts).
  fire() { if (this.cdLeft > 0) return false; this.cdLeft = this.cooldown; return true; }
  // The same for the second timer (procLeft), with the passive's own cooldown.
  proc() { if (this.procLeft > 0) return false; this.procLeft = this.cd('proc'); return true; }
  want(fight) { return fight.foes.length > 0; }
  cast() {}
  on() {}
  tick() {}
  dynamicMods() { return null; }
  weaponBonus() { return 0; }
  meleeBonus() { return 0; }
  wantsMelee() { return false; }
  shotOpts() { return {}; }

  buff(fight, id, duration, mods, tags = [], extra = {}) { fight.addStatus(this.unit, { id: `${this.name}:${id}`, duration, mods, tags, ...extra }); }
  debuff(fight, target, id, duration, mods = {}, tags = []) { fight.addStatus(target, { id: `${this.name}:${id}`, duration, mods, tags, debuff: true }); }
  slow(fight, target, share, duration) { this.debuff(fight, target, 'slow', duration, { slow: share }); }
  barrier(fight, amount, duration, mods = {}) { fight.addStatus(this.unit, { id: `${this.name}:barrier`, duration, barrier: amount, mods }); }
  regen(fight, perSecond, duration) { fight.regen(this.unit, `${this.name}:regen`, perSecond, duration); }
  headshot(fight, p) { return isHeadshot(fight, this.unit, p); } // the shot's own roll (engine.js)
  mine(source) { return source === this.unit; }
  // True while `unit` carries this item's status `id` (unit.has() checks tags, not ids).
  marked(unit, id) { return unit.statuses.some((st) => st.id === `${this.name}:${id}`); }
  // The enemies within the card's radius `key` (grown by ability range).
  near(fight, key) { return fight.near(this.value(key) * this.unit.range); }
  // The enemy that matters most: a boss or the one with the most health.
  biggest(fight) { return fight.foes.reduce((best, e) => (!best || e.health > best.health ? e : best), null); }

  // Damage over time on an enemy (spirit damage, never kills when `nonLethal`).
  dot(fight, target, perSecond, seconds, { ofCurrent = false, nonLethal = false } = {}) {
    this.dots = this.dots.filter((d) => d.target !== target);
    this.dots.push({ target, until: fight.time + seconds, perSecond, ofCurrent, nonLethal });
  }

  tickDots(fight, dt) {
    this.dots = this.dots.filter((d) => d.until > fight.time && d.target.alive);
    for (const d of this.dots) {
      let amount = (d.ofCurrent ? d.target.health * d.perSecond : d.perSecond) * dt;
      if (d.nonLethal) amount = Math.min(amount, d.target.health - 1);
      if (amount > 0) fight.damage(this.unit, d.target, amount, 'spirit', { events: false });
    }
  }

  // A running total of `amount`s over the last `seconds` under `key` (damage taken or dealt in a window).
  windowed(fight, key, amount, seconds) {
    const list = (this.windows ??= {})[key] = (this.windows[key] ?? []).filter(([t]) => fight.time - t <= seconds);
    list.push([fight.time, amount]);
    return list.reduce((s, [, a]) => s + a, 0);
  }
  clearWindow(key) { if (this.windows) this.windows[key] = []; }
}
const FX = {};
// An item's hooks, from one or more parts (later parts win); getters are kept as getters.
const define = (names, ...parts) => {
  for (const name of [].concat(names)) {
    FX[name] = class extends Item {};
    for (const part of parts) Object.defineProperties(FX[name].prototype, Object.getOwnPropertyDescriptors(part));
  }
};
const bulletHit = (item, event, { source }) => event === 'bulletHit' && item.mine(source);
const spiritHit = (item, event, { source, type }) => event === 'damage' && item.mine(source) && type === 'spirit';
// a bullet or a melee (the wiki: Spirit Shredder, Stalker, Recharging Rush)
const weaponHit = (item, event, p) => (event === 'bulletHit' || event === 'melee') && item.mine(p.source);
// an enemy hit about to land on the holder
const hitOnMe = (item, event, p) => event === 'attacked' && p.target === item.unit;
const castByMe = (item, event, p) => event === 'cast' && item.mine(p.source);
// A fire rate slow: a rival hero's gun fires slower; a farm enemy hits once a second, so it deals that much less.
const fireSlow = (e, share) => ({ [e.team === 'hero' ? 'fireRate' : 'damageDealt']: -share });
const ACTIVE = { get active() { return true; } };

module.exports = {
  isBoss, npcShare, summonScale, ACTIVE_RELOAD_CHANCE, PARRY_COOLDOWN, LIE_LOW, SHRINK_EVASION, PIANO_STUN,
  PRISM_REACH, CONCOCTION_LEFT, num, Item, FX, define, bulletHit, spiritHit, weaponHit, hitOnMe, castByMe,
  fireSlow, ACTIVE,
};
