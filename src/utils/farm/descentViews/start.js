// The start screen, picking a hero and an Ascension, and Two Doors.
const { ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { hasHero } = require('../play');
const D = require('../descent');
const { bonusLines } = require('../corruption');
const { abilityIcon } = require('../icons');
const { soulsFile, plural, row, heroText, heroPicture } = require('../views');
const { roster, heroInfo } = require('../hero');
const { heroEmoji } = require('../../heroes');
const { rejuvIcon } = require('../../format');
const {
  DASC_ID, DBEGIN_ID, DBUILD_ID, DDOOR_ID, DFIRSTPICK_ID, DFIRST_ID, DHERO_ID, DQUIT_ID, TRAVEL_ROOMS,
  ascensionName, ascensionText, button, dembed, pointMenu, roomTitle, runFace, runFields, slugOf,
} = require('./shared');

// ---- the start screen: rules, the member's best, and which hero to descend with ----
// `ascension`: the level picked (default: the highest unlocked); it is fixed once the run starts.
async function startView(member, record, selected = null, ascension = null) {
  const guild = member.guild;
  const top = D.ascensionOf(record);
  const asc = Number.isInteger(ascension) && ascension >= 0 && ascension <= top ? ascension : top;
  const mine = roster().filter((n) => hasHero(record, n));
  const runs = Object.entries(record.descentBest ?? {}).filter(([, rooms]) => rooms > 0).sort((a, b) => b[1] - a[1]);
  const best = record.bestDescent?.rooms ? [record.bestDescent.hero, record.bestDescent.rooms, record.bestDescent.ascension] : runs[0];
  const runLine = ([hero, rooms, a]) => `${heroText(guild, hero)}${hero}  -  **${plural(rooms, 'Room')}**${a ? `  -  Ascension ${a}` : ''}`;
  // his own wording and line breaks
  const e = dembed(undefined, top ? asc : null).setDescription([
    'Traverse the depths of the Soul',
    'Sanctum with one of your Heroes.',
    `**${D.FLOORS} Floors, ${D.LAST_ROOM} Rooms,** starting`,
    'from **Level 0** with no **Items**.',
    '',
    "Once a **Room** is **Cleared**, you'll choose",
    'to receive **1 of 3 Random Items**.',
    '',
    'Every **5th** **Room** is a **Boss**, which',
    'when defeated, will earn your Hero',
    `one **${rejuvIcon()} Rejuv**, an **Item**, and Buffs.`,
    '',
    'A **Patron** (the Archmother or the', 'Hidden King) waits at the bottom,',
    'and a **single** death ends your run.',
  ].join('\n')).addFields(
    { name: 'Your Best Runs', value: best ? runLine(best) : 'None Yet' },
    { name: 'Other Runs.', value: runs.filter(([hero]) => hero !== best?.[0]).map(runLine).join('\n') || 'No other runs yet.' },
  );
  // (shown once Ascension 1 is unlocked: clearing the descent says so)
  if (top) e.addFields({ name: ascensionName(asc), value: ascensionText(asc) });
  const files = [soulsFile()];
  if (selected) {
    e.setThumbnail('attachment://thumb.png');
    files.push(await heroPicture(selected));
  }
  e.setFooter({ text: top ? 'The Ascension cannot be changed once the run starts.' : 'Pick a Hero that you have unlocked.' });
  const options = mine.slice(0, 25).map((n) => ({ label: n, value: n, emoji: heroEmoji(guild, slugOf(n)), default: n === selected, description: record.descentBest?.[n] ? `Best: ${plural(record.descentBest[n], 'room')}` : 'No run yet' }));
  const components = [row(new StringSelectMenuBuilder().setCustomId(`${DHERO_ID}:${member.id}:${asc}`).setPlaceholder('Choose a Hero to Descend With').addOptions(options))];
  if (top) {
    components.push(row(new StringSelectMenuBuilder().setCustomId(`${DASC_ID}:${member.id}:${selected ?? ''}`).setPlaceholder('Choose an Ascension')
      .addOptions(Array.from({ length: top + 1 }, (_, a) => ({ label: ascensionName(a).slice(0, 100), value: String(a), default: a === asc, description: (a ? D.ASCENSIONS[a].text : 'The descent as it is.').slice(0, 100) })))));
  }
  if (selected) components.push(row(button(`${DBEGIN_ID}:${member.id}:${selected}:${asc}`, `Descend with ${selected}${asc ? ` on Ascension ${asc}` : ''}`, ButtonStyle.Success)));
  return { embeds: [e], components, files };
}
// A member with no hero who ran /farm descend: pick the first one here, then land on the start screen (not
// the farm's home).
async function firstHeroView(member, selected = null) {
  const guild = member.guild;
  const names = [...roster()].sort((x, y) => x.replace(/^The /, '').localeCompare(y.replace(/^The /, '')));
  const halves = names.length <= 25 ? [names] : [names.slice(0, Math.ceil(names.length / 2)), names.slice(Math.ceil(names.length / 2))];
  const components = halves.map((part, i) => row(new StringSelectMenuBuilder().setCustomId(`${DFIRST_ID}:${member.id}${i ? `:${i}` : ''}`)
    .setPlaceholder(halves.length > 1 ? `${part[0]} to ${part.at(-1)}` : 'Choose a Hero')
    .addOptions(part.map((n) => ({ label: n, value: n, emoji: heroEmoji(guild, slugOf(n)), default: n === selected })))));
  const e = dembed().setTitle(selected ?? 'Pick Your Hero').setFooter({ text: 'Your first Hero is free.' });
  const files = [soulsFile()];
  if (!selected) e.setDescription('Choose a Hero to take down the Soul Sanctum.');
  else {
    e.setDescription(`__Take ${selected} down?__`).addFields({ name: 'Abilities', value: heroInfo(selected).map(([name, text], i) => `${[abilityIcon(name), `**${name}${i === 3 ? ', Ultimate' : ''}**`].filter(Boolean).join(' : ')}\n${text}`).join('\n\n').slice(0, 1024) })
      .setThumbnail('attachment://thumb.png');
    files.push(await heroPicture(selected));
    components.push(row(button(`${DFIRSTPICK_ID}:${member.id}:${selected}`, 'Select', ButtonStyle.Success)));
  }
  return { embeds: [e], components, files };
}
// The Broker's footer (his voice, original lines in his style: a streetwise New York dealer, grey-area
// jokes). Fixed by the seed, so a redraw keeps its line.
const BROKER_LINES = [
  'Psst. Over here. I got something with a little bite to it.',
  "It ain't a curse. It's a feature with a side order of regret.",
  "Everything's a little cursed if you squint.",
  'No refunds, no receipts, no cops. Pay the man.',
  "Power ain't free, pal. It's just cheaper than you think.",
  "A little pain now, a lot of gain later. That's the whole pitch.",
  'I never sold you nothing. We just had a nice chat.',
  'Drink some water. Cursed items dry you out.',
];
// How a wounded hero is found (5 variations). Each finishes "<emoji> <Hero>...".
const WOUNDED_LINES = [
  'lies injured against the wall.',
  'staggers into the room from behind you.',
  'slumps against a crate, clutching their side.',
  'limps out of the dark, leaving a trail behind them.',
  'crawls toward you from a pile of rubble.',
  'sits propped against the doorway, barely staying upright.',
];
const brokerLine = (seed, room) => BROKER_LINES[Math.floor(D.dice(seed, room, 'broker-line')() * BROKER_LINES.length)];
// What corrupting `name` changes, in full (the Broker's View Item dropdown).
const brokerAbout = (name) => `**${name}**\n${(bonusLines(name).join('\n') || 'None Listed').slice(0, 960)}`;
// ---- Two Doors: the doors a run stands before, what each one shows, and a button per door ----
const DOOR_ROOMS = { ...TRAVEL_ROOMS, teleporter: ['A Teleporter', 'Step In and land in a room with no fight'] };
const doorNames = (doors) => doors.map((x, i) => (x.travel ? "Mirage's Door" : (doors.filter((y) => !y.travel).length === 2 ? ['Left Door', 'Right Door'] : ['Left Door', 'Middle Door', 'Right Door'])[i]));
function doorLines(door) {
  if (door.mystery) return ['**Mystery Room**', 'What waits inside is not known.'];
  if (door.kind === 'fight') return ['**Fight Room**', ...D.roomLine(door).split(', ')];
  if (door.kind === 'rift') return ['**The Rift**', `**${door.rivals.length}** ${door.rivals.length === 1 ? 'Hero is' : 'Heroes are'} Battling to Win it.`];
  const [name, about] = DOOR_ROOMS[door.kind];
  return [`**${name}**`, `${about}.`];
}
// The Doorman's Doorway, on the screen of the room after the one it was used in: what is behind the door left
// open, and its Step Back button.
const doorwayFields = (d) => D.doorwayOpen(d).map((x) => ({ name: 'The Doorway', value: [...doorLines(x), `Step back to Room ${x.room} and play it too.`].join('\n').slice(0, 1024), inline: true }));
const doorwayRow = (member, d) => { const open = D.doorwayOpen(d); return open.length ? [row(...open.map((x, i) => button(`${DDOOR_ID}:${member.id}:${d.room}:b${i}`, open.length > 1 ? `Step Back: ${doorLines(x)[0].replaceAll('*', '')}`.slice(0, 80) : 'Step Back Through the Doorway')))] : []; };
async function doorsView(member, d, spec, note) {
  const names = doorNames(spec.doors);
  const e = dembed(undefined, d.ascension ?? 0).setTitle(roomTitle(spec)).setThumbnail('attachment://thumb.png')
    .setDescription([...(note ? [note, ''] : []), 'The way forward splits here. Pick a door.', '', 'A Fight Room and a Mystery Room give a Level and a pick.', 'Every other door gives a Level and what is inside it.'].join('\n'))
    .addFields(spec.doors.map((x, i) => ({ name: names[i], value: doorLines(x).join('\n').slice(0, 1024), inline: true })))
    .addFields(doorwayFields(d))
    .addFields(runFields(d)).setFooter({ text: `Floor ${spec.floor} of ${D.FLOORS}: ${D.FLOOR_NAMES[spec.floor - 1]}` });
  const points = pointMenu(member.id, d);
  return { embeds: [e], files: [soulsFile(), await runFace(d)], components: [...(points ? [points] : []),
    row(...spec.doors.map((x, i) => button(`${DDOOR_ID}:${member.id}:${d.room}:${i}`, names[i], ButtonStyle.Primary))),
    ...doorwayRow(member, d),
    row(button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'))] };
}

module.exports = {
  startView, firstHeroView, WOUNDED_LINES, brokerLine, brokerAbout, doorwayFields, doorwayRow, doorsView,
};
