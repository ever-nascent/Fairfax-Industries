'use strict';
// Statuses on a unit in a fight: adding and removing them, interrupts, cleanses, crowd control and debuffs.
const { CC_TAGS, clamp } = require('../units');

// Methods of Fight. fight.js adds them to the class.
module.exports = {
  addStatus(unit, status) {
    if (!status.ccApplied
      && unit.team === 'hero'
      && status.debuff
      && status.tags?.some((tag) => CC_TAGS.includes(tag))
      && this.by?.unit
      && this.by.unit !== unit) return this.cc(unit, status);
    let { id, duration } = status;
    // bosses shrug off part of a stun, sleep or disarm
    if (unit.stats.ccResist && status.tags?.some((tag) => CC_TAGS.includes(tag))) duration *= 1 - unit.stats.ccResist;
    if (duration <= 0) return;
    unit.statuses = unit.statuses.filter((existing) => existing.id !== id); // same id refreshes
    // from: the ability that put it on (interrupt)
    unit.statuses.push({ mods: {}, tags: [], from: this.casting, ...status, until: this.time + duration });
  },

  // A stun, sleep or curse cuts the hero's lasting ultimate short: what it put on the hero ends, and so does
  // its own clock.
  interrupt(hero) {
    const ult = hero.locking;
    hero.lockedUntil = 0;
    hero.locking = null;
    if (!ult) return;
    hero.statuses = hero.statuses.filter((status) => status.from !== ult);
    if (ult.until > this.time) ult.until = this.time;
    this.log.push({ t: +this.time.toFixed(1), who: hero.name, what: ult.name, interrupted: true });
  },

  removeStatus(unit, id) { unit.statuses = unit.statuses.filter((status) => status.id !== id); },

  // Shortens the debuffs on a unit by `share` (1 = removes them). A curse can expire, but nothing can cleanse it.
  cleanse(unit, share = 1, { stuns = true } = {}) {
    for (const status of unit.statuses.filter((st) => st.debuff
      && !st.tags.includes('curse')
      && (stuns || !st.tags.some((tag) => CC_TAGS.includes(tag))))) status.until = this.time
        + (status.until - this.time) * (1 - share);
  },

  // Crowd control on a hero (an enemy blast's curse or stomp). Unstoppable ignores it, an item may block it
  // (Cloak of Opportunity), debuff resist
  // shortens it, and items hear about it (Reactive Barrier). Returns true if it landed.
  cc(unit, status) {
    const tag = status.tags?.find((candidateTag) => CC_TAGS.includes(candidateTag)) ?? 'control';
    if (unit.has('unstoppable')) {
      this.log.push({ t: +this.time.toFixed(1), who: unit.name, what: tag, ccBlocked: 'Unstoppable' });
      return false;
    }
    const event = { target: unit, status, blocked: false };
    this.emit('cc', event);
    if (event.blocked) {
      this.log.push({
        t: +this.time.toFixed(1),
        who: unit.name,
        what: tag,
        ccBlocked: event.blockedBy ?? 'CC immunity',
      });
      return false;
    }
    this.addStatus(
      unit,
      {
        ...status,
        duration: status.duration * (1 - clamp(unit.stat('statusResist'), 0, 0.9)),
        debuff: true,
        ccApplied: true,
      },
    );
    this.emit('ccLanded', event);
    return true;
  },

  // A debuff that isn't crowd control (a burn, a slow, a heal cut from a Haunt's special): debuff resist
  // shortens it, a cleanse removes it.
  debuff(unit, status) {
    if (status.dot && this.enemyMove) status = { ...status, dot: { ...status.dot, move: this.enemyMove } };
    this.addStatus(
      unit,
      { ...status, duration: status.duration * (1 - clamp(unit.stat('statusResist'), 0, 0.9)), debuff: true },
    );
  },
};
