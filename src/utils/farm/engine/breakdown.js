// What a finished fight is summed up as: damage dealt, damage taken and healing, by source.

// What each enemy dealt the hero over one or more fights (the breakdown's Enemy Damage): [{ name, dealt, by:
// [{ name, dealt }] }], most first.
// An NPC's comes from `taken`, a rival hero's (a duel, a /farm descend rival) from its own `breakdown`. Two
// of a kind in one fight are numbered like the fight screen.
function enemyDamage(fights) {
  const rows = [];
  for (const fight of fights) {
    fight.enemies.forEach((enemyUnit, index) => {
      const moves = fight.taken.get(enemyUnit) ?? (enemyUnit.team === 'hero' ? fight.breakdown.get(enemyUnit) : null);
      if (!moves) return;
      const twin = fight.enemies.filter((other) => other.name === enemyUnit.name).length > 1;
      const by = [...moves]
        .map(([name, dealt]) => ({ name, dealt: Math.round(dealt) }))
        .filter((move) => move.dealt > 0)
        .sort((left, right) => right.dealt - left.dealt);
      if (by.length) rows.push({
        name: twin ? `${enemyUnit.name} ${index + 1}` : enemyUnit.name,
        dealt: by.reduce((total, move) => total + move.dealt, 0),
        by,
      });
    });
    for (const hero of fight.heroes) { // what the hero's own abilities cost it (Victor's Aura of Suffering)
      const by = [...fight.self.get(hero) ?? []]
        .map(([name, dealt]) => ({ name, dealt: Math.round(dealt) }))
        .filter((move) => move.dealt > 0)
        .sort((left, right) => right.dealt - left.dealt);
      if (by.length) rows.push({
        name: `${hero.name} (Self)`,
        self: true,
        dealt: by.reduce((total, move) => total + move.dealt, 0),
        by,
      });
    }
  }
  return rows.sort((left, right) => right.dealt - left.dealt);
}
// What healed a hero over one or more fights (the breakdown's Healing): { total, by: [{ name, healed, times:
// [[second, amount]] }] }, most first.
function healBreakdown(hero, fights) {
  const by = new Map();
  for (const fight of fights) {
    for (const [moveName, amount] of fight.healed.get(hero) ?? []) by.set(
      moveName,
      {
        name: moveName,
        healed: (by.get(moveName)?.healed ?? 0) + amount,
        times: by.get(moveName)?.times ?? [],
        parts: by.get(moveName)?.parts ?? new Map(),
      },
    );
    for (const [
      moveName,
      parts,
    ] of fight.healedBy.get(hero) ?? []) for (const [sub, amount] of parts) by.get(moveName).parts.set(
      sub,
      (by.get(moveName).parts.get(sub) || 0) + amount,
    );
    for (const healEntry of fight.healLog) if (healEntry.unit === hero
      && by.has(healEntry.what)) by.get(healEntry.what).times.push([healEntry.t, Math.round(healEntry.amount)]);
  }
  const healRows = [...by.values()]
    .map((row) => ({
      ...row,
      healed: Math.round(row.healed),
      times: row.times.filter(([, amount]) => amount > 0),
      parts: [...row.parts]
        .map(([name, amount]) => ({ name, healed: Math.round(amount) }))
        .filter((part) => part.healed > 0)
        .sort((left, right) => right.healed - left.healed),
    }))
    .filter((row) => row.healed > 0)
    .sort((left, right) => right.healed - left.healed);
  return { total: healRows.reduce((total, row) => total + row.healed, 0), by: healRows };
}
// A hero's damage over one or more fights, by what dealt it (the Damage Breakdown button): [{ name, kind:
// 'weapon' | 'ability' | 'item', dealt }], most first.
function damageBreakdown(hero, fights) {
  const total = new Map();
  const made = new Map();
  for (const fight of fights) {
    for (const [moveName, amount] of fight.breakdown.get(hero) ?? []) total.set(
      moveName,
      (total.get(moveName) || 0) + amount,
    );
    for (const [moveName, parts] of fight.madeOf?.get(hero) ?? []) {
      if (!made.has(moveName)) made.set(moveName, new Map());
      for (const [name, amount] of parts) made.get(moveName).set(name, (made.get(moveName).get(name) || 0) + amount);
    }
  }
  const partsOf = (moveName) =>
    [...(made.get(moveName) ?? [])]
      .map(([name, amount]) => ({ name, dealt: Math.round(amount) }))
      .filter((part) => part.dealt > 0)
      .sort((left, right) => (left.name === 'Base') - (right.name === 'Base') || right.dealt - left.dealt);
  const items = new Set(hero.items.map((heldItem) => heldItem.name));
  // anything else is an ability, also one the hero no longer has (Silver's after the wolf)
  const weapon = new Set(['Gun', 'Heavy Melee', 'Other']);
  return [...total].map(([name, dealt]) => ({
    name,
    kind: items.has(name) ? 'item' : weapon.has(name) ? 'weapon' : 'ability',
    dealt: Math.round(dealt),
    parts: partsOf(name),
  }))
    .filter((row) => row.dealt > 0).sort((left, right) => right.dealt - left.dealt);
}

module.exports = { enemyDamage, healBreakdown, damageBreakdown };
