// Tournament announcements, and step 6: scrims.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { BRAND_COLOR } = require('../../../config');
const { replyEmbed } = require('../../embeds');
const { shortId } = require('../../random');
const T = require('../tournaments');
const B = require('../bracket');
const { SCRIM_ID, stamp, teamName } = require('./teams');

// ---------- announcements ----------
// /tournament announce: a pop-up for the title and message, a private preview with Send, then one post per
// team channel pinging every player on the team.
// Teams without a channel share one post in the match channel (else the sign-up channel). The preview message
// itself carries the announcement, so nothing is stored.

const ANNOUNCE_ID = 'tournament_announce'; // buttons: tournament_announce:<tournament id>:<user id>:<s send|c cancel>
const ANNOUNCE_MODAL_ID = 'tournament_announce_modal'; // pop-up: tournament_announce_modal:<tournament id>
function announceModal(t) {
  const input = (id, label, style, max, required) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required));
  return new ModalBuilder().setCustomId(`${ANNOUNCE_MODAL_ID}:${t.id}`).setTitle('Send an Announcement').addComponents(
    input('title', 'Title', TextInputStyle.Short, 200, false),
    input('message', 'Message', TextInputStyle.Paragraph, 4000, true),
  );
}
// The announcement as players get it.
const announcementEmbed = (t, title, message, by) => {
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setAuthor({ name: `${t.name} Announcement` }).setDescription(message).setFooter({ text: `Posted by ${by}` });
  return title ? embed.setTitle(title) : embed;
};
// Where the teams of `t` get it: [{ channelId, teams, shared }]. Each team channel, then one shared post for
// the teams without one.
function announceTargets(guild, t) {
  const own = [];
  const rest = [];
  for (const team of T.teamsInOrder(t)) (guild.channels.cache.get(team.textId) ? own : rest).push(team);
  const channelId = t.matchChannelId && guild.channels.cache.get(t.matchChannelId) ? t.matchChannelId : t.signupChannelId;
  return [...own.map((team) => ({ channelId: team.textId, teams: [team] })), ...(rest.length ? [{ channelId, teams: rest, shared: true }] : [])];
}
// The private preview: what goes where, the announcement as players see it, Send and Cancel. Null when there
// are no teams.
function announceView(guild, t, userId, embed) {
  const count = Object.keys(t.teams).length;
  if (!count) return null;
  const targets = announceTargets(guild, t);
  const shared = targets.find((x) => x.shared)?.channelId;
  const where = !shared ? `It goes to the team channel of all **${count}** teams in **${t.name}** and pings every player.`
    : targets.length === 1 ? `It goes to <#${shared}> and pings every player of all **${count}** teams in **${t.name}**.`
      : `It goes to every team channel, and to <#${shared}> for teams without one. Every player of all **${count}** teams in **${t.name}** is pinged.`;
  const id = (answer) => `${ANNOUNCE_ID}:${t.id}:${userId}:${answer}`;
  return {
    embeds: [replyEmbed(`This is the announcement as players will see it. ${where}`).setTitle('Send an Announcement'), embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('s')).setLabel(`Send to ${count} Team${count === 1 ? '' : 's'}`).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(id('c')).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}
// Posts the announcement. Pings go in groups that fit a message, the first with the embed. Returns { sent:
// team count, failed: [team names] }.
async function sendAnnouncement(guild, t, embed) {
  let sent = 0;
  const failed = [];
  for (const { channelId, teams } of announceTargets(guild, t)) {
    const channel = guild.channels.cache.get(channelId);
    const ids = teams.flatMap((team) => Object.keys(team.members));
    const groups = [[]];
    for (const id of ids) { if ([...groups.at(-1), id].map((x) => `<@${x}>`).join(' ').length > 1900) groups.push([]); groups.at(-1).push(id); }
    let ok = Boolean(channel);
    for (const [i, group] of groups.entries()) {
      if (!ok) break;
      const payload = { content: group.map((x) => `<@${x}>`).join(' ') || undefined, allowedMentions: { users: group }, ...(i ? {} : { embeds: [embed] }) };
      ok = Boolean(await channel.send(payload).catch((e) => console.error('[tournament] Announcement failed:', e.message)));
    }
    if (ok) sent += teams.length;
    else failed.push(...teams.map((team) => team.name));
  }
  return { sent, failed };
}
// ---------- step 6: scrims ----------

// A Captain or Co-Captain sets a scrim up: against `otherId`, or open to any team (otherId null).
// Returns { ok, t, scrim, team }.
const scrimNew = (id, byId, otherId, time, now = Date.now()) => T.change(id, (t) => {
  const team = T.teamOf(t, byId);
  if (!team) return T.no('notOnTeam');
  if (!T.isTeamLeader(team, byId)) return T.no('notLeader');
  if (otherId && !t.teams[otherId]) return T.no('noTeam');
  if (otherId === team.id) return T.no('sameTeam');
  if (otherId && t.bracket && B.knockedOut(t.bracket).has(otherId)) return T.no('teamOut');
  if (time == null) return T.no('time');
  if (time <= now) return T.no('past');
  t.scrims ??= {};
  if (Object.values(t.scrims).some((s) => s.a === team.id && !s.accepted)) return T.no('scrimOpen');
  const scrim = { id: shortId(), a: team.id, b: otherId ?? null, open: !otherId, time, accepted: false, channelId: null, messageId: null };
  t.scrims[scrim.id] = scrim;
  return { ok: true, t, scrim, team };
});
function scrimView(t, scrim) {
  const id = (answer) => `${SCRIM_ID}:${t.id}:${scrim.id}:${answer}`;
  const buttons = [new ButtonBuilder().setCustomId(id('a')).setLabel('Accept').setStyle(ButtonStyle.Success)];
  if (!scrim.open) buttons.push(new ButtonBuilder().setCustomId(id('d')).setLabel('Decline').setStyle(ButtonStyle.Secondary));
  const text = scrim.open
    ? `**${teamName(t, scrim.a)}** is looking for a scrim in **${t.name}**.\n${stamp(scrim.time)}\nA Captain of another team can press **Accept**.`
    : `**${teamName(t, scrim.a)}** challenges **${teamName(t, scrim.b)}** to a scrim.\n${stamp(scrim.time)}`;
  return { content: scrim.open ? '' : T.leaderMentions(t.teams[scrim.b]), embeds: [replyEmbed(text)], components: [new ActionRowBuilder().addComponents(buttons)] };
}
// A Captain or Co-Captain presses Accept or Decline on a scrim. Returns { ok, t, scrim, accepted }.
const scrimAnswer = (id, scrimId, byId, accept, now = Date.now()) => T.change(id, (t) => {
  const scrim = t.scrims?.[scrimId];
  if (!scrim || scrim.accepted || scrim.time <= now) return T.no('noScrim');
  const team = T.teamOf(t, byId);
  if (!team || !T.isTeamLeader(team, byId)) return T.no('notLeader');
  if (team.id === scrim.a) return T.no('ownScrim');
  if (scrim.b && scrim.b !== team.id) return T.no('notLeader');
  if (!accept) { delete t.scrims[scrimId]; return { ok: true, t, scrim, accepted: false }; }
  Object.assign(scrim, { b: team.id, accepted: true });
  return { ok: true, t, scrim, accepted: true };
});
// Opens closed sign-ups again until `closesAt` (milliseconds). Returns { ok, t }, or a reason:
// 'time' when it could not be read, 'past' when it is not in the future, 'notClosed' when sign-ups are open,
// 'startedAlready' when the bracket is made. Clears closedNoted so the next close is announced again.
const reopenSignups = (id, closesAt, now = Date.now()) => T.change(id, (t) => {
  if (closesAt == null) return T.no('time');
  if (closesAt <= now) return T.no('past');
  if (t.bracket) return T.no('startedAlready');
  if (!T.isClosed(t, now)) return T.no('notClosed');
  t.closesAt = closesAt;
  t.closedNoted = false;
  return { ok: true, t };
});

module.exports = {
  ANNOUNCE_ID, ANNOUNCE_MODAL_ID, announceModal, announcementEmbed, announceView, sendAnnouncement, scrimNew,
  scrimView, scrimAnswer, reopenSignups,
};
