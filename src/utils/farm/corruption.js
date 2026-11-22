// What corrupting an item does, written for members (show the benefits and the drawback, neatly).
// The bonuses are shown the way the wiki and the game show them: each changed stat with the game's own label,
// before -> after
// ("Shock Damage 43 -> 80", "Jump Radius 10m -> 15m"). The labels, units and base values come from
// deadlock-api.com (unofficial; the
// same API the legendaries come from), saved in assets/farm/corrupted.json and refreshed once a day at
// startup (loadCorruptionLabels; was weekly until /item, Oct 30).
// Without that file (offline, the API down) the bonuses fall back to the item card's CorruptedUpgrades with
// names made from their keys.
const fs = require('node:fs');
const path = require('node:path');
const { ASSETS } = require('../art');
const { itemByName, DRAWBACKS } = require('./stats');
const tooltips = require('./tooltips');

const FILE = path.join(ASSETS, 'farm', 'corrupted.json');
const API = 'https://api.deadlock-api.com/v1/assets/items/by-type/upgrade';
// the same labels for an item's enhanced bonuses (the API's `upgrades`, the wiki's PropertyUpgrades)
const ENHANCED_FILE = path.join(ASSETS, 'farm', 'enhanced.json');
const MAX_AGE = 24 * 3600 * 1000;

// { item name: [{ key, bonus, label, postfix, prefix, base, shown, round }] }
let labels = null;
let enhanced = null;
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
const readLabels = () => (labels ??= readJson(FILE));
const readEnhanced = () => (enhanced ??= readJson(ENHANCED_FILE));
const UPGRADES = {
  corrupted: (wikiItem) => wikiItem.corrupted_info?.property_upgrades,
  enhanced: (wikiItem) => wikiItem.upgrades?.[0]?.property_upgrades,
};

// deadlock-api's item list -> the labels file's shape: every shop item with corrupted (or, `kind` 'enhanced',
// enhanced) upgrades.
function fromApi(items, kind = 'corrupted') {
  const labelsByItem = {};
  for (const wikiItem of items) {
    const upgrades = UPGRADES[kind](wikiItem);
    if (!wikiItem.shopable || wikiItem.disabled || !upgrades?.length) continue;
    const shown = new Set();
    for (const section of wikiItem.tooltip_sections ?? []) for (const attribute of section.section_attributes
      ?? []) for (const group of [
        'properties',
        'important_properties',
        'elevated_properties',
      ]) for (const property of attribute[group] ?? []) shown.add(property);
    labelsByItem[wikiItem.name] = upgrades.map((upgrade) => {
      const property = wikiItem.properties?.[upgrade.name] ?? {};
      return {
        key: upgrade.name,
        bonus: String(upgrade.bonus),
        label: property.label ?? null,
        postfix: property.postfix ?? '',
        prefix: property.prefix ?? '',
        base: property.value ?? null,
        shown: shown.has(upgrade.name),
        round: !!upgrade.round_corrupted_bonus,
        section: property.tooltip_section ?? null,
      };
    });
  }
  return labelsByItem;
}

// On startup: download the labels when the file is missing or a day old. Never throws; the old file (or the
// fallback) stays in use.
async function loadCorruptionLabels({ fetchImpl = fetch, now = Date.now() } = {}) {
  try {
    if (fs.existsSync(FILE)
      && fs.existsSync(ENHANCED_FILE)
      && fs.existsSync(tooltips.FILE)
      && now - fs.statSync(FILE).mtimeMs < MAX_AGE) return readLabels();
    const response = await fetchImpl(API, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`deadlock-api.com answered ${response.status}`);
    const items = await response.json();
    // the item tooltips come from the same list
    const tips = Object.fromEntries(Object.entries(tooltips.fromApi(items)).filter(([name]) => itemByName(name)));
    if (Object.keys(tips).length >= 100) tooltips.save(tips);
    const enh = fromApi(items, 'enhanced');
    if (Object.keys(enh).length >= 20) { fs.writeFileSync(ENHANCED_FILE, JSON.stringify(enh)); enhanced = enh; }
    const fresh = fromApi(items);
    if (Object.keys(fresh).length < 20) throw new Error(`only ${Object.keys(fresh).length} corruptible items came back`);
    fs.writeFileSync(FILE, JSON.stringify(fresh));
    labels = fresh;
    console.log(`[farm] Corruption labels saved for ${Object.keys(fresh).length} items`);
  } catch (error) {
    console.error('[farm] Corruption labels:', error.message);
  }
  return readLabels();
}

const numberOf = (amount) => parseFloat(String(amount ?? 0)) || 0;
const show = (amount) => `${+amount.toFixed(2)}`;
// A value as the game writes it: `prefix` '{s:sign}' = a sign on anything but 0, '+' / '-' = that sign
// written before it.
function written(statValue, { prefix, postfix }) {
  const sign = prefix === '{s:sign}'
    ? (statValue > 0 ? '+' : statValue < 0 ? '-' : '')
    : prefix === '+' || prefix === '-' ? prefix : statValue < 0 ? '-' : '';
  return `${sign}${show(Math.abs(statValue))}${postfix}`;
}
// "BonusFireRate" -> "Fire Rate" (only when the labels file has nothing for an item).
const nameOfKey = (key) =>
  key
    .replace(/^Bonus/, '')
    .replace(/Tech/g, 'Spirit')
    .replace(/Magic/g, 'Spirit')
    .replace(/Percent|Pct/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();

// The corrupted (or, `kind` 'enhanced', enhanced) bonuses of an item, one line each: "Shock Damage 43 → 80".
// Only the stats the game's tooltip shows, each once.
function bonusLines(name, kind = 'corrupted') {
  const upgrades = (kind === 'enhanced' ? readEnhanced() : readLabels())[name];
  if (!upgrades?.length) {
    const ups = itemByName(name)?.[kind === 'enhanced' ? 'PropertyUpgrades' : 'CorruptedUpgrades'] ?? {};
    return Object
      .entries(ups)
      .map(([
        key,
        amount,
      ]) => `${nameOfKey(key)} ${numberOf(amount) > 0 ? '+' : ''}${show(numberOf(amount))}${/m$/.test(String(amount)) ? 'm' : ''}`);
  }
  const seen = new Set();
  const lines = [];
  // two stats with one label (Frenzy's always-on Fire Rate and its active one): the one outside the innate
  // section is named by its section
  const shownList = upgrades.filter((upgrade) => upgrade.shown && upgrade.label);
  const twice = new Set(shownList
    .map((upgrade) => upgrade.label)
    .filter((label, position, all) => all.indexOf(label) !== position));
  for (const upgrade of shownList) {
    const label = twice.has(upgrade.label) && upgrade.section && upgrade.section !== 'innate'
      ? `${upgrade.label} (${upgrade.section[0].toUpperCase()}${upgrade.section.slice(1)})`
      : upgrade.label;
    const base = numberOf(upgrade.base);
    let after = base + numberOf(upgrade.bonus);
    if (upgrade.round) after = Math.round(after);
    const line = `${label} ${written(base, upgrade)} → ${written(after, upgrade)}`;
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  return lines;
}

// The drawback, label first like the bonuses: "Move Speed -2.1 m/s".
const drawbackLine = ({ drawback, amount }) =>
  `${DRAWBACKS[drawback].name} -${show(amount)}${DRAWBACKS[drawback].unit}`;

// A corrupted item's whole block for an embed field: Bonuses, then Drawback (a field holds at most 1,024 characters).
function corruptionBlock(corrupted) {
  const bonuses = bonusLines(corrupted.name);
  return [
    `**Bonuses**`,
    ...(bonuses.length ? bonuses : ['None Listed']),
    '',
    '**Drawback**',
    drawbackLine(corrupted),
  ].join('\n').slice(0, 1024);
}

// Tests: use these labels instead of the file.
const setLabels = (loaded, kind = 'corrupted') => { if (kind === 'enhanced') enhanced = loaded; else labels = loaded; };

module.exports = {
  loadCorruptionLabels,
  fromApi,
  setLabels,
  bonusLines,
  drawbackLine,
  corruptionBlock,
  FILE,
  ENHANCED_FILE,
};
