// Run: node --test
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const { seeded } = require('../src/utils/art');
const dr = require('../src/utils/games/infernusDrinks');

const glassOf = (key) => dr.GLASSES.find((g) => g.key === key);
const orders = (n, seed = 12345) => {
  const rnd = seeded(seed);
  return Array.from({ length: n }, () => dr.makeOrder(rnd));
};

test('5000 seeded orders are all solvable, and the solution fits its glass and the flavor range', () => {
  for (const order of orders(5000)) {
    const drink = dr.solve(order);
    assert.ok(drink, JSON.stringify(order));
    assert.ok(dr.check(order, drink).all, JSON.stringify({ order, drink }));
    const g = glassOf(drink.glass);
    assert.ok(drink.pours.length >= 1 && drink.pours.length <= g.pours);
    if (order.glass) assert.strictEqual(drink.glass, order.glass);
    for (const v of Object.values(dr.flavorOf(drink))) assert.ok(Math.abs(v) <= g.range);
    assert.ok(order.flavor.length >= 1 && order.flavor.length <= 3);
    assert.deepStrictEqual(order.flavor.map((r) => r.axis), dr.AXES.filter((a) => order.flavor.some((r) => r.axis === a)));
    assert.ok(dr.PATRONS[order.patron].lines.includes(order.line));
  }
});

test('orders ask for the extras some of the time, and the flavor words are spread out', () => {
  const all = orders(5000, 99);
  for (const key of ['glass', 'ice', 'garnish', 'stirred']) {
    const asked = all.filter((o) => o[key] != null).length / all.length;
    assert.ok(asked > 0.25 && asked < 0.5, `${key} ${asked}`);
  }
  const tiers = new Set(all.flatMap((o) => o.flavor.map((r) => r.tier)));
  assert.deepStrictEqual([...tiers].sort(), Object.keys(dr.TIERS).sort());
});

test('flavorOf sums every pour and the Light; Ice and Stir change nothing', () => {
  assert.deepStrictEqual(dr.flavorOf(dr.newDrink()), { kick: 0, sweet: 0, smoke: 0 });
  const drink = { glass: 'tiki', ice: 'more', pours: ['scotch', 'cordial', 'lemon', 'soda', 'honey'], stirred: true, lit: true, garnish: null };
  // kick: 1 +0 -1 +0 +0 -1 = -1; sweet: 0 +1 +0 -1 +2 = 2; smoke: 2 +0 +0 -2 +2 +1 = 3
  assert.deepStrictEqual(dr.flavorOf(drink), { kick: -1, sweet: 2, smoke: 3 });
  assert.deepStrictEqual(dr.flavorOf({ ...drink, ice: 'none', stirred: false }), dr.flavorOf(drink));
});

test('the words: Star Rail style, and each means what it says', () => {
  const t = (axis, tier) => dr.reqText({ axis, tier });
  assert.strictEqual(t('sweet', 'slightlyUp'), 'Slightly Sweet');
  assert.strictEqual(t('kick', 'veryDown'), 'Very Mellow');
  assert.strictEqual(t('smoke', 'veryDown'), 'Very Refreshing');
  assert.strictEqual(t('smoke', 'zero'), 'Clean');
  assert.strictEqual(t('sweet', 'notUp'), 'Not Sweet');
  const at = (v) => ({ sweet: v });
  assert.ok(dr.meets({ axis: 'sweet', tier: 'slightlyUp' }, at(1)) && !dr.meets({ axis: 'sweet', tier: 'slightlyUp' }, at(2)));
  assert.ok(dr.meets({ axis: 'sweet', tier: 'veryUp' }, at(2)) && dr.meets({ axis: 'sweet', tier: 'veryUp' }, at(7)));
  assert.ok(!dr.meets({ axis: 'sweet', tier: 'veryDown' }, at(-1)) && dr.meets({ axis: 'sweet', tier: 'veryDown' }, at(-2)));
  assert.ok(dr.meets({ axis: 'sweet', tier: 'notUp' }, at(0)) && !dr.meets({ axis: 'sweet', tier: 'notUp' }, at(1)));
  assert.strictEqual(dr.describe('kick', 0), 'Smooth');
  assert.strictEqual(dr.describe('kick', -3), 'Very Mellow');
  assert.strictEqual(dr.describe('smoke', 5), 'Extremely Smoky');
  for (const s of Object.keys(dr.TIERS).flatMap((tier) => dr.AXES.map((axis) => t(axis, tier)))) assert.ok(!/\d/.test(s), s);
});

test('check: an extra not asked for is always met; one asked for must match; an empty glass never wins', () => {
  const order = { patron: 'holliday', line: '', glass: 'rocks', ice: 'less', garnish: null, stirred: true,
    flavor: [{ axis: 'kick', tier: 'veryUp' }, { axis: 'smoke', tier: 'slightlyUp' }] };
  const good = { glass: 'rocks', ice: 'less', pours: ['rye'], stirred: true, lit: false, garnish: 'remling' };
  assert.strictEqual(dr.check(order, good).all, true);
  assert.strictEqual(dr.check(order, { ...good, glass: 'coupe' }).all, false);
  assert.strictEqual(dr.check(order, { ...good, ice: 'more' }).all, false);
  assert.strictEqual(dr.check(order, { ...good, stirred: false }).all, false);
  assert.strictEqual(dr.check(order, { ...good, lit: true }).all, false); // Kick 1, Smoke 2
  assert.strictEqual(dr.check({ ...order, glass: null, ice: null, stirred: null }, { ...good, glass: 'chalice', ice: 'none', stirred: false }).all, true);
  assert.strictEqual(dr.check({ ...order, garnish: 'flame_peel' }, good).all, false);
  for (const o of orders(2000, 31337)) {
    for (const lit of [false, true]) assert.ok(!dr.check(o, { ...dr.solve(o), pours: [], lit }).all, JSON.stringify(o));
  }
});

test('ticketRows lists only what was asked, in Star Rail order', () => {
  const order = { patron: 'rem', line: '', glass: 'coupe', ice: null, garnish: 'remling', stirred: false,
    flavor: [{ axis: 'sweet', tier: 'slightlyUp' }, { axis: 'smoke', tier: 'veryDown' }] };
  const rows = dr.ticketRows(order, { ...dr.newDrink(), glass: 'coupe', pours: ['mint'] });
  assert.deepStrictEqual(rows.map((r) => [r.label, r.text, r.ok]), [
    ['Glass', 'Deco Coupe', true], ['Flavor', 'Slightly Sweet', true], ['Flavor', 'Very Refreshing', true],
    ['Mix', 'Layered', true], ['Garnish', 'Remling Pick', false],
  ]);
});

test('payout: 0 when wrong or out of time, 1.6 base, +0.2 favorite Garnish when none was asked, +0.2 at half the time left', () => {
  const order = { patron: 'holliday', line: '', glass: null, ice: null, garnish: null, stirred: null, flavor: [{ axis: 'kick', tier: 'veryUp' }] };
  const drink = { glass: 'rocks', ice: 'none', pours: ['rye'], stirred: false, lit: false, garnish: null };
  const half = dr.TIME_MS / 2;
  assert.strictEqual(dr.payout(order, { ...drink, pours: ['lemon'] }, half), 0);
  for (const t of [0, -5, NaN, undefined]) assert.strictEqual(dr.payout(order, drink, t), 0);
  assert.strictEqual(dr.payout(order, drink, half - 1), 1.6);
  assert.strictEqual(dr.payout(order, { ...drink, garnish: 'remling' }, half - 1), 1.6);
  assert.strictEqual(dr.payout(order, { ...drink, garnish: 'flame_peel' }, half - 1), 1.8);
  assert.strictEqual(dr.payout({ ...order, garnish: 'flame_peel' }, { ...drink, garnish: 'flame_peel' }, half - 1), 1.6); // asked for: no tip
  assert.strictEqual(dr.payout(order, drink, half), 1.8);
  assert.strictEqual(dr.payout(order, { ...drink, garnish: 'flame_peel' }, dr.TIME_MS), 2);
});

test('canPour respects the glass size', () => {
  assert.strictEqual(dr.canPour(dr.newDrink()), false); // no glass yet
  assert.deepStrictEqual(dr.GLASSES.map((g) => g.pours), [3, 3, 4, 4, 5]);
  for (const g of dr.GLASSES) {
    const drink = { ...dr.newDrink(), glass: g.key };
    for (let i = 0; i < g.pours; i++) {
      assert.ok(dr.canPour(drink));
      drink.pours.push('soda');
    }
    assert.strictEqual(dr.canPour(drink), false);
  }
});

test('every ingredient moves Smoke and one of Kick or Sweet, like Star Rail', () => {
  for (const i of dr.INGREDIENTS) {
    assert.ok((i.kick === 0) !== (i.sweet === 0), i.key); // exactly one of Kick or Sweet
    for (const a of dr.AXES) assert.ok(Math.abs(i[a]) <= 2, i.key);
  }
});

test('no Patron line copies a run of 5 words from a real voice line', () => {
  const norm = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
  const real = require('../assets/trivia/trivia.json').flatMap((h) => h.lines || []).map((l) => ` ${norm(l).join(' ')} `);
  for (const p of Object.values(dr.PATRONS)) for (const line of p.lines) {
    const w = norm(line);
    for (let i = 0; i + 5 <= w.length; i++) {
      const run = ` ${w.slice(i, i + 5).join(' ')} `;
      assert.ok(!real.some((l) => l.includes(run)), `${line} | ${run}`);
    }
  }
});

test('every Patron has a real Garnish, Glass, name and 2-3 lines; the text has no em dashes', () => {
  const garnishes = new Set(dr.GARNISHES.map((g) => g.key));
  for (const [slug, p] of Object.entries(dr.PATRONS)) {
    assert.ok(garnishes.has(p.garnish), slug);
    assert.ok(glassOf(p.glass), slug);
    assert.ok(p.name && p.lines.length >= 2 && p.lines.length <= 3, slug);
    for (const line of p.lines) assert.ok(!line.includes('—') && !/\d/.test(line), line);
  }
});
