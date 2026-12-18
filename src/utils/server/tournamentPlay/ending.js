// The minute sweep, and step 7: ending a tournament, its history and cleanup.
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
} = require('discord.js');
const { BRAND_COLOR } = require('../../../config');
const { replyEmbed } = require('../../embeds');
const T = require('../tournaments');
const B = require('../bracket');
const {
  EXPORT_MAX_BYTES, RED, SCRIM_KEEP_MS, teamName, tellMatch, tellOrganizers,
} = require('./teams');
const { teamsView } = require('./bracketing');
const { checkInRow, matchTitle } = require('./matches');
const { renderChampionCard } = require('./championCard');

// ---------- the minute sweep ----------

// Everything that happens by the clock in one tournament: the note when sign-ups close, match pings with
// Check In, no-show flags, scrim pings.
async function sweep(guild, id, now = Date.now()) {
  let t = await T.getTournament(id);
  if (!t || t.endedAt) return;
  await T.signupMessage(guild, id); // posts it again if someone deleted it

  if (T.isClosed(t, now) && !t.closedNoted) {
    await T.updateTournament(id, (saved) => { saved.closedNoted = true; });
    await T.refreshSignup(guild, id);
    for (const teamId of Object.keys(t.teams)) await T.refreshPanel(guild, id, teamId); // "Rosters are locked."
    if (!t.bracket) await tellOrganizers(guild, t, { embeds: [replyEmbed(`Sign-ups for **${t.name}** are closed. Make the bracket with \`/tournament start\`. Teams that are not ready are left out.`), teamsView(t)] }, { ping: true });
  }

  const ping = t.pingMinutes * 60_000;
  if (t.bracket) {
    const state = B.resolve(t.bracket);
    for (const matchId of t.bracket.order) {
      const m = t.bracket.matches[matchId];
      if (!m.time || state[matchId].state !== 'ready') continue;
      const sides = [state[matchId].a, state[matchId].b];
      if (!m.pinged && now >= m.time - ping) {
        await T.change(id, (saved) => { saved.bracket.matches[matchId].pinged = true; return { ok: true }; });
        for (const [mine, theirs] of [sides, [...sides].reverse()]) {
          await tellMatch(guild, t, t.teams[mine], { content: `**${matchTitle(t, matchId)}** against **${teamName(t, theirs)}** starts <t:${Math.floor(m.time / 1000)}:R>. Captain or Co-Captain, press **Check In**.`, components: [checkInRow(t, matchId, mine)] }, { ping: true });
        }
      } else if (m.pinged && !m.flagged && now >= m.time) {
        await T.change(id, (saved) => { saved.bracket.matches[matchId].flagged = true; return { ok: true }; });
        const missing = sides.filter((team) => !m.checkedIn?.[team]);
        if (missing.length) {
          const names = missing.map((team) => `**${teamName(t, team)}**`).join(' and ');
          await tellOrganizers(guild, t, `${names} did not Check In for **${matchTitle(t, matchId)}** in **${t.name}**. You can wait, move it with \`/tournament schedule\`, or give the win with \`/tournament result\`.`, { ping: true });
        }
      }
    }
  }

  for (const scrim of Object.values(t.scrims ?? {})) {
    if (scrim.accepted && !scrim.pinged && now >= scrim.time - ping) {
      await T.change(id, (saved) => { if (saved.scrims?.[scrim.id]) saved.scrims[scrim.id].pinged = true; return { ok: true }; });
      for (const [mine, theirs] of [[scrim.a, scrim.b], [scrim.b, scrim.a]]) {
        if (t.teams[mine]) await tellMatch(guild, t, t.teams[mine], `Your scrim against **${teamName(t, theirs)}** starts <t:${Math.floor(scrim.time / 1000)}:R>.`, { ping: true });
      }
    } else if ((!scrim.accepted && now >= scrim.time) || now >= scrim.time + SCRIM_KEEP_MS) {
      await T.change(id, (saved) => { delete saved.scrims?.[scrim.id]; return { ok: true }; });
      if (!scrim.accepted) await T.deleteMessage(guild, scrim.channelId, scrim.messageId);
    }
  }
}
// ---------- step 7: ending, history, cleanup ----------

const END_ID = 'tournament_end'; // tournament_end:<tournament id>:<user id>:<winner role id or 0>:<e end|c cancel>
// The winning team once the bracket is played out, else null.
const championOf = (t) => (t.bracket && B.complete(t.bracket) ? t.teams[B.standings(t.bracket)[0].teams[0]] ?? null : null);
// /tournament end asks first: who won, how many matches are left, and who gets the winner role. Only `userId`
// can press its buttons.
function endView(t, userId, roleId = null) {
  const now = t.bracket ? B.resolve(t.bracket) : null;
  const left = now ? t.bracket.order.filter((id) => now[id].state === 'ready' || now[id].state === 'waiting').length : null;
  const champion = championOf(t);
  const given = champion ? Object.values(champion.members).filter((m) => m.status === 'approved').length : 0;
  const embed = new EmbedBuilder().setColor(RED).setTitle(`End ${t.name}`)
    .setDescription('Ending the tournament saves its final places to `/tournament history` and stops every match, ping and scrim.')
    .addFields(
      { name: 'Winner', value: champion ? `**${champion.name}**` : 'No Winner', inline: true },
      { name: 'Matches Left', value: left == null ? 'No Bracket Yet' : `**${left}**`, inline: true },
    )
    .setFooter({ text: "This can't be undone." });
  if (roleId) embed.addFields({ name: 'Winner Role', value: `<@&${roleId}>\n${champion ? `Given to **${given}** Player${given === 1 ? '' : 's'}` : 'Not Given'}` });
  const id = (answer) => `${END_ID}:${t.id}:${userId}:${roleId ?? 0}:${answer}`;
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('e')).setLabel('End Tournament').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(id('c')).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}
// Ends a tournament: saves the final places by team name and gives `winnerRoleId` to the winning team's
// verified players. Its Captains lose the Captain Role, unless they are a Captain in another tournament.
// Returns { ok, t, champion (a team or null), given (how many got the role) }.
async function end(guild, id, winnerRoleId = null, now = Date.now()) {
  const t = await T.getTournament(id);
  if (!t || t.endedAt) return T.no('gone');
  const places = t.bracket ? B.standings(t.bracket).map((p) => ({ place: p.place, teams: p.teams.map((team) => teamName(t, team)) })) : [];
  const champion = championOf(t);
  let given = 0;
  if (champion && winnerRoleId) {
    for (const [userId, m] of Object.entries(champion.members)) {
      if (m.status !== 'approved') continue;
      const ok = await guild.members.addRole({ user: userId, role: winnerRoleId, reason: `Won ${t.name}` }).then(() => true).catch((e) => { console.error('[tournament] Winner role failed:', e.message); return false; });
      if (ok) given += 1;
    }
  }
  const ended = await T.updateTournament(id, (saved) => Object.assign(saved, { endedAt: now, standings: places, champion: champion?.name ?? null, teamCount: Object.keys(saved.teams).length, scrims: {} }));
  await T.refreshSignup(guild, id);
  await T.syncCaptainRole(guild, Object.values(t.teams).map((team) => team.captainId));
  return { ok: true, t: ended, champion, given };
}
const CHAMPION_GOLD = 0xf1c40f;
const CHAMPION_BANNER = 'champion.png';
const PODIUM_LABELS = { 2: '2nd', 3: '3rd' };
// The verified players of a team: [userId].
const approvedPlayerIds = (team) => Object.entries(team.members)
  .filter(([, member]) => member.status === 'approved')
  .map(([userId]) => userId);
// A player's server name for the banner. A member who left the server is skipped.
async function displayNameOf(guild, userId) {
  const cached = guild.members?.cache?.get(userId);
  const member = cached ?? await Promise.resolve(guild.members?.fetch?.(userId)).catch(() => null);
  return member?.displayName ?? null;
}
// The public announcement when a tournament ends with a winner: the champion banner, then the players, the
// winner role and the podium. Posted once, from /tournament end. `endedTournament` is the saved tournament
// with its standings. Returns a message to send: { embeds, files }.
async function championMessage(guild, endedTournament, champion, roleId = null) {
  const playerIds = approvedPlayerIds(champion);
  const names = (await Promise.all(playerIds.map((userId) => displayNameOf(guild, userId)))).filter(Boolean);
  const banner = new AttachmentBuilder(
    renderChampionCard(endedTournament.name, champion.name, names),
    { name: CHAMPION_BANNER },
  );
  const podium = (endedTournament.standings ?? [])
    .filter((row) => row.place > 1 && row.place <= 3)
    .map((row) => `**${PODIUM_LABELS[row.place]}** ${row.teams.join(', ')}`)
    .join('\n');
  const mentions = playerIds.map((userId) => `<@${userId}>`).join('  ');
  const embed = new EmbedBuilder()
    .setColor(CHAMPION_GOLD)
    .setDescription(`${mentions}${roleId ? `\n\nCrowned with <@&${roleId}>` : ''}`)
    .setImage(`attachment://${CHAMPION_BANNER}`)
    .setFooter({ text: 'Congratulations to everyone who played.' });
  if (podium) embed.addFields({ name: 'Podium', value: podium });
  return { embeds: [embed], files: [banner] };
}
const ended = async (guildId) => Object.values(await require('../../../storage').getStore('tournaments').all()).filter((t) => t.guildId === guildId && t.endedAt).sort((a, b) => b.endedAt - a.endedAt);
// Past tournaments: the list, or one tournament's final places.
function historyView(list, one = null) {
  const embed = new EmbedBuilder().setColor(BRAND_COLOR);
  const day = (ms) => `<t:${Math.floor(ms / 1000)}:D>`;
  if (!one) {
    const lines = list.slice(0, 25).map((t) => `**${t.name}**, ${day(t.endedAt)}: ${t.champion ? `won by **${t.champion}**` : 'no winner'}`);
    return embed.setTitle('Past Tournaments').setDescription(lines.join('\n') || 'No tournament has ended here yet.');
  }
  const places = (one.standings ?? []).map((p) => `${p.place ? `**${p.place}.**` : 'Not Finished:'} ${p.teams.join(', ')}`);
  let text = places.join('\n') || 'It ended before a bracket was made.';
  if (text.length > 3900) text = `${text.slice(0, text.lastIndexOf('\n', 3800))}\nMore teams are not shown.`;
  return embed.setTitle(one.name).setDescription(`${T.FORMATS[one.format]}, ended ${day(one.endedAt)}\n\n${text}`);
}
// A channel's messages as plain text, oldest first. Returns { text, count, cut } (cut: too long, only the
// newest are in it).
async function exportText(channel, maxBytes = EXPORT_MAX_BYTES) {
  const lines = [];
  let bytes = 0;
  let before;
  let cut = false;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (!batch.size) break;
    for (const m of batch.values()) {
      const name = m.member?.displayName ?? m.author?.displayName ?? m.author?.username ?? 'Unknown';
      const parts = [m.cleanContent, ...(m.embeds ?? []).map((e) => [e.title, e.description, ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`)].filter(Boolean).join(' | ')), ...[...(m.attachments?.values() ?? [])].map((a) => `[File: ${a.url}]`)].filter(Boolean);
      const line = `[${new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16)} UTC] ${name}: ${parts.join('\n')}`;
      bytes += Buffer.byteLength(line) + 1;
      if (bytes > maxBytes) { cut = true; break; }
      lines.push(line);
    }
    if (cut) break;
    before = batch.last().id;
  }
  return { text: lines.reverse().join('\n'), count: lines.length, cut };
}
// Deletes every team channel, role and category of an ended tournament. With `exportChannel`, each team's
// chat is posted there first as a.txt file.
// Returns { ok, teams, exported, failed: [team names whose chat could not be exported; their channels are kept] }.
async function cleanup(guild, id, exportChannel = null) {
  const t = await T.getTournament(id);
  if (!t) return T.no('gone');
  if (!t.endedAt) return T.no('notEnded');
  if (t.cleanedAt) return T.no('cleaned');
  let exported = 0;
  const failed = [];
  for (const team of Object.values(t.teams)) {
    const text = guild.channels.cache.get(team.textId);
    if (exportChannel && text) {
      try {
        const chat = await exportText(text);
        const file = new AttachmentBuilder(Buffer.from(`${team.name} in ${t.name}. ${chat.count} messages.${chat.cut ? ' Too long for one file: only the newest messages are here.' : ''}\n\n${chat.text}\n`), { name: `${team.name.replace(/[^\w-]+/g, '_')}.txt` });
        await exportChannel.send({ content: `**${team.name}**, ${t.name}`, files: [file], allowedMentions: { parse: [] } });
        exported += 1;
      } catch (error) {
        console.error(`[tournament] Export of ${team.name} failed:`, error.message);
        failed.push(team.name);
        continue; // never delete a chat that was meant to be saved and wasn't
      }
    }
    await T.removeTeamSpaces(guild, t, team);
  }
  if (!failed.length) for (const categoryId of t.categoryIds ?? []) await guild.channels.cache.get(categoryId)?.delete('Tournament cleanup').catch((e) => console.error('[tournament] Category delete failed:', e.message));
  if (!failed.length) await T.updateTournament(id, (saved) => { saved.cleanedAt = Date.now(); });
  return { ok: true, teams: Object.keys(t.teams).length - failed.length, exported, failed };
}

module.exports = { sweep, END_ID, endView, end, championMessage, ended, historyView, exportText, cleanup };
