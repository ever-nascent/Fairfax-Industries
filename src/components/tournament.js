// Tournament buttons and pop-ups: Sign Up and its team name pop-up, an invite's Accept / Decline, Disband Team,
// Verify and its Steam link pop-up, the staff review with Approve / Deny / Needs Investigation, a team rename's
// Approve / Deny and its reason pop-up, Check In, Confirm / Dispute on a result, a scrim's Accept / Decline,
// Change Format,
// cleanup's Delete Everything, the repair wizard's buttons, and the Verified Role change's buttons.
// Button routes: each route has `matches`, which says by the customId prefix whether a click is its own, and `execute`.
// components/index.js lists every route file.
// The rules and every message: utils/server/tournaments.js has the teams, tournamentPlay.js the reviews, matches,
// scrims and cleanup, and verification.js the lookups.
// The commands: commands/general/tournament.js, team.js.
const { MessageFlags } = require('discord.js');
const tournaments = require('../utils/server/tournaments');
const tournamentPlay = require('../utils/server/tournamentPlay');
const verification = require('../utils/server/verification');
const tournamentRepair = require('../utils/server/tournamentRepair');
const verifiedRoleSwitch = require('../utils/server/verifiedRoleSwitch');
const { findPhrase, getPhrases } = require('../utils/server/censor');
const { privateReply, replyEmbed } = require('../utils/embeds');

const { ORGANIZERS_ONLY } = tournaments;
const REVIEWERS_ONLY = 'Only tournament organizers can review players.';
const RUNNER_ONLY = 'Only the organizer who ran the command can press this.';
const STEAM_UNREACHABLE = 'I could not reach Steam. Try again in a minute.';
// Each Steam link costs a Steam lookup and a new review post, so a player may send one every few minutes.
const STEAM_LINK_COOLDOWN_MS = 5 * 60_000;
// When each player last sent a Steam link, by `tournamentId:userId`. Resets when the bot restarts.
const lastSteamLinkAt = new Map();

// Milliseconds before this player may send another Steam link, 0 when they may now.
const steamLinkWaitMs = (cooldownKey) => Math.max(0, (lastSteamLinkAt.get(cooldownKey) ?? 0) + STEAM_LINK_COOLDOWN_MS - Date.now());

// Route matchers: a button or pop-up, or a button or dropdown, whose customId starts with `prefix:`.
const isButtonOrPopupFor = (prefix) => (interaction) => (interaction.isButton() || interaction.isModalSubmit())
  && interaction.customId.startsWith(`${prefix}:`);
const isButtonOrDropdownFor = (prefix) => (interaction) => (interaction.isButton() || interaction.isStringSelectMenu())
  && interaction.customId.startsWith(`${prefix}:`);

// Why a team action or a tournament play action was refused, in words for the member.
const teamRefusal = (outcome) => tournaments.TEAM_WHY_NOT[outcome.reason];
const playRefusal = (outcome) => tournamentPlay.WHY_NOT[outcome.reason];

// A tournament that is gone or over can no longer be signed up for, verified in or announced to.
const isMissingOrEnded = (tournament) => !tournament || tournament.endedAt;
// A button or pop-up pressed on the private queue from /tournament verifications, not on the review post in the
// review channel.
const isInReviewQueue = (interaction) => Boolean(interaction.message?.flags?.has(MessageFlags.Ephemeral));
// The sentence pointing a member to their team channel, or nothing when the team has no channel.
const teamChannelLine = (team) => (team.textId ? ` Your team channel is <#${team.textId}>.` : '');
// Team names in bold, joined with commas.
const boldNames = (names) => names.map((name) => `**${name}**`).join(', ');

// Turns the pressed message into a short notice with no buttons and no pings.
const updateToNotice = (interaction, text) => interaction.update({
  content: null,
  embeds: [replyEmbed(text)],
  components: [],
  allowedMentions: { parse: [] },
});
// Edits a deferred reply into a short notice with no buttons and no pings.
const editReplyToNotice = (interaction, text) => interaction.editReply({
  embeds: [replyEmbed(text)],
  components: [],
  allowedMentions: { parse: [] },
});
// Sends a private reply after the pressed message was deleted. A slow click was already acknowledged as an update
// of that message, so editing the acknowledgement fails with Unknown Message. A follow-up works in both cases.
const replyAfterDelete = (interaction, payload) => (interaction.deferred
  ? interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral })
  : interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }));
// Cancel on a private preview: the preview says "Cancelled." and loses its buttons.
const showCancelled = (interaction) => interaction.update({ embeds: [replyEmbed('Cancelled.')], components: [] });

// What the member should change on Steam before an organizer reviews them. Empty when nothing needs changing.
const profileFixes = (report) => [
  !report.public && 'Your Steam profile is private. Set it to public and press **Verify** again, or an organizer may deny you.',
  report.hoursWhy === 'private' && 'Your game details are private, so your Deadlock hours are hidden. Set them to public and verify again.',
].filter(Boolean);

// The Captain's private confirmation after Sign Up: the team channel, the waiting list place when the tournament
// is full, and what to do next.
function signupConfirmation(tournament, team, waitingPlace, isCaptainVerified) {
  const waitingLine = waitingPlace
    ? `\n\nThe tournament is full. Your team is **#${waitingPlace}** on the waiting list. It moves up when a team drops out.`
    : '';
  const verifyLine = isCaptainVerified
    ? 'Everyone on the team has to be verified. You already are.'
    : 'Everyone on the team has to be verified, you too. Press **Verify**.';
  return `**${team.name}** is signed up for **${tournament.name}** and you are its Captain.${teamChannelLine(team)}${waitingLine}\n\nInvite your players with \`/team invite\`. ${verifyLine}`;
}

// Makes the new team's role and channels and returns the team. When that fails, the team is taken back off the
// tournament and this returns null.
async function makeTeamSpacesOrUndo(guild, tournamentId, tournament, team) {
  try {
    return await tournaments.makeTeamSpaces(guild, tournament, team);
  } catch (error) {
    console.error('[tournament] Team setup failed:', error);
    await tournaments.disbandTeam(tournamentId, team.id);
    return null;
  }
}

// The view to redraw after a review button or pop-up. When it was pressed on the private queue from
// /tournament verifications, this also edits the review post in the review channel to match, and returns the
// queue opened with `queueOptions`.
async function reviewViewAfter(interaction, tournament, team, userId, member, queueOptions) {
  const { guild } = interaction;
  if (!isInReviewQueue(interaction)) return tournamentPlay.reviewAfter(guild, tournament, team, userId, member);
  await tournamentPlay.editReviewPost(guild, tournament, team, userId, member);
  return tournamentPlay.verificationQueue(guild, tournament, queueOptions);
}

// Approve, or Deny with an optional reason, on a team rename request.
async function answerRename(interaction, isApproved, reason = '') {
  const [, tournamentId, teamId] = interaction.customId.split(':');
  const renameOutcome = await tournaments.answerRename(tournamentId, teamId, isApproved);
  if (!renameOutcome.ok) return privateReply(interaction, teamRefusal(renameOutcome));
  const { t: tournament, team, from: oldName, to: newName } = renameOutcome;
  const renameDecision = { approved: isApproved, by: interaction.user.id, reason };
  await interaction.update(verification.renameView(tournament, team, oldName, newName, renameDecision));
  if (isApproved) await tournaments.renameTeamSpaces(interaction.guild, team);
  const captainNotice = isApproved
    ? `Your team is **${newName}** now. An organizer approved the new name.`
    : `An organizer denied the name **${newName}**.${reason ? ` Reason: ${reason}` : ''}`;
  return tournamentPlay.tellCaptain(interaction.guild, tournament, team, captainNotice);
}

// Retry on a review whose lookup partly failed: looks the same Steam account up again and redraws the review.
async function retryLookup(interaction, tournamentId, teamId, userId) {
  const savedTeam = (await tournaments.getTournament(tournamentId))?.teams[teamId];
  const steamId = savedTeam?.members[userId]?.verification?.steamId;
  if (!steamId) return privateReply(interaction, tournamentPlay.WHY_NOT.notPending);
  const busyMessage = verification.steamBusyMessage();
  if (busyMessage) return privateReply(interaction, busyMessage);
  await interaction.deferUpdate(); // the lookup can take a while
  // privateReply would edit the review itself now.
  const followUpPrivately = (text) => interaction.followUp({
    embeds: [replyEmbed(text)],
    flags: MessageFlags.Ephemeral,
  });
  const report = await verification.lookup({ id: steamId })
    .catch((error) => console.error('[tournament] Steam lookup failed:', error.message));
  if (!report) return followUpPrivately(STEAM_UNREACHABLE);
  const refreshed = await tournamentPlay.refreshVerification(tournamentId, teamId, userId, report);
  if (!refreshed.ok) return followUpPrivately(playRefusal(refreshed));
  const queueOptions = { focus: userId, note: `Looked Up <@${userId}> Again.` };
  const redrawnReview = await reviewViewAfter(
    interaction, refreshed.t, refreshed.team, userId, refreshed.member, queueOptions,
  );
  return interaction.editReply(redrawnReview);
}

// Tells everyone the bracket is made: the teams in a first match, each team with a first-round bye, each team
// left out, and the public channel.
async function announceBracket(guild, tournament, leftOutTeams) {
  await tournamentPlay.announceFirstMatches(guild, tournament);
  for (const team of leftOutTeams) {
    await tournamentPlay.tellMatch(guild, tournament, team, `The bracket for **${tournament.name}** is made and **${team.name}** is not in it. The team was not ready, or the tournament was full.`);
  }
  await tournamentPlay.tellPublic(guild, tournament, `The bracket for **${tournament.name}** is made with **${tournament.bracket.seeds.length}** teams.`);
}

module.exports = [
  {
    name: 'tournament',
    label: 'Tournament sign-up',
    matches: isButtonOrPopupFor(tournaments.SIGNUP_ID),
    // Sign Up: opens the team name pop-up.
    async execute(interaction) {
      const tournament = await tournaments.getTournament(interaction.customId.split(':')[1]);
      if (isMissingOrEnded(tournament)) return privateReply(interaction, tournaments.TEAM_WHY_NOT.gone);
      if (tournaments.isClosed(tournament)) return privateReply(interaction, tournaments.TEAM_WHY_NOT.closed);
      if (tournaments.teamOf(tournament, interaction.user.id)) {
        return privateReply(interaction, `${tournaments.TEAM_WHY_NOT.youOnTeam} \`/team roster\` shows it, and \`/team leave\` takes you off it.`);
      }
      return interaction.showModal(tournaments.teamModal(tournament));
    },
  },
  {
    name: 'tournament',
    label: 'Tournament team name',
    matches: isButtonOrPopupFor(tournaments.TEAM_MODAL_ID),
    // The pop-up's answer: saves the team, makes its role and channels, updates the embed.
    async execute(interaction) {
      const { guild, user } = interaction;
      const tournamentId = interaction.customId.split(':')[1];
      const name = interaction.fields.getTextInputValue('name');
      if (findPhrase(name, await getPhrases(guild.id))) {
        return privateReply(interaction, 'That team name is not allowed here. Pick another.');
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const editReplyText = (text) => interaction.editReply({ embeds: [replyEmbed(text)] });

      const signup = await tournaments.addTeam(tournamentId, { name, captainId: user.id });
      if (!signup.ok) return editReplyText(teamRefusal(signup));
      const tournament = await tournaments.getTournament(tournamentId);
      const team = await makeTeamSpacesOrUndo(guild, tournamentId, tournament, signup.team);
      if (!team) return editReplyText('I could not make the team role or its channels. An admin has to check that I can Manage Roles and Manage Channels. Your team was not signed up.');
      await tournaments.refreshSignup(guild, tournamentId);
      await tournaments.note(guild, tournamentId, team.id, `**${team.name}** signed up. <@${user.id}> is the Captain.`);

      const isCaptainVerified = (await tournamentPlay.autoVerify(guild, tournament, [user.id])).length > 0;
      return interaction.editReply({
        embeds: [replyEmbed(signupConfirmation(tournament, team, signup.waiting, isCaptainVerified))],
        components: isCaptainVerified ? [] : [verification.verifyButton(tournamentId)],
      });
    },
  },
  {
    name: 'tournament',
    label: 'Tournament invite',
    matches: isButtonOrPopupFor(tournaments.INVITE_ID),
    // Accept / Decline on an invite. Only the invited member.
    async execute(interaction) {
      const [, tournamentId, teamId, userId, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, 'This invite is not for you.');
      const inviteOutcome = await tournaments.answerInvite(tournamentId, teamId, userId, answer === 'a');
      if (!inviteOutcome.ok && inviteOutcome.reason !== 'noInvite') {
        return privateReply(interaction, teamRefusal(inviteOutcome));
      }
      await interaction.message.delete().catch(() => null);
      const tellPrivately = (text, components = []) => replyAfterDelete(
        interaction,
        { embeds: [replyEmbed(text)], components },
      );
      if (!inviteOutcome.ok) return tellPrivately(teamRefusal(inviteOutcome));
      const { guild } = interaction;
      const { team, sub: isSubstitute } = inviteOutcome;
      const joinedAs = isSubstitute ? 'Substitute' : 'Player';
      if (!inviteOutcome.accepted) {
        await tournaments.note(guild, tournamentId, team.id, `<@${userId}> declined the invite.`);
        return tellPrivately(`You declined **${team.name}**'s invite.`);
      }
      await tournaments.note(guild, tournamentId, team.id, `<@${userId}> accepted the invite as a ${joinedAs}.`);
      await tournaments.giveRole(guild, team, userId);
      const channelLine = teamChannelLine(team);
      const tournament = await tournaments.getTournament(tournamentId);
      const autoVerifiedIds = await tournamentPlay.autoVerify(guild, tournament, [userId]);
      if (autoVerifiedIds.length) {
        return tellPrivately(`You joined **${team.name}** as a ${joinedAs}.${channelLine} You are already verified.`);
      }
      const verifyHowTo = `You joined **${team.name}** as a ${joinedAs}.${channelLine}\n\nPress **Verify** and paste your Steam profile link. The **Verify** button is also on the sign-up post and in your team channel, and \`/team verify\` works too.`;
      return tellPrivately(verifyHowTo, [verification.verifyButton(tournamentId)]);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament disband',
    matches: isButtonOrPopupFor(tournaments.DISBAND_ID),
    // The Disband Team button under /team disband.
    async execute(interaction) {
      const [, tournamentId, teamId, userId] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, tournaments.TEAM_WHY_NOT.notCaptain);
      await interaction.deferUpdate();
      const disbandOutcome = await tournaments.disbandTeam(tournamentId, teamId, userId);
      if (!disbandOutcome.ok) {
        return interaction.editReply({ embeds: [replyEmbed(teamRefusal(disbandOutcome))], components: [] });
      }
      const { team, promoted } = disbandOutcome;
      const tournament = await tournaments.getTournament(tournamentId);
      const disbandedText = `**${team.name}** is disbanded and out of **${tournament.name}**.`;
      // This edit goes first: the reply may sit in the channel about to go.
      await interaction.editReply({ embeds: [replyEmbed(disbandedText)], components: [] }).catch(() => null);
      return tournaments.afterDisband(interaction.guild, tournament, team, promoted);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament history',
    matches: isButtonOrPopupFor(tournaments.HISTORY_ID),
    // History on the team panel: the team's whole saved log, only for the presser.
    async execute(interaction) {
      const [, tournamentId, teamId] = interaction.customId.split(':');
      const team = (await tournaments.getTournament(tournamentId))?.teams[teamId];
      if (!team) return privateReply(interaction, tournaments.TEAM_WHY_NOT.noTeam);
      return interaction.reply({
        embeds: [tournaments.historyView(team)],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    },
  },
  {
    name: 'tournament',
    label: 'Tournament verify',
    matches: isButtonOrPopupFor(verification.VERIFY_ID),
    // Verify: opens the Steam link pop-up.
    async execute(interaction) {
      const tournament = await tournaments.getTournament(interaction.customId.split(':')[1]);
      if (isMissingOrEnded(tournament)) return privateReply(interaction, tournaments.TEAM_WHY_NOT.gone);
      const member = tournaments.teamOf(tournament, interaction.user.id)?.members[interaction.user.id];
      if (!member) return privateReply(interaction, 'You are not on a team in this tournament.');
      if (member.status === 'approved') return privateReply(interaction, 'You are already verified.');
      const autoVerifiedIds = await tournamentPlay.autoVerify(interaction.guild, tournament, [interaction.user.id]);
      if (autoVerifiedIds.length) return privateReply(interaction, 'You are verified by your Verified Role.');
      return interaction.showModal(verification.steamModal(tournament.id));
    },
  },
  {
    name: 'tournament',
    label: 'Tournament Steam link',
    matches: isButtonOrPopupFor(verification.STEAM_MODAL_ID),
    // The Steam link: looks the account up and posts the review for the organizers.
    async execute(interaction) {
      const tournamentId = interaction.customId.split(':')[1];
      const steamProfile = verification.parseSteam(interaction.fields.getTextInputValue('steam'));
      if (!steamProfile) return privateReply(interaction, 'That is not a Steam profile link. It looks like `https://steamcommunity.com/id/yourname` or `https://steamcommunity.com/profiles/7656119...`.');
      const cooldownKey = `${tournamentId}:${interaction.user.id}`;
      const waitMs = steamLinkWaitMs(cooldownKey);
      if (waitMs) {
        const waitMinutes = Math.ceil(waitMs / 60_000);
        return privateReply(interaction, `You sent a Steam link a moment ago. Try again in **${waitMinutes}** minute${waitMinutes === 1 ? '' : 's'}.`);
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const editReplyText = (text) => interaction.editReply({ embeds: [replyEmbed(text)] });
      const tournament = await tournaments.getTournament(tournamentId);
      if (isMissingOrEnded(tournament)) return editReplyText(tournaments.TEAM_WHY_NOT.gone);
      // Checked after the player's own cooldown, so a refused lookup does not start that cooldown.
      const busyMessage = verification.steamBusyMessage();
      if (busyMessage) return editReplyText(busyMessage);
      lastSteamLinkAt.set(cooldownKey, Date.now());
      let report;
      try {
        report = await verification.lookup(steamProfile);
      } catch (error) {
        console.error('[tournament] Steam lookup failed:', error.message);
        lastSteamLinkAt.delete(cooldownKey); // Steam's fault, not the player's
        return editReplyText(STEAM_UNREACHABLE);
      }
      if (!report) return editReplyText('I could not find that Steam profile. Check the link and try again.');
      const submission = await tournamentPlay.submitVerification(
        interaction.guild,
        tournament,
        interaction.user.id,
        report,
      );
      if (!submission.ok) return editReplyText(playRefusal(submission));
      const fixes = profileFixes(report);
      return editReplyText(`Your Steam account **${report.name}** was sent to the organizers.${fixes.length ? `\n\n${fixes.join('\n')}` : ''}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament review',
    matches: isButtonOrPopupFor(verification.REVIEW_ID),
    // Approve / Deny / Needs Investigation on a review. Organizers only.
    async execute(interaction) {
      const [, tournamentId, teamId, userId, answer] = interaction.customId.split(':');
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, REVIEWERS_ONLY);
      if (answer === 'd') return interaction.showModal(verification.denyModal(tournamentId, teamId, userId));
      if (answer === 'r') return retryLookup(interaction, tournamentId, teamId, userId);
      const isApproved = answer === 'a';
      const newStatus = isApproved ? 'approved' : 'investigating';
      const reviewOutcome = await tournamentPlay.decide(tournamentId, teamId, userId, newStatus, interaction.user.id);
      if (!reviewOutcome.ok) return privateReply(interaction, playRefusal(reviewOutcome));
      const { guild } = interaction;
      const { t: tournament, team, member } = reviewOutcome;
      const queueNote = isApproved ? `Approved <@${userId}>.` : `Marked <@${userId}> For Investigation.`;
      const queueOptions = { focus: userId, note: queueNote };
      const redrawnReview = await reviewViewAfter(interaction, tournament, team, userId, member, queueOptions);
      await interaction.update(redrawnReview);
      await tournamentPlay.auditDecision(guild, tournament, team, userId, member.verification.decision);
      if (!isApproved) return null;
      // For players who joined before the team role came on joining.
      await tournaments.giveRole(guild, team, userId);
      await tournamentPlay.giveVerifiedRole(guild, userId);
      const readyLine = tournamentPlay.teamReady(tournament, team)
        ? ` Every player is verified. **${team.name}** is ready.`
        : '';
      return tournamentPlay.tellCaptain(guild, tournament, team, `<@${userId}> is verified.${readyLine}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament deny reason',
    matches: isButtonOrPopupFor(verification.DENY_MODAL_ID),
    // The Deny pop-up's reason: the player comes off the team, and they and their Captain are told why.
    async execute(interaction) {
      const [, tournamentId, teamId, userId] = interaction.customId.split(':');
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, REVIEWERS_ONLY);
      const reason = interaction.fields.getTextInputValue('reason').trim();
      const denial = await tournamentPlay.deny(tournamentId, teamId, userId, interaction.user.id, reason);
      if (!denial.ok) return privateReply(interaction, playRefusal(denial));
      const { guild } = interaction;
      const { t: tournament, teamWas: formerTeam, member } = denial;
      const queueOptions = { note: `Denied <@${userId}>. They Are Off The Team.` };
      const redrawnReview = await reviewViewAfter(interaction, tournament, formerTeam, userId, member, queueOptions);
      await interaction.update(redrawnReview);
      await tournamentPlay.auditDecision(guild, tournament, formerTeam, userId, member.verification.decision);
      const deniedUser = await interaction.client.users.fetch(userId).catch(() => null);
      const deniedText = `You were denied for **${tournament.name}** in ${guild.name} and are off **${formerTeam.name}**.\nReason: ${reason}`;
      // With closed DMs the Captain still hears it.
      await deniedUser?.send(tournaments.asEmbed(deniedText)).catch(() => null);
      return tournamentPlay.afterDrop(guild, denial, userId, `<@${userId}> was denied by an organizer and is off the team. Reason: ${reason}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament rename review',
    matches: isButtonOrPopupFor(verification.RENAME_ID),
    // Approve / Deny on a team rename request. Deny opens the reason pop-up. Organizers only.
    async execute(interaction) {
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, ORGANIZERS_ONLY);
      const [, tournamentId, teamId, answer] = interaction.customId.split(':');
      if (answer === 'd') return interaction.showModal(verification.renameDenyModal(tournamentId, teamId));
      return answerRename(interaction, true);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament rename deny reason',
    matches: isButtonOrPopupFor(verification.RENAME_DENY_ID),
    // The rename Deny pop-up's reason. Organizers only.
    async execute(interaction) {
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, ORGANIZERS_ONLY);
      return answerRename(interaction, false, interaction.fields.getTextInputValue('reason').trim());
    },
  },
  {
    name: 'tournament',
    label: 'Tournament check-in',
    matches: isButtonOrPopupFor(tournamentPlay.CHECKIN_ID),
    // Check In before a match. Only that team's Captain or Co-Captain, or an organizer when both are away.
    async execute(interaction) {
      const [, tournamentId, matchId, teamId] = interaction.customId.split(':');
      const checkInOutcome = await tournamentPlay.checkIn(
        tournamentId,
        matchId,
        teamId,
        interaction.user.id,
        await tournaments.isOrganizer(interaction),
      );
      if (!checkInOutcome.ok && checkInOutcome.reason === 'played') {
        return privateReply(interaction, 'This match is not waiting for a Check-In any more.');
      }
      if (!checkInOutcome.ok) return privateReply(interaction, playRefusal(checkInOutcome));
      const team = checkInOutcome.t.teams[teamId];
      const matchTitle = tournamentPlay.matchTitle(checkInOutcome.t, matchId);
      return updateToNotice(interaction, `**${team.name}** is checked in for **${matchTitle}**.${checkInOutcome.both ? ' Both teams are in.' : ''}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament result answer',
    matches: isButtonOrPopupFor(tournamentPlay.RESULT_ID),
    // Confirm / Dispute on a reported result. Only the other team's Captain or Co-Captain.
    async execute(interaction) {
      const [, tournamentId, matchId, answer] = interaction.customId.split(':');
      const isConfirmed = answer === 'c';
      const reportOutcome = await tournamentPlay.answerReport(tournamentId, matchId, interaction.user.id, isConfirmed);
      if (!reportOutcome.ok) return privateReply(interaction, playRefusal(reportOutcome));
      const { guild } = interaction;
      const { t: tournament, winner, loser, score } = reportOutcome;
      const winnerName = tournamentPlay.teamName(tournament, winner);
      const loserName = tournamentPlay.teamName(tournament, loser);
      const matchTitle = tournamentPlay.matchTitle(tournament, matchId);
      const resultLine = `**${winnerName}**'s **${score[0]}-${score[1]}** win over **${loserName}** in **${matchTitle}**`;
      if (!reportOutcome.confirmed) {
        await updateToNotice(interaction, `${resultLine} is disputed. The organizers decide.`);
        const winnerNotice = `**${loserName}** disputed your result in **${matchTitle}**. The organizers decide.`;
        await tournamentPlay.tellMatch(guild, tournament, tournament.teams[winner], winnerNotice);
        const organizerNotice = `${resultLine} in **${tournament.name}** is disputed by <@${interaction.user.id}>. Settle it with \`/tournament result\`.`;
        return tournamentPlay.tellOrganizers(guild, tournament, organizerNotice, { ping: true });
      }
      await updateToNotice(interaction, `${resultLine} is confirmed.`);
      return tournamentPlay.afterResult(guild, tournament, matchId, reportOutcome);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament scrim answer',
    matches: isButtonOrPopupFor(tournamentPlay.SCRIM_ID),
    // Accept / Decline on a scrim. A Captain or Co-Captain of the challenged team, or of any other team for an
    // open one.
    async execute(interaction) {
      const [, tournamentId, scrimId, answer] = interaction.customId.split(':');
      const scrimOutcome = await tournamentPlay.scrimAnswer(tournamentId, scrimId, interaction.user.id, answer === 'a');
      if (!scrimOutcome.ok) return privateReply(interaction, playRefusal(scrimOutcome));
      const { guild } = interaction;
      const { t: tournament, scrim } = scrimOutcome;
      const challengerName = tournamentPlay.teamName(tournament, scrim.a);
      const opponentName = tournamentPlay.teamName(tournament, scrim.b);
      if (!scrimOutcome.accepted) {
        await updateToNotice(interaction, `**${opponentName}** declined **${challengerName}**'s scrim.`);
        return tournamentPlay.tellMatch(guild, tournament, tournament.teams[scrim.a], `**${opponentName}** declined your scrim.`);
      }
      await updateToNotice(interaction, `**${challengerName}** and **${opponentName}** scrim ${tournamentPlay.stamp(scrim.time)}.`);
      const sides = [[scrim.a, opponentName], [scrim.b, challengerName]];
      for (const [teamId, otherTeamName] of sides) {
        await tournamentPlay.tellMatch(guild, tournament, tournament.teams[teamId], `Your scrim against **${otherTeamName}** is on. ${tournamentPlay.stamp(scrim.time)}\nYou are pinged **${tournament.pingMinutes}** minutes before.`);
      }
      return null;
    },
  },
  {
    name: 'tournament',
    label: 'Tournament repair',
    matches: isButtonOrPopupFor(tournamentRepair.REPAIR_ID),
    // The buttons of /tournament repair: Continue, Back, Fix Everything, Cancel, Done. Only the organizer who ran it.
    async execute(interaction) {
      const [, tournamentId, userId, teamId, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      if (answer === 'x') {
        return interaction.update({
          embeds: [replyEmbed('The repair is cancelled. Nothing was changed.')],
          components: [],
        });
      }
      if (answer === 'd') return interaction.update({ components: [] });
      await interaction.deferUpdate();
      const onlyTeamId = teamId === '0' ? null : teamId;
      const wizardStep = await tournamentRepair.wizard(interaction.guild, tournamentId, onlyTeamId, userId, answer);
      return interaction.editReply(wizardStep);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament Verified Role change',
    matches: isButtonOrPopupFor(verifiedRoleSwitch.SWITCH_ID),
    // The buttons after /tournament-config verified-role sets a new role. Only the staff member who ran it.
    async execute(interaction) {
      const [, userId, newRoleId, oldRoleId, givenCount, choice] = interaction.customId.split(':');
      if (interaction.user.id !== userId) {
        return privateReply(interaction, 'Only the staff member who ran the command can press this.');
      }
      await interaction.deferUpdate();
      const switchStep = await verifiedRoleSwitch.answer(
        interaction.guild,
        userId,
        newRoleId,
        oldRoleId,
        givenCount,
        choice,
      );
      return interaction.editReply(switchStep);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament cleanup',
    matches: isButtonOrPopupFor(tournamentPlay.CLEANUP_ID),
    // Delete Everything under /tournament cleanup. Only the organizer who ran it.
    async execute(interaction) {
      const [, tournamentId, userId, channelId] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      await interaction.update({ embeds: [replyEmbed('Cleaning up. This can take a minute.')], components: [] });
      const { guild } = interaction;
      const exportChannel = guild.channels.cache.get(channelId) ?? null;
      const cleanupOutcome = await tournamentPlay.cleanup(guild, tournamentId, exportChannel);
      if (!cleanupOutcome.ok) return interaction.editReply({ embeds: [replyEmbed(playRefusal(cleanupOutcome))] });
      const { exported: exportedCount, failed: unsavedTeamNames, teams: cleanedCount } = cleanupOutcome;
      const savedLine = exportedCount
        ? ` **${exportedCount}** team chats were saved in <#${channelId}>.`
        : '';
      const failedLine = unsavedTeamNames.length
        ? `\n\nI could not save the chat of ${boldNames(unsavedTeamNames)}, so their channels and roles are still there. Run it again.`
        : '';
      const cleanedText = `The roles and channels of **${cleanedCount}** teams are deleted.${savedLine}${failedLine}`;
      // The reply may have sat in a channel that is gone now.
      return interaction.editReply({ embeds: [replyEmbed(cleanedText)] }).catch(() => null);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament announcement',
    matches: isButtonOrPopupFor(tournamentPlay.ANNOUNCE_MODAL_ID),
    // The announcement pop-up's answer: the private preview with Send and Cancel.
    async execute(interaction) {
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, ORGANIZERS_ONLY);
      const tournament = await tournaments.getTournament(interaction.customId.split(':')[1]);
      if (isMissingOrEnded(tournament)) return privateReply(interaction, tournaments.TEAM_WHY_NOT.gone);
      const authorName = interaction.member?.displayName ?? interaction.user.username;
      const title = interaction.fields.getTextInputValue('title').trim();
      const announcementText = interaction.fields.getTextInputValue('message').trim();
      const embed = tournamentPlay.announcementEmbed(tournament, title, announcementText, authorName);
      const preview = tournamentPlay.announceView(interaction.guild, tournament, interaction.user.id, embed);
      if (!preview) return privateReply(interaction, 'There are no teams to announce to yet.');
      return interaction.reply({ ...preview, flags: MessageFlags.Ephemeral });
    },
  },
  {
    name: 'tournament',
    label: 'Tournament announcement send',
    matches: isButtonOrPopupFor(tournamentPlay.ANNOUNCE_ID),
    // Send / Cancel on the preview. The announcement is read back from the preview itself.
    // Only the organizer who wrote it.
    async execute(interaction) {
      const [, tournamentId, userId, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      if (answer === 'c') return showCancelled(interaction);
      await interaction.deferUpdate();
      const tournament = await tournaments.getTournament(tournamentId);
      if (isMissingOrEnded(tournament)) return editReplyToNotice(interaction, tournaments.TEAM_WHY_NOT.gone);
      const announcement = interaction.message.embeds[1];
      const { sent: sentCount, failed: missedTeamNames } = await tournamentPlay.sendAnnouncement(
        interaction.guild,
        tournament,
        announcement,
      );
      const missedLine = missedTeamNames.length
        ? `\n\nI could not post it for ${boldNames(missedTeamNames)}. Check that I can send messages in their channel.`
        : '';
      return editReplyToNotice(interaction, `The announcement went to **${sentCount}** team${sentCount === 1 ? '' : 's'}.${missedLine}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament start',
    matches: isButtonOrPopupFor(tournamentPlay.START_ID),
    // Start Tournament / Cancel under /tournament start: makes the bracket and tells every team.
    // Only the organizer who ran it.
    async execute(interaction) {
      const [, tournamentId, userId, bestOf, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      if (answer === 'c') return showCancelled(interaction);
      await interaction.deferUpdate();
      const startOutcome = await tournamentPlay.start(tournamentId, { bestOf: Number(bestOf) });
      if (!startOutcome.ok) return editReplyToNotice(interaction, playRefusal(startOutcome));
      const { t: tournament, left: leftOutTeams } = startOutcome;
      await announceBracket(interaction.guild, tournament, leftOutTeams);
      const leftOutLine = leftOutTeams.length
        ? `\n\nLeft out: ${boldNames(leftOutTeams.map((team) => team.name))}.`
        : '';
      return editReplyToNotice(interaction, `The bracket is made with **${tournament.bracket.seeds.length}** teams, ${tournamentPlay.bestOfText(tournament.bestOf)}. Every team was told its first match. Set the times with \`/tournament schedule\`.${leftOutLine}`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament format',
    matches: isButtonOrPopupFor(tournamentPlay.FORMAT_ID),
    // Change Format / Cancel under /tournament format: makes the bracket again in the new format and tells
    // every team. Only the organizer who ran it.
    async execute(interaction) {
      const [, tournamentId, userId, newFormat, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      if (answer === 'c') return showCancelled(interaction);
      await interaction.deferUpdate();
      const formatChange = await tournamentPlay.changeFormat(tournamentId, newFormat);
      if (!formatChange.ok) return editReplyToNotice(interaction, playRefusal(formatChange));
      await tournamentPlay.afterFormatChange(interaction.guild, formatChange, userId);
      return editReplyToNotice(interaction, tournamentPlay.formatChangedReply(formatChange));
    },
  },
  {
    name: 'tournament',
    label: 'Tournament end',
    matches: isButtonOrPopupFor(tournamentPlay.END_ID),
    // End Tournament / Cancel under /tournament end. Only the organizer who ran it.
    async execute(interaction) {
      const [, tournamentId, userId, roleId, answer] = interaction.customId.split(':');
      if (interaction.user.id !== userId) return privateReply(interaction, RUNNER_ONLY);
      if (answer === 'c') return showCancelled(interaction);
      await interaction.deferUpdate();
      const championRoleId = roleId === '0' ? null : roleId;
      const endOutcome = await tournamentPlay.end(interaction.guild, tournamentId, championRoleId);
      if (!endOutcome.ok) return editReplyToNotice(interaction, playRefusal(endOutcome));
      const { t: tournament, champion } = endOutcome;
      const wonLine = champion ? `**${champion.name}** won.` : 'It ended with no winner.';
      const roleLine = championRoleId && champion
        ? ` <@&${championRoleId}> was given to **${endOutcome.given}** of its players.`
        : '';
      if (champion) {
        const announcement = await tournamentPlay.championMessage(
          interaction.guild, tournament, champion, championRoleId,
        );
        await tournamentPlay.tellPublic(interaction.guild, tournament, announcement);
      }
      return editReplyToNotice(interaction, `**${tournament.name}** is over. ${wonLine}${roleLine}\n\n\`/tournament history\` shows the final places. \`/tournament cleanup\` deletes the team channels and roles.`);
    },
  },
  {
    name: 'tournament',
    label: 'Tournament review queue',
    matches: isButtonOrDropdownFor(tournamentPlay.VQ_ID),
    // Previous, Next and the picker under /tournament verifications. Organizers only.
    async execute(interaction) {
      if (!(await tournaments.isOrganizer(interaction))) return privateReply(interaction, REVIEWERS_ONLY);
      const [, tournamentId, targetUserId] = interaction.customId.split(':');
      const tournament = await tournaments.getTournament(tournamentId);
      if (!tournament) return privateReply(interaction, tournaments.TEAM_WHY_NOT.gone);
      const focus = interaction.isStringSelectMenu() ? interaction.values[0] : targetUserId;
      return interaction.update(tournamentPlay.verificationQueue(interaction.guild, tournament, { focus }));
    },
  },
  {
    name: 'tournament',
    label: 'Tournament teams panel',
    matches: isButtonOrDropdownFor(tournamentPlay.TEAMS_ID),
    // The sort buttons, the Not Ready filter and the team picker under /tournament teams. Organizers only.
    async execute(interaction) {
      if (!(await tournaments.isOrganizer(interaction))) {
        return privateReply(interaction, 'Only tournament organizers can use this.');
      }
      const [, tournamentId, ...viewParts] = interaction.customId.split(':');
      const tournament = await tournaments.getTournament(tournamentId);
      if (!tournament) return privateReply(interaction, tournaments.TEAM_WHY_NOT.gone);
      // The team picker's customId puts `pick` before the sort and the Not Ready filter.
      const isTeamPick = viewParts[0] === 'pick';
      const [sort, notReadyPart] = isTeamPick ? viewParts.slice(1) : viewParts;
      const view = { sort, notReady: notReadyPart === '1' };
      if (isTeamPick) view.team = interaction.values[0];
      return interaction.update(tournamentPlay.teamsPanel(interaction.guild, tournament, view));
    },
  },
];
