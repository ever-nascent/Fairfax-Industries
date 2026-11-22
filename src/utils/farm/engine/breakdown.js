// What a finished fight is summed up as: damage dealt, damage taken and healing, by source.

// What each enemy dealt the hero over one or more fights (the breakdown's Enemy Damage): [{ name, dealt, by:
// [{ name, dealt }] }], most first.
// An NPC's comes from `taken`, a rival hero's (a duel, a /farm descend rival) from its own `breakdown`. Two
// of a kind in one fight are numbered like the fight screen.
function enemyDamage(fights) {
  const out = [];
  for (const f of fights) {
    f.enemies.forEach((e, i) => {
      const moves = f.taken.get(e) ?? (e.team === 'hero' ? f.breakdown.get(e) : null);
      if (!moves) return;
      const twin = f.enemies.filter((x) => x.name === e.name).length > 1;
      const by = [...moves].map(([name, dealt]) => ({ name, dealt: Math.round(dealt) })).filter((m) => m.dealt > 0).sort((a, b) => b.dealt - a.dealt);
      if (by.length) out.push({ name: twin ? `${e.name} ${i + 1}` : e.name, dealt: by.reduce((s, m) => s + m.dealt, 0), by });
    });
    for (const h of f.heroes) { // what the hero's own abilities cost it (Victor's Aura of Suffering)
      const by = [...f.self.get(h) ?? []].map(([name, dealt]) => ({ name, dealt: Math.round(dealt) })).filter((m) => m.dealt > 0).sort((a, b) => b.dealt - a.dealt);
      if (by.length) out.push({ name: `${h.name} (Self)`, self: true, dealt: by.reduce((s, m) => s + m.dealt, 0), by });
    }
  }
  return out.sort((a, b) => b.dealt - a.dealt);
}
// What healed a hero over one or more fights (the breakdown's Healing): { total, by: [{ name, healed, times:
// [[second, amount]] }] }, most first.
function healBreakdown(hero, fights) {
  const by = new Map();
  for (const f of fights) {
    for (const [what, n] of f.healed.get(hero) ?? []) by.set(what, { name: what, healed: (by.get(what)?.healed ?? 0) + n, times: by.get(what)?.times ?? [], parts: by.get(what)?.parts ?? new Map() });
    for (const [what, parts] of f.healedBy.get(hero) ?? []) for (const [sub, n] of parts) by.get(what).parts.set(sub, (by.get(what).parts.get(sub) || 0) + n);
    for (const h of f.healLog) if (h.unit === hero && by.has(h.what)) by.get(h.what).times.push([h.t, Math.round(h.amount)]);
  }
  const list = [...by.values()].map((x) => ({ ...x, healed: Math.round(x.healed), times: x.times.filter(([, n]) => n > 0), parts: [...x.parts].map(([name, n]) => ({ name, healed: Math.round(n) })).filter((p) => p.healed > 0).sort((a, b) => b.healed - a.healed) })).filter((x) => x.healed > 0).sort((a, b) => b.healed - a.healed);
  return { total: list.reduce((s, x) => s + x.healed, 0), by: list };
}
// A hero's damage over one or more fights, by what dealt it (the Damage Breakdown button): [{ name, kind:
// 'weapon' | 'ability' | 'item', dealt }], most first.
function damageBreakdown(hero, fights) {
  const total = new Map();
  const made = new Map();
  for (const f of fights) {
    for (const [what, n] of f.breakdown.get(hero) ?? []) total.set(what, (total.get(what) || 0) + n);
    for (const [what, parts] of f.madeOf?.get(hero) ?? []) {
      if (!made.has(what)) made.set(what, new Map());
      for (const [name, n] of parts) made.get(what).set(name, (made.get(what).get(name) || 0) + n);
    }
  }
  const partsOf = (what) => [...(made.get(what) ?? [])].map(([name, n]) => ({ name, dealt: Math.round(n) })).filter((p) => p.dealt > 0).sort((a, b) => (a.name === 'Base') - (b.name === 'Base') || b.dealt - a.dealt);
  const items = new Set(hero.items.map((it) => it.name));
  // anything else is an ability, also one the hero no longer has (Silver's after the wolf)
  const weapon = new Set(['Gun', 'Heavy Melee', 'Other']);
  return [...total].map(([name, dealt]) => ({ name, kind: items.has(name) ? 'item' : weapon.has(name) ? 'weapon' : 'ability', dealt: Math.round(dealt), parts: partsOf(name) }))
    .filter((d) => d.dealt > 0).sort((a, b) => b.dealt - a.dealt);
}

module.exports = { enemyDamage, healBreakdown, damageBreakdown };
