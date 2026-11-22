'use strict';
// Damage in a fight: who takes what, events fired on hits, Plot Armor, Rejuvs, and enemies made of parts.
const {
  BULLET_LIFESTEAL_VS_NPC, DUEL, OWN_EVENTS, PLOT_ARMOR, REJUV_DELAY, SPIRIT_LIFESTEAL_VS_NPC, VENOM, clamp,
  guarded, statusName, capital,
} = require('../units');

// Methods of Fight. fight.js adds them to the class.
module.exports = {
  // Health a hero's own ability or item cost it (pure, not through damage()): counted on the breakdown's
  // Enemy Damage page.
  selfDamage(unit, sourceName, amount) {
    if (!(amount > 0)) return;
    const moveTotals = this.self.get(unit) ?? this.self.set(unit, new Map()).get(unit);
    moveTotals.set(sourceName, (moveTotals.get(sourceName) || 0) + amount);
  },

  // Every hero in the fight hears an event, each through its own view. A hero's own actions (OWN_EVENTS) are
  // heard by that hero only.
  emit(event, payload) {
    // a blast's source is an NPC: its target hears it
    const only = !OWN_EVENTS.has(event) ? null : this.views.has(payload.source) ? payload.source : payload.target;
    for (const [hero, view] of this.views) {
      if (only && hero !== only) continue;
      if (event === 'attacked') { // a reactive active can dodge before Bloodletting or other hit reactions
        for (const heldItem of hero.items) if (heldItem.active) view.as(
          heldItem,
          () => heldItem.on(event, view, payload),
        );
        if (payload.opts.dodged) return;
      }
      for (const ability of hero.abilities) view.as(ability, () => ability.on(event, view, payload));
      for (const heldItem of hero.items) {
        // procs saved for a bigger shot (Paradox's Kinetic Carbine)
        if ((event === 'shot' || event === 'bulletHit') && hero.heldProcs?.has(heldItem.name)) continue;
        if (event !== 'attacked' || !heldItem.active) view.as(heldItem, () => heldItem.on(event, view, payload));
      }
    }
  },

  // A status may carry a `barrier` (damage it soaks before health; `raw: true` = it ignores its owner's resists).
  // The one place damage happens. type: 'bullet' | 'spirit' | 'melee' (only melee resist takes it down) |
  // 'true' (no resist takes anything off it: the Patron's
  // blast). opts.events = false skips the hooks (extra damage that must not trigger itself),
  // opts.keepsStealth marks hits that don't break invisibility,
  // opts.attack / opts.blast mark an enemy's hit and blast (items may parry or soften them first: the
  // 'attacked' hook), opts.ability is the ability
  // that dealt it (set by the engine while one is running).
  damage(source, target, amount, type = 'spirit', options = {}) {
    // (a unit that fled the fight is out of it: the Rift; safeUntil: Plot Armor's moment)
    if (!target.alive || target.fled || options.dodged || guarded(target) || target.safeUntil > this.time) return 0;
    // Adaptive's parry
    if (target.stats.parry
      && source.team === 'hero'
      && (type === 'bullet' || type === 'melee')
      && this.rng() < target.stats.parry) return 0;
    if (source.team === 'hero' && target.team === 'hero' && source !== target) amount *= DUEL.damage; // a duel
    if (source.team === 'hero' && this.casting) options.ability ??= this.casting;
    // the wiki (Close Quarters' page, Oct 28): an ability that scales with melee damage gets 50% of the
    // Weapon Damage bonus (Bebop's Uppercut, Yamato's Flying Slash...)
    if (type === 'melee' && source.team === 'hero' && this.by?.meleeScaled) amount *= Math.max(
      0,
      1 + 0.5 * this.weaponBonus(source, target),
    );
    // a dash-jump's dodge (MOVE.dodge) takes the next attack: both halves of a mixed one (they share opts),
    // never a hit that can't miss
    // an enemy's `accuracy` (0-1, /farm descend's, "hit harder and more accurately") is the share of its hits
    // a dodge or evasion would have taken that land anyway
    const sure = !options.unavoidable
      && source.team === 'enemy'
      && source.stats.accuracy > 0
      && this.rng() < source.stats.accuracy;
    if ((options.attack || options.special)
      && !options.unavoidable
      && !sure
      && this.dashDodge(target)) { options.dodged = true; return 0; }
    // unavoidable (Armor Piercer), noEvade (Lucky Shot's bonus)
    if (type === 'bullet'
      && !options.unavoidable
      && !sure
      && !options.noEvade
      && this.rng() < target.mod('evasion')) return 0;
    // defensive items hear rival melee too; only an `attack` can be parried; after the dodges (Nov 2: Shiv's
    // Bloodletting deferred hits that were then dodged)
    if (options.attack || options.blast || options.special || options.melee) {
      const hit = { source, target, amount, type, opts: options };
      this.emit('attacked', hit);
      amount = hit.amount;
      if (amount <= 0) return 0;
    }
    // Monster Rounds' "vs. NPCs" resist: taken back out of the stack against a rival hero
    const npcOnly = source.team === 'hero' ? target.stats.npcBulletResist ?? 0 : 0;
    const bulletResist = npcOnly ? 1 - (1 - target.stats.bulletResist) / (1 - npcOnly) : target.stats.bulletResist;
    const resist = type === 'true' ? 0 : type === 'melee' ? target.resistNow('meleeResist') : type === 'bullet' ? (options.ignoreBulletResist
      ? 0
      : target.resistNow('bulletResist', bulletResist))
      // temporary resists and shreds multiply with the unit's own too
      : options.ignoreSpiritResist ? 0 : target.resistNow('spiritResist');
    let incoming = amount
      * this.output(source, type, options)
      * (1 - clamp(resist, -1, 0.9))
      * Math.max(0, 1 + target.mod('damageTaken'));
    // Dynamo's Lesson (Descend): the kind the hero studied takes more from it and deals less to it
    if (source.lesson?.kinds.includes(target.kind)) incoming *= 1 + source.lesson.deal;
    else if (target.lesson?.kinds.includes(source.kind)) incoming *= 1 - target.lesson.take;
    if (type === 'bullet') incoming *= Math.max(0, 1 + target.mod('bulletTaken')); // Metal Skin
    // melee resist taken off an enemy (Apollo's Riposte)
    if (type === 'melee') incoming *= Math.max(0, 1 + target.mod('meleeTaken'));
    if (type === 'spirit') {
      // e.g. Escalating Exposure; spiritDealt: the source's own spirit damage boost (Celeste's Radiant
      // Daggers)
      incoming *= (1 + target.mod('spiritAmp'))
        * Math.max(0, 1 + target.mod('spiritTaken'))
        * Math.max(0, 1 + source.mod('spiritDealt'));
    }
    const eased = amount > 0 ? Math.min(1, incoming / amount) : 1; // what the target's resists left of the hit
    for (const status of target.statuses) { // barriers soak damage first
      // an Armor Piercer bullet goes through barriers (the wiki)
      if (!(status.barrier > 0) || incoming <= 0 || options.unavoidable) continue;
      // a raw barrier gets nothing from its owner's resists: it pays for the hit as it was sent (Rat King's
      // Royal Pestments, the wiki)
      const worth = status.raw ? eased : 1;
      const soaked = Math.min(status.barrier * worth, incoming);
      status.barrier -= soaked / worth;
      incoming -= soaked;
    }
    let dealt = Math.min(target.health, incoming);
    // a hit that can't kill (Danny's own; the Rift, where the hero flees instead), Victor's Shocking
    // Reanimation (the wiki), then Cheat Death
    if (dealt >= target.health
      && (options.nonLethal
        || (target.fleeAt && !(target.rejuvs > 0))
        || target.abilities.some((ability) => ability.preventDeath?.(this))
        || target.items.some((heldItem) => heldItem.preventDeath?.(this)))) dealt = Math.max(0, target.health - 1);
    // then Paige's Plot Armor: the hit is turned aside and the hero is back at a quarter of its health (it
    // was 1 health)
    else if (dealt >= target.health && this.plotArmor(target)) {
      dealt = 0;
      target.health = Math.max(target.health, target.stats.maxHealth * PLOT_ARMOR.health);
    }
    target.health -= dealt;
    if (dealt > 0) target.lastHit = this.time;
    if (dealt > 0
      && target.stats.adaptive
      && source.team === 'hero') (target.adapted ??= {})[type] = (target.adapted[type] || 0) + dealt;
    // Undying (/farm descend): cheats death once, back at a share of its health
    if (!target.alive && target.stats.undying && !target.undied) {
      target.undied = true;
      target.health = target.stats.maxHealth * target.stats.undying;
      this.log.push({ t: +this.time.toFixed(1), who: target.name, what: 'Undying', enemy: true, special: true });
    }
    if (!target.alive && target.rejuvs > 0) this.rejuvenate(target);
    this.dealt.set(source, (this.dealt.get(source) || 0) + dealt);
    if (dealt > 0 && this.views.has(source)) { // a hero's damage, by what dealt it
      const sourceName = this.by?.name
        ?? (type === 'melee'
          ? `${options.meleeType === 'light' ? 'Light' : 'Heavy'} Melee`
          : type === 'bullet' ? 'Gun' : 'Other');
      if (!this.breakdown.has(source)) this.breakdown.set(source, new Map());
      const mine = this.breakdown.get(source);
      mine.set(sourceName, (mine.get(sourceName) || 0) + dealt);
      const parts = this.madeOfParts(source, target, type, dealt, options);
      if (parts) {
        if (!this.madeOf.has(source)) this.madeOf.set(source, new Map());
        const sums = this.madeOf.get(source).get(sourceName)
          ?? this.madeOf.get(source).set(sourceName, new Map()).get(sourceName);
        for (const [name, partAmount] of parts) sums.set(name, (sums.get(name) || 0) + partAmount);
      }
    } else if (dealt > 0 && source.team === 'enemy') {
      const sourceName = options.blast
        ? capital(source.stats.blast?.what ?? 'curse')
        : options.attack ? 'Attack' : this.enemyMove ?? 'Other';
      if (!this.taken.has(source)) this.taken.set(source, new Map());
      const theirs = this.taken.get(source);
      theirs.set(sourceName, (theirs.get(sourceName) || 0) + dealt);
    }
    // lifestealOn / spiritLifestealOn: lifesteal against this one target (Apollo's Riposte, Celeste's Light Eater)
    const hero = target.team === 'hero'; // full strength off a rival hero
    if (type === 'bullet' || type === 'melee') {
      const steal = (type === 'bullet' ? source.stat('lifesteal') : 0) + target.mod('lifestealOn');
      if (steal > 0) this.lifesteal(
        source,
        dealt * steal * (hero ? 1 : BULLET_LIFESTEAL_VS_NPC),
        type === 'bullet' ? 'lifesteal' : null,
        target.mod('lifestealOn'),
        'Bullet Lifesteal',
      );
    }
    else if (type === 'spirit') {
      const steal = source.stat('spiritLifesteal') + target.mod('spiritLifestealOn');
      if (steal > 0) this.lifesteal(
        source,
        dealt * steal * (hero ? 1 : SPIRIT_LIFESTEAL_VS_NPC),
        'spiritLifesteal',
        target.mod('spiritLifestealOn'),
        'Spirit Lifesteal',
      );
    }
    // The siege's own sustain (targets.js siegeSustain): it heals for a share of every hit that lands, blasts
    // too (the hero's heal cuts
    // shrink it through heal()'s healAmp), and each hit cuts the hero's healing for a few seconds (a debuff:
    // resist shortens it, a cleanse ends it).
    if (source.team === 'enemy' && dealt > 0) {
      if (source.stats.drain > 0 && source.alive) this.heal(source, dealt * source.stats.drain, 'lifesteal');
      if (source.stats.antiHeal && target.team === 'hero' && target.alive) this.debuff(
        target,
        { id: 'antiheal', duration: source.stats.antiHeal.seconds, mods: { healAmp: -source.stats.antiHeal.cut } },
      );
    }
    for (const status of target.statuses) { // sleepers wake a moment after being hurt
      if (status.wakeOnDamage !== undefined && !options.noWake) status.until = Math.min(
        status.until,
        this.time + status.wakeOnDamage,
      );
    }
    // attacking out of an item's stealth ends it
    if (source.team === 'hero' && !options.keepsStealth && source.statuses.some((status) => status.breakOnAttack)) {
      const ended = source.statuses.filter((status) => status.breakOnAttack);
      source.statuses = source.statuses.filter((status) => !status.breakOnAttack);
      this.emit('unstealth', { source, target, opts: options, ended: ended.map((status) => status.id) });
    }
    if (options.events !== false) {
      const payload = { source, target, amount, dealt, type, opts: options }; // amount = before resist, dealt = after
      this.emit('damage', payload);
      if (type === 'bullet') this.emit('bulletHit', payload);
      // Vyper's poisoned weapon (/farm descend): each hit leaves a poison on the enemy
      if (type === 'bullet' && source.venom && target.team !== 'hero' && target.alive) {
        // (a refresh keeps its tick, or fast bullets would never let it fire)
        this.addStatus(
          target,
          {
            id: 'venom',
            duration: VENOM.seconds,
            debuff: true,
            dot: {
              source,
              perSecond: target.stats.maxHealth * VENOM.share * (target.stats.ccResist ? 0.5 : 1),
              type: 'spirit',
              every: 0.5,
              next: target.statuses.find((status) => status.id === 'venom')?.dot.next ?? this.time + 0.5,
            },
          },
        );
      }
      if (!target.alive) this.emit('kill', payload);
    }
    // a Haunt that goes off as it dies (the Specimen)
    if (!target.alive && target.stats.special?.onDeath && !target.burst) {
      target.burst = true;
      const victim = this.heroes.find((livingHero) => livingHero.alive);
      // a death effect may have its own name (/farm descend's Medic Pack)
      const sourceName = target.stats.special.deathName ?? target.stats.special.name;
      if (victim) {
        this.log.push({
          t: +this.time.toFixed(1),
          who: target.name,
          what: sourceName,
          enemy: true,
          special: true,
          ...(target.stats.special.deathName ? { drop: true } : {}),
        });
        this.asMove(sourceName, () => target.stats.special.onDeath(this, target, victim));
      }
    }
    return dealt;
  },

  // Paige's Plot Armor (/farm descend): the next hit that would kill the hero is turned aside and leaves it
  // at PLOT_ARMOR.health of its health instead, once a run (`plotArmor` on the unit).
  // it waits until the hero has no Rejuv left (a Rejuv takes the death first), then nothing hurts the hero
  // for PLOT_ARMOR.safe s.
  plotArmor(unit) {
    if (!unit.plotArmor || unit.rejuvs > 0) return false;
    unit.plotArmor = false;
    unit.plotUsed = true;
    unit.safeUntil = this.time + PLOT_ARMOR.safe;
    this.log.push({ t: +this.time.toFixed(1), who: unit.name, what: 'Plot Armor' });
    return true;
  },

  // A Rejuv (the Mid-Boss's gift): a hero who dies comes back at full health after 3 s (can't act or be hurt
  // meanwhile); Eternal Gift shortens it.
  rejuvenate(unit) {
    unit.rejuvs -= 1;
    unit.health = unit.stats.maxHealth;
    const cut = Math.max(0, ...unit.items.map((heldItem) => heldItem.respawnCut?.(this) ?? 0));
    this.addStatus(
      unit,
      { id: 'rejuv', duration: REJUV_DELAY * (1 - cut), tags: ['sleep'], mods: { damageTaken: -1 } },
    );
    this.log.push({ t: +this.time.toFixed(1), who: unit.name, what: 'Rejuvenated' });
  },

  // What one hit of a hero's was made of, for the Damage Breakdown: the Gun's bonus weapon damage by item
  // (each adds its share of the bonus on top
  // of the base), and an ability's or item's spirit-scaled part by where the spirit power came from (items,
  // levels, buffs, what a status gave). An
  // estimate: the spirit share is read off the last damage number the ability or item worked out (`sShare`).
  // Returns Map(name -> damage) or null.
  madeOfParts(hero, target, type, dealt, options = {}) {
    const parts = new Map();
    const add = (name, amount) => { if (amount > 1e-9) parts.set(name, (parts.get(name) ?? 0) + amount); };
    const stats = hero.stats;
    if (type === 'bullet' && !this.by) {
      const sheet = stats.weaponBy ?? {};
      let rest = stats.weaponDamageMult - 1 - (target.team === 'hero' ? stats.npcWeapon ?? 0 : 0);
      for (const [name, amount] of Object.entries(sheet)) { add(name, amount); rest -= amount; }
      add('Buffs', rest);
      for (const st of hero.statuses) add(statusName(st), st.mods?.weaponDamage);
      for (const heldItem of hero.items) add(heldItem.name, heldItem.weaponBonus(this, target));
      parts.set('Base', 1);
      // the bonus on top of everything else
      if (options.headshot) {
        let sum = 0;
        for (const amount of parts.values()) sum += amount;
        parts.set('Headshots', sum * stats.headshotBonus);
      }
    } else if (type === 'spirit' && this.by?.sShare > 0) {
      const by = this.by;
      const mult = stats.spiritMult ?? 1;
      let rest = stats.spirit;
      for (const [name, amount] of Object.entries(stats.spiritBy ?? {})) { add(name, amount); rest -= amount; }
      add('Buffs', rest);
      for (const st of hero.statuses) add(statusName(st), (st.mods?.spirit ?? 0) * mult);
      let known = 0;
      for (const amount of parts.values()) known += amount;
      const total = by.spirit ? by.spirit() : stats.spirit + hero.mod('spirit') * mult;
      add('Other', total - known);
      known = Math.max(known, total);
      for (const [name, amount] of parts) parts.set(name, (dealt * by.sShare * amount) / known);
      parts.set('Base', dealt * (1 - by.sShare));
      return parts;
    // a melee hit or a flat one of an ability or item: all base, so the lines add up to its total
    } else return this.by ? new Map([['Base', dealt]]) : null;
    let total = 0;
    for (const amount of parts.values()) total += amount;
    for (const [name, amount] of parts) parts.set(name, (dealt * amount) / total);
    return parts;
  },
};
