// The options and autocomplete lists /team and /team-draft share: the optional tournament option, the
// running tournaments a member is in, the other teams of their tournament, and their team's matches
// waiting to be played.
const tournaments = require('./tournaments');
const tournamentPlay = require('./tournamentPlay');
const brackets = require('./bracket');

const MOST_CHOICES = 25; // the most choices Discord shows in an autocomplete list

// The optional tournament option every team command ends with.
const tournamentOption = (option) => option
  .setName('tournament')
  .setDescription('Which tournament. Only needed when you are in more than one.')
  .setAutocomplete(true);

// The tournament picked in the tournament option, or the only one running. Undefined when there is
// none.
const pickRunningTournament = async (interaction) => tournamentPlay.pick(
  await tournaments.running(interaction.guildId),
  interaction.options.getString('tournament'),
).t;

// Autocomplete for `tournament`: the running tournaments the member is on a team in.
async function tournamentChoices(interaction, typedText) {
  const runningTournaments = await tournaments.running(interaction.guildId);
  return runningTournaments
    .filter((tournament) => tournaments.teamOf(tournament, interaction.user.id)
      && tournament.name.toLowerCase().includes(typedText))
    .slice(0, MOST_CHOICES)
    .map((tournament) => ({ name: tournament.name, value: tournament.id }));
}

// The member's tournament and the teams in it other than their own whose name has `typedText` in it.
// Returns { tournament, otherTeams }. Someone not on a team still gets the teams of the only running
// tournament, and running the command tells them they need a team. `tournament` is undefined when
// there is none.
async function otherTeamsFor(interaction, typedText) {
  const found = await tournamentPlay.findMine(interaction);
  const tournament = found.t ?? await pickRunningTournament(interaction);
  if (!tournament) return { tournament, otherTeams: [] };
  const otherTeams = Object.values(tournament.teams)
    .filter((otherTeam) => otherTeam.id !== found.team?.id)
    .filter((otherTeam) => otherTeam.name.toLowerCase().includes(typedText));
  return { tournament, otherTeams };
}

// A team as an autocomplete choice: its name shown, its id sent.
const teamChoice = (team) => ({ name: team.name, value: team.id });

// The team's bracket matches that both teams are known for and nobody has a result in yet:
// [{ matchId, opponentId }]. Empty when the tournament has no bracket.
function readyMatchesOf(tournament, team) {
  if (!tournament?.bracket) return [];
  const matchStates = brackets.resolve(tournament.bracket);
  const opponentIdIn = (match) => (match.a === team.id ? match.b : match.a);
  return tournament.bracket.order
    .filter((matchId) => matchStates[matchId].state === 'ready')
    .filter((matchId) => [matchStates[matchId].a, matchStates[matchId].b].includes(team.id))
    .map((matchId) => ({ matchId, opponentId: opponentIdIn(matchStates[matchId]) }));
}

// Autocomplete for `match`: the matches the member's team has waiting to be played.
async function matchChoices(interaction) {
  const { t: tournament, team } = await tournamentPlay.findMine(interaction);
  return readyMatchesOf(tournament, team)
    .slice(0, MOST_CHOICES)
    .map(({ matchId, opponentId }) => ({
      name: `${matchId}: vs ${tournamentPlay.teamName(tournament, opponentId)}`.slice(0, 100),
      value: matchId,
    }));
}

module.exports = {
  MOST_CHOICES, tournamentOption, pickRunningTournament, tournamentChoices, otherTeamsFor, teamChoice,
  readyMatchesOf, matchChoices,
};
