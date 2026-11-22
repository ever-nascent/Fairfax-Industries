// The start screen, picking a hero and an Ascension, and Two Doors.
const { ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { hasHero } = require('../play');
const descentLogic = require('../descent');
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
  const top = descentLogic.ascensionOf(record);
  const asc = Number.isInteger(ascension) && ascension >= 0 && ascension <= top ? ascension : top;
  const mine = roster().filter((heroName) => hasHero(record, heroName));
  const runs = Object
    .entries(record.descentBest ?? {})
    .filter(([, rooms]) => rooms > 0)
    .sort((left, right) => right[1] - left[1]);
  const best = record.bestDescent?.rooms
    ? [record.bestDescent.hero, record.bestDescent.rooms, record.bestDescent.ascension]
    : runs[0];
  const runLine = ([hero, rooms, ascensionLevel]) =>
    `${heroText(guild, hero)}${hero}  -  **${plural(rooms, 'Room')}**${ascensionLevel ? `  -  Ascension ${ascensionLevel}` : ''}`;
  // his own wording and line breaks
  const startEmbed = dembed(undefined, top ? asc : null).setDescription([
    'Traverse the depths of the Soul',
    'Sanctum with one of your Heroes.',
    `**${descentLogic.FLOORS} Floors, ${descentLogic.LAST_ROOM} Rooms,** starting`,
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
    {
      name: 'Other Runs.',
      value: runs.filter(([hero]) => hero !== best?.[0]).map(runLine).join('\n') || 'No other runs yet.',
    },
  );
  // (shown once Ascension 1 is unlocked: clearing the descent says so)
  if (top) startEmbed.addFields({ name: ascensionName(asc), value: ascensionText(asc) });
  const files = [soulsFile()];
  if (selected) {
    startEmbed.setThumbnail('attachment://thumb.png');
    files.push(await heroPicture(selected));
  }
  startEmbed.setFooter({ text: top
    ? 'The Ascension cannot be changed once the run starts.'
    : 'Pick a Hero that you have unlocked.' });
  const options = mine
    .slice(0, 25)
    .map((heroName) => ({
      label: heroName,
      value: heroName,
      emoji: heroEmoji(guild, slugOf(heroName)),
      default: heroName === selected,
      description: record.descentBest?.[heroName]
        ? `Best: ${plural(record.descentBest[heroName], 'room')}`
        : 'No run yet',
    }));
  const components = [row(new StringSelectMenuBuilder()
    .setCustomId(`${DHERO_ID}:${member.id}:${asc}`)
    .setPlaceholder('Choose a Hero to Descend With')
    .addOptions(options))];
  if (top) {
    components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${DASC_ID}:${member.id}:${selected ?? ''}`)
      .setPlaceholder('Choose an Ascension')
      .addOptions(Array.from(
        { length: top + 1 },
        (_, ascensionLevel) => ({
          label: ascensionName(ascensionLevel).slice(0, 100),
          value: String(ascensionLevel),
          default: ascensionLevel === asc,
          description: (ascensionLevel ? descentLogic.ASCENSIONS[ascensionLevel].text : 'The descent as it is.').slice(
            0,
            100,
          ),
        }),
      ))));
  }
  if (selected) components.push(row(button(
    `${DBEGIN_ID}:${member.id}:${selected}:${asc}`,
    `Descend with ${selected}${asc ? ` on Ascension ${asc}` : ''}`,
    ButtonStyle.Success,
  )));
  return { embeds: [startEmbed], components, files };
}
// A member with no hero who ran /farm descend: pick the first one here, then land on the start screen (not
// the farm's home).
async function firstHeroView(member, selected = null) {
  const guild = member.guild;
  const names = [...roster()].sort((leftName, rightName) => leftName
    .replace(/^The /, '')
    .localeCompare(rightName.replace(/^The /, '')));
  const halves = names.length <= 25
    ? [names]
    : [names.slice(0, Math.ceil(names.length / 2)), names.slice(Math.ceil(names.length / 2))];
  const components = halves.map((part, index) => row(new StringSelectMenuBuilder().setCustomId(`${DFIRST_ID}:${member.id}${index ? `:${index}` : ''}`)
    .setPlaceholder(halves.length > 1 ? `${part[0]} to ${part.at(-1)}` : 'Choose a Hero')
    .addOptions(part.map((heroName) => ({
      label: heroName,
      value: heroName,
      emoji: heroEmoji(guild, slugOf(heroName)),
      default: heroName === selected,
    })))));
  const pickEmbed = dembed().setTitle(selected ?? 'Pick Your Hero').setFooter({ text: 'Your first Hero is free.' });
  const files = [soulsFile()];
  if (!selected) pickEmbed.setDescription('Choose a Hero to take down the Soul Sanctum.');
  else {
    pickEmbed
      .setDescription(`__Take ${selected} down?__`)
      .addFields({
        name: 'Abilities',
        value: heroInfo(selected)
          .map(([
            name,
            text,
          ], index) => `${[abilityIcon(name), `**${name}${index === 3 ? ', Ultimate' : ''}**`].filter(Boolean).join(' : ')}\n${text}`)
          .join('\n\n').slice(0, 1024),
      })
      .setThumbnail('attachment://thumb.png');
    files.push(await heroPicture(selected));
    components.push(row(button(`${DFIRSTPICK_ID}:${member.id}:${selected}`, 'Select', ButtonStyle.Success)));
  }
  return { embeds: [pickEmbed], components, files };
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
const brokerLine = (seed, room) =>
  BROKER_LINES[Math.floor(descentLogic.dice(seed, room, 'broker-line')() * BROKER_LINES.length)];
// What corrupting `name` changes, in full (the Broker's View Item dropdown).
const brokerAbout = (name) => `**${name}**\n${(bonusLines(name).join('\n') || 'None Listed').slice(0, 960)}`;
// ---- Two Doors: the doors a run stands before, what each one shows, and a button per door ----
const DOOR_ROOMS = { ...TRAVEL_ROOMS, teleporter: ['A Teleporter', 'Step In and land in a room with no fight'] };
const doorNames = (doors) =>
  doors.map((door, index) => (door.travel
    ? "Mirage's Door"
    : (doors.filter((otherDoor) => !otherDoor.travel).length === 2
      ? ['Left Door', 'Right Door']
      : ['Left Door', 'Middle Door', 'Right Door'])[index]));
function doorLines(door) {
  if (door.mystery) return ['**Mystery Room**', 'What waits inside is not known.'];
  if (door.kind === 'fight') return ['**Fight Room**', ...descentLogic.roomLine(door).split(', ')];
  if (door.kind === 'rift') return [
    '**The Rift**',
    `**${door.rivals.length}** ${door.rivals.length === 1 ? 'Hero is' : 'Heroes are'} Battling to Win it.`,
  ];
  const [name, about] = DOOR_ROOMS[door.kind];
  return [`**${name}**`, `${about}.`];
}
// The Doorman's Doorway, on the screen of the room after the one it was used in: what is behind the door left
// open, and its Step Back button.
const doorwayFields = (descent) =>
  descentLogic
    .doorwayOpen(descent)
    .map((door) => ({
      name: 'The Doorway',
      value: [...doorLines(door), `Step back to Room ${door.room} and play it too.`].join('\n').slice(0, 1024),
      inline: true,
    }));
const doorwayRow = (member, descent) => {
  const open = descentLogic.doorwayOpen(descent);
  return open.length
    ? [row(...open.map((door, index) => button(
      `${DDOOR_ID}:${member.id}:${descent.room}:b${index}`,
      open.length > 1
        ? `Step Back: ${doorLines(door)[0].replaceAll('*', '')}`.slice(0, 80)
        : 'Step Back Through the Doorway',
    )))]
    : [];
};
async function doorsView(member, descent, spec, note) {
  const names = doorNames(spec.doors);
  const doorsEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle(roomTitle(spec))
    .setThumbnail('attachment://thumb.png')
    .setDescription([
      ...(note ? [note, ''] : []),
      'The way forward splits here. Pick a door.',
      '',
      'A Fight Room and a Mystery Room give a Level and a pick.',
      'Every other door gives a Level and what is inside it.',
    ].join('\n'))
    .addFields(spec.doors.map((door, index) => ({
      name: names[index],
      value: doorLines(door).join('\n').slice(0, 1024),
      inline: true,
    })))
    .addFields(doorwayFields(descent))
    .addFields(runFields(descent)).setFooter({ text: `Floor ${spec.floor} of ${descentLogic.FLOORS}: ${descentLogic.FLOOR_NAMES[spec.floor - 1]}` });
  const points = pointMenu(member.id, descent);
  return { embeds: [doorsEmbed], files: [soulsFile(), await runFace(descent)], components: [...(points ? [points] : []),
    row(...spec.doors.map((door, index) => button(
      `${DDOOR_ID}:${member.id}:${descent.room}:${index}`,
      names[index],
      ButtonStyle.Primary,
    ))),
    ...doorwayRow(member, descent),
    row(button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'))] };
}

module.exports = {
  startView, firstHeroView, WOUNDED_LINES, brokerLine, brokerAbout, doorwayFields, doorwayRow, doorsView,
};
