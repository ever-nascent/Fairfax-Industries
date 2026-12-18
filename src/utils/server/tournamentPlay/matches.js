// Matches: how they read, and step 5: times, Check-In and results.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { BRAND_COLOR } = require('../../../config');
const T = require('../tournaments');
const B = require('../bracket');
const { renderBracket } = require('../bracketCard');
const {
  CHECKIN_ID, RESULT_ID, WHY_NOT, bestOfText, stamp, teamName, tellMatch, tellOrganizers,
} = require('./teams');

// ---------- matches: what they read as ----------

const matchTitle = (t, id) => `Match ${id}, ${B.roundName(t.bracket, t.bracket.matches[id])}`;
const scoreText = (score) => (score ? ` **${score[0]}-${score[1]}**` : '');
// One line of the bracket list.
function matchLine(t, id, now) {
  const m = t.bracket.matches[id];
  const name = (side) => (side === undefined ? 'To Be Decided' : teamName(t, side));
  if (now.state === 'done') return `\`${id}\` **${teamName(t, now.winner)}** beat ${teamName(t, now.loser)}${scoreText(m.score)}`;
  const when = now.state === 'ready' ? (m.time ? `, <t:${Math.floor(m.time / 1000)}:f>` : ', no time yet') : '';
  return `\`${id}\` ${name(now.a)} vs ${name(now.b)}${when}`;
}
// The bracket as embeds: one field per round, byes and matches nobody is in yet left out.
// `pictured`: the bracket picture goes with it (bracketMessage), so only the matches to play now are listed.
function bracketView(t, pictured = false) {
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`${t.name}: ${T.FORMATS[t.format]}`);
  if (!t.bracket) return embed.setDescription(WHY_NOT.noBracket);
  const now = B.resolve(t.bracket);
  if (t.format === 'robin') {
    embed.setDescription(B.table(t.bracket).map((r, i) => `**${i + 1}.** ${teamName(t, r.team)}: **${r.wins}** Won, **${r.losses}** Lost`).join('\n').slice(0, 4000));
  }
  if (pictured) {
    const ready = readyIds(t.bracket);
    let value = ready.map((id) => matchLine(t, id, now[id])).join('\n');
    if (value.length > 1024) value = `${value.slice(0, value.lastIndexOf('\n', 990))}\nMore matches are not shown.`;
    if (ready.length) embed.addFields({ name: 'Up Next', value });
  }
  const rounds = new Map();
  for (const id of pictured ? [] : t.bracket.order) {
    if (now[id].state === 'bye' || (now[id].a === undefined && now[id].b === undefined)) continue;
    const key = B.roundName(t.bracket, t.bracket.matches[id]);
    rounds.set(key, [...(rounds.get(key) ?? []), matchLine(t, id, now[id])]);
  }
  let room = 5000 - (embed.data.description?.length ?? 0);
  let cut = false;
  for (const [name, lines] of rounds) {
    let value = lines.join('\n');
    if (value.length > 1024) value = `${value.slice(0, value.lastIndexOf('\n', 990))}\nMore matches are not shown.`;
    if (value.length + name.length > room || (embed.data.fields?.length ?? 0) >= 24) { cut = true; break; }
    room -= value.length + name.length;
    embed.addFields({ name, value });
  }
  if (cut) embed.setFooter({ text: 'Later rounds are not shown.' });
  if (B.complete(t.bracket)) {
    const [first] = B.standings(t.bracket);
    embed.addFields({ name: 'Winner', value: `**${teamName(t, first.teams[0])}**` });
  }
  return embed;
}
// The bracket message: the picture with the matches to play now (elimination), or the text alone (Round
// Robin, or no bracket yet).
function bracketMessage(t) {
  const picture = renderBracket(t);
  const embed = bracketView(t, Boolean(picture));
  if (!picture) return { embeds: [embed], files: [] };
  return { embeds: [embed.setImage('attachment://bracket.jpg')], files: [{ attachment: picture, name: 'bracket.jpg' }] };
}
// Tells both teams of each match in `ids` that it is theirs to play.
async function announceReady(guild, t, ids) {
  const now = B.resolve(t.bracket);
  for (const id of ids) {
    const m = t.bracket.matches[id];
    for (const [mine, theirs] of [[now[id].a, now[id].b], [now[id].b, now[id].a]]) {
      if (!t.teams[mine]) continue;
      const when = m.time ? stamp(m.time) : 'An organizer will set the time.';
      await tellMatch(guild, t, t.teams[mine], `**Up Next: ${matchTitle(t, id)}**\n**${teamName(t, mine)}** vs **${teamName(t, theirs)}**\n${when}\n${bestOfText(m.bestOf ?? t.bestOf)}`);
    }
  }
}
const readyIds = (bracket) => { const now = B.resolve(bracket); return bracket.order.filter((id) => now[id].state === 'ready'); };
// Tells every team of a newly made bracket where it starts: the teams of each match that can be played now are
// told the match, and every other team is told it has a bye in the first round.
async function announceFirstMatches(guild, tournament) {
  const readyMatchIds = readyIds(tournament.bracket);
  const matches = B.resolve(tournament.bracket);
  const playingTeamIds = new Set(readyMatchIds.flatMap((matchId) => [matches[matchId].a, matches[matchId].b]));
  await announceReady(guild, tournament, readyMatchIds);
  const byeTeamIds = tournament.bracket.seeds.filter((teamId) => !playingTeamIds.has(teamId));
  for (const teamId of byeTeamIds) {
    const team = tournament.teams[teamId];
    await tellMatch(guild, tournament, team, `The bracket for **${tournament.name}** is made. **${team.name}** has a bye in the first round.`);
  }
}
// ---------- step 5: times, Check-In, results ----------

// Sets a match's time (and its length). Returns { ok, t, state }.
const schedule = (id, matchId, time, bestOf = null, now = Date.now()) => T.change(id, (t) => {
  if (!t.bracket) return T.no('noBracket');
  const m = t.bracket.matches[matchId];
  if (!m) return T.no('noMatch');
  const state = B.resolve(t.bracket)[matchId].state;
  if (state === 'done' || state === 'bye') return T.no('played');
  if (time == null) return T.no('time');
  if (time <= now) return T.no('past');
  Object.assign(m, { time, ...(bestOf ? { bestOf } : {}) });
  for (const key of ['pinged', 'flagged', 'checkedIn']) delete m[key];
  return { ok: true, t, state };
});
const checkInRow = (t, matchId, teamId) => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`${CHECKIN_ID}:${t.id}:${matchId}:${teamId}`).setLabel('Check In').setStyle(ButtonStyle.Success));
// The Captain or the Co-Captain presses Check In. An organizer can press it for a team whose leaders are away.
// Returns { ok, both } (both: the other team is in too).
const checkIn = (id, matchId, teamId, byId, isOrganizer = false) => T.change(id, (t) => {
  const m = t.bracket?.matches[matchId];
  const now = m && B.resolve(t.bracket)[matchId];
  if (!m || now.state !== 'ready' || (now.a !== teamId && now.b !== teamId)) return T.no('played');
  const isLeader = Boolean(t.teams[teamId]) && T.isTeamLeader(t.teams[teamId], byId);
  if (!isLeader && !isOrganizer) return T.no('notLeader');
  m.checkedIn = { ...m.checkedIn, [teamId]: true };
  return { ok: true, t, both: Boolean(m.checkedIn[now.a] && m.checkedIn[now.b]) };
});
// "2-1" -> [2, 1] when it is a win that fits a best of `bestOf`; else null.
function parseScore(text, bestOf) {
  const m = /^\s*(\d{1,2})\s*[-:]\s*(\d{1,2})\s*$/.exec(text ?? '');
  if (!m) return null;
  const [w, l] = [Number(m[1]), Number(m[2])];
  return w === Math.ceil(bestOf / 2) && l < w ? [w, l] : null;
}
// The winning team's Captain or Co-Captain reports. `matchId` is only needed when the team has several matches
// waiting (Round Robin).
const report = (id, byId, text, matchId = null) => T.change(id, (t) => {
  if (!t.bracket) return T.no('noBracket');
  const team = T.teamOf(t, byId);
  if (!team) return T.no('notOnTeam');
  if (!T.isTeamLeader(team, byId)) return T.no('notLeader');
  const now = B.resolve(t.bracket);
  const mine = t.bracket.order.filter((x) => now[x].state === 'ready' && (now[x].a === team.id || now[x].b === team.id));
  const pick = matchId ? mine.find((x) => x.toLowerCase() === matchId.toLowerCase()) : mine.length === 1 ? mine[0] : null;
  if (!pick) return T.no(!mine.length || matchId ? 'noOpenMatch' : 'pickMatch');
  const m = t.bracket.matches[pick];
  if (m.report && !m.report.disputed) return T.no('reported');
  const score = parseScore(text, m.bestOf ?? t.bestOf);
  if (!score) return T.no('score');
  m.report = { by: team.id, score, at: Date.now() };
  const other = now[pick].a === team.id ? now[pick].b : now[pick].a;
  return { ok: true, t, matchId: pick, team, other: t.teams[other], score };
});
const resultRow = (t, matchId) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`${RESULT_ID}:${t.id}:${matchId}:c`).setLabel('Confirm').setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`${RESULT_ID}:${t.id}:${matchId}:x`).setLabel('Dispute').setStyle(ButtonStyle.Danger),
);
// The other team's Captain or Co-Captain answers a report. Confirm records it; Dispute hands it to the
// organizers. Returns { ok, t, before, confirmed,... }.
const answerReport = (id, matchId, byId, confirm) => T.change(id, (t) => {
  const m = t.bracket?.matches[matchId];
  if (!m?.report || m.report.disputed) return T.no('noReport');
  const team = T.teamOf(t, byId);
  const now = B.resolve(t.bracket)[matchId];
  const isInMatch = team && (now.a === team.id || now.b === team.id);
  if (!isInMatch || !T.isTeamLeader(team, byId)) return T.no('notLeader');
  if (team.id === m.report.by) return T.no('ownReport');
  const { by, score } = m.report;
  if (!confirm) { m.report.disputed = true; return { ok: true, t, confirmed: false, winner: by, loser: team.id, score }; }
  const before = readyIds(t.bracket);
  const set = B.setResult(t.bracket, matchId, by, score);
  if (!set.ok) return T.no(set.reason);
  return { ok: true, t, confirmed: true, before, cleared: set.cleared, moved: set.moved, winner: by, loser: team.id, score };
});
// An organizer sets or corrects a result (a forfeit, a dispute, a mistake).
const organizerResult = (id, matchId, winnerId, text) => T.change(id, (t) => {
  if (!t.bracket) return T.no('noBracket');
  const key = t.bracket.order.find((x) => x.toLowerCase() === (matchId ?? '').toLowerCase());
  if (!key) return T.no('noMatch');
  const m = t.bracket.matches[key];
  const score = text ? parseScore(text, m.bestOf ?? t.bestOf) : null;
  if (text && !score) return T.no('score');
  const before = readyIds(t.bracket);
  const wasDone = B.complete(t.bracket);
  const set = B.setResult(t.bracket, key, winnerId, score);
  if (!set.ok) return T.no(set.reason);
  const now = B.resolve(t.bracket)[key];
  return { ok: true, t, matchId: key, before, wasDone, cleared: set.cleared, moved: set.moved, winner: now.winner, loser: now.loser, score };
});
// After a result is in: both teams are told, the next matches are announced, and a finished bracket names its winner.
async function afterResult(guild, t, matchId, { winner, loser, score, before, cleared = [], moved = [] }) {
  const line = `**${matchTitle(t, matchId)}:** **${teamName(t, winner)}** beat **${teamName(t, loser)}**${scoreText(score)}.`;
  for (const id of [winner, loser]) if (t.teams[id]) await tellMatch(guild, t, t.teams[id], line);
  if (cleared.length) await tellOrganizers(guild, t, `A corrected result in **${t.name}** changed who plays later. These results were cleared and have to be played or entered again: ${cleared.map((id) => `\`${id}\``).join(', ')}.`);
  // moved: a new team is in it
  await announceReady(guild, t, readyIds(t.bracket).filter((id) => !before.includes(id) || moved.includes(id)));
  if (B.complete(t.bracket)) {
    const champion = teamName(t, B.standings(t.bracket)[0].teams[0]);
    await tellOrganizers(guild, t, `**${t.name}** is played out. **${champion}** won. End it with \`/tournament end\`.`);
  }
}

module.exports = {
  matchTitle, matchLine, bracketView, bracketMessage, announceReady, readyIds, announceFirstMatches, schedule,
  checkInRow, checkIn,
  parseScore, report, resultRow, answerReport, organizerResult, afterResult,
};
