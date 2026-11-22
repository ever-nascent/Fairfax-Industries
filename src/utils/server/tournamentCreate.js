// /tournament create: a pop-up asks for the name, then one private checklist card. The organizer picks a section, sets it,
// presses Done to come back to the card, and once all four are ticked previews the sign-up embed exactly as members will see it.
// The draft lives in this message only (a collector, like tournamentSim.js): no store, and it is dropped after IDLE_MS.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, ModalBuilder, PermissionFlagsBits, StringSelectMenuBuilder,
  TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { replyEmbed } = require('../embeds');
const { emojiNamed } = require('../guild');
const { shortId } = require('../random');
const { RANKS } = require('./lfg');
const T = require('./tournaments');

const ID = 'tcreate';
const IDLE_MS = 30 * 60_000;
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const CAPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 24, 32, 48, 64];
const PINGS = [5, 10, 15, 30, 45, 60, 90, 120];
const ABOUT_FORMAT = { single: 'Lose Once and You Are Out', double: 'Lose Twice and You Are Out', robin: 'Every Team Plays Every Other Team' };
const ABOUT_SEEDING = { rank: 'Highest Average Rank Goes First', random: 'The Bot Shuffles the Teams', staff: 'You Give Each Team Its Seed with /tournament seed' };

const row = (...components) => new ActionRowBuilder().addComponents(components);
const plural = (n, word) => `**${n}** ${word}${n === 1 ? '' : 's'}`;
const offsetText = (h) => `UTC${h >= 0 ? '+' : ''}${h}`;
const tick = (done) => `${emojiNamed(null, done ? 'check_done' : 'check_empty') ?? (done ? '✅' : '⬜')}`;
const select = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options));

// The four sections on the card: what they cover, when they are ticked, the line shown once ticked, and their controls (above Done).
const SECTIONS = [
  {
    key: 'bracket', title: 'Bracket', covers: 'Format, Seeding', about: 'How the bracket is played, and how teams are placed in it when it is made.',
    done: (d) => Boolean(d.format && d.seeding),
    summary: (d) => `${T.FORMATS[d.format]}, ${T.SEEDINGS[d.seeding]}`,
    controls: (d, id) => [
      select(id('format'), 'Pick A Format', Object.entries(T.FORMATS).map(([value, label]) => ({ label, value, description: ABOUT_FORMAT[value], default: value === d.format }))),
      select(id('seeding'), 'Pick A Seeding', Object.entries(T.SEEDINGS).map(([value, label]) => ({ label, value, description: ABOUT_SEEDING[value], default: value === d.seeding }))),
    ],
  },
  {
    key: 'teams', title: 'Teams', covers: 'Players, Substitutes, Team Cap, Team Channels',
    about: 'Deadlock is **6** players, Street Brawl is **4**. Teams that sign up after the cap is full wait on the waiting list. Team Channels gives every team its own text and voice channel.',
    done: (d) => Boolean(d.teamCap),
    summary: (d) => `${T.teamSizeText(d)}, ${plural(d.teamCap, 'Team')}${d.teamChannels ? ', Team Channels' : ''}`,
    controls: (d, id) => [
      select(id('teamSize'), 'Players on a Team', Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1} Player${i ? 's' : ''}`, value: `${i + 1}`, default: i + 1 === d.teamSize }))),
      select(id('substitutes'), 'Substitutes', Array.from({ length: 7 }, (_, i) => ({ label: i ? `${i} Substitute${i > 1 ? 's' : ''}` : 'No Substitutes', value: `${i}`, default: i === d.substitutes }))),
      select(id('teamCap'), 'Pick a Team Cap', CAPS.map((n) => ({ label: `${n} Teams`, value: `${n}`, default: n === d.teamCap }))),
      select(id('teamChannels'), 'Team Channels', [{ label: 'Team Channels: Off', value: 'off', default: !d.teamChannels }, { label: 'Team Channels: On', value: 'on', default: d.teamChannels }]),
    ],
  },
  {
    key: 'signups', title: 'Sign-Ups', covers: 'Closing Time, Rank Limit',
    about: 'When teams can no longer sign up and rosters lock, typed in your own time zone. Then the lowest and highest rank a player can be.',
    done: (d) => Boolean(d.closesAt) && !(d.minRank && d.maxRank && RANKS.indexOf(d.minRank) > RANKS.indexOf(d.maxRank)),
    summary: (d) => `Closes <t:${Math.floor(d.closesAt / 1000)}:f>, ${T.rankLimitText(d) === 'None' ? 'Any Rank' : T.rankLimitText(d)}`,
    controls: (d, id) => ['minRank', 'maxRank'].map((field) => select(id(field), field === 'minRank' ? 'Lowest Rank' : 'Highest Rank',
      [{ label: 'No Limit', value: 'none', default: !d[field] }, ...RANKS.map((r) => ({ label: `${field === 'minRank' ? 'Lowest' : 'Highest'}: ${r}`, value: r, default: r === d[field] }))])),
    button: (d, id) => new ButtonBuilder().setCustomId(id('closes-open')).setLabel(d.closesAt ? 'Change Closing Time' : 'Set Closing Time').setStyle(d.closesAt ? ButtonStyle.Secondary : ButtonStyle.Primary),
  },
  {
    key: 'channels', title: 'Channels', covers: 'Sign-Up, Reviews, Match Messages, Match Ping',
    about: 'Where the sign-up embed is posted, where staff review player verifications, and where match messages go for teams without their own channel. Empty uses the sign-up channel. The Match Ping tells both teams their match is coming up.',
    done: (d) => Boolean(d.signupChannelId && d.reviewChannelId),
    summary: (d) => `Sign-Up <#${d.signupChannelId}>, Reviews <#${d.reviewChannelId}>, Matches ${d.matchChannelId ? `<#${d.matchChannelId}>` : `<#${d.signupChannelId}>`}, Ping **${d.pingMinutes}** Minutes Before`,
    controls: (d, id) => [
      ...[['signupChannelId', 'Sign-Up Channel', 1], ['reviewChannelId', 'Review Channel', 1], ['matchChannelId', 'Match Channel', 0]].map(([field, placeholder, min]) => {
        const menu = new ChannelSelectMenuBuilder().setCustomId(id(field)).setPlaceholder(placeholder).setChannelTypes(...TEXT).setMinValues(min).setMaxValues(1);
        if (d[field]) menu.setDefaultChannels(d[field]);
        return row(menu);
      }),
      select(id('pingMinutes'), 'Match Ping', PINGS.map((n) => ({ label: `Ping ${n} Minutes Before a Match`, value: `${n}`, default: n === d.pingMinutes }))),
    ],
  },
];
const ready = (d) => SECTIONS.every((s) => s.done(d));

// The dropdown that opens a section (on the card and on the preview). Name opens the name pop-up.
const sectionMenu = (id, placeholder) => select(id('section'), placeholder, [
  { label: 'Name', value: 'name', description: 'Change The Tournament Name' },
  ...SECTIONS.map((s) => ({ label: s.title, value: s.key, description: s.covers })),
]);

function cardView(d, id, note) {
  const lines = SECTIONS.map((s) => `${tick(s.done(d))} **${s.title}**\n${s.done(d) ? s.summary(d) : s.covers}`);
  const set = SECTIONS.filter((s) => s.done(d)).length;
  const embed = replyEmbed(`${lines.join('\n\n')}${note ? `\n\n${note}` : ''}`).setAuthor({ name: 'Create a Tournament' }).setTitle(d.name)
    .setFooter({ text: `${set} of ${SECTIONS.length} set` });
  return {
    embeds: [embed],
    components: [
      sectionMenu(id, 'Pick a Section'),
      row(new ButtonBuilder().setCustomId(id('preview')).setLabel('Preview').setStyle(ButtonStyle.Secondary).setDisabled(!ready(d)),
        new ButtonBuilder().setCustomId(id('cancel')).setLabel('Cancel').setStyle(ButtonStyle.Secondary)),
    ],
  };
}

function sectionView(d, key, id, note) {
  const s = SECTIONS.find((x) => x.key === key);
  const embed = replyEmbed(`${s.about}${note ? `\n\n${note}` : ''}`).setAuthor({ name: 'Create a Tournament' }).setTitle(s.title);
  if (s.key === 'signups' && d.closesAt) embed.addFields({ name: 'Sign-Ups Close', value: `<t:${Math.floor(d.closesAt / 1000)}:F>\n${offsetText(d.utcOffset)}` });
  const done = new ButtonBuilder().setCustomId(id('done')).setLabel('Done').setStyle(ButtonStyle.Success);
  return { embeds: [embed], components: [...s.controls(d, id), row(...(s.button ? [s.button(d, id)] : []), done)] };
}

// What the tournament will look like: the real sign-up embed, then what only organizers see.
// `note`: a line under the description, or a list of lines for the Fix These Before Posting field.
const asTournament = (d) => ({ ...d, teams: {} });
function previewView(d, id, note) {
  const signup = T.signupView(asTournament(d)).embeds[0];
  const fix = Array.isArray(note) ? note : null;
  const staff = replyEmbed(`This is the sign-up embed as members will see it in <#${d.signupChannelId}>.${note && !fix ? `\n\n${note}` : ''}`)
    .setTitle('Only Organizers See These')
    .addFields(
      { name: 'Seeding', value: T.SEEDINGS[d.seeding], inline: true },
      { name: 'Reviews', value: `<#${d.reviewChannelId}>`, inline: true },
      { name: 'Match Messages', value: d.matchChannelId ? `<#${d.matchChannelId}>` : 'The Sign-Up Channel', inline: true },
      { name: 'Team Channels', value: d.teamChannels ? 'On' : 'Off', inline: true },
      { name: 'Match Ping', value: `**${d.pingMinutes}** Minutes Before`, inline: true },
      { name: 'Time Zone', value: offsetText(d.utcOffset), inline: true },
    );
  if (fix) staff.addFields({ name: 'Fix These Before Posting', value: fix.join('\n') });
  return {
    embeds: [signup, staff],
    components: [
      row(new ButtonBuilder().setCustomId(id('noop')).setLabel('Sign Up').setStyle(ButtonStyle.Success).setDisabled(true)), // how it looks; it works once posted
      sectionMenu(id, 'Edit a Section'),
      row(new ButtonBuilder().setCustomId(id('post')).setLabel('Post It').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(id('cancel')).setLabel('Cancel').setStyle(ButtonStyle.Secondary)),
    ],
  };
}

const modal = (customId, title, inputs) => new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(inputs.map((input) => row(input)));
const nameModal = (customId, current) => {
  const input = new TextInputBuilder().setCustomId('name').setLabel('Name').setStyle(TextInputStyle.Short).setMaxLength(T.MAX_NAME).setPlaceholder('Fairfax Winter Cup').setRequired(true);
  if (current) input.setValue(current);
  return modal(customId, 'Create a Tournament', [input]);
};
// The name, or the reason it cannot be used.
async function checkName(guildId, typed) {
  const name = typed.trim();
  const taken = (await T.running(guildId)).some((t) => t.name.toLowerCase() === name.toLowerCase());
  return taken ? { why: T.WHY_NOT.taken } : { name };
}

// What the Bot is missing to run this tournament, as lines for the Fix These Before Posting field. Empty when it has everything.
function missingAccess(guild, d) {
  const me = guild.members.me;
  const canPost = (id) => guild.channels.cache.get(id)?.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  const lines = [...new Set([d.signupChannelId, d.reviewChannelId, d.matchChannelId].filter(Boolean))].filter((id) => !canPost(id)).map((id) => `**<#${id}>:** I need View Channel and Send Messages there.`);
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) lines.push("**Manage Roles:** I need it to make each team's role.");
  if (d.teamChannels && !me?.permissions.has(PermissionFlagsBits.ManageChannels)) lines.push("**Manage Channels:** Team Channels are on, so I need it to make each team's channels.");
  return lines;
}

// Saves the tournament and posts its sign-up embed. Returns the text to show the organizer, or { retry } to stay on the preview.
// retry is a line, or the lines of the Fix These Before Posting field.
async function post(interaction, d) {
  const missing = missingAccess(interaction.guild, d);
  if (missing.length) return { retry: missing };
  const channel = interaction.guild.channels.cache.get(d.signupChannelId);
  const made = await T.createTournament(interaction.guildId, { ...d, createdBy: interaction.user.id });
  if (!made.ok) return { retry: T.WHY_NOT[made.reason] };
  const t = made.tournament;
  const message = await channel?.send(T.signupView(t)).catch((error) => console.error('[tournament] Sign-up post failed:', error.message));
  if (!message) {
    await T.deleteTournament(t.id); // no post, no tournament
    return { retry: `I could not post in <#${d.signupChannelId}>. Check that I can send messages there, or pick another channel.` };
  }
  await T.updateTournament(t.id, (saved) => { saved.messageId = message.id; });
  return { done: `**${t.name}** is posted in ${channel}. Teams sign up with its **Sign Up** button, and verifications come to <#${t.reviewChannelId}>.` };
}

async function createWizard(interaction) {
  const run = shortId();
  const id = (...parts) => [ID, run, ...parts].join(':');
  const mine = (s, customId) => s.customId === customId && s.user.id === interaction.user.id;

  // The name comes first, in a pop-up straight from the command. Closing it ends here.
  await interaction.showModal(nameModal(id('name-modal'), null));
  const first = await interaction.awaitModalSubmit({ filter: (s) => mine(s, id('name-modal')), time: 10 * 60_000 }).catch(() => null);
  if (!first) return;
  let named = await checkName(interaction.guildId, first.fields.getTextInputValue('name'));
  if (named.why) return first.reply({ embeds: [replyEmbed(`${named.why} Run \`/tournament create\` again with another name.`)], flags: MessageFlags.Ephemeral });

  const d = {
    name: named.name, format: null, seeding: null, teamSize: 6, substitutes: 0, teamCap: null, closesAt: null, utcOffset: 0,
    minRank: null, maxRank: null, signupChannelId: TEXT.includes(interaction.channel?.type) ? interaction.channelId : null, reviewChannelId: null, matchChannelId: null,
    teamChannels: false, pingMinutes: T.DEFAULT_PING_MINUTES, previewed: false,
  };
  let at = 'card'; // 'card', 'preview', or a section key
  const view = (note) => (at === 'card' ? cardView(d, id, note) : at === 'preview' ? previewView(d, id, note) : sectionView(d, at, id, note));
  const home = () => (d.previewed && ready(d) ? 'preview' : 'card');

  const message = await first.reply({ ...view(), flags: MessageFlags.Ephemeral, withResponse: true }).then((r) => r.resource.message);
  const collector = message.createMessageComponentCollector({ filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith(`${ID}:${run}:`), idle: IDLE_MS });

  // Opens a pop-up from a click and waits for it. Returns the submitted pop-up, or null if they closed it.
  const ask = async (i, m) => {
    m.setCustomId(`${m.data.custom_id}:${i.id}`); // the click's own id: a pop-up closed earlier keeps waiting, and must not also take this one's submit
    await i.showModal(m);
    return i.awaitModalSubmit({ filter: (s) => mine(s, m.data.custom_id), time: 10 * 60_000 }).catch(() => null);
  };

  collector.on('collect', async (i) => {
    try {
      const key = i.customId.split(':')[2];
      if (key === 'cancel') { collector.stop('finished'); return await i.update({ embeds: [replyEmbed('Cancelled.')], components: [] }); }
      if (key === 'done') { at = home(); return await i.update(view()); }
      if (key === 'preview') { at = 'preview'; d.previewed = true; return await i.update(view()); }

      if (key === 'section' && i.values[0] === 'name') {
        const sent = await ask(i, nameModal(id('name-modal'), d.name));
        if (!sent) return;
        named = await checkName(interaction.guildId, sent.fields.getTextInputValue('name'));
        if (!named.why) d.name = named.name;
        return await sent.update(view(named.why));
      }
      if (key === 'section') { at = i.values[0]; return await i.update(view()); }

      if (key === 'closes-open') {
        const time = new TextInputBuilder().setCustomId('when').setLabel('Date and Time: Year-Month-Day Hour:Minute').setStyle(TextInputStyle.Short).setPlaceholder('2026-11-20 18:00').setRequired(true);
        const zone = new TextInputBuilder().setCustomId('offset').setLabel('Your Time Zone, as Hours from UTC').setStyle(TextInputStyle.Short).setPlaceholder('-5 for US East, 1 for Central Europe').setValue(String(d.utcOffset)).setRequired(true);
        const got = await ask(i, modal(id('closes-modal'), 'Sign-Ups Close', [time, zone]));
        if (!got) return;
        const offset = Number(got.fields.getTextInputValue('offset').replace(/^utc/i, ''));
        if (!Number.isFinite(offset) || offset < -12 || offset > 14) return await got.update(view('The time zone has to be a number of hours from **-12** to **14**, like **-5**.'));
        const when = T.parseTime(got.fields.getTextInputValue('when'), offset);
        if (when == null) return await got.update(view(T.WHY_NOT.time));
        if (when <= Date.now()) return await got.update(view(T.WHY_NOT.past));
        Object.assign(d, { closesAt: when, utcOffset: offset });
        return await got.update(view());
      }

      if (key === 'post') {
        await i.deferUpdate();
        const result = await post(i, d);
        if (result.retry) return await i.editReply(view(result.retry));
        collector.stop('finished');
        return await i.editReply({ embeds: [replyEmbed(result.done)], components: [] });
      }

      // Dropdowns: the value goes straight into the draft.
      const value = i.values?.[0];
      if (['format', 'seeding'].includes(key)) d[key] = value;
      if (['teamSize', 'substitutes', 'teamCap', 'pingMinutes'].includes(key)) d[key] = Number(value);
      if (key === 'teamChannels') d.teamChannels = value === 'on';
      if (['signupChannelId', 'reviewChannelId', 'matchChannelId'].includes(key)) d[key] = value ?? null;
      let note;
      if (key === 'minRank' || key === 'maxRank') {
        d[key] = value === 'none' ? null : value;
        if (d.minRank && d.maxRank && RANKS.indexOf(d.minRank) > RANKS.indexOf(d.maxRank)) note = T.WHY_NOT.ranks;
      }
      return await i.update(view(note));
    } catch (error) {
      console.error('[tournament create] A step failed:', error);
    }
  });

  collector.on('end', (_c, reason) => {
    if (reason === 'finished') return;
    first.editReply({ embeds: [replyEmbed('This timed out. Run `/tournament create` again.')], components: [] }).catch(() => {});
  });
}

module.exports = { createWizard, post, SECTIONS, cardView, sectionView, previewView };
