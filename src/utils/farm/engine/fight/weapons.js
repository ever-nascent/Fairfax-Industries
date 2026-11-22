'use strict';
// A unit's own attacks: shots, falloff, weapon bonuses, firing, reloading and melee.
const {
  DT, DUEL, ECHO, HELPLESS, MELEE, PRECISION, headshotChance, missChance, overflow, pelletChance, slowed,
} = require('../units');

// Methods of Fight. fight.js adds them to the class.
module.exports = {
  // Weapon damage of one shot at a target's distance (linear falloff between the wiki's start and end range,
  // which items with attack range push out).
  shotDamage(hero, target) {
    const s = hero.stats;
    return (s.bulletDamage + hero.mod('bulletDamage')) * s.pellets * (1 + this.weaponBonus(hero, target)) * this.falloffScale(hero, target);
  },

  // The share of a shot's damage that survives the distance to `target` (1 up close). Headshot Booster's
  // bonus is scaled by it too (the wiki).
  falloffScale(hero, target) {
    const s = hero.stats;
    const f = s.falloff;
    const far = 1 + (s.attackRange ?? 0) + overflow(hero) * PRECISION.range; // + overflowing Precision
    const d = this.distance(hero, target);
    return d <= f.start * far ? f.startScale
      : d >= f.end * far ? f.endScale : f.startScale + (f.endScale - f.startScale) * ((d - f.start * far) / ((f.end - f.start) * far));
  },

  // The hero's bonus Weapon Damage against `target` (0.2 = +20%): its stat, buffs, and items' distance,
  // target health, build-up... bonuses.
  weaponBonus(hero, target) {
    // Monster Rounds' "vs. NPCs" damage does nothing to a rival hero
    const npcOnly = target.team === 'hero' ? hero.stats.npcWeapon ?? 0 : 0;
    return hero.stats.weaponDamageMult - 1 - npcOnly + hero.mod('weaponDamage') + hero.items.reduce((sum, it) => sum + it.weaponBonus(this, target), 0);
  },

  // `front` is the enemy in front; while a status carries `spread` (Bullet Dance: its radius in metres) every
  // shot goes to any enemy that close to the
  // front one (the wiki: 1 target per shot), and `perfect` (the same status) means a shot at a hero can't miss.
  fireWeapon(hero, front) {
    const w = hero.weapon;
    const dance = hero.statuses.find((s) => s.spread);
    if (w.reloadLeft > 0) {
      w.reloadLeft -= DT * (1 + hero.mod('reloadSpeed'));
      if (w.reloadLeft <= 0) { w.clip = hero.stats.clip; this.emit('reloadEnd', { source: hero }); }
      return;
    }
    if (this.time < hero.busyUntil) return; // mid-swing
    w.charge += hero.fireRateNow() * (1 - slowed(hero)) * DT;
    const infinite = hero.has('infiniteClip');
    while (w.charge >= 1 && (w.clip > 0 || infinite) && front.alive) {
      w.charge -= 1;
      if (!infinite) w.clip -= 1;
      const pool = dance ? this.near(dance.spread).filter((e) => e.alive) : [];
      const target = pool.length ? pool[Math.floor(this.rng() * pool.length)] : front;
      // every bullet fired, hit or miss (Restorative Shot's cooldown starts here)
      this.emit('shot', { source: hero, target });
      const pellets = hero.stats.pellets;
      // a missed shot (MISS)
      if ((pellets === 1 || target.team === 'hero') && !hero.has('perfect') && this.rng() < missChance(hero, target)) continue;
      // a shot at a hero is an attack it may parry or soften (a duel)
      const opts = target.team === 'hero' ? { attack: true } : {};
      if (pellets > 1) { // a shotgun: how many of its pellets land
        const miss = 1 - pelletChance(this.distance(hero, target), hero.stat('precision'));
        // pellets that can't miss (Rat King: one of his two, the wiki)
        let landed = Math.min(pellets, hero.stats.surePellets ?? 0);
        for (let i = landed; i < pellets; i++) if (!(this.rng() < miss)) landed++;
        if (!landed) continue;
        opts.landed = landed / pellets; // build-up items scale with it (items.js)
      }
      // one item's "no" never undoes another's "yes"
      for (const it of hero.items) for (const [k, v] of Object.entries(it.shotOpts(this, target))) opts[k] ||= v;
      // one roll per shot, a shotgun's pellets share it (same average); per pellet if it matters
      opts.headshot = this.rng() < headshotChance(hero);
      const shot = this.shotDamage(hero, target) * (opts.landed ?? 1) * (opts.headshot ? 1 + hero.stats.headshotBonus : 1);
      const dealt = this.damage(hero, target, shot, 'bullet', opts);
      // Sinclair's Spectral Assistant, lent in /farm descend: every shot that lands is followed by one at
      // `echo` of its damage
      if (dealt > 0 && hero.echo && target.alive) this.as(ECHO, () => this.damage(hero, target, shot * hero.echo, 'bullet', { events: false }));
    }
    if (w.clip <= 0 && !infinite) this.reload(hero);
  },

  reload(hero) {
    hero.weapon.reloadLeft = hero.stats.reload;
    hero.weapon.charge = 0;
    this.log.push({ t: +this.time.toFixed(1), who: hero.name, reload: true });
    this.emit('reloadStart', { source: hero });
  },

  // Melee: only with a reason: the front enemy can't hit back, the gun is reloading anyway, or an item or
  // ability wants a swing.
  wantMelee(hero, target) {
    return this.time >= hero.meleeAt && (HELPLESS.some((t) => target.has(t)) || hero.weapon.reloadLeft > 0
      || hero.items.some((it) => it.wantsMelee(this, target)) || hero.abilities.some((a) => a.wantsMelee?.(this, target)));
  },

  // A light or heavy melee at `target`. The automatic farming swing is heavy; abilities may request a light one.
  melee(hero, target, kind = 'heavy') {
    kind = kind === 'light' ? 'light' : 'heavy';
    hero.meleeAt = this.time + MELEE.every;
    if (!(hero.weapon.reloadLeft > 0)) hero.busyUntil = this.time + MELEE.busy;
    hero.close = target;
    hero.closeUntil = this.time + MELEE.closeFor;
    const bonus = hero.items.reduce((sum, it) => sum + it.meleeBonus(this, target), 0);
    const amount = (hero.stats[kind === 'light' ? 'lightMelee' : 'heavyMelee'] ?? 0) * (1 + hero.stat('meleeDamage') + bonus);
    const opts = { melee: true, meleeType: kind };
    // Rival heavy melees can be parried. This is intentionally only for duels:
    // NPCs have their own Rebuttal behaviour and never choose a parry.
    if (kind === 'heavy' && hero.team === 'hero' && target.team === 'hero' && this.time >= (target.parryAt ?? 0)
      // noParry: the Soul Urn's carrier can't parry (the wiki)
      && !target.cantAct && !target.has('stun') && !target.has('blind') && !target.stats.noParry) {
      // + Precision, more past full
      const chance = Math.min(PRECISION.maxParry, (target.items.some((it) => it.name === 'Rebuttal') ? DUEL.parryWithRebuttal : DUEL.parryChance) + (target.stat('precision') - PRECISION.base) / 100 + overflow(target) * PRECISION.parry);
      if (this.rng() < chance) {
        opts.dodged = true;
        this.log.push({ t: +this.time.toFixed(1), who: target.name, target: hero.name, parry: true });
        this.cc(hero, { id: 'duel-parry', duration: DUEL.parryStun, tags: ['stun'] });
        return;
      }
      target.parryAt = this.time + DUEL.parryMissCooldown;
    }
    // a whiffed swing (MISS): the time is spent, nothing lands, no melee procs
    if (this.rng() < missChance(hero, target)) return;
    const dealt = this.damage(hero, target, amount, 'melee', opts);
    if (!opts.dodged) {
      this.log.push({ t: +this.time.toFixed(1), who: hero.name, what: `${kind === 'light' ? 'Light' : 'Heavy'} Melee`, target: target.name, melee: true });
      this.emit('melee', { source: hero, target, amount, dealt, kind });
    }
  },
};
