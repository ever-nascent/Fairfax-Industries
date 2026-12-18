// /tournament format: changing a tournament's format after it is posted.
// Before the bracket is made only the format changes. After, the bracket is made again from the same teams
// in the same seed order, so every result, match time and Check-In of the old bracket is gone.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const T = require('../tournaments');
const B = require('../bracket');
const teamDraft = require('../teamDraft');
const { RED, tellMatch, tellOrganizers, tellPublic } = require('./teams');
const { announceFirstMatches } = require('./matches');

// tournament_format:<tournament id>:<user id>:<new format>:<f change|c cancel>
const FORMAT_ID = 'tournament_format';
const REBUILT_TEXT = 'The bracket was made again. Every result and match time is cleared.';
// An empty third column, so the card's fields sit two to a row.
const BLANK_FIELD = { name: '​', value: '​', inline: true };

// Changes a tournament's format and saves it. A bracket that is already made is made again in the new
// format, with the same teams in the same seed order and nothing played.
// Returns { ok, t, oldFormat, rebuilt }. `rebuilt` says the bracket was made again.
// The only refusal of its own is 'sameFormat'.
const changeFormat = (id, newFormat) => T.change(id, (tournament) => {
  if (tournament.format === newFormat) return T.no('sameFormat');
  const oldFormat = tournament.format;
  const isRebuilt = Boolean(tournament.bracket);
  tournament.format = newFormat;
  if (isRebuilt) tournament.bracket = B.build(newFormat, tournament.bracket.seeds);
  return { ok: true, t: tournament, oldFormat, rebuilt: isRebuilt };
});

// How many matches of a bracket have `key` set, like 'winner' or 'time'.
const matchCountWith = (bracket, key) => bracket.order
  .filter((matchId) => bracket.matches[matchId][key] != null)
  .length;

// /tournament format asks first once the bracket is made: the old and new format, and how many results and
// match times the change clears. Only `userId` can press its buttons.
function formatView(tournament, userId, newFormat) {
  const embed = new EmbedBuilder()
    .setColor(RED)
    .setTitle(`Change the Format of ${tournament.name}`)
    .setDescription('Changing the format makes the bracket again from the same teams in the same seed order. Every team is told its new first match.')
    .addFields(
      { name: 'Format', value: T.FORMATS[tournament.format], inline: true },
      { name: 'New Format', value: T.FORMATS[newFormat], inline: true },
      BLANK_FIELD,
      { name: 'Results Cleared', value: `**${matchCountWith(tournament.bracket, 'winner')}**`, inline: true },
      { name: 'Match Times Cleared', value: `**${matchCountWith(tournament.bracket, 'time')}**`, inline: true },
      BLANK_FIELD,
    )
    .setFooter({ text: "This can't be undone." });
  const buttonId = (answer) => `${FORMAT_ID}:${tournament.id}:${userId}:${newFormat}:${answer}`;
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(buttonId('f')).setLabel('Change Format').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(buttonId('c')).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}

// "**Winter Cup** is **Round Robin** now. It was **Double Elimination**."
const formatChangedText = (tournament, oldFormat) => (
  `**${tournament.name}** is **${T.FORMATS[tournament.format]}** now. It was **${T.FORMATS[oldFormat]}**.`
);

// What the organizer who changed the format is told. `formatChange` is what changeFormat returned.
function formatChangedReply({ t: tournament, oldFormat, rebuilt: isRebuilt }) {
  const changedText = formatChangedText(tournament, oldFormat);
  if (!isRebuilt) return changedText;
  return `${changedText}\n\n${REBUILT_TEXT} Every team was told its first match. Set the times with \`/tournament schedule\`.`;
}

// Tells every team of the new bracket that the format changed, then its first match or its bye.
async function tellTeamsOfRebuild(guild, tournament, changedText) {
  const bracketTeams = tournament.bracket.seeds
    .map((teamId) => tournament.teams[teamId])
    .filter(Boolean);
  for (const team of bracketTeams) {
    await tellMatch(guild, tournament, team, `${changedText}\n${REBUILT_TEXT}`);
  }
  await announceFirstMatches(guild, tournament);
}

// After changeFormat saved a change: the sign-up embed shows the new format, and the sign-up channel and the
// organizers are told who changed it. When the bracket was made again, the match drafts for the old matches
// are deleted and every team in the bracket is told the change and its new first match.
async function afterFormatChange(guild, { t: tournament, oldFormat, rebuilt: isRebuilt }, organizerId) {
  const changedText = formatChangedText(tournament, oldFormat);
  const rebuiltLine = isRebuilt ? ` ${REBUILT_TEXT}` : '';
  await T.refreshSignup(guild, tournament.id);
  if (isRebuilt) {
    await teamDraft.deleteMatchDrafts(tournament.id);
    await tellTeamsOfRebuild(guild, tournament, changedText);
  }
  await tellPublic(guild, tournament, `${changedText}${rebuiltLine}`);
  await tellOrganizers(
    guild,
    tournament,
    `<@${organizerId}> changed **${tournament.name}** from **${T.FORMATS[oldFormat]}** to **${T.FORMATS[tournament.format]}**.${rebuiltLine}`,
  );
}

module.exports = { FORMAT_ID, changeFormat, formatView, formatChangedReply, afterFormatChange };
