// The picture on the hero screen (/farm hero, or the Hero button on /farm base), drawn after the in-game HUD
// ("it looks a lot better than
// ours"): the level badge with its ring and the souls, the three stat groups under their emblems (weapon
// orange, vitality green, spirit purple),
// the items as the HUD shows them (the item's own picture with its tier numeral in the corner, 2 x 2 per kind
// = the HUD's 6 x 2 grid), and the ability bar: white discs with
// the ability glyphs, numbered 1-4, with the three upgrade pips above each. Art: assets/farm/ui and
// assets/farm/items (the game's own icons from
// deadlock-api.com, see assets/CREDITS.txt), ability glyphs from assets/trivia/abilities.
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');
const { ASSETS, loadSouls, drawSouls, halftone, grain, grainAndVignette, jpeg } = require('../art');
const { SOULS, FONT, image, label } = require('./roamCard');
const { MAX_TIER, TIER_COSTS, SLOTS, MAX_ITEMS, unlockLevel } = require('./levels');
const { itemByName } = require('./stats');
const { itemFile, CORRUPTED_FRAME, enhancedOverlay, crackOverlay } = require('./itemArt');
const { paintOverlay } = require('./paintSplash');
const { fusedTile, halfPath } = require('./fuseStitch');
const { flameFrame, emberOverlay } = require('./emberFrame');
const { fmt } = require('../format');
const { RANKS } = require('./rebirth');

const CARD_WIDTH = 800;
// room under the ability names for "Unlocks at level N" (+22, Oct 28: a fifth stat row, Headshot Precision /
// Melee Armor)
const BASE_H = 982;
const PAD = 32;
const READY = '#7dffb3';
const UI = path.join(ASSETS, 'farm', 'ui');
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
// The three kinds, in the game's colours: `tile` is an owned item's tile (top and bottom of its shading),
// `ink` the glyph on it.
const KIND = {
  weapon: {
    name: 'Weapon', color: '#f2a544', rgb: '242,165,68', tile: ['#f7c583', '#eb9a3c'], ink: '#3a2106',
    emblem: 'weapon.png',
  },
  vitality: {
    name: 'Vitality', color: '#93d63f', rgb: '147,214,63', tile: ['#a9e25a', '#7cc22c'], ink: '#14300a',
    emblem: 'vitality.png',
  },
  spirit: {
    name: 'Spirit', color: '#cf9bff', rgb: '207,155,255', tile: ['#dab4ff', '#b77cf4'], ink: '#2b0f4f',
    emblem: 'spirit.png',
  },
};
// Which stats go under which emblem: the first is the big number, the rest are rows of [label on the stat
// sheet, icon in assets/farm/ui].
const STATS = {
  weapon: [
    ['Bullet Damage'], ['Fire Rate', 'stat-fire-rate'], ['Ammo', 'stat-ammo'],
    ['Lifesteal', 'stat-lifesteal'], ['Precision', 'stat-precision'], ['Headshot Precision', 'stat-headshot'],
  ],
  vitality: [
    ['Health'], ['Movement Speed', 'stat-move-speed'], ['Health Regen', 'stat-health-regen'],
    ['Spirit Armor', 'stat-spirit-resist'], ['Bullet Armor', 'stat-bullet-resist'],
    ['Melee Armor', 'stat-melee-resist'],
  ],
  spirit: [
    ['Spirit Power'], ['Ability Cooldown', 'stat-cooldown'], ['Ability Range', 'stat-range'],
    ['Ability Duration', 'stat-duration'],
  ],
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']; // V: a legendary

const textures = new Map(); // the film grain, one per card height (a legendary adds a row)

// A one-colour copy of a glyph (the game's icons are white on nothing), kept per file, colour and size.
const tints = new Map();
async function tinted(file, color, size) {
  const key = `${file}|${color}|${size}`;
  if (!tints.has(key)) {
    const img = await image(file);
    const canvas = createCanvas(size, size);
    const context = canvas.getContext('2d');
    const scale = Math.min(size / img.width, size / img.height);
    context.drawImage(
      img,
      (size - img.width * scale) / 2,
      (size - img.height * scale) / 2,
      img.width * scale,
      img.height * scale,
    );
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = color;
    context.fillRect(0, 0, size, size);
    tints.set(key, canvas);
  }
  return tints.get(key);
}

// Writes `text` no wider than `maxW`: the font shrinks from `px` until it fits.
function fit(context, text, x, y, maxW, px, min = 9) {
  let size = px;
  context.font = FONT(size);
  while (size > min && context.measureText(text).width > maxW) context.font = FONT(--size);
  context.fillText(text, x, y, maxW);
}

const box = (context, x, y, width, height, radius, fill, stroke, lw = 1.5) => {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  if (fill) { context.fillStyle = fill; context.fill(); }
  if (stroke) { context.lineWidth = lw; context.strokeStyle = stroke; context.stroke(); }
};

// The legendary slot's tile: gold, its own row under the 12 items, drawn only once the hero has a legendary.
const LEGENDARY = { rgb: '255,196,72', tile: ['#ffd77a', '#e9a92f'], ink: '#3d2603' };
const TILE = 100;
const NAME_H = 32;
const LEGEND_H = TILE + NAME_H + 40; // the row's height: its label, the tile and the name under it

// One item's tile at (x, y): the item's own picture (the game's shop art, as the HUD shows it) with a glow in
// its kind's colour (a flat tile with
// the HUD glyph only when that picture is missing), its tier in the corner and its name under it. `frame` /
// `frameWidth`: the border (`null`: no
// border and no glow, the legendary's tile: "remove that").
// `flags` = { corrupted, enhanced, fragile, painted }: the Item's marks over its picture.
// `fusedWith` (Victor's Abomination, Descend) = { name, kind, flags } of the second Item: the tile is then
// his stitched template
// (fuseStitch.js), this Item left of the scar and that one right of it, each with its own marks, tier tab and
// half of the border.
// null: no shop art for it
const artOf = async (name) => { try { return await image(itemFile(name)); } catch { return null; } };
// The marks, drawn by a plain function (the fused template draws them inside each half's clip, so nothing in
// it may wait).
async function marker(name, flags) {
  const frame = flags.corrupted ? await image(CORRUPTED_FRAME) : null;
  return (context, x, y) => {
    if (flags.enhanced) enhancedOverlay(context, x, y, TILE, TILE); // the wiki's blue gradient over the picture
    if (frame) context.drawImage(frame, x, y, TILE, TILE); // the game's corrupted frame over the picture
    if (flags.tempered) emberOverlay(context, x, y, TILE, name); // a Tempered Item (Descend, Infernus' fire) burns
    if (flags.fragile) crackOverlay(context, x, y, TILE, TILE, name); // a Fragile Item (Descend's Broker) is cracked
    // Violet's replica (Descend) is splashed with paint
    if (flags.painted) paintOverlay(context, x, y, TILE, TILE, name);
  };
}
// The tier numeral on a corner triangle in the Item's kind colour, like the shop (orange Weapon, green
// Vitality, purple Spirit).
function tierTab(context, name, x, y, kind, left = false) {
  const tier = ROMAN[itemByName(name)?.Tier ?? 0];
  if (!tier) return;
  const tabLength = 40, edge = left ? x : x + TILE, dir = left ? 1 : -1;
  context.save();
  context.beginPath();
  context.roundRect(x, y, TILE, TILE, 12);
  context.clip();
  context.beginPath();
  context.moveTo(edge, y);
  context.lineTo(edge + dir * tabLength, y);
  context.lineTo(edge, y + tabLength);
  context.closePath();
  context.fillStyle = kind.tile[1];
  context.fill();
  context.restore();
  context.textAlign = 'center';
  context.fillStyle = kind.ink;
  context.font = FONT(13);
  context.fillText(tier, edge + dir * 11, y + 15);
}
async function itemTile(context, name, kind, x, y, frame = `rgba(${kind.rgb},0.9)`, frameWidth = 2, flags = {}, fusedWith = null) {
  const art = await artOf(name);
  const mark = await marker(name, flags);
  // a Tempered Item's border is hot gold (its flames are drawn first, in heroCard)
  if (flags.tempered && frame) frame = 'rgba(255,205,90,1)';
  context.save();
  context.shadowColor = `rgba(${kind.rgb},0.45)`;
  context.shadowBlur = frame ? 14 : 0;
  const fill = context.createLinearGradient(x, y, x, y + TILE);
  fill.addColorStop(0, kind.tile[0]);
  fill.addColorStop(1, kind.tile[1]);
  box(context, x, y, TILE, TILE, 12, fill);
  context.restore();
  if (fusedWith) {
    const other = fusedWith.kind;
    const markB = await marker(fusedWith.name, fusedWith.flags ?? {});
    await fusedTile(context, x, y, TILE,
      { art, tile: kind.tile, rgb: kind.rgb, over: (canvas) => mark(canvas, x, y) },
      { art: await artOf(fusedWith.name), tile: other.tile, rgb: other.rgb, over: (canvas) => markB(canvas, x, y) });
    for (const [side, scale] of [['a', kind], ['b', other]]) { // each half of the border in its own Item's kind
      context.save();
      halfPath(context, x, y, TILE, side);
      context.clip();
      box(context, x, y, TILE, TILE, 12, null, `rgba(${scale.rgb},0.9)`, frameWidth);
      context.restore();
    }
    tierTab(context, name, x, y, kind, true);
    tierTab(context, fusedWith.name, x, y, other);
  } else {
    context.save();
    context.beginPath();
    context.roundRect(x, y, TILE, TILE, 12);
    context.clip();
    if (art) context.drawImage(art, x, y, TILE, TILE);
    else {
      try {
        context.drawImage(
          await tinted(path.join(ASSETS, 'farm', 'items', `${slug(name)}.png`), kind.ink, 72),
          x + 14,
          y + 16,
        );
      } catch { /* the name under the tile says what it is */ }
    }
    mark(context, x, y);
    context.restore();
    if (frame) box(context, x, y, TILE, TILE, 12, null, frame, frameWidth);
    tierTab(context, name, x, y, kind);
  }
  // the name under the tile, on one or two lines
  context.textAlign = 'center';
  context.fillStyle = 'rgba(255,255,255,0.85)';
  context.font = FONT(12);
  const shown = fusedWith ? `${name} + ${fusedWith.name}` : name;
  const words = shown.split(' ');
  const lines = words.length > 1 && context.measureText(shown).width > TILE + 6
    ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')]
    : [shown];
  lines.forEach((line, scale) => fit(context, line, x + TILE / 2, y + TILE + 14 + scale * 13, TILE + 8, 12));
  context.textAlign = 'left';
}

// view: { hero, progress, pointsLeft, abilities: [{ slot, name, tier, locked }], stats: { label: text },
// items: { weapon: [names], vitality: [...], spirit: [...] }, souls,
// corrupted: item name (or a list of names) | undefined, legendary: the one in the legendary slot | undefined
// (the card grows a row for it),
// counter: { top, amount, label } | undefined (a /farm descend run: what stands in for the level's souls and
// the hero's souls, which a run has none of) }
async function heroCard(view) {
  const cardHeight = BASE_H + (view.legendary ? LEGEND_H : 0);
  const canvas = createCanvas(CARD_WIDTH, cardHeight);
  const context = canvas.getContext('2d');
  const bg = context.createLinearGradient(0, 0, CARD_WIDTH, cardHeight);
  bg.addColorStop(0, '#141a18');
  bg.addColorStop(1, '#0a0c0d');
  context.fillStyle = bg;
  context.fillRect(0, 0, CARD_WIDTH, cardHeight);
  halftone(
    context,
    0,
    0,
    CARD_WIDTH,
    cardHeight,
    14,
    (across, down) => Math.max(0, across * 0.9 + (1 - down) * 0.5 - 0.75) * 0.9,
    'rgba(171,255,227,0.08)',
  );
  const souls = await loadSouls();
  const levelInfo = view.progress;

  // ---- level badge (a ring that fills toward the next level), what is left to it, and the souls ----
  const [bx, by, br] = [PAD + 52, 86, 44];
  context.beginPath();
  context.arc(bx, by, br, 0, Math.PI * 2);
  context.fillStyle = '#1b2421';
  context.fill();
  context.lineWidth = 8;
  context.strokeStyle = 'rgba(255,255,255,0.12)';
  context.stroke();
  context.beginPath();
  context.arc(
    bx,
    by,
    br,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, Math.min(1, levelInfo.into / levelInfo.needed)),
  );
  context.strokeStyle = SOULS;
  context.lineCap = 'round';
  context.stroke();
  context.lineCap = 'butt';
  context.textAlign = 'center';
  context.fillStyle = '#fff';
  fit(context, `${levelInfo.level}`, bx, by + 15, 62, 44);
  context.textAlign = 'left';
  context.font = FONT(15);
  context.fillStyle = SOULS;
  context.fillText(
    view.counter?.top
      ?? (levelInfo.max ? 'MAX LEVEL' : `${fmt(Math.round(levelInfo.needed - levelInfo.into))} TO NEXT`),
    bx + 66,
    62,
  );
  if (!view.counter) drawSouls(context, souls, bx + 66, 76, 40);
  context.font = '44px Radiance';
  context.fillStyle = SOULS;
  const amount = view.counter?.amount ?? fmt(view.souls);
  const ax = view.counter ? bx + 66 : bx + 96;
  context.fillText(amount, ax, 112);
  const amountW = context.measureText(amount).width;
  context.font = FONT(14);
  context.fillStyle = 'rgba(171,255,227,0.6)';
  context.fillText(view.counter?.label ?? 'YOUR SOULS', ax + 10 + amountW, 110);
  // ability points to spend, top right
  const pointColor = view.pointsLeft ? READY : 'rgba(255,255,255,0.35)';
  context.textAlign = 'right';
  context.font = '44px Radiance';
  context.fillStyle = pointColor;
  context.fillText(`${view.pointsLeft}`, CARD_WIDTH - PAD, 98);
  const pw = context.measureText(`${view.pointsLeft}`).width;
  context.drawImage(await tinted(path.join(UI, 'ability-point.svg'), pointColor, 34), CARD_WIDTH - PAD - pw - 44, 66);
  context.font = FONT(14);
  context.fillText(view.pointsLeft === 1 ? 'ABILITY POINT' : 'ABILITY POINTS', CARD_WIDTH - PAD, 122);
  if (view.rebirth) { // Rebirth (rebirth.js): the rank's icon and name above the ability points
    const name = RANKS[view.rebirth - 1];
    context.drawImage(
      await image(path.join(ASSETS, 'ranks', `${String(view.rebirth + 1).padStart(2, '0')}_${name.toLowerCase()}.png`)),
      CARD_WIDTH - PAD - 48,
      8,
      48,
      48,
    );
    context.fillStyle = SOULS;
    context.font = FONT(15);
    context.fillText(`${name.toUpperCase()}  REBIRTH`, CARD_WIDTH - PAD - 56, 38);
  }
  context.textAlign = 'left';

  // ---- stats: a column per kind under its emblem, the big number first ----
  const sTop = 156;
  const sGap = 14;
  const sw = (CARD_WIDTH - 2 * PAD - 2 * sGap) / SLOTS.length;
  const sh = 222; // five rows under the big number
  for (const [slotNumber, slot] of SLOTS.entries()) {
    const kind = KIND[slot];
    const x = PAD + slotNumber * (sw + sGap);
    box(context, x, sTop, sw, sh, 14, 'rgba(255,255,255,0.04)', `rgba(${kind.rgb},0.35)`);
    const [[bigName], ...rows] = STATS[slot];
    const emblem = await image(path.join(UI, kind.emblem));
    const ek = Math.min(64 / emblem.width, 64 / emblem.height);
    context.drawImage(emblem, x + 14, sTop + 14, emblem.width * ek, emblem.height * ek);
    context.fillStyle = kind.color;
    fit(context, view.stats[bigName] ?? '0', x + 90, sTop + 50, sw - 100, 34);
    context.font = FONT(13);
    context.fillStyle = 'rgba(255,255,255,0.55)';
    context.fillText(bigName.toUpperCase(), x + 90, sTop + 70);
    for (const [index, [name, icon]] of rows.entries()) {
      const y = sTop + 102 + index * 23;
      context.drawImage(await tinted(path.join(UI, `${icon}.svg`), kind.color, 20), x + 16, y - 15);
      context.font = FONT(15);
      context.fillStyle = '#fff';
      context.fillText(view.stats[name] ?? '0', x + 44, y);
      context.textAlign = 'right';
      context.font = FONT(13);
      context.fillStyle = 'rgba(255,255,255,0.5)';
      context.fillText(name, x + sw - 14, y);
      context.textAlign = 'left';
    }
  }

  // ---- items: 12 tiles (6 x 2) for any mix of kinds, each in its kind's colour: the item's own picture, its
  // tier in the corner ----
  let iy = sTop + sh + 40;
  label(context, 'Items', PAD, iy);
  iy += 16;
  const COLS = MAX_ITEMS / 2;
  const colGap = (CARD_WIDTH - 2 * PAD - COLS * TILE) / (COLS - 1);
  const held = SLOTS.flatMap((slot) => view.items[slot].map((name) => [name, KIND[slot]]));
  // a fusion is one tile: both Items stitched into it
  const joined = new Map((view.fused ?? []).map(([firstName, secondName]) => [
    firstName,
    held.find(([itemName]) => itemName === secondName),
  ]));
  for (const [secondName] of joined.values()) held.splice(held.findIndex(([itemName]) => itemName === secondName), 1);
  const corruptedOnes = [].concat(view.corrupted ?? []);
  // (a corrupted Item is still Enhanced: both marks show, Nov 13)
  const flagsOf = (name, painted) => {
    const corrupted = corruptedOnes.includes(name);
    return {
      corrupted,
      enhanced: !!view.enhanced?.includes(name),
      fragile: !!view.fragile?.includes(name),
      tempered: !!view.tempered?.[name],
      painted,
    };
  };
  context.textAlign = 'right';
  context.font = FONT(14);
  context.fillStyle = 'rgba(255,255,255,0.45)';
  // a Descend run on Ascension 8+ has fewer slots: the rest are drawn locked (a lock, like the game)
  const open = view.maxItems ?? MAX_ITEMS;
  context.fillText(`${held.length} / ${open}`, CARD_WIDTH - PAD, iy - 4);
  context.textAlign = 'left';
  // a Tempered Item's flames go down first, under every tile and name, so a second-row fire never covers the
  // names above it
  held.forEach(([name], index) => {
    if (view.tempered?.[name] || view.tempered?.[joined.get(name)?.[0]]) flameFrame(
      context,
      PAD + (index % COLS) * (TILE + colGap),
      iy + Math.floor(index / COLS) * (TILE + NAME_H),
      TILE,
      name,
    );
  });
  for (let index = 0; index < MAX_ITEMS; index++) {
    const x = PAD + (index % COLS) * (TILE + colGap);
    const y = iy + Math.floor(index / COLS) * (TILE + NAME_H);
    const [name, kind] = held[index] ?? [];
    if (!name && index >= open) {
      box(context, x, y, TILE, TILE, 12, 'rgba(0,0,0,0.35)', 'rgba(255,255,255,0.10)');
      const size = Math.round(TILE * 0.42);
      context.drawImage(
        await tinted(path.join(UI, 'lock.svg'), 'rgba(255,255,255,0.38)', size),
        x + (TILE - size) / 2,
        y + (TILE - size) / 2,
        size,
        size,
      );
      const note = view.lockedNotes?.[index - open];
      if (note) {
        context.textAlign = 'center';
        context.font = FONT(12);
        context.fillStyle = 'rgba(255,255,255,0.4)';
        context.fillText(note, x + TILE / 2, y + TILE + 16);
        context.textAlign = 'left';
      }
      continue;
    }
    if (!name) { box(context, x, y, TILE, TILE, 12, 'rgba(255,255,255,0.035)', 'rgba(255,255,255,0.12)'); continue; }
    // the last copies of a name are Violet's (her replica goes in after the original, and dropItem takes the
    // first copy)
    const painted = held.slice(index).filter(([itemName]) => itemName === name).length <= (view.replicas
      ?? []).filter((itemName) => itemName === name).length;
    const [secondName, bKind] = joined.get(name) ?? [];
    joined.delete(name); // only the first copy is stitched: a second (Violet's replica) is its own tile
    // a fused Item is one copy: painted only when every copy of it is Violet's
    const fused = secondName
      ? {
        name: secondName,
        kind: bKind,
        flags: flagsOf(
          secondName,
          SLOTS
            .flatMap((slotKey) => view.items[slotKey])
            .filter((itemName) => itemName === secondName).length <= (view.replicas
              ?? []).filter((itemName) => itemName === secondName).length,
        ),
      }
      : null;
    await itemTile(context, name, kind, x, y, undefined, undefined, flagsOf(name, painted), fused);
  }
  iy += 2 * (TILE + NAME_H) + 8;
  if (view.legendary) { // the legendary slot, under the 12
    label(context, 'Legendary', PAD, iy + 16);
    await itemTile(
      context,
      view.legendary,
      LEGENDARY,
      PAD,
      iy + 32,
      null,
      0,
      { enhanced: !!view.enhanced?.includes(view.legendary) },
    );
    iy += LEGEND_H;
  }

  // ---- the ability bar: a dark panel with a green top edge; per ability the three upgrade pips, a white
  // disc with its glyph, its name ----
  const aTop = iy + 8;
  const aH = cardHeight - aTop - 24;
  context.save();
  context.beginPath();
  context.roundRect(PAD, aTop, CARD_WIDTH - 2 * PAD, aH, 16);
  context.clip();
  context.fillStyle = '#272c29';
  context.fillRect(PAD, aTop, CARD_WIDTH - 2 * PAD, aH);
  context.fillStyle = READY;
  context.fillRect(PAD, aTop, CARD_WIDTH - 2 * PAD, 5);
  context.restore();
  const colW = (CARD_WIDTH - 2 * PAD) / view.abilities.length;
  for (const [index, firstName] of view.abilities.entries()) {
    const cx = PAD + colW * index + colW / 2;
    // pips: the dearest tier on top, like the game (5, 2, 1 points)
    for (let tier = MAX_TIER; tier >= 1; tier--) {
      const y = aTop + 20 + (MAX_TIER - tier) * 23;
      const bought = !firstName.locked && firstName.tier >= tier;
      box(context, cx - 62, y, 124, 18, 9, bought ? '#dff0c0' : '#1a1e1c');
      context.textAlign = 'center';
      context.font = FONT(12);
      context.fillStyle = bought ? '#1f2a12' : 'rgba(255,255,255,0.35)';
      context.fillText(`${TIER_COSTS[tier - 1]}`, cx + 6, y + 13);
      context.save(); // the little diamond before the cost
      context.translate(cx - 8, y + 9);
      context.rotate(Math.PI / 4);
      context.fillRect(-3, -3, 6, 6);
      context.restore();
    }
    const cy = aTop + 132;
    context.beginPath();
    context.arc(cx, cy, 40, 0, Math.PI * 2);
    context.fillStyle = firstName.locked ? 'rgba(255,255,255,0.14)' : '#f4f4f4';
    context.fill();
    try {
      const size = firstName.locked ? 34 : 56;
      const glyph = firstName.locked
        ? await tinted(path.join(UI, 'lock.svg'), 'rgba(255,255,255,0.5)', size)
        : await tinted(path.join(ASSETS, 'trivia', 'abilities', `${slug(firstName.name)}.png`), '#141414', size);
      context.drawImage(glyph, cx - size / 2, cy - size / 2);
    } catch { /* no glyph for it */ }
    context.fillStyle = firstName.locked ? 'rgba(255,255,255,0.4)' : '#fff';
    fit(context, firstName.name, cx, cy + 78, colW - 16, 15);
    if (firstName.locked) {
      context.fillStyle = 'rgba(255,255,255,0.4)';
      context.font = FONT(12);
      context.fillText(`Unlocks at Level ${unlockLevel(firstName.slot)}`, cx, cy + 94);
    }
    context.textAlign = 'left';
  }

  if (!textures.has(cardHeight)) textures.set(cardHeight, grain(CARD_WIDTH, cardHeight, 53, 90));
  grainAndVignette(
    context,
    CARD_WIDTH,
    cardHeight,
    textures.get(cardHeight),
    { grainAlpha: 0.3, inner: 300, outer: 640, dark: 0.5 },
  );
  return jpeg(canvas);
}

module.exports = { heroCard };
