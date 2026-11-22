'use strict';
// Healing in a fight: lifesteal, heals, the healing log and health regen.
const { statusName } = require('../units');

// Methods of Fight. fight.js adds them to the class.
module.exports = {
  // A lifesteal heal of `amount`, shared out by who gave the lifesteal (the sheet's per item `<key>By`,
  // statuses by what put them on, `extra` off the
  // target) so the Healing page can name Leech, Vampiric Burst... under Bullet / Spirit Lifesteal. `key`
  // null: only `extra` (a melee hit).
  lifesteal(unit, amount, key, extra, label) {
    if (unit.team !== 'hero') return this.heal(unit, amount, 'lifesteal', label);
    const parts = new Map();
    const add = (name, share) => { if (share > 1e-9) parts.set(name, (parts.get(name) ?? 0) + share); };
    if (key) {
      const sheet = unit.stats[`${key}By`] ?? {};
      let rest = unit.stats[key] ?? 0;
      for (const [name, share] of Object.entries(sheet)) { add(name, share); rest -= share; }
      add('Other', rest);
      for (const st of unit.statuses) add(statusName(st), st.mods?.[key]);
    }
    add('Other', extra);
    let total = 0;
    for (const share of parts.values()) total += share;
    for (const [name, share] of parts) this.heal(unit, (amount * share) / total, 'lifesteal', label, name);
  },

  // kind: 'cast' (an ability's or item's heal: Healing Tempo hears it), 'regen' or 'lifesteal'. Heal amp
  // (Healing Booster, or an enemy's healing
  // cut: Toxic Bullets, Nullification Burst) scales it. Returns what was healed.
  // `label`: what to count it under in the breakdown's Healing (else the item or ability running, else by kind).
  heal(unit, amount, kind = 'cast', label = null, sub = null) {
    if (!unit.alive || !(amount > 0)) return 0;
    const amp = unit.stat('healAmp');
    // 'constant' regen (the sheet's): healing cuts hit it, Healing Booster doesn't (the wiki)
    amount *= Math.max(0, 1 + (kind === 'constant' ? Math.min(0, amp) : amp));
    if (unit.team === 'hero') { amount = Math.min(amount, unit.healPool); unit.healPool -= amount; }
    amount = Math.min(amount, unit.stats.maxHealth - unit.health);
    unit.health += amount;
    if (amount > 0 && unit.team === 'hero') this.noteHeal(
      unit,
      label ?? this.by?.name ?? (kind === 'lifesteal' ? 'Lifesteal' : kind === 'constant' ? 'Health Regen' : 'Other'),
      amount,
      kind !== 'constant',
      sub,
    );
    if (kind === 'cast' && amount > 0) this.emit('heal', { target: unit, amount });
    return amount;
  },

  noteHeal(unit, sourceName, amount, timed, sub = null) {
    if (!this.healed.has(unit)) this.healed.set(unit, new Map());
    const mine = this.healed.get(unit);
    mine.set(sourceName, (mine.get(sourceName) || 0) + amount);
    if (sub) {
      if (!this.healedBy.has(unit)) this.healedBy.set(unit, new Map());
      const parts = this.healedBy.get(unit).get(sourceName)
        ?? this.healedBy.get(unit).set(sourceName, new Map()).get(sourceName);
      parts.set(sub, (parts.get(sub) || 0) + amount);
    }
    if (!timed) return;
    const second = Math.floor(this.time);
    const last = this.healLog.findLast((logEntry) => logEntry.unit === unit && logEntry.what === sourceName);
    if (last?.t === second) last.amount += amount;
    else this.healLog.push({ t: second, unit, what: sourceName, amount });
  },

  // A heal over time (Healing Nova, Healing Rite...): counts as one cast heal when it starts.
  regen(unit, id, perSecond, duration) {
    this.addStatus(unit, { id, duration, regen: perSecond, by: this.by?.name });
    this.emit('heal', { target: unit, amount: perSecond * duration });
  },
};
