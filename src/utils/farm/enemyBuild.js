// View Enemy Build: before a fight, in Hero Farming and /farm descend, a private message with what the enemy
// fights with.
// Camps, bosses, lane enemies and Descend's enemies: health, damage, resists, range, and every blast, crowd
// control and special with its timing,
// then what answers it. A rival hero: its drawn hero card (level, ability tiers, items, stats) like the
// member's own Build screen.
const { AttachmentBuilder } = require('discord.js');
const { buildHero } = require('./hero');
const { heroCard } = require('./heroCard');
const { HEROES: HERO_DATA, ABILITIES } = require('./stats');
const { SLOTS, POOL, LEGENDARY_NAMES } = require('./levels');
const { embed, soulsFile, statsFor, heroPicture } = require('./views');
const { fmt, titleCase } = require('../format');

const COLOR = 0xc0504d;
const EFFECT = {
  stunned: 'Stun',
  silenced: 'Silence',
  grappled: 'Grapple',
  disarmed: 'Disarm',
  slept: 'Sleep',
  cursed: 'Curse',
};
const EFFECT_TEXT = { disarmed: ', no shooting', slept: ', no actions until hit', cursed: ', no actions' };
const BLAST_EFFECT = { curse: 'a curse, no actions', stun: 'a stun', silence: 'a silence', sleep: 'a sleep' };
const DAMAGE = { spirit: 'spirit', melee: 'melee', mixed: 'half weapon, half spirit' };
const rounded = (amount) => +amount.toFixed(1);
const cap = (text) => text[0].toUpperCase() + text.slice(1);

// What one enemy unit does: a bullet point each, "**Label:** what", in Title Case. Seconds and metres are
// written "8s" / "20m"
// so titleCase leaves them small.
function unitLines(unit) {
  const stats = unit.stats;
  const lines = [
    [
      'Health',
      `${fmt(Math.round(stats.maxHealth))}${stats.healthRegen ? `, regenerates ${rounded(stats.healthRegen)} a second` : ''}`,
    ],
    ['Damage', `${rounded(stats.dps)} a second, from ${stats.distance}m`],
    ['Damage Type', DAMAGE[stats.damageType] ?? 'weapon'],
    ['Resists', `bullet ${Math.round(stats.bulletResist * 100)}%, spirit ${Math.round(stats.spiritResist * 100)}%`],
  ];
  if (stats.blast) lines.push([
    cap(stats.blast.what ?? 'curse'),
    `every ${rounded(stats.blast.every)}s, ${fmt(Math.round(stats.blast.damage))} true damage and ${BLAST_EFFECT[(stats.blast.tags ?? ['sleep'])[0]] ?? 'a sleep'} for ${rounded(stats.blast.curse)}s`,
  ]);
  if (stats.slam) lines.push([
    'Melee Slam',
    `every ${rounded(stats.slam.every)}s, ${fmt(Math.round(stats.slam.damage * stats.dps / stats.slam.dps))} melee damage + ${rounded(stats.slam.maxHealthPct * stats.dps / stats.slam.dps * 100)}% of your max health`,
  ]);
  for (const control of stats.controls ?? []) lines.push([
    EFFECT[control.verb] ?? cap(control.verb),
    `every ${rounded(control.every)}s, for ${rounded(control.duration)}s${EFFECT_TEXT[control.verb] ?? ''}`,
  ]);
  if (stats.special) lines.push([
    stats.special.name,
    `${Math.round((stats.special.chance ?? 0.1) * 100)}% chance each second, ${stats.special.text ?? 'a special attack'}`,
  ]);
  if (stats.drain) lines.push(['Lifesteal', `heals ${Math.round(stats.drain * 100)}% of the damage it deals`]);
  if (stats.antiHeal) lines.push([
    'Anti-Heal',
    `its hits cut your healing by ${Math.round(stats.antiHeal.cut * 100)}% for ${rounded(stats.antiHeal.seconds)}s`,
  ]);
  return lines.map(([label, text]) => `- **${label}:** ${titleCase(text)}`);
}
// What answers their curses and crowd control: its own field (it read oddly jammed into the footer).
const COUNTERS = [
  'Unstoppable',
  'Cloak of Opportunity',
  'Reactive Barrier',
  'Indomitable',
  'Dispel Magic',
  'Counterspell',
  'Debuff Resist',
];
const counters = (units) => (units.some((unit) => unit.stats.blast || unit.stats.controls?.length || unit.stats.special)
  ? { name: 'Counters', value: COUNTERS.map((control) => `- ${control}`).join('\n') } : null);

// The enemies as one message: `sections` [{ label?, units }] (the siege has a section per stage), a field for
// each different enemy in a section
// (identical ones counted), then Counters. `note`: the footer, one plain sentence.
function npcBuildView(title, sections, note = null) {
  const buildEmbed = embed(COLOR).setTitle(`Enemy Build  -  ${title}`);
  const fields = [];
  for (const { label, units } of sections) {
    const groups = new Map();
    for (const unit of units) {
      const lines = unitLines(unit);
      const key = `${unit.name}|${lines.join('|')}`;
      groups.set(key, { name: unit.name, lines, count: (groups.get(key)?.count ?? 0) + 1 });
    }
    for (const group of groups.values()) fields.push({
      name: `${label ? `${label}: ` : ''}${group.count > 1 ? `${group.count}x ` : ''}${group.name}`.slice(0, 256),
      value: group.lines.join('\n').slice(0, 1024),
    });
  }
  const counter = counters(sections.flatMap((stats) => stats.units));
  buildEmbed.addFields([...fields.slice(0, counter ? 24 : 25), ...(counter ? [counter] : [])]);
  if (note) buildEmbed.setFooter({ text: note.slice(0, 2048) });
  return { embeds: [buildEmbed], files: [soulsFile()] };
}

// A rival hero's build from the kit it will fight with (encounter.js rivalKit): the same drawn card as the
// member's own.
// `title` / `top` / `color`: the same card for the member's own hero (heroBuildView).
async function rivalBuildView(rival, kit, {
  health = 1,
  note = null,
  title = null,
  top = 'RIVAL',
  color = COLOR,
} = {}) {
  const unit = buildHero(rival, kit);
  const level = kit.boons ?? 0;
  const abilities = Object
    .entries(HERO_DATA[rival].BoundAbilities)
    .map(([slot, { Key }]) => ({
      slot: Number(slot),
      name: ABILITIES[Key].Name,
      tier: kit.tiers?.[slot] ?? 0,
      locked: Number(slot) > (kit.unlocked ?? 4),
    }));
  const items = Object.fromEntries(SLOTS.map((slot) => [
    slot,
    (kit.items ?? []).filter((amount) => POOL[slot].includes(amount)),
  ]));
  const legendary = (kit.items ?? []).find((amount) => LEGENDARY_NAMES.includes(amount));
  const card = await heroCard({
    hero: rival, progress: {
      level,
      into: 0,
      needed: 1,
      max: false,
    }, pointsLeft: 0, abilities, stats: statsFor(unit.stats), items, souls: 0, enhanced: kit.enhanced
      ?? [], ...(legendary ? { legendary } : {}),
    counter: { top, amount: fmt(Math.round(unit.stats.maxHealth * health)), label: 'HEALTH' },
  });
  const buildEmbed = embed(color)
    .setTitle(title ?? `Enemy Build  -  ${rival}  -  Level ${level}`)
    .setImage('attachment://rival-build.jpg')
    .setThumbnail('attachment://rival.png');
  if (note) buildEmbed.setFooter({ text: note });
  return {
    embeds: [buildEmbed],
    files: [
      soulsFile(),
      (await heroPicture(rival)).setName('rival.png'),
      new AttachmentBuilder(card, { name: 'rival-build.jpg' }),
    ],
  };
}

// The member's own hero as it went into a fight (the breakdown's build page): the same card, the hero's own colours.
const heroBuildView = (hero, kit, note = 'The build as the fight started.') =>
  rivalBuildView(
    hero,
    kit,
    { note, title: `${hero}'s Build  -  Level ${kit.boons ?? 0}`, top: 'AT THE FIGHT', color: undefined },
  );

module.exports = { npcBuildView, rivalBuildView, heroBuildView, unitLines };
