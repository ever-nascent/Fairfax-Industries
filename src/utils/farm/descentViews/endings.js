// The end of a run, Descent Cleared, the Character Unlock Token, stats and the leaderboard.
const path = require('node:path');
const { AttachmentBuilder, ButtonStyle } = require('discord.js');
const { buffText, BRIDGE } = require('../buffs');
const { rankText, rankOf, BONUS } = require('../rebirth');
const D = require('../descent');
const { splitField } = require('../icons');
const { soulsFile, picture, plural, row, heroText, voiceLine, clock, WIN, LOSS } = require('../views');
const { ASSETS } = require('../../art');
const {
  DAGAIN_ID, DBUILD_ID, DREST_ID, TOKEN_ICON, bestText, button, dembed, patronNames, roomFile, runFace,
  runFields,
} = require('./shared');
const { startView } = require('./start');
const { roomView, runCard } = require('./room');
const { bonusView, imbueView, offerView } = require('./pick');

// ---- the end of a run ----
async function overView(member, run) {
  const d = run.over;
  const { spec } = run;
  const rooms = d.room - 1;
  const e = dembed(LOSS, d.ascension ?? 0).setTitle(`The Descent Ends  -  ${plural(rooms, 'Room')} Cleared`).setThumbnail('attachment://thumb.png');
  const how = run.timedOut ? `${d.hero} ran out of time in Room ${spec.room}.` : spec.kind === 'rival' ? `${spec.rival} won the duel in Room ${spec.room}.${voiceLine(spec.rival, d.hero)}`
    : `${d.hero} fell in Room ${spec.room} to ${D.roomLine(spec)}.`;
  e.setDescription(how);
  const lines = run.log.slice(-5);
  e.addFields(
    { name: 'Reached', value: `Floor ${spec.floor} of ${D.FLOORS}, Room ${spec.room}`, inline: true },
    { name: 'Level', value: `${d.level}`, inline: true },
    ...(d.ascension ? [{ name: 'Ascension', value: `${d.ascension}`, inline: true }] : []),
    { name: 'Your Best', value: bestText(run.best), inline: true },
    { name: 'Battle Log', value: lines.length ? lines.map(([t, text]) => `${clock(t)}   ${text}`).join('\n') : 'Nothing Happened' },
  ).setImage('attachment://hero.jpg'); // no footer
  return { embeds: [e], components: [row(button(`${DAGAIN_ID}:${member.id}`, 'Descend Again', ButtonStyle.Success))], files: [soulsFile(), await roomFile(spec, spec.kind === 'rival' ? 'gloat' : null, false, run.cleared), new AttachmentBuilder(await runCard(d), { name: 'hero.jpg' })], attachments: [] };
}
// ---- the descent cleared: the Patron and the Weakened Patron beaten in the last room (nothing more than
// this and the leaderboard) ----
async function completeView(member, run) {
  const d = run.complete;
  const e = dembed(WIN, d.ascension ?? 0).setTitle('Descent Cleared').setThumbnail('attachment://thumb.png')
    .setDescription(`${d.hero} defeated the ${patronNames(D.specOf(d, D.LAST_ROOM))[0]} in **${clock(run.seconds)}**${d.ascension ? ` on Ascension ${d.ascension}` : ''}!${d.unlocked ? `\n\nAscension ${d.unlocked} unlocked for all your Hero's:\n${D.ASCENSIONS[d.unlocked].text}` : ''}${voiceLine(d.hero, null, undefined, true)}`)
    .addFields(
      ...(d.reborn?.to ? [{ name: 'Reborn', value: `${d.hero} is reborn as **${rankText(member.guild, d.reborn.to)}**: +${Math.round(BONUS * d.reborn.to * 100)}% Health, Weapon Damage and Spirit Power, for good, in the farm and in Descend.` }]
        : d.reborn?.locked ? [{ name: 'Rebirth', value: `To unlock Rebirth's, you must clear a Siege with ${d.hero}.\nUse /farm to start your journey! All Ascension's that you've won with a Hero will count towards your Rebirth!` }] : []),
      ...(d.token ? [{ name: 'Character Unlock Token', value: `Clearing Ascension ${d.ascension} for the first time earnt you a Character Unlock Token!\nUse it on the Switch Hero screen of \`/farm base\` to unlock a hero of your choice!` }] : []),
      { name: 'Level', value: `${d.level}`, inline: true },
      { name: 'Fight Time', value: clock(run.seconds), inline: true },
      { name: 'Descents Cleared', value: `${d.clears}`, inline: true },
    ).setImage('attachment://hero.jpg');
  return { embeds: [e], components: [row(button(`${DAGAIN_ID}:${member.id}`, 'Descend Again', ButtonStyle.Success))], files: [soulsFile(), await runFace(d), new AttachmentBuilder(await runCard(d), { name: 'hero.jpg' })], attachments: [] };
}
// ---- the Character Unlock Token for reaching TOKEN_ROOM (once per member) ----
function tokenView(hero) {
  const e = dembed(0xa98be8).setTitle('Character Unlock Token').setThumbnail('attachment://token.png')
    .setDescription(`${hero} cleared ${D.TOKEN_ROOM} rooms of the descent and earned a **Character Unlock Token**.\nUse it on the Switch Hero screen of \`/farm base\` to unlock any hero.`)
    .setFooter({ text: 'The descent pays one token per member.' });
  return { embeds: [e], files: [soulsFile(), new AttachmentBuilder(TOKEN_ICON, { name: 'token.png' })] };
}
// ---- /farm descend leaderboard ----
// /farm descend stats (private): the member's records (kept all along) and the run counters (counted from Nov
// 4, `descentStats`).
function statsView(member, record, rows) {
  const s = record.descentStats ?? {};
  const place = rows.findIndex((r) => r.id === member.id);
  const best = record.bestDescent;
  const records = [
    `**Highest Ascension Unlocked:** ${D.ascensionOf(record)}`,
    `**Highest Ascension Cleared:** ${record.descentCleared >= 0 ? record.descentCleared : 'None Yet'}`,
    `**Descents Cleared:** ${record.descentClears ?? 0}`,
    `**Best Run:** ${best?.rooms ? `${best.hero}, ${best.rooms >= D.LAST_ROOM ? 'Cleared' : plural(best.rooms, 'room')}${best.ascension ? ` on Ascension ${best.ascension}` : ''}` : 'None Yet'}`,
    `**Leaderboard:** ${place >= 0 ? `#${place + 1} of ${rows.length}` : 'Not on It Yet'}`,
  ];
  const killers = Object.entries(s.killedBy ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const counters = [
    `**Runs Started:** ${s.runs ?? 0}`, `**Deaths:** ${s.deaths ?? 0}`, `**Abandoned:** ${s.abandoned ?? 0}`,
    `**Rooms Cleared:** ${s.rooms ?? 0}`, `**Bosses Beaten:** ${s.bosses ?? 0}`, `**Rivals Beaten:** ${s.rivals ?? 0}`, `**Event Rooms:** ${s.events ?? 0}`,
    `**Deadliest:** ${killers.length ? killers.map(([what, n]) => `${what}: ${n}`).join(', ') : 'Nothing Yet'}`,
  ];
  const heroes = Object.entries(record.descentBest ?? {}).filter(([, rooms]) => rooms > 0).sort((a, b) => b[1] - a[1])
    .map(([hero, rooms]) => { const rank = rankOf(record.heroes?.[hero]?.rebirth); return `${heroText(member.guild, hero)}${hero}  -  ${rooms >= D.LAST_ROOM ? 'Cleared' : plural(rooms, 'room')}${rank ? `  -  ${rankText(member.guild, rank)}` : ''}`; });
  const e = dembed().setTitle('Your Descend Stats').addFields(
    { name: 'Records', value: records.join('\n') },
    { name: 'Runs', value: counters.join('\n') },
    ...splitField('Best Room by Hero', heroes.length ? heroes : ['No runs yet.']),
  ).setFooter({ text: 'Run counters started on Nov 4, 2026.' });
  if (record.descent) e.setDescription(`In a run now: **${record.descent.hero}**, Room ${record.descent.room}${record.descent.ascension ? `, Ascension ${record.descent.ascension}` : ''}.`);
  return { embeds: [e], files: [soulsFile()] };
}
function leaderboardView(member, rows, record) {
  const mineAt = rows.findIndex((r) => r.id === member.id);
  const e = dembed().setTitle('Descend Leaderboard').setDescription(rows.length
    ? rows.slice(0, 10).map((r, i) => `**${i + 1}.** <@${r.id}>  -  ${r.ascension ? `**Ascension ${r.ascension}**, ` : ''}${r.rooms >= D.LAST_ROOM ? `**Cleared**${r.clears > 1 ? ` x${r.clears}` : ''}` : `${plural(r.rooms, 'room')}, Floor ${D.floorOf(r.rooms + 1)}`}  -  ${r.hero}${r.rebirth ? `  -  ${rankText(member.guild, r.rebirth)}` : ''}`).join('\n')
    : 'Nobody has made a run yet. Start one with `/farm descend run`.');
  e.addFields({ name: 'Your Best', value: record.bestDescent?.rooms ? `${bestText(record.bestDescent)}${mineAt >= 0 ? `  -  #${mineAt + 1}` : ''}` : 'None Yet', inline: true });
  const heroes = Object.entries(record.descentBest ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (heroes.length) e.addFields({ name: 'Your Heroes', value: heroes.map(([h, n]) => `${h}  -  ${plural(n, 'room')}`).join('\n'), inline: true });
  e.setFooter({ text: `Score: the highest Ascension, then rooms cleared in one run, ${D.LAST_ROOM} at most.` });
  return { embeds: [e], components: [], files: [soulsFile()] };
}
// A Buff found in the room just left: a window of its own between the pick and the next room. Not a room, no
// fight, just Continue.
function findView(member, d, { note = null } = {}) {
  const f = d.finding;
  const little = f.kind === 'little';
  const lines = [...(note ? [note, ''] : []), 'Found a Buff.',
    ...(little ? [`**${buffText(f.key)}**`, 'Permanent for this run.']
      : [`**${BRIDGE[f.key].name} Bridge Buff**`, BRIDGE[f.key].text, `Lasts through Floor **${D.floorOf(f.room)}**.`])];
  const icon = little ? path.join(ASSETS, 'farm', 'buffs', `${f.key}.png`) : path.join(ASSETS, 'emojis', `powerup_${f.key}.png`);
  const e = dembed(undefined, d.ascension ?? 0).setTitle('Buff Found').setThumbnail('attachment://thumb.png').setDescription(lines.join('\n')).addFields(runFields(d))
    .setFooter({ text: `Floor ${D.floorOf(f.room)} of ${D.FLOORS}` });
  const components = [row(button(`${DREST_ID}:${member.id}:${f.room}:found`, 'Continue', ButtonStyle.Success), button(`${DBUILD_ID}:${member.id}`, 'Your Build'))];
  return { embeds: [e], components, files: [soulsFile(), picture(icon)] };
}
// The run's current screen: the start screen (no run), the pick (still), the Buff window, or the next room.
const screen = async (member, record, opts = {}) => (!record.descent ? startView(member, record)
  : opts.quit ? roomView(member, record.descent, opts) // Abandon from any screen (an older message too) asks first
  : record.descent.phase === 'offer' ? offerView(member, record.descent, opts)
    : record.descent.phase === 'imbue' ? imbueView(member, record.descent)
      : record.descent.phase === 'bonus' ? bonusView(member, record.descent)
        : record.descent.finding ? findView(member, record.descent, opts) : roomView(member, record.descent, opts));
// A Buff's line as a boss pick shows it: `n` stacks, a boss's worth unless told otherwise.
const buffLine = (key, n = D.BOSS_BUFFS) => buffText(key, n);

module.exports = { overView, completeView, tokenView, statsView, leaderboardView, screen, buffLine };
