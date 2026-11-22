// The staff review queue for /tournament verifications.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { BRAND_COLOR } = require('../../../config');
const { shuffle } = require('../../random');
const T = require('../tournaments');
const B = require('../bracket');
const V = require('../verification');
const { bestOfText, players, teamName, teamReady, unverified } = require('./teams');
const { reviewAfter } = require('./verification');
const { average, badgesOf, fitField, verificationsView } = require('./bracketing');

// ---------- the review queue (/tournament verifications) ----------

// tournament_queue:<tournament id>:<user id>[:p|n], and the select: tournament_queue:<tournament id>:pick
const VQ_ID = 'tournament_queue';
// Players with a review waiting, then the ones marked Investigating.
function pendingReviews(t) {
  const out = [];
  for (const team of T.teamsInOrder(t)) for (const [userId, m] of Object.entries(team.members)) if (m.status !== 'approved' && m.verification?.report) out.push({ team, userId, m });
  return out.sort((a, b) => Number(a.m.verification.decision?.kind === 'investigating') - Number(b.m.verification.decision?.kind === 'investigating'));
}
// One review at a time with its Approve / Deny / Needs Investigation buttons (the ones the review post has),
// Previous and Next, and a picker.
// `focus`: the player to show. `note`: what was just done. With nothing waiting it falls back to the old list.
function verificationQueue(guild, t, { focus = null, note = null } = {}) {
  const list = pendingReviews(t);
  if (!list.length) return { content: note, embeds: [verificationsView(guild.id, t)], components: [], allowedMentions: { parse: [] } };
  const at = Math.max(0, list.findIndex((x) => x.userId === focus));
  const { team, userId, m } = list[at];
  const v = m.verification;
  const card = V.reviewView(guild, t, team, userId, v.report, v.flags ?? [], v.decision ?? null);
  const none = T.teamsInOrder(t).reduce((n, x) => n + Object.values(x.members).filter((y) => y.status !== 'approved' && !y.verification).length, 0);
  if (none) card.embeds[0].setFooter({ text: `${none} Not Verified Yet` });
  const id = (...rest) => [VQ_ID, t.id, ...rest].join(':');
  const button = (to, label, tag, off) => new ButtonBuilder().setCustomId(id(list[to].userId, tag)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
  const components = [...card.components];
  components.push(new ActionRowBuilder().addComponents(
    button((at - 1 + list.length) % list.length, 'Previous', 'p', list.length < 2),
    new ButtonBuilder().setCustomId(id('count')).setLabel(`${at + 1} of ${list.length}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    button((at + 1) % list.length, 'Next', 'n', list.length < 2),
  ));
  if (list.length > 1) {
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id('pick')).setPlaceholder('Jump to a Player')
      .addOptions(list.slice(0, 25).map((x) => ({ label: `${x.team.name}: ${x.m.verification.report.name}`.slice(0, 100), value: x.userId, description: x.m.verification.decision?.kind === 'investigating' ? 'Investigating' : 'Waiting For Review', default: x.userId === userId })))));
  }
  return { content: note, embeds: card.embeds, components, allowedMentions: { parse: [] } };
}
// A decision made in the queue also updates the review post in the review channel, so its buttons stop working.
async function editReviewPost(guild, t, team, userId, member) {
  const v = member.verification;
  const channel = guild.channels.cache.get(v.channelId ?? t.reviewChannelId);
  const message = v.messageId ? await channel?.messages.fetch(v.messageId).catch(() => null) : null;
  await message?.edit(reviewAfter(guild, t, team, userId, member)).catch((e) => console.error('[tournament] Review post edit failed:', e.message));
}
// Closes sign-ups now. Returns { ok } or 'closed' when they already are.
const closeNow = (id, now = Date.now()) => T.change(id, (t) => {
  if (T.isClosed(t, now)) return T.no('closed');
  t.closesAt = now;
  return { ok: true, t };
});
// The team ids in seeding order. `rnd`: the dice for Random.
function seedTeams(t, teams, rnd) {
  if (t.seeding === 'random') return shuffle(teams, rnd).map((team) => team.id);
  if (t.seeding === 'staff') return [...teams].sort((a, b) => (a.seed ?? Infinity) - (b.seed ?? Infinity) || a.createdAt - b.createdAt).map((team) => team.id);
  // known ranks only, like /tournament teams: a player verified by the Verified Role has no lookup, so no
  // rank
  const strength = (team) => average(badgesOf(team)) ?? 0;
  return [...teams].sort((a, b) => strength(b) - strength(a) || a.createdAt - b.createdAt).map((team) => team.id);
}
// The teams that go in the bracket (ready ones, up to the cap, by sign-up order) and the ones left out.
// Returns { ok, ready, left } or a reason it can't be made yet.
function entrants(t, now = Date.now()) {
  if (t.bracket) return T.no('startedAlready');
  if (!T.isClosed(t, now)) return T.no('open');
  const ready = T.teamsInOrder(t).filter((team) => teamReady(t, team)).slice(0, t.teamCap);
  if (ready.length < 2) return T.no('tooFew');
  return { ok: true, ready, left: T.teamsInOrder(t).filter((team) => !ready.includes(team)) };
}
// Makes the bracket from the ready teams. Returns { ok, t, left: [teams not in it] }.
const start = (id, { bestOf = 1, rnd, now = Date.now() } = {}) => T.change(id, (t) => {
  const e = entrants(t, now);
  if (!e.ok) return e;
  t.bracket = B.build(t.format, seedTeams(t, e.ready, rnd));
  t.bestOf = bestOf;
  t.startedAt = now;
  return { ok: true, t, left: e.left };
});
const START_ID = 'tournament_start'; // tournament_start:<tournament id>:<user id>:<best of>:<s start|c cancel>
// Why a team is not in the bracket: what it is missing, or the cap.
function leftOutWhy(t, team) {
  if (teamReady(t, team)) return 'Waiting List';
  const missing = [players(team) < t.teamSize && `**${players(team)}** of **${t.teamSize}** Players`, unverified(team) && `**${unverified(team)}** Not Verified`].filter(Boolean);
  return ['Not Ready', ...missing].join(', ');
}
// /tournament start asks first: the bracket's teams in seed order and who is left out. Random seeds are drawn
// on the press, so they have no numbers here.
// Returns the message, or { reason } when the bracket can't be made yet.
function startView(t, userId, bestOf = 1) {
  const e = entrants(t);
  if (!e.ok) return e;
  const order = t.seeding === 'random' ? e.ready.map((team) => team.id) : seedTeams(t, e.ready);
  const names = order.map((id, i) => (t.seeding === 'random' ? teamName(t, id) : `**${i + 1}.** ${teamName(t, id)}`));
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`Start ${t.name}`)
    .setDescription("Starting the tournament makes the bracket from the ready teams and tells every team its first match. A team left out can't join it later.")
    .addFields(
      { name: 'Format', value: T.FORMATS[t.format], inline: true },
      { name: 'Match Length', value: bestOfText(bestOf), inline: true },
      { name: 'Seeding', value: T.SEEDINGS[t.seeding], inline: true },
      { name: `In the Bracket: ${order.length}`, value: fitField(names) },
    )
    .setFooter({ text: "This can't be undone." });
  if (e.left.length) embed.addFields({ name: `Left Out: ${e.left.length}`, value: fitField(e.left.map((team) => `**${team.name}:** ${leftOutWhy(t, team)}`)) });
  const id = (answer) => `${START_ID}:${t.id}:${userId}:${bestOf}:${answer}`;
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('s')).setLabel('Start Tournament').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(id('c')).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}
const setSeed = (id, teamId, seed) => T.change(id, (t) => {
  if (t.bracket) return T.no('startedAlready');
  if (!t.teams[teamId]) return T.no('noTeam');
  t.teams[teamId].seed = seed;
  return { ok: true, team: t.teams[teamId] };
});
// An organizer puts a member on a team (also after the roster lock). They still have to verify.
const organizerAdd = (id, teamId, userId, sub, now = Date.now()) => T.change(id, (t) => {
  const team = t.teams[teamId];
  if (!team) return T.no('noTeam');
  if (T.teamOf(t, userId)) return T.no('onTeam');
  if (T.count(team, Boolean(sub)) >= (sub ? t.substitutes : t.teamSize)) return T.no(sub ? 'subsFull' : 'full');
  delete team.invites[userId];
  team.members[userId] = { sub: Boolean(sub), status: 'pending', at: now };
  return { ok: true, team };
});
// An organizer takes a member off a team (also after the roster lock).
const organizerRemove = (id, teamId, userId) => T.change(id, (t) => {
  if (!t.teams[teamId]?.members[userId]) return T.no('notOnTeam');
  const teamWas = structuredClone(t.teams[teamId]);
  return { ...T.dropFromTeam(t, userId), teamWas };
});

module.exports = {
  VQ_ID, verificationQueue, editReviewPost, closeNow, seedTeams, entrants, start, START_ID, startView,
  setSeed, organizerAdd, organizerRemove,
};
