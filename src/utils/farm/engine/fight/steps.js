'use strict';
// The fight's clock: moving, casting, each step of time, summons and Item use.
const {
  ADAPT, ATTACK_EVERY, DEBUFF_CAP, DT, GNAW, HEAL_POOL, HEAL_RATE, MOVE, OUT_OF_COMBAT, SPREAD, STOPS,
  attackRate, dodgeChance, slowed, guarded, enemy,
} = require('../units');

// Methods of Fight. fight.js adds them to the class.
module.exports = {
  // Stamina and moving: a dash-jump whenever a stamina charge is in hand (airborne a moment after), a slide
  // now and then.
  move(hero) {
    const recharge = (hero.stats.staminaCooldown ?? 5)
      * Math.max(0.1, 1 - hero.stat('staminaCdr'))
      / Math.max(0.1, 1 + hero.stat('staminaRegen'))
      / (1 - slowed(hero));
    const max = Math.max(0, Math.floor(hero.stat('stamina')));
    if (hero.stamina < max) {
      hero.staminaCharge += DT / recharge;
      if (hero.staminaCharge >= 1) { hero.stamina++; hero.staminaCharge -= 1; }
    } else { hero.stamina = Math.min(hero.stamina, max); hero.staminaCharge = 0; }
    if (!this.foes.length) return;
    if (hero.stamina >= 1 && this.time >= hero.nextDash) {
      hero.stamina--;
      hero.nextDash = this.time + MOVE.dashGap;
      this.addStatus(hero, { id: 'airborne', duration: MOVE.airTime, tags: ['airborne'] });
      // the dash takes the hero out of the next attack or blast (damage, blasts)
      hero.dodgeUntil = this.time + MOVE.dodge;
      this.emit('dash', { source: hero });
    }
    if (this.time >= hero.nextSlide) {
      hero.nextSlide = this.time + MOVE.slideEvery;
      this.addStatus(
        hero,
        { id: 'sliding', duration: MOVE.slideTime * (1 + hero.stat('slideScale')), tags: ['sliding'] },
      );
      this.emit('slide', { source: hero });
    }
  },

  cast(ability) {
    ability.use();
    if (ability.lockout > 0) {
      ability.unit.lockedUntil = Math.max(ability.unit.lockedUntil, this.time + ability.castDelay + ability.lockout);
      ability.unit.locking = ability;
    }
    this.log.push({ t: +this.time.toFixed(1), who: ability.unit.name, what: ability.name });
    this.emit('cast', { source: ability.unit, ability });
    this.at(ability.castDelay, () => {
      // put to sleep mid-cast: interrupted
      if (ability.unit.alive && !ability.unit.cantAct) this.running(ability, () => ability.cast(this));
    });
  },

  // Runs `fn` with `ability` as the one dealing damage (so its damage is tagged with it: imbues, Lightning
  // Scroll, Mystic Burst...).
  running(ability, action) {
    const before = this.casting;
    this.casting = ability;
    try { this.as(ability, action); } finally { this.casting = before; }
  },

  step() {
    this.time += DT;
    // taken off the queue first: what a delayed effect schedules for "now" runs next step instead of being
    // lost
    const due = this.queue.filter((queued) => queued.t <= this.time);
    this.queue = this.queue.filter((queued) => queued.t > this.time);
    for (const queued of due) queued.fn();
    const units = [...this.heroes, ...this.enemies, ...this.minions];
    for (const unit of units) unit.statuses = unit.statuses.filter((status) => status.until > this.time);
    for (const unit of units.filter((candidate) => candidate.alive)) {
      unit.shatter?.(); // a hero's Fragile Items break once it is nearly dead (hero.js)
      if (unit.team === 'hero') unit.healPool = Math.min(
        unit.stats.maxHealth * HEAL_POOL,
        unit.healPool + unit.stats.maxHealth * HEAL_RATE * DT,
      );
      this.heal(unit, (unit.stats.healthRegen || 0) * DT, 'constant');
      // Adaptive: resist against what has been hurting it
      if (unit.stats.adaptive && this.time >= (unit.adaptAt ??= this.time + ADAPT.every)) {
        unit.adaptAt = this.time + ADAPT.every;
        const [type] = Object
          .entries(unit.adapted ?? {})
          .filter(([damageType]) => ['bullet', 'spirit', 'melee'].includes(damageType))
          .sort((left, right) => right[1] - left[1])[0] ?? [];
        unit.adapted = {};
        if (type) {
          const way = Math.floor(this.rng() * 3);
          if (way === 0) {
            const key = `${type}Resist`;
            unit.stats[key] = Math.min(ADAPT.resist, (unit.stats[key] ?? 0) + ADAPT.step);
          }
          else if (way === 1) unit.stats.parry = Math.min(ADAPT.parry, (unit.stats.parry ?? 0) + ADAPT.step);
          else unit.stats.damageDealt = Math.min(ADAPT.damage, (unit.stats.damageDealt ?? 0) + ADAPT.step);
        }
      }
      if (unit.stats.oocRegen && this.time - unit.lastHit > OUT_OF_COMBAT) this.heal(
        unit,
        unit.stats.oocRegen * DT,
        'constant',
        'Out-of-Combat Regen',
      );
      // heals over time (Healing Nova, Mystic Regeneration...), counted under what started them
      for (const st of unit.statuses) if (st.regen) this.heal(unit, st.regen * DT, 'regen', st.by ?? null);
      // damage over time carried by a status (a Haunt's fire, spores or puddle on the hero): gone with the
      // status
      for (const st of unit.statuses) {
        if (!st.dot || this.time + 1e-9 < st.dot.next || !unit.alive) continue;
        st.dot.next += st.dot.every;
        const tick = () => this.damage(st.dot.source, unit, st.dot.perSecond * st.dot.every, st.dot.type);
        // an enemy's poison or burn counts under the move that put it on
        if (st.dot.move) this.asMove(st.dot.move, tick); else tick();
      }
    }
    for (const [hero, view] of this.views) {
      if (!hero.alive || hero.fled) continue;
      for (const ability of hero.abilities) {
        ability.tickCooldown(DT);
        view.running(ability, () => ability.tick(view, DT));
      }
      for (const heldItem of hero.items) {
        heldItem.cdLeft = Math.max(0, heldItem.cdLeft - DT);
        heldItem.procLeft = Math.max(0, heldItem.procLeft - DT);
        view.as(heldItem, () => { heldItem.tickDots(view, DT); heldItem.tick(view, DT); });
        const mods = heldItem.dynamicMods(view); // conditional stats, re-read every step
        if (mods) {
          const { tags = [], ...modifiers } = mods;
          view.addStatus(hero, { id: `item:${heldItem.name}`, duration: DT * 1.5, mods: modifiers, tags });
        }
      }
      // an enemy's stun, sleep or curse (not the ult's own void or hold: Return to Shadows, Hotel Guest) interrupts it
      if (hero.lockedUntil > view.time
        && hero.statuses.some((status) => status.debuff
          && status.tags.some((tag) => STOPS.includes(tag)))) view.interrupt(hero);
      if (hero.cantAct || hero.has('stun') || hero.has('blind') || !hero.alive) {
        // Dispel Magic still works through any crowd control but a curse
        if (hero.alive
          && ![
            'curse',
            'void',
            'hold',
            'noItems',
          ].some((tag) => hero.has(tag))) for (const heldItem of hero.items) if (heldItem.whileControlled
          && heldItem.cdLeft <= 0
          && heldItem.want(view)) view.useItem(heldItem);
        continue;
      }
      if (!hero.has('immobilize')) view.move(hero);
      const target = view.foes[0];
      // Smoke Bomb with nobody able to see her: no gun, no melee (daggers and items still go)
      const hiding = hero.statuses.some((status) => status.hold);
      if (target && !hiding && view.wantMelee(hero, target)) view.melee(hero, target);
      // Bullet Dance isn't affected by Disarm (the wiki)
      if (target && !hiding && hero.alive && (!hero.has('disarm') || hero.has('perfect'))) view.fireWeapon(
        hero,
        target,
      );
      // checked per cast: a lasting ultimate cast this step holds the rest too
      if (!hero.has('silence')) for (const ability of [...hero.abilities].reverse()) if (view.time >= hero.lockedUntil
        && ability.ready()
        && ability.want(view)) view.cast(ability);
      // noItems: Cursed Relic
      if (!hero.has('noItems')) for (const heldItem of hero.items) if (heldItem.active
        && heldItem.ready()
        && heldItem.want(view)) view.useItem(heldItem);
    }
    // a minion hits the front enemy once a second
    for (const minion of this.minions.filter((unit) => unit.alive && !unit.has('sleep') && !unit.has('stun'))) {
      const target = this.foes[0];
      if (!target) break;
      minion.swing = (minion.swing ?? 0) + DT * attackRate(minion);
      if (minion.swing < ATTACK_EVERY - 1e-9) continue;
      minion.swing -= ATTACK_EVERY;
      this.damage(minion, target, minion.stats.dps * ATTACK_EVERY, minion.stats.damageType ?? 'bullet');
      if (minion.rat && target.alive) {
        this.addStatus(
          target,
          { id: `gnaw:${minion.name}`, duration: GNAW.seconds, debuff: true, mods: { bulletResist: -GNAW.shred } },
        );
        // Rabies Ronnie: a bite may give a room enemy rabies for good (never a boss, a hero or a rival hero)
        if (minion.ronnie
          && !target.rabid
          && !target.stats.ccResist
          && !target.abilities?.length
          && this.rng() < minion.ronnie) {
            target.rabid = true;
            this.log.push({ t: +this.time.toFixed(1), who: target.name, what: 'Rabies', special: true });
          }
      }
    }
    // a rival with `flee` ({ at, chance }: the Rift's) may run once it drops to `at` of its health: one roll,
    // then it is out of the fight
    for (const enemyUnit of this.enemies) {
      if (!enemyUnit.flee
        || enemyUnit.fled
        || enemyUnit.fleeRolled
        || !enemyUnit.alive
        || enemyUnit.health > enemyUnit.flee.at * enemyUnit.stats.maxHealth) continue;
      enemyUnit.fleeRolled = true;
      if (this.rng() >= enemyUnit.flee.chance) continue;
      enemyUnit.fled = true;
      enemyUnit.statuses = [];
      this.log.push({ t: +this.time.toFixed(1), who: enemyUnit.name, what: 'fled', fled: true });
    }
    const minions = this.minions.filter((minion) => minion.alive);
    for (const enemy of this.enemies.filter((enemyUnit) => enemyUnit.team === 'enemy'
      && enemyUnit.alive
      && !enemyUnit.has('sleep')
      && !enemyUnit.has('stun')
      && !enemyUnit.has('blind'))) {
      // a summoner calls in a wave every so often (the Patron's troopers), up to `cap` standing; a silenced one waits
      const summon = enemy.stats.summon;
      if (summon && !enemy.has('silence') && this.time >= (enemy.summonAt ??= this.time + summon.first) - 1e-9) {
        enemy.summonAt = this.time + summon.every;
        const standing = (enemy.summons ?? []).filter((liveSummon) => liveSummon.alive).length;
        const wave = summon.wave.slice(0, Math.max(0, summon.cap - standing));
        if (wave.length) this.summon(enemy, wave);
      } // blind: it can't see anyone to attack (Drifter's Eternal Night; not a stun, so a boss doesn't shrug it off)
      // Smoke Bomb: close enemies see through it
      const seen = (hero) =>
        hero.targetable
          || (hero.has('invisible')
            && !hero.has('void')
            && !hero.has('untargetable')
            && hero.statuses.some((status) => status.spot >= (enemy.stats.distance ?? 15)));
      // With an ally on the hero's side (/farm descend's recruited rival, Nov 4) each enemy picks one of them
      // and keeps on it; alone, the hero (no dice used,
      // so a solo fight plays exactly as before).
      const seenHeroes = this.heroes.filter((hero) => hero.alive && seen(hero));
      // its plain attacks may go to a minion too (they draw fire); its specials, blasts, controls and debuffs
      // are for heroes
      const pool = minions.length ? [...seenHeroes, ...minions.filter((minion) => minion.alive)] : seenHeroes;
      const aimed = pool.length < 2
        ? pool[0]
        : pool.includes(enemy.aim) ? enemy.aim : (enemy.aim = pool[Math.floor(this.rng() * pool.length)]);
      const target = aimed?.team === 'minion'
        ? (seenHeroes.includes(enemy.heroAim) ? enemy.heroAim : (enemy.heroAim = seenHeroes[0]))
        : aimed;
      if (!aimed) continue;
      if (enemy.rabid) { // rabies: it turns on the other enemies, and goes back to the hero's side when none are left
        const prey = this.enemies.filter((other) => other !== enemy
          && other.alive
          && !other.fled
          && other.team === 'enemy'
          && !guarded(other));
        if (prey.length && !enemy.has('disarm')) {
          enemy.swing = (enemy.swing ?? 0) + DT * attackRate(enemy);
          if (enemy.swing >= ATTACK_EVERY - 1e-9) {
            enemy.swing -= ATTACK_EVERY;
            const victim = prey.includes(enemy.prey)
              ? enemy.prey
              : (enemy.prey = prey[Math.floor(this.rng() * prey.length)]);
            this.damage(
              enemy,
              victim,
              enemy.stats.dps * ATTACK_EVERY,
              enemy.stats.damageType === 'mixed' ? 'bullet' : enemy.stats.damageType ?? 'bullet',
            );
          }
          continue;
        }
      }
      if (!enemy.has('disarm')) {
        enemy.swing = (enemy.swing ?? 0) + DT * attackRate(enemy);
        if (enemy.swing >= ATTACK_EVERY - 1e-9) {
          enemy.swing -= ATTACK_EVERY;
          const hit = (enemy.stats.dps + (enemy.stats.dpsMaxHealthPct || 0) * aimed.stats.maxHealth) * ATTACK_EVERY;
          // inside its melee range (the game data's MeleeAttemptRange; the hero gets that close by meleeing
          // it) it swings instead: the same hit, as melee
          const type = this.distance(aimed, enemy) <= (enemy.stats.meleeRange ?? 0) ? 'melee' : enemy.stats.damageType;
          if (type === 'mixed') { // half weapon damage, half spirit damage (the Patron): each half meets its own resist
            const options = { attack: true }; // one attack: a warp dodges both halves
            this.damage(enemy, aimed, hit / 2, 'bullet', options);
            this.damage(enemy, aimed, hit / 2, 'spirit', options);
          } else this.damage(enemy, aimed, hit, type, { attack: true });
          // a Haunt's special attack (haunts.js): a chance each second, on top of the hit; a silenced one can't
          const special = enemy.stats.special;
          if (special?.use && target?.alive && !enemy.has('silence') && this.rng() < special.chance) {
            this.log.push({
              t: +this.time.toFixed(1),
              who: enemy.name,
              what: special.name,
              enemy: true,
              special: true,
            });
            this.asMove(special.name, () => special.use(this, enemy, target));
          }
        }
      }
      if (!target) continue; // only a minion in reach: nothing else of its goes off
      // a melee slam every so often on top of the hits (the Walker's); a disarm holds it. Sized against its
      // damage per second, so hardness, growth and Descend follow it.
      const slam = enemy.stats.slam;
      if (slam
        && target.alive
        && !enemy.has('disarm')
        && this.time >= (enemy.slamAt ??= this.time + slam.first) - 1e-9) {
        enemy.slamAt = this.time + slam.every;
        this.log.push({ t: +this.time.toFixed(1), who: enemy.name, what: 'Melee Slam', enemy: true, special: true });
        this.asMove(
          'Melee Slam',
          () => this.damage(
            enemy,
            target,
            (slam.damage + slam.maxHealthPct * target.stats.maxHealth) * (enemy.stats.dps / slam.dps),
            'melee',
            { special: true },
          ),
        );
      }
      // a blast every so often: it hurts and leaves the hero unable to shoot, cast or use items for a moment,
      // unless the hero gets out of its way or
      // parries it. A silenced enemy holds its blast until the silence ends.
      const blast = enemy.stats.blast;
      if (blast && target.alive && !enemy.has('silence') && this.time >= (enemy.blastAt ??= this.time + blast.every)) {
        enemy.blastAt = this.time + blast.every;
        const blastName = blast.what ?? 'curse';
        const event = { source: enemy, target, what: blastName, parried: false, dodged: false };
        // Counterspell parries it; Restorative Locket counts it; Mina's Sanguine Retreat slips it (dodged)
        this.emit('blast', event);
        const dodged = event.dodged
          || (!event.parried
            && (this.dashDodge(target)
              || (!target.has('sleep')
                && this.rng() < dodgeChance(target, enemy) * (1 - (enemy.stats.accuracy ?? 0)))));
        let landed = false;
        if (!event.parried && !dodged) {
          this.damage(
            enemy,
            target,
            blast.damage + blast.maxHealthPct * target.stats.maxHealth,
            blast.type ?? 'true',
            { blast: true },
          );
          if (target.alive) landed = this.cc(
            target,
            { id: blastName, duration: blast.curse, tags: blast.tags ?? ['sleep'] },
          );
        }
        if (!event.warped) this.log.push({
          t: +this.time.toFixed(1),
          who: enemy.name,
          what: blastName,
          verb: landed ? blast.verb : null,
          dodged,
          parried: event.parried,
          enemy: true,
        });
      }
      for (const control of enemy.stats.controls ?? []) {
        control.nextAt ??= this.time + control.every;
        if (!target.alive || enemy.has('silence') || this.time < control.nextAt) continue;
        control.nextAt = this.time + control.every;
        if (this.cc(
          target,
          { id: `enemy:${control.id}`, duration: control.duration, tags: control.tags, wakeOnDamage: control.wake },
        )) {
          this.log.push({ t: +this.time.toFixed(1), who: enemy.name, what: control.verb, enemy: true, cc: true });
        }
      }
      // a debuffing attack every so often (/farm descend): a hit that, unless dodged, leaves a debuff on the
      // hero (a resist shred, a slow,
      // a fire rate cut, poison). Each enemy keeps its own, so two Sharpshooters' shreds add up; debuff
      // resist shortens it, a cleanse removes it.
      for (const debuff of enemy.stats.debuffs ?? []) {
        debuff.nextAt ??= this.time + debuff.every;
        if (!target.alive || enemy.has('silence') || this.time < debuff.nextAt) continue;
        debuff.nextAt = this.time + debuff.every;
        const options = { special: true };
        this.asMove(debuff.name, () => {
          if (debuff.hit) this.damage(enemy, target, enemy.stats.dps * debuff.hit, debuff.type ?? 'bullet', options);
          if (!target.alive || options.dodged) return;
          const id = `${debuff.id}:${this.enemies.indexOf(enemy)}`;
          const mods = { ...(debuff.mods ?? {}) };
          for (const key of ['slow', 'fireRate']) { // a pile of enemies can't take more than DEBUFF_CAP of either
            if (!mods[key]) continue;
            const others = target.statuses.reduce((total, status) => total
              + (status.debuff && status.id !== id ? Math.abs(status.mods?.[key] || 0) : 0), 0);
            mods[key] = Math.sign(mods[key]) * Math.min(Math.abs(mods[key]), Math.max(0, DEBUFF_CAP - others));
          }
          this.debuff(target, { id, duration: debuff.duration, mods,
            ...(debuff.dot || debuff.dotMax
              ? { dot: {
                source: enemy,
                perSecond: debuff.dotMax ? target.stats.maxHealth * debuff.dotMax : enemy.stats.dps * debuff.dot,
                type: debuff.dotType ?? 'spirit',
                every: 0.5,
                next: this.time + 0.5,
              } }
              : {}) });
        });
        this.log.push({
          t: +this.time.toFixed(1),
          who: enemy.name,
          what: debuff.name,
          enemy: true,
          special: !options.dodged,
          dodged: !!options.dodged,
          note: debuff.note,
        });
      }
    }
  },

  // A summoner's wave joins the fight: each one a share of the summoner's own health and damage (`health` /
  // `dps` in the wave), so whatever sized the
  // summoner (hardness, clears, /farm descend's depth and ascension, the Patron's Favor) sizes them. They
  // stand in front of it, numbered by the fight.
  summon(by, wave) {
    by.summons ??= [];
    const standing = by.summons.filter((liveSummon) => liveSummon.alive).length;
    wave.forEach((waveMember, index) => {
      const summonUnit = enemy(
        waveMember.name,
        {
          maxHealth: by.stats.maxHealth * waveMember.health,
          dps: by.stats.dps * waveMember.dps,
          distance: waveMember.distance ?? 15,
          damageType: waveMember.damageType ?? 'bullet',
          bulletResist: waveMember.resist ?? 0,
          spiritResist: waveMember.resist ?? 0,
        },
      );
      Object.assign(
        summonUnit.stats,
        { accuracy: by.stats.accuracy, outputFloor: by.stats.outputFloor },
        waveMember.special ? { special: waveMember.special } : {},
      );
      Object.assign(
        summonUnit,
        {
          summoner: by,
          offset: (by.offset ?? 0) + SPREAD * (standing + index),
          label: `${waveMember.name} ${(this.summoned = (this.summoned ?? 0) + 1)}`,
        },
      );
      by.summons.push(summonUnit);
      this.enemies.push(summonUnit);
    });
    this.log.push({
      t: +this.time.toFixed(1),
      who: by.name,
      what: wave.length === 1 ? wave[0].name : `${wave.length} Troopers`,
      summon: true,
      enemy: true,
    });
  },

  // An active item fires (its cooldown starts, other items and abilities hear about it, then it does its thing).
  useItem(usedItem) {
    usedItem.cdLeft = usedItem.cooldown;
    this.log.push({ t: +this.time.toFixed(1), who: usedItem.unit.name, what: usedItem.name });
    this.emit('cast', { source: usedItem.unit, item: usedItem });
    this.as(usedItem, () => usedItem.cast(this));
  },
};
