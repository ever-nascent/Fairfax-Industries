// Infernus' Special Cocktail: the rules, modelled on Honkai Star Rail's "Vignettes in a Cup" free mixing.
// A Patron orders in words ("Slightly Sweet", "Very Mellow", "Very Refreshing"), sometimes naming a Glass, an Ice, a Garnish
// or how it's mixed (Stirred or Layered). The player builds it before the clock runs out: Glass, Ice, pours (each
// ingredient moves two flavors), Stir, Light It, Garnish, Serve. Pure: no discord.js, canvas or storage.
// Every order is completable: makeOrder mixes a real drink first and writes the order from it.

const AXES = ['kick', 'sweet', 'smoke'];
// Each axis has a word for each direction and one for zero, like Star Rail's sweet / mellow / refreshing.
const AXIS_WORDS = {
  kick: { up: 'Strong', down: 'Mellow', zero: 'Smooth' },
  sweet: { up: 'Sweet', down: 'Dry', zero: 'Balanced' },
  smoke: { up: 'Smoky', down: 'Refreshing', zero: 'Clean' },
};
// The order words and the rule each stands for (v = the drink's value on that axis). Star Rail's: "Slightly sweet" = 1,
// "Very mellow" = -2 or less. DRAFT for his OK.
const TIERS = {
  slightlyUp: { test: (v) => v === 1, word: (w) => `Slightly ${w.up}`, weight: 3 },
  veryUp: { test: (v) => v >= 2, word: (w) => `Very ${w.up}`, weight: 3 },
  extremelyUp: { test: (v) => v >= 4, word: (w) => `Extremely ${w.up}`, weight: 2 },
  zero: { test: (v) => v === 0, word: (w) => w.zero, weight: 2 },
  slightlyDown: { test: (v) => v === -1, word: (w) => `Slightly ${w.down}`, weight: 3 },
  veryDown: { test: (v) => v <= -2, word: (w) => `Very ${w.down}`, weight: 3 },
  extremelyDown: { test: (v) => v <= -4, word: (w) => `Extremely ${w.down}`, weight: 2 },
  notUp: { test: (v) => v <= 0, word: (w) => `Not ${w.up}`, weight: 1 },
  notDown: { test: (v) => v >= 0, word: (w) => `Not ${w.down}`, weight: 1 },
};

// Like Star Rail's, every ingredient moves Smoke and one of Kick or Sweet. Names DRAFT for his OK.
const INGREDIENTS = [
  { key: 'honey', name: 'Smoked Honey', kick: 0, sweet: 2, smoke: 2, color: '#e0a43a' },
  { key: 'cordial', name: 'Cherry Cordial', kick: 0, sweet: 1, smoke: 0, color: '#a3202c' },
  { key: 'ginger', name: 'Ginger Syrup', kick: 0, sweet: 1, smoke: -1, color: '#d8a34a' },
  { key: 'mint', name: 'Mint Syrup', kick: 0, sweet: 1, smoke: -2, color: '#8fcf9a' },
  { key: 'tonic', name: 'Tonic Water', kick: 0, sweet: -1, smoke: -1, color: '#d9e6d2' },
  { key: 'soda', name: 'Soda Water', kick: 0, sweet: -1, smoke: -2, color: '#cfe3e0' },
  { key: 'bitters', name: 'Bitters', kick: 0, sweet: -2, smoke: 1, color: '#6a1f1a' },
  { key: 'rye', name: 'Brimstone Rye', kick: 2, sweet: 0, smoke: 1, color: '#b8641e' },
  { key: 'scotch', name: 'Ashwood Scotch', kick: 1, sweet: 0, smoke: 2, color: '#8a5a2a' },
  { key: 'absinthe', name: 'Green Fairy', kick: 1, sweet: 0, smoke: -1, color: '#7fae3a' },
  { key: 'cider', name: 'Spiced Cider', kick: -1, sweet: 0, smoke: 1, color: '#b5572a' },
  { key: 'lemon', name: 'Lemon Juice', kick: -1, sweet: 0, smoke: 0, color: '#e8d77a' },
  { key: 'cream', name: 'Charred Cream', kick: -2, sweet: 0, smoke: 2, color: '#e8d8b8' },
];

// Star Rail's sizes: Small holds 3 pours (flavors -6 to 6), Large 4 (-8 to 8), Extra Large 5 (-10 to 10).
const SIZES = { small: { name: 'Small', pours: 3, range: 6 }, large: { name: 'Large', pours: 4, range: 8 }, xl: { name: 'Extra Large', pours: 5, range: 10 } };
const GLASSES = [
  { key: 'rocks', name: 'Rocks Glass', size: 'small' },
  { key: 'coupe', name: 'Deco Coupe', size: 'small' },
  { key: 'highball', name: 'Highball', size: 'large' },
  { key: 'chalice', name: 'Cultist Chalice', size: 'large' },
  { key: 'tiki', name: 'Krill Tiki Mug', size: 'xl' },
].map((g) => ({ ...g, ...SIZES[g.size], name: g.name }));

// Ice only matters when the Patron asks for it (as in Star Rail).
const ICE = [
  { key: 'none', name: 'No Ice' },
  { key: 'less', name: 'Less Ice' },
  { key: 'more', name: 'More Ice' },
];
// Infernus' flourish: set the drink alight. Burns off a little Kick, adds Smoke.
const LIGHT = { kick: -1, smoke: 1 };

const GARNISHES = [
  { key: 'bomb_cherry', name: 'Sticky Bomb Cherry', from: "Bebop's Sticky Bomb" },
  { key: 'remling', name: 'Remling Pick', from: "Rem's Lil Helpers" },
  { key: 'crow_feather', name: 'Crow Feather', from: "Vindicta's crows" },
  { key: 'soul_orb', name: 'Soul Orb Pick', from: 'Souls' },
  { key: 'goose_egg', name: 'Golden Goose Egg', from: 'the Golden Goose Egg item' },
  { key: 'flame_peel', name: 'Flaming Peel', from: 'Infernus' },
];

// How often an order names each extra (the rest of the time the player may pick anything there).
const ASKS = { glass: 0.4, ice: 0.4, garnish: 0.35, mix: 0.35 };

// DRAFT lines for his OK: original, in each hero's voice. They never state the flavors (the ticket does).
const PATRONS = {
  bebop: {
    name: 'Bebop', garnish: 'bomb_cherry', glass: 'tiki',
    lines: [
      "Evening, mate! Miss Shelly's down for her nap, so I've got time for one. Make it a good one.",
      "Pour me the usual. Put it on Lash's tab, he owes me for the last punch.",
      "Don't be stingy with it, mate. I'm paying in perfectly legitimate money.",
    ],
  },
  rem: {
    name: 'Rem', garnish: 'remling', glass: 'coupe',
    lines: [
      "Can I get the one on my list? I wanna drink it and then nap right here on the bar.",
      "The Remlings said I'm allowed one. Then bed. Then maybe another one. Maybe.",
      "I brought my pillow so I don't have to walk home after!",
    ],
  },
  vindicta: {
    name: 'Vindicta', garnish: 'crow_feather', glass: 'highball',
    lines: [
      "Make it exactly as I asked. I have a long night of hunting ahead.",
      "Pour. I'll drink to Hathorne's disciples, and to how few of them are left.",
      "I don't need conversation, bartender. I need my drink.",
    ],
  },
  mo_krill: {
    name: 'Mo & Krill', garnish: 'goose_egg', glass: 'tiki',
    lines: [
      "Just the one, pal. The big guy can't hold a glass with those claws, so I'm drinking for both of us.",
      "Make it snappy, pal. We got a tunnel to finish before sunrise. Strictly business. Crime business.",
      "Krill's sniffing your bottles again. Means he likes the place. Pour before he starts digging.",
    ],
  },
  paige: {
    name: 'Paige', garnish: 'soul_orb', glass: 'coupe',
    lines: [
      "Um, hi! I wrote my order down so I wouldn't get nervous. Okay, I'm still nervous.",
      "Could you make it like the potion from chapter twelve? Minus the curse, please.",
      "Something to get me through a ritual tonight. Or at least through the first page of it.",
    ],
  },
  lady_geist: {
    name: 'Lady Geist', garnish: 'crow_feather', glass: 'chalice',
    lines: [
      "Be quick about it, darling. I have a gala at the Met and I refuse to arrive sober.",
      "Pour it carefully. Oathkeeper grows restless when I'm kept waiting.",
      "Beauty doesn't wait in line. Make my drink.",
    ],
  },
  holliday: {
    name: 'Holliday', garnish: 'flame_peel', glass: 'rocks',
    lines: [
      "Long ride from home, short temper. Pour me what I asked for, partner.",
      "Let's see what a New York bar does with a proper order.",
      "One drink, then I'm back on the Troubadour's trail.",
    ],
  },
  abrams: {
    name: 'Abrams', garnish: 'flame_peel', glass: 'rocks',
    lines: [
      "Long day. Longer week. Just make it how I said.",
      "Pour it and keep your eyes off the book.",
      "Don't mind the bullet holes in my coat. I'm still thirsty.",
    ],
  },
};

const TIME_MS = 90_000;

const byKey = (list) => Object.fromEntries(list.map((x) => [x.key, x]));
const INGREDIENT = byKey(INGREDIENTS);
const GLASS = byKey(GLASSES);
const ICE_BY_KEY = byKey(ICE);
const GARNISH = byKey(GARNISHES);

// drink: { glass, ice, pours: [ingredient keys], stirred, lit, garnish }
const newDrink = () => ({ glass: null, ice: null, pours: [], stirred: false, lit: false, garnish: null });

function flavorOf(drink) {
  const f = { kick: 0, sweet: 0, smoke: 0 };
  for (const key of drink.pours) for (const a of AXES) f[a] += INGREDIENT[key][a];
  if (drink.lit) { f.kick += LIGHT.kick; f.smoke += LIGHT.smoke; }
  const range = GLASS[drink.glass]?.range; // the glass's flavor range is the end of the bar
  if (range) for (const a of AXES) f[a] = Math.max(-range, Math.min(range, f[a]));
  return f;
}

// req: { axis, tier } -> 'Slightly Sweet'
const reqText = ({ axis, tier }) => TIERS[tier].word(AXIS_WORDS[axis]);
const meets = ({ axis, tier }, flavor) => TIERS[tier].test(flavor[axis]);
// The word for where an axis is now (the meter's caption): 'Very Mellow', 'Smooth'.
function describe(axis, v) {
  const tier = v === 0 ? 'zero' : v === 1 ? 'slightlyUp' : v === -1 ? 'slightlyDown' : v >= 4 ? 'extremelyUp' : v <= -4 ? 'extremelyDown' : v > 0 ? 'veryUp' : 'veryDown';
  return reqText({ axis, tier });
}

const pick = (list, rnd) => list[Math.floor(rnd() * list.length)];
function pickWeighted(list, rnd) {
  let r = rnd() * list.reduce((a, x) => a + x.weight, 0);
  for (const x of list) if ((r -= x.weight) < 0) return x;
  return list.at(-1);
}

// Every multiset of pours of size 0..n (as key lists), so 2 Rye + 1 Lemon shows up once.
function pourSets(n) {
  const out = [];
  const walk = (from, set) => {
    out.push(set.map((i) => INGREDIENTS[i].key));
    if (set.length === n) return;
    for (let i = from; i < INGREDIENTS.length; i++) walk(i, [...set, i]);
  };
  walk(0, []);
  return out;
}
// One drink per distinct flavor a glass can make (pours and the Light). Cached; about 1,000 for an Extra Large glass.
const mixesCache = {};
function mixes(glass) {
  if (mixesCache[glass]) return mixesCache[glass];
  const seen = new Map();
  for (const pours of pourSets(GLASS[glass].pours)) for (const lit of [false, true]) {
    const f = flavorOf({ glass, pours, lit });
    const k = `${f.kick},${f.sweet},${f.smoke}`;
    if (!seen.has(k)) seen.set(k, { pours, lit, flavor: f });
  }
  return (mixesCache[glass] = [...seen.values()]);
}

// order: { patron, line, flavor: [{ axis, tier }] (1-3, in AXES order), glass, ice, garnish (keys or null),
//          stirred (true = Stirred, false = Layered, null = either) }
function makeOrder(rnd = Math.random) {
  for (;;) {
    const order = rollOrder(rnd);
    // an empty glass (lit or not) must never already taste right
    const empties = [{ kick: 0, sweet: 0, smoke: 0 }, { kick: LIGHT.kick, sweet: 0, smoke: LIGHT.smoke }];
    if (!empties.some((f) => order.flavor.every((r) => meets(r, f)))) return order;
  }
}

function rollOrder(rnd) {
  const patron = pick(Object.keys(PATRONS), rnd);
  const p = PATRONS[patron];
  // the drink the order is written from
  const glass = rnd() < 0.6 ? p.glass : pick(GLASSES, rnd).key;
  const pours = Array.from({ length: 1 + Math.floor(rnd() * GLASS[glass].pours) }, () => pick(INGREDIENTS, rnd).key);
  const drink = { glass, ice: pick(ICE, rnd).key, pours, stirred: rnd() < 0.5, lit: rnd() < 0.2, garnish: rnd() < 0.5 ? p.garnish : pick(GARNISHES, rnd).key };
  const flavor = flavorOf(drink);
  // 1 to 3 flavor requests, each a word the drink really is
  const count = pickWeighted([{ n: 1, weight: 2 }, { n: 2, weight: 4 }, { n: 3, weight: 4 }], rnd).n;
  const axes = [...AXES];
  while (axes.length > count) axes.splice(Math.floor(rnd() * axes.length), 1);
  const reqs = axes.map((axis) => {
    const fits = Object.entries(TIERS).filter(([, t]) => t.test(flavor[axis])).map(([tier, t]) => ({ tier, weight: t.weight }));
    return { axis, tier: pickWeighted(fits, rnd).tier };
  });
  return {
    patron, line: pick(p.lines, rnd), flavor: reqs,
    glass: rnd() < ASKS.glass ? glass : null,
    ice: rnd() < ASKS.ice ? drink.ice : null,
    garnish: rnd() < ASKS.garnish ? drink.garnish : null,
    stirred: rnd() < ASKS.mix ? drink.stirred : null,
  };
}

// What the ticket checks. An extra the Patron didn't ask for is always met.
function check(order, drink) {
  const f = flavorOf(drink);
  const res = {
    glass: !!drink.glass && (!order.glass || drink.glass === order.glass),
    ice: !order.ice || drink.ice === order.ice,
    garnish: !order.garnish || drink.garnish === order.garnish,
    stirred: order.stirred == null || !!drink.stirred === order.stirred,
    flavor: order.flavor.map((r) => meets(r, f)),
  };
  res.all = res.glass && res.ice && res.garnish && res.stirred && res.flavor.every(Boolean) && drink.pours.length > 0;
  return res;
}

// A drink that meets the order (the asked Glass, or the smallest that works), or null.
function solve(order) {
  const glasses = order.glass ? [order.glass] : GLASSES.map((g) => g.key);
  for (const glass of glasses) {
    const m = mixes(glass).find((x) => x.pours.length && order.flavor.every((r) => meets(r, x.flavor)));
    if (m) {
      return {
        glass, ice: order.ice ?? 'none', pours: [...m.pours], stirred: order.stirred ?? false, lit: m.lit,
        garnish: order.garnish ?? PATRONS[order.patron]?.garnish ?? null,
      };
    }
  }
  return null;
}

// The Patron's favorite Garnish is a tip only when they didn't name one.
function payout(order, drink, msLeft) {
  if (!(msLeft > 0) || !check(order, drink).all) return 0; // NaN or a missing clock pays nothing
  let m = 1.6;
  if (!order.garnish && drink.garnish && drink.garnish === PATRONS[order.patron]?.garnish) m += 0.2;
  if (msLeft >= TIME_MS / 2) m += 0.2;
  return Math.round(m * 10) / 10;
}

const canPour = (drink) => !!GLASS[drink.glass] && drink.pours.length < GLASS[drink.glass].pours;

// The ticket's rows, in Star Rail's order: Glass, Ice, the flavors, how it's mixed, Garnish. Only what the Patron asked for.
function ticketRows(order, drink) {
  const c = check(order, drink);
  const rows = [];
  if (order.glass) rows.push({ label: 'Glass', text: GLASS[order.glass].name, ok: c.glass });
  if (order.ice) rows.push({ label: 'Ice', text: ICE_BY_KEY[order.ice].name, ok: c.ice });
  order.flavor.forEach((r, i) => rows.push({ label: 'Flavor', text: reqText(r), ok: c.flavor[i] }));
  if (order.stirred != null) rows.push({ label: 'Mix', text: order.stirred ? 'Stirred' : 'Layered', ok: c.stirred });
  if (order.garnish) rows.push({ label: 'Garnish', text: GARNISH[order.garnish].name, ok: c.garnish });
  return rows;
}

module.exports = {
  AXES, AXIS_WORDS, TIERS, INGREDIENTS, SIZES, GLASSES, ICE, LIGHT, GARNISHES, PATRONS, TIME_MS,
  newDrink, flavorOf, reqText, meets, describe, makeOrder, check, solve, payout, canPour, ticketRows,
};
