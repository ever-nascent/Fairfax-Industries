// /team-draft: a Captain challenges another team of the tournament to a hero draft. It opens the setup
// menu, where the Captain picks the Order, First Pick and Timer and sends the Draft Request.
// With a match picked it is a match draft for that bracket match, which an organizer approves once
// it is finished. With only a team picked it is a scrim draft, which needs a lobby code first.
// With neither it opens a Solo draft: any member drafts both sides alone, to practice.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when
// someone uses it. `autocomplete` lists the teams to draft against, the team's matches and the
// member's tournaments.
// The rules: utils/server/teamDraft.js. Every message: teamDraftViews.js.
// The buttons: components/teamDraft.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { privateReply } = require('../../utils/embeds');
const tournaments = require('../../utils/server/tournaments');
const tournamentPlay = require('../../utils/server/tournamentPlay');
const teamDraft = require('../../utils/server/teamDraft');
const { setupView } = require('../../utils/server/teamDraftViews');
const {
  MOST_CHOICES, tournamentOption, tournamentChoices, otherTeamsFor, teamChoice, readyMatchesOf,
  matchChoices,
} = require('../../utils/server/teamOptions');

// A team as the draft saves it.
const draftTeam = (team) => ({ teamId: team.id, name: team.name, captainId: team.captainId });

// Autocomplete for `team`: the other teams of the member's tournament.
async function draftTeamChoices(interaction, typedText) {
  const { otherTeams } = await otherTeamsFor(interaction, typedText);
  return otherTeams.slice(0, MOST_CHOICES).map(teamChoice);
}

// Saves a new Solo draft and shows the member its setup menu. Both sides are theirs to draft.
async function openSoloSetup(interaction) {
  const soloTeam = { teamId: null, name: '', captainId: interaction.user.id };
  const draft = await teamDraft.createDraft({
    guildId: interaction.guildId,
    isSolo: true,
    challenger: soloTeam,
    opponent: soloTeam,
  });
  return interaction.reply({ ...setupView(draft), flags: MessageFlags.Ephemeral });
}

// The member's tournament and the team they are Captain of, as { tournament, team }, or { error }
// with a line telling them why they can't start a draft.
async function findCaptainTeam(interaction) {
  const found = await tournamentPlay.findMine(interaction);
  if (found.error) return { error: found.error };
  if (found.team.captainId !== interaction.user.id) return { error: teamDraft.WHY_NOT.notCaptain };
  return { tournament: found.t, team: found.team };
}

// Saves a new draft against `opponent` and shows the Captain its setup menu. `match` is { matchId,
// matchTitle } for a match draft and left out for a scrim draft.
async function openSetupAgainst(interaction, tournament, team, opponent, match = {}) {
  const draft = await teamDraft.createDraft({
    guildId: interaction.guildId,
    tournamentId: tournament.id,
    challenger: draftTeam(team),
    opponent: draftTeam(opponent),
    ...match,
  });
  return interaction.reply({ ...setupView(draft), flags: MessageFlags.Ephemeral });
}

// Opens the setup menu of a scrim draft against the chosen team.
// Someone who is not a Captain, or who picked no real other team, is told why.
async function openScrimSetup(interaction, teamChoice) {
  const { error, tournament, team } = await findCaptainTeam(interaction);
  if (error) return privateReply(interaction, error);
  const opponent = tournamentPlay.findTeam(tournament, teamChoice);
  if (!opponent) return privateReply(interaction, tournaments.TEAM_WHY_NOT.noTeam);
  if (opponent.id === team.id) return privateReply(interaction, teamDraft.WHY_NOT.sameTeam);
  return openSetupAgainst(interaction, tournament, team, opponent);
}

// Opens the setup menu of a match draft: for the bracket match with that code the Captain's team has
// waiting to be played. The other team of the match is the opponent, so `teamChoice` may be empty.
// A team picked that is not in the match is refused.
async function openMatchSetup(interaction, matchCode, teamChoice) {
  const { error, tournament, team } = await findCaptainTeam(interaction);
  if (error) return privateReply(interaction, error);
  const match = readyMatchesOf(tournament, team)
    .find(({ matchId }) => matchId.toLowerCase() === matchCode.toLowerCase());
  if (!match) return privateReply(interaction, teamDraft.WHY_NOT.noMatch);
  const opponent = tournament.teams[match.opponentId];
  const isOtherTeamPicked = teamChoice
    && tournamentPlay.findTeam(tournament, teamChoice)?.id !== opponent.id;
  if (isOtherTeamPicked) return privateReply(interaction, tournamentPlay.WHY_NOT.notInMatch);
  return openSetupAgainst(interaction, tournament, team, opponent, {
    matchId: match.matchId,
    matchTitle: tournamentPlay.matchTitle(tournament, match.matchId),
  });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('team-draft')
    .setDescription('Captain: draft heroes against another team. Anyone: a Solo draft to practice.')
    .addStringOption((option) => option
      .setName('team')
      .setDescription('The team to draft against. Leave it empty for a Solo draft.')
      .setAutocomplete(true))
    .addStringOption((option) => option
      .setName('match')
      .setDescription('Your bracket match this draft is for. Leave it empty for a scrim draft.')
      .setAutocomplete(true))
    .addStringOption(tournamentOption),

  // Lists teams, matches or tournaments, by which option is being typed in.
  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const typedText = focused.value.toLowerCase();
    if (focused.name === 'team') {
      return interaction.respond(await draftTeamChoices(interaction, typedText));
    }
    if (focused.name === 'match') return interaction.respond(await matchChoices(interaction));
    return interaction.respond(await tournamentChoices(interaction, typedText));
  },

  // Opens the setup menu, privately: a match draft when a match was picked, a scrim draft when only a
  // team was, else a Solo draft.
  execute(interaction) {
    const teamChoice = interaction.options.getString('team');
    const matchCode = interaction.options.getString('match');
    if (matchCode) return openMatchSetup(interaction, matchCode, teamChoice);
    return teamChoice ? openScrimSetup(interaction, teamChoice) : openSoloSetup(interaction);
  },
};
