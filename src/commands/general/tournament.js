// /tournament: everything an organizer does to run a Deadlock tournament: create, close, format, start,
// teams, channels, repair, seed, roster-add / roster-remove, captain, co-captain, schedule, result, end, cleanup.
// Plus `bracket` and `history` for everyone.
// A slash command. `data` is what Discord shows: its name, description and options.
// `execute` runs when someone uses it; `autocomplete` lists tournaments, teams and matches.
// Sign-up and teams: utils/server/tournaments.js.
// Brackets, matches, ending: utils/server/tournamentPlay.js.
// Who is an organizer: /tournament-config.
const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const tournaments = require('../../utils/server/tournaments');
const tournamentPlay = require('../../utils/server/tournamentPlay');
const brackets = require('../../utils/server/bracket');

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
// The subcommands that need no organizer role.
const PUBLIC_SUBCOMMANDS = new Set(['bracket', 'history']);
// The subcommands about ended tournaments.
const ENDED_TOURNAMENT_SUBCOMMANDS = new Set(['history', 'cleanup']);
const BOT_CANT_PLAY_TEXT = "A Bot can't play.";

// Option builders for `data`. Each sets up one option on the builder Discord passes in.
// `teamOption` and `bestOfOption` take the option's wording and give back such a builder.
const tournamentOption = (option) => option
  .setName('tournament')
  .setDescription('Which tournament, if more than one')
  .setAutocomplete(true);
const teamOption = (name = 'team', description = 'The team') => (option) => option
  .setName(name)
  .setDescription(description)
  .setRequired(true)
  .setAutocomplete(true);
const matchOption = (option) => option
  .setName('match')
  .setDescription('The match code, like R1-2')
  .setRequired(true)
  .setAutocomplete(true);
const memberOption = (option) => option
  .setName('member')
  .setDescription('The member')
  .setRequired(true);
const utcOffsetOption = (option) => option
  .setName('utc-offset')
  .setDescription("Your time zone as hours from UTC, like -5 or 1. Default is the tournament's.")
  .setMinValue(-12)
  .setMaxValue(14);
const bestOfOption = (description) => (option) => option
  .setName('best-of')
  .setDescription(description)
  .addChoices(...tournamentPlay.BEST_OF.map((gameCount) => ({
    name: `Best of ${gameCount}`,
    value: gameCount,
  })));

// The tournaments a subcommand can be about.
const tournamentsFor = (guildId, subcommand) => (ENDED_TOURNAMENT_SUBCOMMANDS.has(subcommand)
  ? tournamentPlay.ended(guildId)
  : tournaments.running(guildId));

// The bracket's own spelling of a match code typed in any case.
// Undefined when there is no such match or no bracket yet.
const findMatchId = (tournament, typedMatchId) => tournament.bracket?.order
  .find((matchId) => matchId.toLowerCase() === typedMatchId.toLowerCase());

// Tells only the organizer why it can't be done, from one of tournamentPlay's reasons.
const replyWhyNot = (interaction, outcome) => privateReply(
  interaction,
  tournamentPlay.WHY_NOT[outcome.reason],
);
// Starts a private reply, for the steps that take a while.
const deferPrivateReply = (interaction) => interaction.deferReply({ flags: MessageFlags.Ephemeral });
// Fills the deferred private reply with `text` in a green embed.
const editReplyText = (interaction, text) => interaction.editReply({ embeds: [replyEmbed(text)] });
// Replies with a whole message payload that only the person who used the command sees.
const replyPrivately = (interaction, payload) => interaction.reply({
  ...payload,
  flags: MessageFlags.Ephemeral,
});

// Where a tournament's sign-ups and verification reviews go, as a sentence.
const channelsText = (tournament) => (
  `Sign-ups and invites are in <#${tournament.signupChannelId}>. Verification reviews go to <#${tournament.reviewChannelId}>.`
);

// The time an organizer typed in the `time` option, read in the `utc-offset` they gave.
// Without one it is read in the tournament's time zone, and without that in UTC.
const readTimeOption = (options, tournament) => tournaments.parseTime(
  options.getString('time'),
  options.getNumber('utc-offset') ?? tournament.utcOffset ?? 0,
);

// The subcommands about one picked tournament, each with the function that runs it.
// `seed`, `roster-add`, `roster-remove`, `captain` and `co-captain` are not here: `runTeamSubcommand` runs those.
const SUBCOMMAND_RUNNERS = {
  announce:       openAnnounceModal,
  history:        showHistory,
  bracket:        showBracket,
  teams:          showTeams,
  verifications:  showVerifications,
  verify:         verifyMember,
  channels:       changeChannels,
  close:          closeSignups,
  reopen:         reopenSignups,
  format:         changeFormat,
  start:          showStartView,
  schedule:       scheduleMatch,
  result:         enterResult,
  end:            showEndView,
  cleanup:        confirmCleanup,
  'team-import':  importTeam,
  repair:         openRepairWizard,
};

// The subcommands about one member of one team, each with the function that runs it.
const TEAM_MEMBER_RUNNERS = {
  'roster-add':    addToRoster,
  'roster-remove': removeFromRoster,
  captain:         forceCaptain,
  'co-captain':    changeTeamCoCaptain,
};

// Refusals of /tournament captain that name the member. Every other reason reads from WHY_NOT.
const CAPTAIN_WHY_NOT = {
  alreadyCaptain: (member, team) => `${member} is already the Captain of **${team.name}**.`,
  notOnTeam:      (member, team) => `${member} is not on **${team.name}**.`,
};
// The same for /tournament co-captain.
const CO_CAPTAIN_WHY_NOT = {
  alreadyCoCaptain: (member, team) => `${member} is already the Co-Captain of **${team.name}**.`,
  alreadyCaptain:   (member, team) => `${member} is the Captain of **${team.name}**.`,
  notOnTeam:        CAPTAIN_WHY_NOT.notOnTeam,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tournament')
    .setDescription('Run a Deadlock tournament.')
    .addSubcommand((subcommand) => subcommand
      .setName('create')
      .setDescription('Organizers: set a tournament up, preview it, then post it.'))
    .addSubcommand((subcommand) => subcommand
      .setName('close')
      .setDescription('Organizers: close sign-ups now and lock the rosters.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('reopen')
      .setDescription('Organizers: open closed sign-ups again, until a new closing time.')
      .addStringOption((option) => option
        .setName('time')
        .setDescription('When sign-ups close again, like 2026-11-22 19:00, or a Discord timestamp')
        .setRequired(true))
      .addNumberOption(utcOffsetOption)
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('format')
      .setDescription('Organizers: change the format. A bracket that is already made is made again.')
      .addStringOption((option) => option
        .setName('format')
        .setDescription('The new format')
        .setRequired(true)
        .addChoices(...Object.entries(tournaments.FORMATS).map(([value, name]) => ({ name, value }))))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('start')
      .setDescription('Organizers: make the bracket from the ready teams.')
      .addIntegerOption(bestOfOption('How long a match is. Default Best of 1.'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('teams')
      .setDescription('Organizers: every team, who is ready and who is not.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('verifications')
      .setDescription('Organizers: players waiting for review, under investigation, or not verified yet.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('verify')
      .setDescription('Organizers: verify a player yourself, without a Steam link.')
      .addUserOption(memberOption)
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('channels')
      .setDescription('Organizers: move sign-ups and invites, or verification reviews, to another channel.')
      .addChannelOption((option) => option
        .setName('sign-up-channel')
        .setDescription('New home for the sign-up embed, invites and announcements')
        .addChannelTypes(...TEXT_CHANNEL_TYPES))
      .addChannelOption((option) => option
        .setName('review-channel')
        .setDescription('New home for verification reviews and organizer messages')
        .addChannelTypes(...TEXT_CHANNEL_TYPES))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('team-import')
      .setDescription('Organizers: sign up a team from its role.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('Team role')
        .setRequired(true))
      .addUserOption((option) => option
        .setName('captain')
        .setDescription('Captain')
        .setRequired(true))
      .addChannelOption((option) => option
        .setName('text-channel')
        .setDescription('Its text channel')
        .addChannelTypes(...TEXT_CHANNEL_TYPES))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('repair')
      .setDescription('Organizers: a wizard that finds and fixes broken team roles, channels and access.')
      .addStringOption((option) => option
        .setName('team')
        .setDescription('Only this team. Leave empty for every team.')
        .setAutocomplete(true))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('seed')
      .setDescription('Organizers: give a team its seed for Staff Set It seeding.')
      .addStringOption(teamOption())
      .addIntegerOption((option) => option
        .setName('seed')
        .setDescription('1 is the top seed')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(64))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('roster-add')
      .setDescription('Organizers: put a member on a team, also after rosters lock.')
      .addStringOption(teamOption())
      .addUserOption(memberOption)
      .addBooleanOption((option) => option
        .setName('substitute')
        .setDescription('As a Substitute. Default is a Player.'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('roster-remove')
      .setDescription('Organizers: take a member off a team, also after rosters lock.')
      .addStringOption(teamOption())
      .addUserOption(memberOption)
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('captain')
      .setDescription('Organizers: make a member of a team its Captain.')
      .addStringOption(teamOption())
      .addUserOption((option) => memberOption(option).setDescription('The new Captain'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('co-captain')
      .setDescription("Organizers: pick a team's Co-Captain. Leave member empty to remove the Co-Captain.")
      .addStringOption(teamOption())
      .addUserOption((option) => option
        .setName('member')
        .setDescription('Who to make Co-Captain'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('schedule')
      .setDescription("Organizers: set a match's time.")
      .addStringOption(matchOption)
      .addStringOption((option) => option
        .setName('time')
        .setDescription('Like 2026-11-22 19:00, or a Discord timestamp')
        .setRequired(true))
      .addNumberOption(utcOffsetOption)
      .addIntegerOption(bestOfOption('How long this match is. Default is the tournament\'s.'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('result')
      .setDescription('Organizers: enter or correct a result, forfeits and disputes too.')
      .addStringOption(matchOption)
      .addStringOption(teamOption('winner', 'The team that won'))
      .addStringOption((option) => option
        .setName('score')
        .setDescription('Wins first, like 2-1. Leave empty for a forfeit.'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('announce')
      .setDescription('Organizers: post a message in every team channel and ping every player.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('simulate')
      .setDescription('Organizers: a practice tournament with fake teams.'))
    .addSubcommand((subcommand) => subcommand
      .setName('bracket')
      .setDescription('The bracket: every match, its time and its result.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('end')
      .setDescription('Organizers: end the tournament and save its final places.')
      .addRoleOption((option) => option
        .setName('winner-role')
        .setDescription("A role for the winning team's players"))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('history')
      .setDescription('Past tournaments and their final places.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('cleanup')
      .setDescription('Organizers: delete every team channel and role of an ended tournament.')
      .addChannelOption((option) => option
        .setName('export-channel')
        .setDescription('Post every team chat here as a text file first')
        .addChannelTypes(...TEXT_CHANNEL_TYPES))
      .addStringOption(tournamentOption)),

  // Lists tournaments, teams or matches as they type, for whichever option has focus.
  async autocomplete(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const focused = interaction.options.getFocused(true);
    const typed = focused.value.toLowerCase();
    const tournamentList = await tournamentsFor(interaction.guildId, subcommand);
    const respondWithTyped = (choices) => interaction.respond(choices
      .filter((choice) => choice.name.toLowerCase().includes(typed))
      .slice(0, 25));
    if (focused.name === 'tournament') {
      return respondWithTyped(tournamentList
        .filter((listedTournament) => subcommand !== 'cleanup' || !listedTournament.cleanedAt)
        .map((listedTournament) => ({ name: listedTournament.name, value: listedTournament.id })));
    }
    const { t: tournament } = tournamentPlay.pick(
      tournamentList,
      interaction.options.getString('tournament'),
    );
    if (!tournament) return interaction.respond([]);
    if (focused.name === 'team' || focused.name === 'winner') {
      const allowedTeamIds = focused.name === 'winner'
        ? matchSides(tournament, interaction.options.getString('match'))
        : null;
      return respondWithTyped(Object.values(tournament.teams)
        .filter((team) => !allowedTeamIds || allowedTeamIds.includes(team.id))
        .map((team) => ({ name: team.name, value: team.id })));
    }
    if (!tournament.bracket) return interaction.respond([]);
    return respondWithTyped(matchChoices(tournament, subcommand));
  },

  // Runs the subcommand that was used.
  // Every subcommand but `bracket` and `history` is for organizers only.
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    if (!PUBLIC_SUBCOMMANDS.has(subcommand) && !(await tournaments.isOrganizer(interaction))) {
      return privateReply(interaction, 'Only tournament organizers can use this.');
    }
    if (subcommand === 'create') {
      return require('../../utils/server/tournamentCreate').createWizard(interaction);
    }
    if (subcommand === 'simulate') {
      return require('../../utils/server/tournamentSim').simulate(interaction);
    }

    const tournamentList = await tournamentsFor(interaction.guildId, subcommand);
    if (subcommand === 'history' && !interaction.options.getString('tournament')) {
      return interaction.reply({ embeds: [tournamentPlay.historyView(tournamentList)] });
    }
    const found = tournamentPlay.pick(tournamentList, interaction.options.getString('tournament'));
    if (found.error) return privateReply(interaction, found.error);
    const { t: tournament } = found;

    const runSubcommand = Object.hasOwn(SUBCOMMAND_RUNNERS, subcommand)
      ? SUBCOMMAND_RUNNERS[subcommand]
      : null;
    if (runSubcommand) return runSubcommand(interaction, tournament, tournamentList);
    return runTeamSubcommand(interaction, subcommand, tournament);
  },
};

// The matches to offer: ready or done ones for `result`, ready or waiting ones for `schedule`.
function matchChoices(tournament, subcommand) {
  const resolvedMatches = brackets.resolve(tournament.bracket);
  const offeredStates = subcommand === 'result' ? ['ready', 'done'] : ['ready', 'waiting'];
  const sideName = (teamId) => (teamId === undefined
    ? 'To Be Decided'
    : tournamentPlay.teamName(tournament, teamId));
  return tournament.bracket.order
    .filter((matchId) => offeredStates.includes(resolvedMatches[matchId].state))
    .map((matchId) => {
      const { a: firstSide, b: secondSide } = resolvedMatches[matchId];
      return {
        name: `${matchId}: ${sideName(firstSide)} vs ${sideName(secondSide)}`.slice(0, 100),
        value: matchId,
      };
    });
}

// /tournament history with a tournament picked: its final places, for everyone to see.
function showHistory(interaction, tournament, tournamentList) {
  return interaction.reply({ embeds: [tournamentPlay.historyView(tournamentList, tournament)] });
}

// /tournament bracket: every match, its time and its result, for everyone to see.
function showBracket(interaction, tournament) {
  return interaction.reply(tournamentPlay.bracketMessage(tournament));
}

// /tournament teams: every team, who is ready and who is not. Only the organizer sees it.
function showTeams(interaction, tournament) {
  return replyPrivately(interaction, tournamentPlay.teamsPanel(interaction.guild, tournament));
}

// /tournament verifications: the players waiting for review, under investigation,
// or not verified yet.
// Only the organizer sees it.
function showVerifications(interaction, tournament) {
  return replyPrivately(
    interaction,
    tournamentPlay.verificationQueue(interaction.guild, tournament),
  );
}

// The two teams of a match, for the `winner` autocomplete. Null when the match is not known.
function matchSides(tournament, typedMatchId) {
  const matchId = findMatchId(tournament, typedMatchId ?? '');
  if (!matchId) return null;
  const resolvedMatch = brackets.resolve(tournament.bracket)[matchId];
  return [resolvedMatch.a, resolvedMatch.b];
}

// /tournament announce: the pop-up to write the message in.
// The pop-up and Send: components/tournament.js.
function openAnnounceModal(interaction, tournament) {
  if (!Object.keys(tournament.teams).length) {
    return privateReply(interaction, 'There are no teams to announce to yet.');
  }
  return interaction.showModal(tournamentPlay.announceModal(tournament));
}

// /tournament verify: approves a player the way the Approve button does,
// but with no Steam link needed.
// Gives them the team role and the Verified Role, logs it, and tells the Captain.
async function verifyMember(interaction, tournament) {
  const user = interaction.options.getUser('member');
  if (user.bot) return privateReply(interaction, BOT_CANT_PLAY_TEXT);
  const verifying = await tournamentPlay.verifyManually(tournament.id, user.id, interaction.user.id);
  if (!verifying.ok) return replyWhyNot(interaction, verifying);
  await deferPrivateReply(interaction);
  const { guild } = interaction;
  const { t: savedTournament, team, member, decision } = verifying;
  if (member.verification) {
    await tournamentPlay.editReviewPost(guild, savedTournament, team, user.id, member);
  }
  await tournamentPlay.auditDecision(guild, savedTournament, team, user.id, decision);
  await tournaments.giveRole(guild, team, user.id);
  await tournamentPlay.giveVerifiedRole(guild, user.id);
  const readyLine = tournamentPlay.teamReady(savedTournament, team)
    ? ` Every player is verified. **${team.name}** is ready.`
    : '';
  await tournamentPlay.tellCaptain(
    guild,
    savedTournament,
    team,
    `An organizer verified ${user}.${readyLine}`,
  );
  return editReplyText(interaction, `${user} is verified on **${team.name}**.${readyLine}`);
}

// /tournament channels: says where sign-ups and reviews go, or moves either one to a new channel.
async function changeChannels(interaction, tournament) {
  const signupChannel = interaction.options.getChannel('sign-up-channel');
  const reviewChannel = interaction.options.getChannel('review-channel');
  if (!signupChannel && !reviewChannel) {
    return privateReply(
      interaction,
      `${channelsText(tournament)}\n\nGive \`sign-up-channel\` or \`review-channel\` to move one.`,
    );
  }
  await deferPrivateReply(interaction);
  const channelMove = await tournaments.moveChannels(interaction.guild, tournament.id, {
    signupChannelId: signupChannel?.id,
    reviewChannelId: reviewChannel?.id,
  });
  if (!channelMove.ok) return editReplyText(interaction, tournamentPlay.WHY_NOT[channelMove.reason]);
  const keptReviewsText = reviewChannel && reviewChannel.id !== tournament.reviewChannelId
    ? `\n\nReviews already in <#${tournament.reviewChannelId}> stay there, and their buttons still work.`
    : '';
  return editReplyText(
    interaction,
    `**${tournament.name}** is updated. ${channelsText(channelMove.t)}${keptReviewsText}`,
  );
}

// /tournament close: closes sign-ups now and locks the rosters.
async function closeSignups(interaction, tournament) {
  const closing = await tournamentPlay.closeNow(tournament.id);
  if (!closing.ok) return replyWhyNot(interaction, closing);
  await deferPrivateReply(interaction);
  // Updates the embed and posts the teams list for the organizers.
  await tournamentPlay.sweep(interaction.guild, tournament.id);
  return editReplyText(
    interaction,
    `Sign-ups for **${tournament.name}** are closed and rosters are locked. The teams list is in <#${tournament.reviewChannelId}>. Make the bracket with \`/tournament start\`.`,
  );
}

// /tournament reopen: opens closed sign-ups again until the given time and unlocks the rosters.
async function reopenSignups(interaction, tournament) {
  const closesAt = readTimeOption(interaction.options, tournament);
  const reopening = await tournamentPlay.reopenSignups(tournament.id, closesAt);
  if (!reopening.ok) return replyWhyNot(interaction, reopening);
  await deferPrivateReply(interaction);
  await tournaments.refreshSignup(interaction.guild, tournament.id);
  for (const teamId of Object.keys(reopening.t.teams)) {
    await tournaments.refreshPanel(interaction.guild, tournament.id, teamId);
  }
  return editReplyText(
    interaction,
    `Sign-ups for **${tournament.name}** are open again until ${tournamentPlay.stamp(closesAt)}.`,
  );
}

// /tournament format: changes the format. Once the bracket is made it asks first, because the bracket is
// made again and every result and match time is cleared.
// Change Format: components/tournament.js.
async function changeFormat(interaction, tournament) {
  const newFormat = interaction.options.getString('format');
  if (newFormat === tournament.format) return replyWhyNot(interaction, { reason: 'sameFormat' });
  if (tournament.bracket) {
    return replyPrivately(
      interaction,
      tournamentPlay.formatView(tournament, interaction.user.id, newFormat),
    );
  }
  const formatChange = await tournamentPlay.changeFormat(tournament.id, newFormat);
  if (!formatChange.ok) return replyWhyNot(interaction, formatChange);
  await deferPrivateReply(interaction);
  await tournamentPlay.afterFormatChange(interaction.guild, formatChange, interaction.user.id);
  return editReplyText(interaction, tournamentPlay.formatChangedReply(formatChange));
}

// /tournament start: the private check before the bracket is made.
// Start Tournament: components/tournament.js.
function showStartView(interaction, tournament) {
  const bestOf = interaction.options.getInteger('best-of') ?? 1;
  const view = tournamentPlay.startView(tournament, interaction.user.id, bestOf);
  if (!view.embeds) return replyWhyNot(interaction, view);
  return replyPrivately(interaction, view);
}

// /tournament schedule: sets a match's time and tells its teams once both are known.
async function scheduleMatch(interaction, tournament) {
  const { options } = interaction;
  const time = readTimeOption(options, tournament);
  const matchId = findMatchId(tournament, options.getString('match'));
  if (tournament.bracket && !matchId) return replyWhyNot(interaction, { reason: 'noMatch' });
  const scheduling = await tournamentPlay.schedule(
    tournament.id,
    matchId,
    time,
    options.getInteger('best-of'),
  );
  if (!scheduling.ok) return replyWhyNot(interaction, scheduling);
  await deferPrivateReply(interaction);
  const isReady = scheduling.state === 'ready';
  if (isReady) await tournamentPlay.announceReady(interaction.guild, scheduling.t, [matchId]);
  const toldText = isReady ? 'Both teams were told.' : 'Its teams are told once they are known.';
  const matchTitle = tournamentPlay.matchTitle(scheduling.t, matchId);
  return editReplyText(
    interaction,
    `**${matchTitle}** is set for ${tournamentPlay.stamp(time)}. ${toldText}`,
  );
}

// /tournament result: enters or corrects a match result,
// then moves the bracket on and tells both teams.
async function enterResult(interaction, tournament) {
  const { options } = interaction;
  const winner = tournamentPlay.findTeam(tournament, options.getString('winner'));
  if (!winner) return replyWhyNot(interaction, { reason: 'noTeam' });
  const entry = await tournamentPlay.organizerResult(
    tournament.id,
    options.getString('match'),
    winner.id,
    options.getString('score'),
  );
  if (!entry.ok) return replyWhyNot(interaction, entry);
  await deferPrivateReply(interaction);
  await tournamentPlay.afterResult(interaction.guild, entry.t, entry.matchId, entry);
  const matchTitle = tournamentPlay.matchTitle(entry.t, entry.matchId);
  return editReplyText(
    interaction,
    `**${matchTitle}:** **${winner.name}** won. Both teams were told.`,
  );
}

// /tournament end: the private check before the tournament ends.
// End Tournament: components/tournament.js.
function showEndView(interaction, tournament) {
  const winnerRoleId = interaction.options.getRole('winner-role')?.id ?? null;
  return replyPrivately(
    interaction,
    tournamentPlay.endView(tournament, interaction.user.id, winnerRoleId),
  );
}

// /tournament cleanup: asks the organizer to confirm deleting every team role and channel.
// Nothing is deleted yet.
function confirmCleanup(interaction, tournament) {
  if (tournament.cleanedAt) return replyWhyNot(interaction, { reason: 'cleaned' });
  const exportChannel = interaction.options.getChannel('export-channel');
  const teamCount = Object.keys(tournament.teams).length;
  const button = new ButtonBuilder()
    .setCustomId(`${tournamentPlay.CLEANUP_ID}:${tournament.id}:${interaction.user.id}:${exportChannel?.id ?? 0}`)
    .setLabel('Delete Everything')
    .setStyle(ButtonStyle.Danger);
  const savedText = exportChannel
    ? `Every team chat is posted in ${exportChannel} as a text file first.`
    : 'The team chats are **not** saved. Give `export-channel` to save them.';
  return interaction.reply({
    embeds: [
      replyEmbed(`This deletes the role and channels of all **${teamCount}** teams of **${tournament.name}**. It can't be undone.\n\n${savedText}`),
    ],
    components: [new ActionRowBuilder().addComponents(button)],
    flags: MessageFlags.Ephemeral,
  });
}

// /tournament team-import: signs up a team from its role,
// with every member of the role who is not a Bot.
// The organizer is told who was skipped and who still has to verify.
async function importTeam(interaction, tournament) {
  const { guild, options } = interaction;
  const role = options.getRole('role');
  const captain = options.getUser('captain');
  if (role.id === guild.id || role.managed) {
    return privateReply(interaction, 'Pick a team role. @everyone and Bot roles can\'t be a team.');
  }
  if (captain.bot) return privateReply(interaction, BOT_CANT_PLAY_TEXT);
  await deferPrivateReply(interaction);
  await guild.members.fetch();
  const signup = await tournaments.importTeam(tournament.id, {
    name: role.name,
    captainId: captain.id,
    roleId: role.id,
    textId: options.getChannel('text-channel')?.id ?? null,
    voiceId: null, // only used to delete a team's channels, and an imported team's are kept
    memberIds: role.members
      .filter((roleMember) => !roleMember.user.bot)
      .map((roleMember) => roleMember.id),
  });
  if (!signup.ok) return editReplyText(interaction, tournamentPlay.WHY_NOT[signup.reason]);
  const { team, skipped: skippedIds } = signup;
  await guild.members
    .addRole({ user: captain.id, role: role.id, reason: 'Team Captain' })
    .catch(() => null);
  await tournaments.syncCaptainRole(guild, [captain.id]);
  await tournaments.refreshSignup(guild, tournament.id);
  await tournaments.note(
    guild,
    tournament.id,
    team.id,
    `An organizer signed up **${team.name}**. <@${captain.id}> is the Captain.`,
  );
  const skippedMentions = skippedIds.map((memberId) => `<@${memberId}>`).join(', ');
  const skippedText = skippedIds.length
    ? `\n\nNot added, already on a team or no spot left: ${skippedMentions}.`
    : '';
  const memberIds = Object.keys(team.members);
  const savedTournament = await tournaments.getTournament(tournament.id);
  const verifiedCount = (await tournamentPlay.autoVerify(guild, savedTournament, memberIds)).length;
  const verifyText = verifyStatusText(verifiedCount, memberIds.length);
  return editReplyText(
    interaction,
    `**${team.name}** is signed up with **${memberIds.length}** members. ${verifyText}${skippedText}`,
  );
}

// Who on a newly imported team still has to verify, as a sentence.
function verifyStatusText(verifiedCount, memberCount) {
  const unverifiedCount = memberCount - verifiedCount;
  if (!unverifiedCount) return 'Everyone is already verified.';
  if (verifiedCount) {
    return (
      `**${verifiedCount}** are already verified. The other **${unverifiedCount}** have to verify with \`/team verify\`.`
    );
  }
  return 'Everyone still has to verify with `/team verify`.';
}

// /tournament repair: the wizard that finds and fixes broken team roles, channels and access.
// It checks one team when `team` is given, else every team.
async function openRepairWizard(interaction, tournament) {
  const typedTeam = interaction.options.getString('team');
  const onlyTeam = typedTeam ? tournamentPlay.findTeam(tournament, typedTeam) : null;
  if (typedTeam && !onlyTeam) return replyWhyNot(interaction, { reason: 'noTeam' });
  await deferPrivateReply(interaction);
  const tournamentRepair = require('../../utils/server/tournamentRepair');
  return interaction.editReply(await tournamentRepair.wizard(
    interaction.guild,
    tournament.id,
    onlyTeam?.id ?? null,
    interaction.user.id,
  ));
}

// /tournament seed, roster-add, roster-remove, captain and co-captain: each is about one team.
// roster-remove also runs for any name not listed. `member` is only left empty on co-captain.
async function runTeamSubcommand(interaction, subcommand, tournament) {
  const team = tournamentPlay.findTeam(tournament, interaction.options.getString('team'));
  if (!team) return replyWhyNot(interaction, { reason: 'noTeam' });
  if (subcommand === 'seed') return seedTeam(interaction, tournament, team);
  const user = interaction.options.getUser('member');
  const runForMember = TEAM_MEMBER_RUNNERS[subcommand] ?? removeFromRoster;
  return runForMember(interaction, tournament, team, user);
}

// Tells the organizer why a Captain or Co-Captain change was refused. A reason in `namedRefusals` names the
// member and the team. Every other reason reads from WHY_NOT.
function refuseLeaderChange(interaction, outcome, namedRefusals, member, team) {
  const namedRefusal = namedRefusals[outcome.reason];
  if (namedRefusal) return privateReply(interaction, namedRefusal(member, team));
  return replyWhyNot(interaction, outcome);
}

// /tournament co-captain: picks a team's Co-Captain, or removes the Co-Captain when `member` is left empty.
function changeTeamCoCaptain(interaction, tournament, team, user) {
  return user
    ? pickTeamCoCaptain(interaction, tournament, team, user)
    : removeTeamCoCaptain(interaction, tournament, team);
}

// Makes `user` the team's Co-Captain and tells the team. A Co-Captain the team already had loses the place.
async function pickTeamCoCaptain(interaction, tournament, team, user) {
  const picking = await tournaments.setCoCaptain(tournament.id, team.id, null, user.id);
  if (!picking.ok) return refuseLeaderChange(interaction, picking, CO_CAPTAIN_WHY_NOT, user, team);
  await tournamentPlay.tellCaptain(
    interaction.guild,
    tournament,
    team,
    `An organizer made ${user} the Co-Captain of **${team.name}**.`,
  );
  return privateReply(interaction, tournaments.coCaptainPickedText(team, user.id, picking.replacedId));
}

// Takes the place of a team's Co-Captain away and tells the team. The member stays on the team.
async function removeTeamCoCaptain(interaction, tournament, team) {
  const removal = await tournaments.clearCoCaptain(tournament.id, team.id, null);
  if (removal.reason === 'noCoCaptain') {
    return privateReply(interaction, `**${team.name}** has no Co-Captain.`);
  }
  if (!removal.ok) return replyWhyNot(interaction, removal);
  const { removedId } = removal;
  await tournamentPlay.tellCaptain(
    interaction.guild,
    tournament,
    team,
    `An organizer removed <@${removedId}> as Co-Captain of **${team.name}**.`,
  );
  return privateReply(interaction, tournaments.coCaptainRemovedText(team, removedId));
}

// /tournament captain: makes a member of a team its Captain, whoever the Captain was.
// The old Captain stays on the team. The new one gets the team role, the Captain Role moves,
// and the team is told.
async function forceCaptain(interaction, tournament, team, user) {
  const { guild } = interaction;
  const handover = await tournaments.transferTeam(tournament.id, team.id, null, user.id);
  if (!handover.ok) return refuseLeaderChange(interaction, handover, CAPTAIN_WHY_NOT, user, team);
  await tournaments.giveRole(guild, team, user.id);
  await tournaments.syncCaptainRole(guild, [handover.oldCaptainId, user.id]);
  await tournamentPlay.tellCaptain(
    guild,
    tournament,
    handover.team,
    `An organizer made ${user} the Captain of **${team.name}**.`,
  );
  return privateReply(
    interaction,
    `${user} is the Captain of **${team.name}** now. <@${handover.oldCaptainId}> is still on the team.`,
  );
}

// /tournament seed: gives a team its seed.
// It only counts when the tournament uses Staff Set It seeding.
async function seedTeam(interaction, tournament, team) {
  const seeding = await tournamentPlay.setSeed(
    tournament.id,
    team.id,
    interaction.options.getInteger('seed'),
  );
  if (!seeding.ok) return replyWhyNot(interaction, seeding);
  const unusedText = tournament.seeding === 'staff'
    ? ''
    : `\n\nThis tournament seeds **${tournaments.SEEDINGS[tournament.seeding]}**, so the seed is not used.`;
  return privateReply(
    interaction,
    `**${team.name}** is seed **${seeding.team.seed}**.${unusedText}`,
  );
}

// /tournament roster-add: puts a member on a team as a Player or a Substitute,
// also after rosters lock.
// Gives them the team role and tells the Captain.
async function addToRoster(interaction, tournament, team, user) {
  if (user.bot) return privateReply(interaction, BOT_CANT_PLAY_TEXT);
  const { guild } = interaction;
  const asSubstitute = interaction.options.getBoolean('substitute') ?? false;
  const adding = await tournamentPlay.organizerAdd(tournament.id, team.id, user.id, asSubstitute);
  if (!adding.ok) return replyWhyNot(interaction, adding);
  await tournaments.giveRole(guild, team, user.id);
  const verifiedIds = await tournamentPlay.autoVerify(guild, tournament, [user.id]);
  const verifyText = verifiedIds.length > 0
    ? 'They are already verified.'
    : 'They have to verify with `/team verify`.';
  const rosterSpot = asSubstitute ? 'Substitute' : 'Player';
  await tournamentPlay.tellCaptain(
    guild,
    tournament,
    team,
    `An organizer put ${user} on the team as a ${rosterSpot}.\n${verifyText}`,
  );
  return privateReply(
    interaction,
    `${user} is on **${team.name}** as a ${rosterSpot}.\n${verifyText}`,
  );
}

// /tournament roster-remove: takes a member off a team. A team left with nobody on it is removed.
async function removeFromRoster(interaction, tournament, team, user) {
  const removal = await tournamentPlay.organizerRemove(tournament.id, team.id, user.id);
  if (!removal.ok) return replyWhyNot(interaction, removal);
  await deferPrivateReply(interaction);
  await tournamentPlay.afterDrop(
    interaction.guild,
    removal,
    user.id,
    `An organizer took ${user} off the team.`,
  );
  const disbandedText = removal.disbanded ? ' Nobody was left on it, so the team is removed.' : '';
  return editReplyText(interaction, `${user} is off **${team.name}**.${disbandedText}`);
}

