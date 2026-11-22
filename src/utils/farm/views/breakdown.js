// The Damage Breakdown under a fight's result, and /farm jungle roam.
const path = require('node:path');
const { AttachmentBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { itemByName } = require('../stats');
const { COOLDOWN: ROAM_COOLDOWN } = require('../roam');
const { roamCard, BRIDGE_COLOR, GOLD } = require('../roamCard');
const { itemFile } = require('../itemArt');
const { BRIDGE, buffText } = require('../buffs');
const { fmt, titleCase } = require('../../format');
const { powerupIcon, mapIcon, withIcon, splitField, iconOf } = require('../icons');
const { ICONS, WIN, clock, embed, plural, row, soulsFile, span, timeLeft } = require('./shared');

// ---- Damage Breakdown: a button under a fight's or a duel's result, answered privately ----
// Every point of the hero's damage by what dealt it (engine.js damageBreakdown): the gun, melee, each ability
// and each item.
const DAMAGE_ID = 'farm_damage'; // button "Damage Breakdown": farm_damage:<user id>:<fight id> (anyone may press it)
// buttons on the breakdown (a private message): farm_dmgtab:<fight id>:<damage | taken | heal | build | foes>
const DAMAGETAB_ID = 'farm_dmgtab';
const damageButton = (ownerId, id) => row(new ButtonBuilder().setCustomId(`${DAMAGE_ID}:${ownerId}:${id}`).setLabel('Damage Breakdown').setStyle(ButtonStyle.Secondary));
// The breakdown's four pages: the hero's damage, the enemies' damage, and both builds as the fight started.
function damageTabs(id, run, tab) {
  const tabs = [['damage', `${run.hero}'s Damage`], ['taken', 'Enemy Damage'], ['heal', 'Healing'], ['build', `${run.hero}'s Build`], ['foes', 'Enemy Build']];
  return row(...tabs.map(([key, label]) => new ButtonBuilder().setCustomId(`${DAMAGETAB_ID}:${id}:${key}`).setLabel(label.slice(0, 80))
    .setStyle(key === tab ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(key === tab)));
}
const DAMAGE_GROUPS = { weapon: 'Weapon & Melee', ability: 'Abilities', item: 'Items' };
const shareOf = (total) => (n) => { const pct = (n / total) * 100; return pct < 1 ? '<1%' : `${Math.round(pct)}%`; };
// What each enemy dealt the hero, by move (`run.taken`: engine.js enemyDamage).
function enemyDamageView(run) {
  const taken = run.taken ?? [];
  const total = taken.reduce((s, x) => s + x.dealt, 0);
  const theirs = taken.reduce((s, x) => s + (x.self ? 0 : x.dealt), 0);
  const own = total - theirs; // what the hero's own abilities cost it (Victor)
  const share = shareOf(total);
  const e = embed().setTitle(`Enemy Damage  -  vs ${run.hero}`)
    .setDescription(total ? `${theirs ? `${run.rival ?? 'The enemies'} dealt **${fmt(theirs)}** damage to ${run.hero}` : `Nothing else dealt ${run.hero} any damage`}${own ? `, and ${run.hero}'s own abilities cost **${fmt(own)}**` : ''} in ${clock(run.seconds)}.` : `Nothing dealt ${run.hero} any damage.`);
  if (taken.length) e.addFields(taken.slice(0, 25).map((x) => ({ name: `${x.name}  -  ${fmt(x.dealt)}  -  ${share(x.dealt)}`.slice(0, 256), value: splitField('', x.by.map((m) => `${named(m.name)}  -  ${fmt(m.dealt)}`))[0]?.value ?? '' })));
  return { embeds: [e], files: [soulsFile()] };
}
// What healed the hero, how much and when (`run.healing`: engine.js healBreakdown). Heals in back-to-back
// seconds read as one span.
function whenText(times, max = 12) {
  const spans = [];
  for (const [t, n] of times) {
    const last = spans.at(-1);
    if (last && t - last.to <= 1) { last.to = t; last.n += n; } else spans.push({ from: t, to: t, n });
  }
  const lines = spans.slice(0, max).map((s) => `${clock(s.from)}${s.to > s.from ? `-${clock(s.to)}` : ''}  +${fmt(s.n)}`);
  if (spans.length > max) lines.push(`... and ${spans.length - max} more`);
  return lines.join('\n');
}
function healingView(run) {
  const h = run.healing ?? { total: 0, by: [] };
  const share = shareOf(h.total);
  const e = embed().setTitle(`${run.hero}'s Healing`)
    .setDescription(h.total ? `${run.hero} healed **${fmt(h.total)}** health in ${clock(run.seconds)}.` : `Nothing healed ${run.hero} in this fight.`);
  if (h.by.length) e.addFields(h.by.slice(0, 25).map((x) => ({ name: `${x.name}  -  ${fmt(x.healed)}  -  ${share(x.healed)}`.slice(0, 256), value: [x.parts?.length ? splitField('', x.parts.map((p) => `${named(p.name)}  -  ${fmt(p.healed)}  -  ${share(p.healed)}`))[0]?.value ?? '' : '', whenText(x.times) || (x.parts?.length ? '' : 'A little every second.')].filter(Boolean).join('\n\n').slice(0, 1024) })));
  return { embeds: [e], files: [soulsFile()] };
}
// The lines under a damage entry (Gun, a spirit-scaled ability or item): what its damage was made of, by item
// (engine.js madeOfParts). Quoted, top 8.
// "<icon> : Name" for an ability or item, else just the name
const named = (name) => [iconOf(name), name].filter(Boolean).join(' : ');
function madeOfLines(d) {
  if (!d.parts?.some((p) => p.name !== 'Base')) return '';
  return [...d.parts.filter((p) => p.name !== 'Base').slice(0, 7), ...d.parts.filter((p) => p.name === 'Base')].map((p) => `\n> ${named(p.name)}  -  ${fmt(p.dealt)}`).join('');
}
function damageView(run) {
  const total = run.damage.reduce((s, d) => s + d.dealt, 0);
  const share = shareOf(total);
  const e = embed().setTitle(`${run.hero}'s Damage Breakdown`)
    .setDescription(total ? `${run.hero} dealt **${fmt(total)}** damage${run.rival ? ` to ${run.rival}` : ''} in ${clock(run.seconds)}.` : `${run.hero} dealt no damage.`);
  for (const [kind, name] of Object.entries(DAMAGE_GROUPS)) {
    const mine = run.damage.filter((d) => d.kind === kind);
    if (mine.length) e.addFields(splitField(`${name}  -  ${share(mine.reduce((s, d) => s + d.dealt, 0))}`, mine.map((d) => `${named(d.name)}  -  ${fmt(d.dealt)}  -  ${share(d.dealt)}${madeOfLines(d)}`)));
  }
  return { embeds: [e], files: [soulsFile()] };
}
// A hero's first siege win pays a Character Unlock Token: its own message after the result, like a legendary drop.
const TOKEN_COLOR = 0xa98be8; // the token's violet
function tokenView(hero) {
  const e = embed(TOKEN_COLOR).setTitle('Character Unlock Token').setThumbnail('attachment://token.png')
    .setDescription(`${hero} beat the Base Siege and earned a **Character Unlock Token**.
Use it on the Switch Hero screen to unlock any hero.`)
    .setFooter({ text: 'Each hero earns one from its first siege win.' });
  return { embeds: [e], files: [soulsFile(), new AttachmentBuilder(path.join(ICONS, 'unlock-token.png'), { name: 'token.png' })] };
}
// A legendary drop (levels.js rollLegendary) is its own gold message right after the fight result: the item's name,
// every number on its card with the game's own labels, and its picture.
// `equipped`: it went into the legendary slot (the hero's first); otherwise it is kept to change to on the hero screen.
function legendaryView(name, equipped = true) {
  const card = itemByName(name);
  const lines = [...new Map(Object.entries(card).filter(([k]) => k.startsWith('Info')).flatMap(([, info]) => info.Main).map((l) => [l.Key, l])).values()]
    // a missing label is the key, split into words
    .map((l) => `${l.Prefix === '{s:sign}' ? (l.Value > 0 ? '+' : '') : l.Prefix}${(+l.Value.toFixed(2)).toLocaleString('en-US')}${l.Postfix.trim()} ${l.Label.replace(/Tech/g, 'Spirit').replace(/([a-z])([A-Z])/g, '$1 $2')}`);
  const e = embed(parseInt(GOLD.slice(1), 16)).setTitle('Legendary Drop')
    .setDescription([`**${name}**`, ...lines, '', equipped ? titleCase("It's in your hero's legendary slot.") : titleCase('Kept with your legendaries: change which one is in the slot on the Hero screen.')].join('\n')).setImage('attachment://legendary.png');
  return { embeds: [e], files: [soulsFile(), new AttachmentBuilder(itemFile(name), { name: 'legendary.png' })] };
}
// ---- /farm jungle roam ----
// One drawn card (roamCard.js) with the finds, buffs, bridge buff and souls; the text under it is the
// readable detail. Colour: the bridge
// buff's own colour when one was found, gold for a permanent buff or a Sinner's Sacrifice, green otherwise.
async function roamView(haul) {
  const hero = haul.hero;
  const total = Object.values(haul.finds).reduce((s, n) => s + n, 0);
  const gained = {};
  for (const b of haul.buffs) gained[b] = (gained[b] ?? 0) + 1;
  const hex = (c) => parseInt(c.slice(1), 16);
  const color = haul.bridge ? hex(BRIDGE_COLOR[haul.bridge]) : haul.buffs.length || haul.finds.sinner ? hex(GOLD) : WIN;
  // the wiki's Vault Camp icon (Nov 4)
  const vault = haul.finds.sinner ? `\n${withIcon(mapIcon('vault_camp'), `Cleared a Vault Camp: ${plural(haul.finds.sinner, "Sinner's Sacrifice")}.`)}` : '';
  const e = embed(color).setTitle('Roam').setDescription(`${hero} roamed the map and picked up ${plural(total, 'thing')}.${vault}`)
    .setImage('attachment://roam.jpg')
    .setFooter({ text: `Next roam in ${span(ROAM_COOLDOWN)}  -  ${haul.bridge ? 'Bridge buff found' : `This hour's bridge buff: ${BRIDGE[haul.bridgeNow].name}`}` });
  if (haul.buffs.length) e.addFields({ name: `Buffs Gained  -  they stay with ${hero} for good`, value: Object.entries(gained).map(([k, n]) => buffText(k, n)).join('\n') });
  if (haul.bridge) e.addFields({ name: `${BRIDGE[haul.bridge].name} Bridge Buff  -  used on ${hero}'s next fight`, value: withIcon(powerupIcon(haul.bridge), BRIDGE[haul.bridge].text) });
  return { embeds: [e], components: [], files: [soulsFile(), new AttachmentBuilder(await roamCard(haul, gained), { name: 'roam.jpg' })], attachments: [] };
}
const notReady = (what, left) => `${what} isn't ready yet. Ready in ${timeLeft(left)}.`;

module.exports = {
  DAMAGE_ID, DAMAGETAB_ID, damageButton, damageTabs, enemyDamageView, healingView, damageView, tokenView,
  legendaryView, roamView, notReady,
};
