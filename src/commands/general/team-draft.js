// /team-draft: a Captain challenges another team of the tournament to a hero draft. It opens the setup
// menu, where the Captain picks the Order, First Pick and Timer and sends the Draft Request.
// With no team picked it opens a Solo draft: any member drafts both sides alone, to practice.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when
// someone uses it. `autocomplete` lists the teams to draft against and the member's tournaments.
// The rules: utils/server/teamDraft.js. Every message: teamDraftViews.js.
// The buttons: components/teamDraft.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { privateReply } = require('../../utils/embeds');
const tournaments = require('../../utils/server/tournaments');
const tournamentPlay = require('../../utils/server/tournamentPlay');
const teamDraft = require('../../utils/server/teamDraft');
const { setupView } = require('../../utils/server/teamDraftViews');
const {
  MOST_CHOICES, tournamentOption, tournamentChoices, otherTeamsFor, teamChoice,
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

// Saves a new draft against the chosen team and shows the Captain its setup menu.
// Someone who is not a Captain, or who picked no real other team, is told why.
async function openTeamSetup(interaction, teamChoice) {
  const found = await tournamentPlay.findMine(interaction);
  if (found.error) return privateReply(interaction, found.error);
  const { t: tournament, team } = found;
  const isCaptain = team.captainId === interaction.user.id;
  if (!isCaptain) return privateReply(interaction, teamDraft.WHY_NOT.notCaptain);
  const opponent = tournamentPlay.findTeam(tournament, teamChoice);
  if (!opponent) return privateReply(interaction, tournaments.TEAM_WHY_NOT.noTeam);
  if (opponent.id === team.id) return privateReply(interaction, teamDraft.WHY_NOT.sameTeam);
  const draft = await teamDraft.createDraft({
    guildId: interaction.guildId,
    tournamentId: tournament.id,
    challenger: draftTeam(team),
    opponent: draftTeam(opponent),
  });
  return interaction.reply({ ...setupView(draft), flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('team-draft')
    .setDescription('Captain: draft heroes against another team. Anyone: a Solo draft to practice.')
    .addStringOption((option) => option
      .setName('team')
      .setDescription('The team to draft against. Leave it empty for a Solo draft.')
      .setAutocomplete(true))
    .addStringOption(tournamentOption),

  // Lists teams or tournaments, by which option is being typed in.
  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const typedText = focused.value.toLowerCase();
    if (focused.name === 'team') {
      return interaction.respond(await draftTeamChoices(interaction, typedText));
    }
    return interaction.respond(await tournamentChoices(interaction, typedText));
  },

  // Opens the setup menu, privately: a Solo draft when no team was picked, else a draft against that team.
  execute(interaction) {
    const teamChoice = interaction.options.getString('team');
    return teamChoice ? openTeamSetup(interaction, teamChoice) : openSoloSetup(interaction);
  },
};
