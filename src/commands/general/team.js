// /team: a tournament team's own commands. Invite, report and scrim are for its Captain and Co-Captain. Remove,
// transfer, co-captain, rename and disband are for its Captain alone. Roster, verify and leave are for everyone on it.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when someone uses it.
// `autocomplete` lists the member's tournaments, matches and the teams to scrim.
// The rules and every message: utils/server/tournaments.js.
// Accept / Decline and Disband Team buttons: components/tournament.js.
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const tournaments = require('../../utils/server/tournaments');
const tournamentPlay = require('../../utils/server/tournamentPlay');
const verification = require('../../utils/server/verification');
const brackets = require('../../utils/server/bracket');
const { findPhrase, getPhrases } = require('../../utils/server/censor');
const {
  MOST_CHOICES, tournamentOption, tournamentChoices, otherTeamsFor, teamChoice, matchChoices,
} = require('../../utils/server/teamOptions');

const ANY_TEAM = '*'; // the `team` choice for an open scrim any team can accept

// The required member option, with `about` as its description.
const memberOption = (about) => (option) => option
  .setName('member')
  .setDescription(about)
  .setRequired(true);

// Tells the member privately why the team change was refused.
const refuse = (interaction, outcome) => privateReply(interaction, tournaments.TEAM_WHY_NOT[outcome.reason]);

// Autocomplete for `team`: Any Team, then the teams still in that the member's team can scrim.
// Someone not on a team still sees the teams of the only running tournament. Running it tells them they need a team.
async function scrimTeamChoices(interaction, typedText) {
  const { tournament, otherTeams } = await otherTeamsFor(interaction, typedText);
  if (!tournament) return [];
  const knockedOutIds = tournament.bracket ? brackets.knockedOut(tournament.bracket) : new Set();
  const anyTeamChoice = 'any team'.includes(typedText) ? [{ name: 'Any Team', value: ANY_TEAM }] : [];
  const teamChoices = otherTeams
    .filter((otherTeam) => !knockedOutIds.has(otherTeam.id))
    .map(teamChoice);
  return [...anyTeamChoice, ...teamChoices].slice(0, MOST_CHOICES);
}

// /team verify: verifies the member by their Verified Role when they have it, or opens the Steam account form.
async function verifyPlayer(interaction, tournament, team) {
  const { user } = interaction;
  if (team.members[user.id].status === 'approved') return privateReply(interaction, 'You are already verified.');
  const verifiedIds = await tournamentPlay.autoVerify(interaction.guild, tournament, [user.id]);
  if (verifiedIds.length) return privateReply(interaction, 'You are verified by your Verified Role.');
  return interaction.showModal(verification.steamModal(tournament.id));
}

// /team report: the Captain reports a win. The other team's Captain is asked to confirm or dispute it.
async function reportWin(interaction, tournament, team) {
  const { guild, user } = interaction;
  const report = await tournamentPlay.report(
    tournament.id,
    user.id,
    interaction.options.getString('score'),
    interaction.options.getString('match'),
  );
  if (!report.ok) return privateReply(interaction, tournamentPlay.WHY_NOT[report.reason]);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const matchTitle = tournamentPlay.matchTitle(report.t, report.matchId);
  const score = `**${report.score[0]}-${report.score[1]}**`;
  const confirmRequest = replyEmbed(
    `**${team.name}** reported a ${score} win over **${report.other.name}** in **${matchTitle}**. Press **Confirm** if that is right, or **Dispute**.`,
  );
  await tournamentPlay.tellMatch(guild, report.t, report.other, {
    content: tournaments.leaderMentions(report.other),
    embeds: [confirmRequest],
    components: [tournamentPlay.resultRow(report.t, report.matchId)],
  });
  await tournamentPlay.tellMatch(
    guild,
    report.t,
    team,
    `${user} reported a ${score} win in **${matchTitle}**. It counts once **${report.other.name}**'s Captain confirms it.`,
  );
  return interaction.editReply({
    embeds: [replyEmbed(`Reported. It counts once **${report.other.name}**'s Captain confirms it.`)],
  });
}

// Posts in the tournament's signup channel and returns the message. Undefined when the channel is gone or the post
// fails; a failed post is logged after `failureLog`.
const postInSignupChannel = (guild, tournament, payload, failureLog) => guild.channels.cache
  .get(tournament.signupChannelId)
  ?.send(payload)
  .catch((error) => console.error(failureLog, error.message));

// Takes a scrim back off the saved tournament. Used when its post could not be sent.
const forgetScrim = (tournamentId, scrimId) => tournaments.change(tournamentId, (savedTournament) => {
  delete savedTournament.scrims?.[scrimId];
  return { ok: true };
});

// Saves where a scrim's post is, so its buttons and later edits can find it.
const saveScrimPost = (tournamentId, scrimId, message) => tournaments.change(
  tournamentId,
  (savedTournament) => {
    const savedScrim = savedTournament.scrims?.[scrimId];
    if (savedScrim) {
      Object.assign(savedScrim, {
        channelId: message.channelId ?? message.channel?.id ?? null,
        messageId: message.id,
      });
    }
    return { ok: true };
  },
);

// /team scrim: the Captain challenges one team in its match channel, or posts an open scrim any team can accept.
// The scrim is taken back when its post can't be sent.
async function postScrim(interaction, tournament) {
  const { guild, user } = interaction;
  const teamChoice = interaction.options.getString('team');
  const isOpen = teamChoice === ANY_TEAM || teamChoice.toLowerCase() === 'any team';
  const opponent = isOpen ? null : tournamentPlay.findTeam(tournament, teamChoice);
  if (!isOpen && !opponent) return privateReply(interaction, tournamentPlay.WHY_NOT.noTeam);
  const time = tournaments.parseTime(
    interaction.options.getString('time'),
    interaction.options.getNumber('utc-offset') ?? tournament.utcOffset ?? 0,
  );
  const scrimOutcome = await tournamentPlay.scrimNew(tournament.id, user.id, opponent?.id ?? null, time);
  if (!scrimOutcome.ok) return privateReply(interaction, tournamentPlay.WHY_NOT[scrimOutcome.reason]);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const scrimPost = tournamentPlay.scrimView(scrimOutcome.t, scrimOutcome.scrim);
  const message = isOpen
    ? await postInSignupChannel(
      guild,
      tournament,
      { ...scrimPost, allowedMentions: { parse: [] } },
      '[tournament] Scrim post failed:',
    )
    : await tournamentPlay.tellMatch(guild, scrimOutcome.t, opponent, scrimPost);
  if (!message) {
    await forgetScrim(tournament.id, scrimOutcome.scrim.id);
    return interaction.editReply({ embeds: [replyEmbed('I could not post the scrim. Tell an organizer.')] });
  }
  await saveScrimPost(tournament.id, scrimOutcome.scrim.id, message);
  const postedText = isOpen
    ? `Your scrim is posted in <#${tournament.signupChannelId}>. The first Captain to press **Accept** gets it.`
    : `**${opponent.name}** was asked. Their Captain presses **Accept** or **Decline**.`;
  return interaction.editReply({ embeds: [replyEmbed(postedText)] });
}

// /team roster: the team's players, Substitutes and invites, privately.
const showRoster = (interaction, tournament, team) => interaction.reply({
  embeds: [tournaments.rosterView(tournament, team)],
  flags: MessageFlags.Ephemeral,
});

// /team invite: the Captain invites a member as a Player or a Substitute, with the invite posted in the signup
// channel. The invite is taken back when that post can't be sent.
async function inviteMember(interaction, tournament, team) {
  const { guild, user } = interaction;
  const invitedUser = interaction.options.getUser('member');
  if (invitedUser.bot) return privateReply(interaction, "A Bot can't play.");
  const asSubstitute = interaction.options.getBoolean('substitute') ?? false;
  const inviteOutcome = await tournaments.invite(tournament.id, team.id, user.id, invitedUser.id, asSubstitute);
  if (!inviteOutcome.ok) return refuse(interaction, inviteOutcome);
  const message = await postInSignupChannel(
    guild,
    tournament,
    tournaments.inviteView(tournament, team, invitedUser.id, asSubstitute),
    '[tournament] Invite post failed:',
  );
  if (!message) {
    await tournaments.removeMember(tournament.id, team.id, user.id, invitedUser.id);
    return privateReply(
      interaction,
      `I could not post the invite in <#${tournament.signupChannelId}>. Tell an organizer.`,
    );
  }
  await tournaments.editTeam(tournament.id, team.id, (savedTeam) => {
    if (savedTeam.invites[invitedUser.id]) savedTeam.invites[invitedUser.id].messageId = message.id;
  });
  const invitedAs = asSubstitute ? 'Substitute' : 'Player';
  await tournaments.note(guild, tournament.id, team.id, `${invitedUser} was invited as a ${invitedAs}.`);
  return privateReply(
    interaction,
    `${invitedUser} is invited as a ${invitedAs}. Their invite is in <#${tournament.signupChannelId}>.`,
  );
}

// /team remove: the Captain takes a player off the team, or takes back an invite and deletes its post.
async function removeFromTeam(interaction, tournament, team) {
  const { guild, user } = interaction;
  const removedUser = interaction.options.getUser('member');
  const removal = await tournaments.removeMember(tournament.id, team.id, user.id, removedUser.id);
  if (!removal.ok) return refuse(interaction, removal);
  if (removal.wasInvite) {
    await tournaments.deleteMessage(guild, tournament.signupChannelId, removal.messageId);
    await tournaments.note(guild, tournament.id, team.id, `${removedUser}'s invite was taken back.`);
    return privateReply(interaction, `${removedUser}'s invite is taken back.`);
  }
  await tournaments.takeRole(guild, team, removedUser.id);
  await tournaments.note(guild, tournament.id, team.id, `${removedUser} was taken off the team.`);
  return privateReply(interaction, `${removedUser} is off **${team.name}**.`);
}

// /team transfer: the Captain hands the team to another player on it and stays on as a player.
// The Captain Role moves with it.
async function transferCaptain(interaction, tournament, team) {
  const { guild, user } = interaction;
  const newCaptain = interaction.options.getUser('member');
  const transfer = await tournaments.transferTeam(tournament.id, team.id, user.id, newCaptain.id);
  if (!transfer.ok) return refuse(interaction, transfer);
  await tournaments.giveRole(guild, team, newCaptain.id);
  await tournaments.syncCaptainRole(guild, [user.id, newCaptain.id]);
  await tournaments.note(guild, tournament.id, team.id, `${newCaptain} is the Captain of **${team.name}** now.`);
  return privateReply(interaction, `${newCaptain} is the Captain of **${team.name}** now. You are still on the team.`);
}

// What a Co-Captain can do, told to the Captain who picked them.
const coCaptainPowersText = (coCaptain) => (
  `${coCaptain} can invite members, Check In, report and confirm results, and set up scrims.`
);

// Refusals of /team co-captain that name the member. Every other reason reads from TEAM_WHY_NOT.
const CO_CAPTAIN_WHY_NOT = {
  alreadyCoCaptain: (member) => `${member} is already your Co-Captain.`,
  notOnTeam:        (member) => `${member} is not on your team.`,
};

// Makes `pickedUser` the team's Co-Captain and tells the Captain what a Co-Captain can do.
// A Co-Captain the team already had loses the place.
async function pickCoCaptain(interaction, tournament, team, pickedUser) {
  const { guild, user } = interaction;
  const picking = await tournaments.setCoCaptain(tournament.id, team.id, user.id, pickedUser.id);
  const namedRefusal = CO_CAPTAIN_WHY_NOT[picking.reason];
  if (namedRefusal) return privateReply(interaction, namedRefusal(pickedUser));
  if (!picking.ok) return refuse(interaction, picking);
  await tournaments.note(guild, tournament.id, team.id, `${pickedUser} is the Co-Captain now.`);
  const pickedText = tournaments.coCaptainPickedText(team, pickedUser.id, picking.replacedId);
  return privateReply(interaction, `${pickedText}\n${coCaptainPowersText(pickedUser)}`);
}

// Takes the Co-Captain's place away. The member stays on the team.
async function removeCoCaptain(interaction, tournament, team) {
  const { guild, user } = interaction;
  const removal = await tournaments.clearCoCaptain(tournament.id, team.id, user.id);
  if (!removal.ok) return refuse(interaction, removal);
  const { removedId } = removal;
  await tournaments.note(guild, tournament.id, team.id, `<@${removedId}> is no longer the Co-Captain.`);
  return privateReply(interaction, tournaments.coCaptainRemovedText(team, removedId));
}

// /team co-captain: the Captain picks the team's Co-Captain, or removes the Co-Captain when `member` is left empty.
function changeCoCaptain(interaction, tournament, team) {
  const pickedUser = interaction.options.getUser('member');
  return pickedUser
    ? pickCoCaptain(interaction, tournament, team, pickedUser)
    : removeCoCaptain(interaction, tournament, team);
}

// /team rename: the Captain asks the organizers for a new team name. A name the censor blocks is refused, and an
// older request's post is deleted once the new one is sent.
async function requestRename(interaction, tournament, team) {
  const { guild, user } = interaction;
  const newName = interaction.options.getString('name');
  if (findPhrase(newName, await getPhrases(guild.id))) {
    return privateReply(interaction, 'That team name is not allowed here. Pick another.');
  }
  const renameRequest = await tournaments.askRename(tournament.id, team.id, user.id, newName);
  if (!renameRequest.ok) return refuse(interaction, renameRequest);
  const message = await tournamentPlay.tellOrganizers(
    guild,
    tournament,
    verification.renameView(tournament, team, team.name, renameRequest.name),
  );
  if (!message) {
    await tournaments.editTeam(tournament.id, team.id, (savedTeam) => { delete savedTeam.rename; });
    return privateReply(interaction, 'I could not post the request for the organizers. Tell an organizer.');
  }
  await tournaments.editTeam(tournament.id, team.id, (savedTeam) => {
    if (savedTeam.rename) savedTeam.rename.messageId = message.id;
  });
  if (renameRequest.old) {
    await tournaments.deleteMessage(guild, tournament.reviewChannelId, renameRequest.old.messageId);
  }
  return privateReply(
    interaction,
    `**${renameRequest.name}** was sent to the organizers. Your team keeps **${team.name}** until one of them approves it.`,
  );
}

// /team disband: asks the Captain privately to press Disband Team. The button does the disbanding.
function confirmDisband(interaction, tournament, team) {
  const { user } = interaction;
  if (team.captainId !== user.id) return privateReply(interaction, tournaments.TEAM_WHY_NOT.notCaptain);
  const button = new ButtonBuilder()
    .setCustomId(`${tournaments.DISBAND_ID}:${tournament.id}:${team.id}:${user.id}`)
    .setLabel('Disband Team')
    .setStyle(ButtonStyle.Danger);
  const warning = `This removes **${team.name}** from **${tournament.name}**. Its role${team.textId ? ' and channels are' : ' is'} deleted. It can't be undone.`;
  return interaction.reply({
    embeds: [replyEmbed(warning)],
    components: [new ActionRowBuilder().addComponents(button)],
    flags: MessageFlags.Ephemeral,
  });
}

// /team leave: the member leaves the team and loses its role.
async function leaveTeam(interaction, tournament, team) {
  const { guild, user } = interaction;
  const leaving = await tournaments.leaveTeam(tournament.id, user.id);
  if (!leaving.ok) return refuse(interaction, leaving);
  await tournaments.takeRole(guild, team, user.id);
  await tournaments.note(guild, tournament.id, team.id, `${user} left the team.`);
  return privateReply(interaction, `You left **${team.name}**.`);
}

// What each /team subcommand runs, given the interaction, the member's tournament and their team.
// leave also runs for any name not listed.
const HANDLERS_BY_SUBCOMMAND = {
  verify: verifyPlayer,
  report: reportWin,
  scrim: postScrim,
  roster: showRoster,
  invite: inviteMember,
  remove: removeFromTeam,
  transfer: transferCaptain,
  'co-captain': changeCoCaptain,
  rename: requestRename,
  disband: confirmDisband,
  leave: leaveTeam,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('team')
    .setDescription('Your tournament team.')
    .addSubcommand((subcommand) => subcommand
      .setName('invite')
      .setDescription('Captain or Co-Captain: invite a member to your team.')
      .addUserOption(memberOption('Who to invite'))
      .addBooleanOption((option) => option
        .setName('substitute')
        .setDescription('Invite them as a Substitute. Default is a Player.'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('remove')
      .setDescription('Captain: take a player off your team, or take an invite back.')
      .addUserOption(memberOption('Who to remove'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('transfer')
      .setDescription('Captain: hand your team to another player on it.')
      .addUserOption(memberOption('The new Captain'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('co-captain')
      .setDescription('Captain: pick a Co-Captain to help run your team. Leave member empty to remove the Co-Captain.')
      .addUserOption((option) => option
        .setName('member')
        .setDescription('Who to make Co-Captain'))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('rename')
      .setDescription('Captain: ask the organizers for a new team name.')
      .addStringOption((option) => option
        .setName('name')
        .setDescription('The new name')
        .setRequired(true)
        .setMinLength(2)
        .setMaxLength(tournaments.MAX_TEAM_NAME))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('disband')
      .setDescription('Captain: remove your team from the tournament.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('roster')
      .setDescription('Your team: players, Substitutes and invites.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('verify')
      .setDescription('Verify your Steam account so an organizer can approve you.')
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('report')
      .setDescription('Captain or Co-Captain: report a match your team won.')
      .addStringOption((option) => option
        .setName('score')
        .setDescription('Wins first, like 2-1')
        .setRequired(true))
      .addStringOption((option) => option
        .setName('match')
        .setDescription('Which match. Only needed when more than one is waiting.')
        .setAutocomplete(true))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('scrim')
      .setDescription('Captain or Co-Captain: a practice match against another team.')
      .addStringOption((option) => option
        .setName('team')
        .setDescription('The team to challenge, or Any Team to post it for anyone')
        .setRequired(true)
        .setAutocomplete(true))
      .addStringOption((option) => option
        .setName('time')
        .setDescription('When, like 2026-11-22 19:00 or a Discord timestamp')
        .setRequired(true))
      .addNumberOption((option) => option
        .setName('utc-offset')
        .setDescription("Your time zone as hours from UTC, like -5 or 1. Default is the tournament's.")
        .setMinValue(-12)
        .setMaxValue(14))
      .addStringOption(tournamentOption))
    .addSubcommand((subcommand) => subcommand
      .setName('leave')
      .setDescription('Leave your team.')
      .addStringOption(tournamentOption)),

  // Lists matches, teams to scrim or tournaments, by which option is being typed in.
  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const typedText = focused.value.toLowerCase();
    if (focused.name === 'match') return interaction.respond(await matchChoices(interaction));
    if (focused.name === 'team') return interaction.respond(await scrimTeamChoices(interaction, typedText));
    return interaction.respond(await tournamentChoices(interaction, typedText));
  },

  // Finds the member's tournament and team, then runs the subcommand.
  // Someone not on a team is told why, privately.
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const found = await tournamentPlay.findMine(interaction);
    if (found.error) return privateReply(interaction, found.error);
    const runSubcommand = HANDLERS_BY_SUBCOMMAND[subcommand] ?? leaveTeam;
    return runSubcommand(interaction, found.t, found.team);
  },
};
