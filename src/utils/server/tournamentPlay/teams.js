// Where a team is told things, and which tournament and team a command is about.
const T = require('../tournaments');

const CHECKIN_ID = 'tournament_checkin'; // tournament_checkin:<tournament id>:<match id>:<team id>
const RESULT_ID = 'tournament_result'; // tournament_result:<tournament id>:<match id>:<c|x> (Confirm / Dispute)
const SCRIM_ID = 'tournament_scrim'; // tournament_scrim:<tournament id>:<scrim id>:<a|d>
const CLEANUP_ID = 'tournament_cleanup'; // tournament_cleanup:<tournament id>:<user id>:<export channel id or 0>
const BEST_OF = [1, 3, 5];
const SCRIM_KEEP_MS = 3 * 3_600_000; // an accepted scrim is forgotten this long after its time
const EXPORT_MAX_BYTES = 8 * 1024 * 1024; // a Discord upload is 10 MB
const RED = 0xed4245; // the color of a card that asks before a one-way action
const WHY_NOT = {
  ...T.TEAM_WHY_NOT,
  notPending: 'This player is not waiting for a review any more.',
  noBracket: 'The bracket is not made yet. An organizer makes it with `/tournament start`.',
  startedAlready: 'The bracket is already made.',
  sameFormat: 'The tournament already has that format.',
  open: 'Sign-ups are still open. Close them first with `/tournament close`.',
  notClosed: 'Sign-ups are already open.',
  tooFew: 'A bracket needs **2** ready teams. A team is ready when every player on it is verified and it has enough Players. `/tournament teams` shows who is not.',
  noMatch: 'There is no match with that code. `/tournament bracket` shows them.',
  played: 'That match is already played.',
  notReady: 'That match does not have both its teams yet.',
  notInMatch: 'That team is not in that match.',
  time: 'I could not read that time. Write it like `2026-11-20 18:00`, or paste a Discord timestamp.',
  past: 'That time is in the past.',
  score: 'Write the score from your side, wins first, like `2-1`. It has to be a win that fits the match length.',
  noOpenMatch: 'Your team has no match waiting for a result.',
  pickMatch: 'Your team has more than one match waiting. Pick one with the `match` option.',
  reported: 'A result for that match is already waiting for the other Captain.',
  noReport: 'There is no reported result to answer.',
  ownReport: "Your own team reported this. The other team's Captain answers it.",
  noScrim: 'That scrim is gone.',
  scrimOpen: 'Your team already has a scrim waiting for an answer.',
  ownScrim: "That is your own team's scrim.",
  sameTeam: "You can't scrim your own team.",
  teamOut: 'That team is out of the tournament.',
  notEnded: 'End the tournament first with `/tournament end`.',
  cleaned: 'That tournament is already cleaned up.',
};
const teamName = (t, id) => t.teams[id]?.name ?? 'Unknown Team';
const stamp = (ms) => `<t:${Math.floor(ms / 1000)}:F> (<t:${Math.floor(ms / 1000)}:R>)`;
const bestOfText = (n) => `Best of **${n}**`;
const players = (team) => Object.values(team.members).filter((m) => !m.sub).length;
const unverified = (team) => Object.values(team.members).filter((m) => m.status !== 'approved').length;
// Every player verified and enough Players to field a team.
const teamReady = (t, team) => unverified(team) === 0 && players(team) >= t.teamSize;
// ---------- where a team is told things ----------

// Where a team is told things: its own channel, else the tournament's match channel, else the sign-up channel.
// Undefined when all three are gone.
const matchChannelOf = (guild, tournament, team) => guild.channels.cache.get(team.textId)
  ?? guild.channels.cache.get(tournament.matchChannelId)
  ?? guild.channels.cache.get(tournament.signupChannelId);
// Posts to a team in its matchChannelOf channel. `ping` mentions the team role.
async function tellMatch(guild, t, team, message, { ping = false } = {}) {
  const channel = matchChannelOf(guild, t, team);
  const payload = T.asEmbed(message);
  if (ping && team.roleId) payload.content = `<@&${team.roleId}> ${payload.content ?? ''}`.trim();
  payload.allowedMentions = { parse: ['users'], roles: ping && team.roleId ? [team.roleId] : [] };
  return (await channel?.send(payload).catch((e) => console.error('[tournament] Team message failed:', e.message))) ?? null;
}
// Posts to the organizers in the review channel. `ping` mentions the organizer roles.
async function tellOrganizers(guild, t, message, { ping = false } = {}) {
  const roles = ping ? (await T.organizerRoles(guild.id)).filter((id) => guild.roles.cache.has(id)) : [];
  const payload = T.asEmbed(message);
  if (roles.length) payload.content = `${roles.map((id) => `<@&${id}>`).join(' ')} ${payload.content ?? ''}`.trim();
  payload.allowedMentions = { parse: [], roles };
  return (await guild.channels.cache.get(t.reviewChannelId)?.send(payload).catch((e) => console.error('[tournament] Organizer message failed:', e.message))) ?? null;
}
const tellPublic = async (guild, t, content) =>
  (await guild.channels.cache.get(t.signupChannelId)?.send({ ...T.asEmbed(content), allowedMentions: { parse: [] } }).catch((e) => console.error('[tournament] Announcement failed:', e.message))) ?? null;
// Tells a team's Captain something only the team should read: a line in the team panel's log, or a DM when
// the team has no channel.
async function tellCaptain(guild, t, team, line) {
  if (guild.channels.cache.get(team.textId)) return T.note(guild, t.id, team.id, line);
  const user = await guild.client?.users.fetch(team.captainId).catch(() => null);
  return (await user?.send(T.asEmbed(`**${team.name}**, ${guild.name}: ${line}`)).catch(() => null)) ?? null;
}
// After a member was taken off a team (dropFromTeam's result `r`): their role goes, and the team is told
// `line`, handed over or removed. The Captain Role follows a handover.
async function afterDrop(guild, r, userId, line) {
  await T.takeRole(guild, r.teamWas ?? r.team, userId);
  if (r.disbanded) return T.afterDisband(guild, r.t, r.team, r.promoted);
  if (r.newCaptainId) await T.giveRole(guild, r.team, r.newCaptainId);
  await T.syncCaptainRole(guild, [userId, r.newCaptainId].filter(Boolean));
  return tellCaptain(guild, r.t, r.team, r.newCaptainId ? `${line} <@${r.newCaptainId}> is the Captain now.` : line);
}
// ---------- which tournament and team a command is about ----------

// For a member's own commands (/team): the `tournament` option, else the team channel it is run in, else
// their only team.
// Returns { t, team } or { error } (a line for the member).
async function findMine(interaction) {
  const mine = (await T.running(interaction.guildId)).filter((t) => T.teamOf(t, interaction.user.id));
  const picked = interaction.options.getString('tournament');
  const here = mine.find((t) => T.teamOf(t, interaction.user.id).textId === interaction.channelId);
  const t = picked ? mine.find((x) => x.id === picked || x.name.toLowerCase() === picked.toLowerCase()) : here ?? (mine.length === 1 ? mine[0] : null);
  if (t) return { t, team: T.teamOf(t, interaction.user.id) };
  if (picked) return { error: 'You are not on a team in that tournament.' };
  return { error: mine.length ? 'You are in more than one tournament. Pick one with the `tournament` option, or run this in your team channel.' : 'You are not on a team. Press **Sign Up** on a tournament to make one.' };
}
// For organizer commands: the tournament named by `value` (its id from the autocomplete, or its name) out of
// `list`, or the only one in `list`.
// Returns { t } or { error }.
function pick(list, value) {
  const t = value ? list.find((x) => x.id === value || x.name.toLowerCase() === value.toLowerCase()) : list.length === 1 ? list[0] : null;
  if (t) return { t };
  if (value) return { error: 'I could not find that tournament here.' };
  return { error: list.length ? 'Pick which tournament with the `tournament` option.' : 'There is no tournament for that here.' };
}
// A team of `t` by its id (from the autocomplete) or its name.
const findTeam = (t, value) => Object.values(t.teams).find((team) => team.id === value || team.name.toLowerCase() === (value ?? '').toLowerCase()) ?? null;

module.exports = {
  CHECKIN_ID, RESULT_ID, SCRIM_ID, CLEANUP_ID, BEST_OF, SCRIM_KEEP_MS, EXPORT_MAX_BYTES, RED, WHY_NOT, teamName,
  stamp, bestOfText, players, unverified, teamReady, matchChannelOf, tellMatch, tellOrganizers, tellPublic,
  tellCaptain, afterDrop, findMine, pick, findTeam,
};
