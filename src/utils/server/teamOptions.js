// The options and autocomplete lists /team and /team-draft share: the optional tournament option, the
// running tournaments a member is in, and the other teams of their tournament.
const tournaments = require('./tournaments');
const tournamentPlay = require('./tournamentPlay');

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

module.exports = {
  MOST_CHOICES, tournamentOption, pickRunningTournament, tournamentChoices, otherTeamsFor, teamChoice,
};
