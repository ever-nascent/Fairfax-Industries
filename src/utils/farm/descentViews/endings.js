// The end of a run, Descent Cleared, the Character Unlock Token, stats and the leaderboard.
const path = require('node:path');
const { AttachmentBuilder, ButtonStyle } = require('discord.js');
const { buffText, BRIDGE } = require('../buffs');
const { rankText, rankOf, BONUS } = require('../rebirth');
const descentLogic = require('../descent');
const { splitField } = require('../icons');
const { embed, soulsFile, picture, plural, row, heroText, voiceLine, clock, WIN, LOSS } = require('../views');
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
  const descent = run.over;
  const { spec } = run;
  const rooms = descent.room - 1;
  const endEmbed = dembed(LOSS, descent.ascension ?? 0)
    .setTitle(`The Descent Ends  -  ${plural(rooms, 'Room')} Cleared`)
    .setThumbnail('attachment://thumb.png');
  const how = run.timedOut ? `${descent.hero} ran out of time in Room ${spec.room}.` : spec.kind === 'rival' ? `${spec.rival} won the duel in Room ${spec.room}.${voiceLine(spec.rival, descent.hero)}`
    : `${descent.hero} fell in Room ${spec.room} to ${descentLogic.roomLine(spec)}.`;
  endEmbed.setDescription(how);
  const lines = run.log.slice(-5);
  endEmbed.addFields(
    { name: 'Reached', value: `Floor ${spec.floor} of ${descentLogic.FLOORS}, Room ${spec.room}`, inline: true },
    { name: 'Level', value: `${descent.level}`, inline: true },
    ...(descent.ascension ? [{ name: 'Ascension', value: `${descent.ascension}`, inline: true }] : []),
    { name: 'Your Best', value: bestText(run.best), inline: true },
    {
      name: 'Battle Log',
      value: lines.length ? lines.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Nothing Happened',
    },
  ).setImage('attachment://hero.jpg'); // no footer
  return {
    embeds: [endEmbed],
    components: [row(button(`${DAGAIN_ID}:${member.id}`, 'Descend Again', ButtonStyle.Success))],
    files: [
      soulsFile(), await roomFile(spec, spec.kind === 'rival' ? 'gloat' : null, false, run.cleared),
      new AttachmentBuilder(await runCard(descent), { name: 'hero.jpg' }),
    ],
    attachments: [],
  };
}
// ---- the descent cleared: the Patron and the Weakened Patron beaten in the last room (nothing more than
// this and the leaderboard) ----
async function completeView(member, run) {
  const descent = run.complete;
  const clearEmbed = dembed(WIN, descent.ascension ?? 0)
    .setTitle('Descent Cleared')
    .setThumbnail('attachment://thumb.png')
    .setDescription(`${descent.hero} defeated the ${patronNames(descentLogic.specOf(descent, descentLogic.LAST_ROOM))[0]} in **${clock(run.seconds)}**${descent.ascension ? ` on Ascension ${descent.ascension}` : ''}!${descent.unlocked ? `\n\nAscension ${descent.unlocked} unlocked for all your Hero's:\n${descentLogic.ASCENSIONS[descent.unlocked].text}` : ''}${voiceLine(descent.hero, null, undefined, true)}`)
    .addFields(
      ...(descent.reborn?.to ? [{
        name: 'Reborn',
        value: `${descent.hero} is reborn as **${rankText(member.guild, descent.reborn.to)}**: +${Math.round(BONUS * descent.reborn.to * 100)}% Health, Weapon Damage and Spirit Power, for good, in the farm and in Descend.`,
      }]
        : descent.reborn?.locked
          ? [{
            name: 'Rebirth',
            value: `To unlock Rebirth's, you must clear a Siege with ${descent.hero}.\nUse /farm to start your journey! All Ascension's that you've won with a Hero will count towards your Rebirth!`,
          }]
          : []),
      ...(descent.token
        ? [{
          name: 'Character Unlock Token',
          value: `Clearing Ascension ${descent.ascension} for the first time earnt you a Character Unlock Token!\nUse it on the Switch Hero screen of \`/farm base\` to unlock a hero of your choice!`,
        }]
        : []),
      { name: 'Level', value: `${descent.level}`, inline: true },
      { name: 'Fight Time', value: clock(run.seconds), inline: true },
      { name: 'Descents Cleared', value: `${descent.clears}`, inline: true },
    ).setImage('attachment://hero.jpg');
  return {
    embeds: [clearEmbed],
    components: [row(button(`${DAGAIN_ID}:${member.id}`, 'Descend Again', ButtonStyle.Success))],
    files: [soulsFile(), await runFace(descent), new AttachmentBuilder(await runCard(descent), { name: 'hero.jpg' })],
    attachments: [],
  };
}
// ---- the Character Unlock Token for reaching TOKEN_ROOM (once per member) ----
function tokenView(hero) {
  const tokenEmbed = embed(0xa98be8).setTitle('Descend').setThumbnail('attachment://token.png')
    .setDescription(
      `${hero} cleared **${descentLogic.TOKEN_ROOM} Rooms** of the Descend\nand earned a **Character Unlock Token**.\n\n`
      + 'Use it on the Switch Hero screen\nof `/farm base` to unlock any hero.',
    )
    .setFooter({ text: 'The descent pays one token per member.' });
  return { embeds: [tokenEmbed], files: [new AttachmentBuilder(TOKEN_ICON, { name: 'token.png' })] };
}
// ---- /farm descend leaderboard ----
// /farm descend stats (private): the member's records (kept all along) and the run counters (counted from Nov
// 4, `descentStats`).
function statsView(member, record, rows) {
  const stats = record.descentStats ?? {};
  const place = rows.findIndex((leaderRow) => leaderRow.id === member.id);
  const best = record.bestDescent;
  const records = [
    `**Highest Ascension Unlocked:** ${descentLogic.ascensionOf(record)}`,
    `**Highest Ascension Cleared:** ${record.descentCleared >= 0 ? record.descentCleared : 'None Yet'}`,
    `**Descents Cleared:** ${record.descentClears ?? 0}`,
    `**Best Run:** ${best?.rooms ? `${best.hero}, ${best.rooms >= descentLogic.LAST_ROOM ? 'Cleared' : plural(best.rooms, 'room')}${best.ascension ? ` on Ascension ${best.ascension}` : ''}` : 'None Yet'}`,
    `**Leaderboard:** ${place >= 0 ? `#${place + 1} of ${rows.length}` : 'Not on It Yet'}`,
  ];
  const killers = Object.entries(stats.killedBy ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 3);
  const counters = [
    `**Runs Started:** ${stats.runs ?? 0}`, `**Deaths:** ${stats.deaths ?? 0}`,
    `**Abandoned:** ${stats.abandoned ?? 0}`,
    `**Rooms Cleared:** ${stats.rooms ?? 0}`, `**Bosses Beaten:** ${stats.bosses ?? 0}`,
    `**Rivals Beaten:** ${stats.rivals ?? 0}`, `**Event Rooms:** ${stats.events ?? 0}`,
    `**Deadliest:** ${killers.length ? killers.map(([killer, kills]) => `${killer}: ${kills}`).join(', ') : 'Nothing Yet'}`,
  ];
  const heroes = Object
    .entries(record.descentBest ?? {})
    .filter(([, rooms]) => rooms > 0)
    .sort((left, right) => right[1] - left[1])
    .map(([hero, rooms]) => {
      const rank = rankOf(record.heroes?.[hero]?.rebirth);
      return `${heroText(member.guild, hero)}${hero}  -  ${rooms >= descentLogic.LAST_ROOM ? 'Cleared' : plural(rooms, 'room')}${rank ? `  -  ${rankText(member.guild, rank)}` : ''}`;
    });
  const statsEmbed = dembed().setTitle('Your Descend Stats').addFields(
    { name: 'Records', value: records.join('\n') },
    { name: 'Runs', value: counters.join('\n') },
    ...splitField('Best Room by Hero', heroes.length ? heroes : ['No runs yet.']),
  ).setFooter({ text: 'Run counters started on Nov 4, 2026.' });
  if (record.descent) statsEmbed.setDescription(`In a run now: **${record.descent.hero}**, Room ${record.descent.room}${record.descent.ascension ? `, Ascension ${record.descent.ascension}` : ''}.`);
  return { embeds: [statsEmbed], files: [soulsFile()] };
}
function leaderboardView(member, rows, record) {
  const mineAt = rows.findIndex((leaderRow) => leaderRow.id === member.id);
  const boardEmbed = dembed().setTitle('Descend Leaderboard').setDescription(rows.length
    ? rows
      .slice(0, 10)
      .map((leaderRow, index) => `**${index + 1}.** <@${leaderRow.id}>  -  ${leaderRow.ascension ? `**Ascension ${leaderRow.ascension}**, ` : ''}${leaderRow.rooms >= descentLogic.LAST_ROOM ? `**Cleared**${leaderRow.clears > 1 ? ` x${leaderRow.clears}` : ''}` : `${plural(leaderRow.rooms, 'room')}, Floor ${descentLogic.floorOf(leaderRow.rooms + 1)}`}  -  ${leaderRow.hero}${leaderRow.rebirth ? `  -  ${rankText(member.guild, leaderRow.rebirth)}` : ''}`)
      .join('\n')
    : 'Nobody has made a run yet. Start one with `/farm descend run`.');
  boardEmbed.addFields({
    name: 'Your Best',
    value: record.bestDescent?.rooms
      ? `${bestText(record.bestDescent)}${mineAt >= 0 ? `  -  #${mineAt + 1}` : ''}`
      : 'None Yet',
    inline: true,
  });
  const heroes = Object
    .entries(record.descentBest ?? {})
    .filter(([, rooms]) => rooms > 0)
    .sort((left, right) => right[1] - left[1]).slice(0, 6);
  if (heroes.length) boardEmbed.addFields({
    name: 'Your Heroes',
    value: heroes.map(([heroName, rooms]) => `${heroName}  -  ${plural(rooms, 'room')}`).join('\n'),
    inline: true,
  });
  boardEmbed.setFooter({ text: `Score: the highest Ascension, then rooms cleared in one run, ${descentLogic.LAST_ROOM} at most.` });
  return { embeds: [boardEmbed], components: [], files: [soulsFile()] };
}
// A Buff found in the room just left: a window of its own between the pick and the next room. Not a room, no
// fight, just Continue.
function findView(member, descent, { note = null } = {}) {
  const finding = descent.finding;
  const little = finding.kind === 'little';
  const lines = [...(note ? [note, ''] : []), 'Found a Buff.',
    ...(little ? [`**${buffText(finding.key)}**`, 'Permanent for this run.']
      : [
        `**${BRIDGE[finding.key].name} Bridge Buff**`,
        BRIDGE[finding.key].text,
        `Lasts through Floor **${descentLogic.floorOf(finding.room)}**.`,
      ])];
  const icon = little
    ? path.join(ASSETS, 'farm', 'buffs', `${finding.key}.png`)
    : path.join(ASSETS, 'emojis', `powerup_${finding.key}.png`);
  const findEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle('Buff Found')
    .setThumbnail('attachment://thumb.png')
    .setDescription(lines.join('\n'))
    .addFields(runFields(descent))
    .setFooter({ text: `Floor ${descentLogic.floorOf(finding.room)} of ${descentLogic.FLOORS}` });
  const components = [row(
    button(`${DREST_ID}:${member.id}:${finding.room}:found`, 'Continue', ButtonStyle.Success),
    button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
  )];
  return { embeds: [findEmbed], components, files: [soulsFile(), picture(icon)] };
}
// The run's current screen: the start screen (no run), the pick (still), the Buff window, or the next room.
const screen = async (member, record, options = {}) => (!record.descent ? startView(member, record)
  // Abandon from any screen (an older message too) asks first
  : options.quit ? roomView(member, record.descent, options)
  : record.descent.phase === 'offer' ? offerView(member, record.descent, options)
    : record.descent.phase === 'imbue' ? imbueView(member, record.descent)
      : record.descent.phase === 'bonus' ? bonusView(member, record.descent)
        : record.descent.finding
          ? findView(member, record.descent, options)
          : roomView(member, record.descent, options));
// A Buff's line as a boss pick shows it: `n` stacks, a boss's worth unless told otherwise.
const buffLine = (key, count = descentLogic.BOSS_BUFFS) => buffText(key, count);

module.exports = { overView, completeView, tokenView, statsView, leaderboardView, screen, buffLine };
