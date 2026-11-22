// The game's own item tooltips (every item says exactly what it does, never "effect only"): each section
// (innate, passive,
// active) with its text and the numbers the game shows under it, labels and units included ("+20% Weapon
// Damage within Range", "15m Close Range").
// From deadlock-api.com (unofficial), saved in assets/farm/tooltips.json by the corruption labels' weekly
// download (corruption.js).
// A number is read from the item's own card when it has it, so an enhanced or corrupted card shows its own numbers.
const fs = require('node:fs');
const path = require('node:path');
const { ASSETS } = require('../art');

const FILE = path.join(ASSETS, 'farm', 'tooltips.json');
let loaded = null;
const read = () => (loaded ??= (() => {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
})());

// deadlock-api's item list -> { item name: [{ type: 'innate' | 'passive' | 'active', text, stats: [{ key,
// label, value, prefix, postfix, conditional }] }] }
function fromApi(items) {
  const tooltipsByName = {};
  for (const wikiItem of items) {
    if (!wikiItem.name || !wikiItem.tooltip_sections?.length) continue;
    tooltipsByName[wikiItem.name] = wikiItem.tooltip_sections.map((section) => {
      const keys = [];
      for (const attribute of section.section_attributes ?? []) for (const group of [
        'important_properties',
        'properties',
        'elevated_properties',
      ]) for (const property of attribute[group] ?? []) if (!keys.includes(property)) keys.push(property);
      return {
        type: section.section_type ?? 'passive', // the game leaves a plain passive section unnamed
        text: (section.section_attributes ?? []).map((attribute) => attribute.loc_string).filter(Boolean).join(' '),
        // status names (StatusEffectStun...) have no label or number
        stats: keys
          .map((key) => ({ key, p: wikiItem.properties?.[key] }))
          .filter(({ p: property }) => property?.label && property.value !== undefined)
          .map(({ key, p: property }) => ({
            key,
            label: property.label,
            value: String(property.value),
            prefix: property.prefix ?? '',
            postfix: property.postfix ?? '',
            conditional: property.conditional ?? null,
          })),
      };
    });
  }
  return tooltipsByName;
}

const save = (fresh) => { fs.writeFileSync(FILE, JSON.stringify(fresh)); loaded = fresh; };

// The card's own number for a key (its Info blocks, then Other), else the tooltip's.
const cardValue = (card, key) =>
  Object
    .values(card ?? {})
    .filter((entry) => entry?.Main)
    .flatMap((entry) => [...entry.Main, ...entry.Alt])
    .find((entry) => entry.Key === key)?.Value ?? card?.Other?.[key]?.Value;

// One number as the game writes it: "+20% Weapon Damage within Range", "15m Close Range". Null when there is no number.
function statText(stat, card) {
  const number = parseFloat(cardValue(card, stat.key) ?? stat.value);
  if (!Number.isFinite(number) || number === 0) return null;
  // '-': a slow or a cut ("-24% Move Speed")
  const sign = stat.prefix === '{s:sign}' || stat.prefix === '+'
    ? (number > 0 ? '+' : '-')
    : stat.prefix === '-' || number < 0 ? '-' : '';
  // not "vs. NPCs against NPCs"
  const when = stat.conditional && !stat.label.includes('NPC') ? ` ${stat.conditional.toLowerCase()}` : '';
  return `${sign}${+Math.abs(number).toFixed(2)}${stat.postfix} ${stat.label}${when}`;
}
const HIDDEN = new Set(['Eternal Gift:BuffFrequency']); // the game's number, not this one's (views.js ITEM_NOTES)

// card -> [{ type, text (raw, with the game's markup), stats: ['+20% Weapon Damage within Range',...] }]; []
// when the file has nothing for it.
const sections = (card) =>
  (read()[card?.Name] ?? []).map((section) => ({
    type: section.type,
    text: section.text,
    stats: section.stats
      .filter((st) => !HIDDEN.has(`${card.Name}:${st.key}`))
      .map((st) => statText(st, card))
      .filter(Boolean),
  }));

module.exports = { FILE, fromApi, save, sections };
