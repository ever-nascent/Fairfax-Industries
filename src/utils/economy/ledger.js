// The staff commands /xp and /souls are built here. commands/admin/xp.js and souls.js are
// one line each. Staff can add, subtract, set and reset, plus /xp set-level, and members get
// /souls balance and /souls hero. Every edit is posted to #audit-log and the member's history.
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const { requirePermission } = require('../permissions');
const { privateReply } = require('../embeds');
const { EDITS, editUser, getUser, LEVEL_LIMIT } = require('./xp');
const audit = require('../audit/auditLog');
const { fmt, boldSouls, soulsText } = require('../format');
const soulsLedger = require('./soulsLedger');
const { walletEmbed, heroWalletView } = require('./wallet');
const { prompt: resetPrompt } = require('./soulsReset');
const { getFarmUser, hasHero } = require('../farm/play');
const { roster } = require('../farm/hero');
const { REPLY_COLOR } = require('../../config');

const MAX_AMOUNT = 100_000_000;
const STAT_LABELS = { xp: 'XP', souls: 'Souls' };
// Each staff edit's description. After "Staff: " on /souls it stays lowercase;
// on /xp the first letter is capitalized.
const EDIT_DESCRIPTIONS = {
  add:         (label) => `add to a member's ${label}`,
  subtract:    (label) => `subtract from a member's ${label}`,
  set:         (label) => `set a member's ${label} to an exact amount`,
  reset:       (label) => `reset a member's ${label} to 0`,
  'set-level': () => "set a member's level. XP follows",
};
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const withoutBold = (text) => text.replace(/\*/g, '');

// Pure: the reply line for a member's new total.
const describeTotal = (stat, user) =>
  stat === 'xp' ? `**${fmt(user.xp)} XP**, Level ${user.level}` : boldSouls(user.souls);

// The amount option of an edit subcommand: the level for set-level, else an amount of `label`.
const amountOption = (label, action) => (option) => {
  const isLevel = action === 'set-level';
  return option
    .setName('amount')
    .setDescription(isLevel ? 'The level' : `Amount of ${label}`)
    .setMinValue(0)
    .setMaxValue(isLevel ? LEVEL_LIMIT : MAX_AMOUNT)
    .setRequired(true);
};

const memberOption = (option) => option
  .setName('member')
  .setDescription('Member')
  .setRequired(true);

// Amount first, then member: /souls add 500 @member. Reset only takes the member.
// `prefix` is 'Staff: ' on /souls, which members see too.
const editSubcommand = (label, action, prefix = '') => (subcommand) => {
  const description = EDIT_DESCRIPTIONS[action](label);
  const named = subcommand
    .setName(action)
    .setDescription(`${prefix ? prefix + description : capitalize(description)}.`);
  const withAmount = action === 'reset'
    ? named
    : named.addIntegerOption(amountOption(label, action));
  return withAmount.addUserOption(memberOption);
};

// Staff edits go to the audit log channel and the member's history, so a slip can be undone
// from the old value.
async function recordEdit(interaction, member, command, before, after) {
  const embed = audit.entryEmbed({
    color: audit.COLOR.edit,
    title: 'Staff Edit: XP / Souls',
    fields: [
      { name: 'Staff', value: audit.who(interaction.user), inline: true },
      { name: 'Member', value: audit.who(member), inline: true },
      { name: 'Command', value: `\`${command}\`` },
      { name: 'Before', value: before, inline: true },
      { name: 'After', value: after, inline: true },
    ],
  });
  await audit.log(interaction.guild, 'staff-edit', embed, { userIds: [interaction.user.id, member.id] });
  const historyEntry = `${interaction.user.username} ran ${command}: ${withoutBold(before)} → ${withoutBold(after)}`;
  await audit.addHistory(interaction.guildId, member.id, 'staff-edit', historyEntry);
}

// The sign shown before a souls change: + for a gain, − for a loss, nothing for 0.
const signOf = (amount) => {
  if (amount > 0) return '+';
  if (amount < 0) return '−';
  return '';
};
// A souls change with its sign in front, as in "+1,234".
const signedAmount = (amount) => `${signOf(amount)}${fmt(Math.abs(amount))}`;

// Replies with `embed` so only the one who ran the command sees it, pinging no one.
const replyPrivateNoPings = (interaction, embed) => interaction.reply({
  embeds: [embed],
  flags: MessageFlags.Ephemeral,
  allowedMentions: { parse: [] },
});

// One /souls history line: when, the change, why, who with, then the balance after it.
// A farm hero's own souls show the hero's name: "→ Haze: 1,234".
const soulsHistoryLine = (change) => `<t:${Math.floor(change.t / 1000)}:f> **${signedAmount(change.d)}** ${soulsLedger.label(change.r)}${change.w ? `, with <@${change.w}>` : ''} → ${change.h ? `${change.h}: ` : ''}${fmt(change.b)}`;

// /souls history: a member's last 15 souls changes, newest first, each with the balance after it.
async function showHistory(interaction, member) {
  const historyRows = soulsLedger.history(member.id, 15);
  if (!historyRows.length) return privateReply(interaction, `Nothing recorded for ${member} yet.`);
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle(`Souls: ${member.username}`)
    .setDescription(historyRows.map(soulsHistoryLine).join('\n'));
  return replyPrivateNoPings(interaction, embed);
}

// One /souls report line: a source's souls in, souls out and number of changes.
const reportLine = (row) => `**${soulsLedger.label(row.reason)}**: +${fmt(row.in)} / −${fmt(row.out)} / ${fmt(row.count)}`;
// One Duel Winners line: who beat whom, how many times, and the souls taken off the loser in all.
const duelLine = (pair) => `<@${pair.winner}> beat <@${pair.loser}> ${pair.count}x: ${soulsText(pair.souls)}`;

// /souls report: what each source paid in and took out over the last `days`,
// and who keeps winning duels off whom.
async function showReport(interaction, days) {
  const { rows, pairs } = soulsLedger.report(Date.now() - days * 86_400_000);
  if (!rows.length) return privateReply(interaction, `No souls moved in the last ${days} days.`);
  const netChange = rows.reduce((sum, row) => sum + row.in - row.out, 0);
  const sourceLines = rows.slice(0, 20).map(reportLine);
  const embed = new EmbedBuilder()
    .setColor(REPLY_COLOR)
    .setTitle(`Souls Economy: Last ${days} Day${days === 1 ? '' : 's'}`)
    .setDescription(`${sourceLines.join('\n')}\n\nNet change in circulation: **${signedAmount(netChange)}**`)
    .setFooter({ text: 'Each line: souls in / souls out / changes. Games show what players won and bet.' });
  const repeatDuels = pairs.filter((pair) => pair.count >= 2).slice(0, 5);
  if (repeatDuels.length) {
    embed.addFields({ name: 'Duel Winners', value: repeatDuels.map(duelLine).join('\n') });
  }
  return replyPrivateNoPings(interaction, embed);
}

// /souls is everyone's and replaces /wallet: `balance` shows the server balance and `hero` one of
// their Hero Farming heroes' own souls, both privately. Its other subcommands stay the staff tools;
// members see them in the list and are refused.
const addMemberSubcommands = (command) => command
  .addSubcommand((subcommand) => subcommand
    .setName('balance')
    .setDescription('Your Souls, Soul Boost, Rejuvs and recent activity.'))
  .addSubcommand((subcommand) => subcommand
    .setName('hero')
    .setDescription("One of your Hero Farming heroes: its own Souls, Level, Rejuvs and buffs.")
    .addStringOption((option) => option
      .setName('hero')
      .setDescription('Which hero. Default is your current one.')
      .setAutocomplete(true)));

// /souls only: the staff's tools on the souls ledger, a member's history and the economy report,
// plus reset-all.
const addStaffLedgerSubcommands = (command) => command
  .addSubcommand((subcommand) => subcommand
    .setName('history')
    .setDescription("Staff: a member's last 15 Souls changes.")
    .addUserOption(memberOption))
  .addSubcommand((subcommand) => subcommand
    .setName('reset-all')
    .setDescription("Staff: set every member's server balance to 0. Hero Souls stay."))
  .addSubcommand((subcommand) => subcommand
    .setName('report')
    .setDescription('Staff: what paid Souls in and took them out.')
    .addIntegerOption((option) => option
      .setName('days')
      .setDescription('How many days back. Default 7.')
      .setMinValue(1)
      .setMaxValue(365)));

// The slash command: on /souls the members' own two first, then one subcommand per edit,
// then on /souls the staff's history, reset-all and report.
function buildCommandData(stat) {
  const isSouls = stat === 'souls';
  const command = new SlashCommandBuilder().setName(stat);
  if (isSouls) {
    command.setDescription('Your Souls and your heroes\'. Staff can change a member\'s Souls.');
    addMemberSubcommands(command);
  } else {
    // /xp is hidden from members without Manage Server; execute checks it again.
    command
      .setDescription(`Staff: change a member's ${STAT_LABELS[stat]}.`)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  }
  const label = STAT_LABELS[stat];
  const prefix = isSouls ? 'Staff: ' : '';
  const built = Object.keys(EDITS)
    .filter((action) => action !== 'set-level' || stat === 'xp')
    .reduce(
      (withEdits, action) => withEdits.addSubcommand(editSubcommand(label, action, prefix)),
      command,
    );
  if (isSouls) addStaffLedgerSubcommands(built);
  return built;
}

// /souls balance: what /wallet showed, with only the server balance's own changes.
async function showBalance(interaction) {
  const user = await getUser(interaction.user.id);
  const recentChanges = soulsLedger.history(interaction.user.id, 6, { heroes: false });
  const embed = walletEmbed(interaction.member, user, recentChanges);
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

// The roster hero named what the member typed, ignoring case and spaces around it.
const findRosterHero = (typedName) => roster()
  .find((heroName) => heroName.toLowerCase() === typedName.trim().toLowerCase());

// /souls hero [hero]: one of the member's unlocked heroes, the current one by default,
// with its last 6 souls changes.
async function showHero(interaction) {
  const record = await getFarmUser(interaction.user.id);
  if (!record.hero) return privateReply(interaction, 'You have no hero yet. Pick one with `/farm base`.');
  const typedName = interaction.options.getString('hero');
  const hero = typedName ? findRosterHero(typedName) : record.hero;
  if (!hero || !hasHero(record, hero)) {
    return privateReply(interaction, `You haven't unlocked ${hero ?? typedName}.`);
  }
  const recentChanges = soulsLedger.history(interaction.user.id, 6, { hero });
  const view = await heroWalletView(interaction.member, record, hero, recentChanges);
  return interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
}

// Runs one staff edit on the member: add, subtract, set, reset or set-level.
// Logs it, then replies with the member's new total.
async function applyStaffEdit(interaction, stat, member, action) {
  const amount = interaction.options.getInteger('amount') ?? 0;
  const userBefore = await getUser(member.id);
  const userAfter = await editUser(member.id, { stat, action, amount });
  const command = `/${stat} ${action}${action === 'reset' ? '' : ` ${fmt(amount)}`}`;
  const totalAfter = describeTotal(stat, userAfter);
  await recordEdit(interaction, member, command, describeTotal(stat, userBefore), totalAfter);
  return privateReply(interaction, `${member} now has ${totalAfter}.`);
}

// The whole /xp or /souls command for `stat`: its slash command data, autocomplete and execute.
const ledgerCommand = (stat) => ({
  data: buildCommandData(stat),

  // /souls hero: the member's unlocked heroes, current one first, filtered by what they typed
  async autocomplete(interaction) {
    const record = await getFarmUser(interaction.user.id);
    const typedText = interaction.options.getFocused().toLowerCase();
    const choices = roster()
      .filter((heroName) => hasHero(record, heroName))
      .sort((left, right) => (right === record.hero) - (left === record.hero))
      .filter((heroName) => heroName.toLowerCase().includes(typedText))
      .slice(0, 25)
      .map((heroName) => ({
        name: heroName === record.hero ? `${heroName}, Current` : heroName,
        value: heroName,
      }));
    await interaction.respond(choices);
  },

  async execute(interaction) {
    const subcommandName = interaction.options.getSubcommand();
    if (stat === 'souls' && subcommandName === 'balance') return showBalance(interaction);
    if (stat === 'souls' && subcommandName === 'hero') return showHero(interaction);
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    if (subcommandName === 'report') {
      return showReport(interaction, interaction.options.getInteger('days') ?? 7);
    }
    if (subcommandName === 'reset-all') return interaction.reply(await resetPrompt(interaction));
    const member = interaction.options.getUser('member');
    if (subcommandName === 'history') return showHistory(interaction, member);
    if (member.bot) return privateReply(interaction, "Bots don't have XP or Souls.");
    return applyStaffEdit(interaction, stat, member, subcommandName);
  },
});

module.exports = { ledgerCommand };
