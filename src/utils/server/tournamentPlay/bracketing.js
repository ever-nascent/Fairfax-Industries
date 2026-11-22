// Tournament step 4: closing sign-ups, the teams list and the bracket.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { fmt } = require('../../format');
const { BRAND_COLOR } = require('../../../config');
const T = require('../tournaments');
const V = require('../verification');
const { players, teamReady, unverified } = require('./teams');

// ---------- step 4: closing sign-ups, the teams list, the bracket ----------

// The teams as organizers need them: who is ready, who is not and why, who is waiting.
// tournament_teams:<tournament id>:<sort>:<0|1 not ready only>, and the select: ...:pick:<sort>:<0|1>
const TEAMS_ID = 'tournament_teams';
const SORTS = { order: 'Sign-Up Order', rank: 'Average Rank', ready: 'Readiness', name: 'Name' };
const average = V.averageBadge; // rounded up to a real badge, divisions 1-6
const badgesOf = (team) => Object.values(team.members).filter((m) => m.status === 'approved' && m.verification?.badge).map((m) => m.verification.badge);
// What an organizer wants to know about a team: Players, verified, average rank (verified players only, so
// `counted` says how many).
function teamStats(t, team) {
  const badges = badgesOf(team);
  const size = Object.keys(team.members).length;
  return { players: players(team), subs: size - players(team), size, verified: size - unverified(team), avg: average(badges), counted: badges.length, ready: teamReady(t, team) };
}
// Where a team stands: Ready or Not Ready, then Waiting List place and Seed. Players and verified counts are
// shown on their own lines.
function teamState(t, team) {
  if (t.bracket) { const seeded = t.bracket.seeds.indexOf(team.id); return seeded >= 0 ? `Seed **${seeded + 1}**` : 'Not in the Bracket'; }
  const place = T.waitingPlace(t, team.id) ? `, Waiting List **#${T.waitingPlace(t, team.id)}**` : '';
  const seed = t.seeding === 'staff' && team.seed ? `, Seed **${team.seed}**` : '';
  return `${teamReady(t, team) ? 'Ready' : 'Not Ready'}${place}${seed}`;
}
const averageText = (guild, stats) => (stats.avg == null ? 'No Rank Yet' : V.badgeText(guild, stats.avg));
function sortedTeams(t, { sort = 'order', notReady = false } = {}) {
  let teams = T.teamsInOrder(t);
  if (notReady) teams = teams.filter((team) => !teamReady(t, team));
  const stats = new Map(teams.map((team) => [team.id, teamStats(t, team)]));
  const by = {
    rank: (a, b) => (stats.get(b.id).avg ?? -1) - (stats.get(a.id).avg ?? -1),
    ready: (a, b) => Number(stats.get(b.id).ready) - Number(stats.get(a.id).ready) || unverified(a) - unverified(b),
    name: (a, b) => a.name.localeCompare(b.name),
  }[sort];
  return { teams: by ? [...teams].sort(by) : teams, stats };
}
// /tournament teams: the whole field at a glance. `guild` is for the rank emojis.
function teamsView(t, guild = null, view = {}) {
  const { teams, stats } = sortedTeams(t, view);
  const all = T.teamsInOrder(t);
  const everyone = all.flatMap(badgesOf);
  const members = all.reduce((n, team) => n + players(team), 0);
  const subs = all.reduce((n, team) => n + Object.keys(team.members).length - players(team), 0);
  const verified = all.reduce((n, team) => n + Object.keys(team.members).length - unverified(team), 0);
  const top = [`Teams: **${all.length}**`, `Players: **${members}**`, ...(subs ? [`Substitutes: **${subs}**`] : []), `Verified: **${verified}**`, `Field Average: ${everyone.length ? V.badgeText(guild, average(everyone)) : 'No Rank Yet'}`,
    `Sorted By: **${SORTS[view.sort] ?? SORTS.order}**${view.notReady ? ', Not Ready Only' : ''}`, 'Averages Count Verified Players Only.'].join('\n');
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`${t.name}: Teams`).setDescription(top);
  const shown = teams.slice(0, 25);
  for (const [i, team] of shown.entries()) {
    const s = stats.get(team.id);
    embed.addFields({
      name: `${i + 1}. ${team.name}`.slice(0, 256),
      value: [`Captain: <@${team.captainId}>`, `Status: ${teamState(t, team)}`, `Players: **${s.players}** of **${t.teamSize}**`, ...(s.subs ? [`Substitutes: **${s.subs}**`] : []), `Verified: **${s.verified}** of **${s.size}**`, `Average Rank: ${averageText(guild, s)}`].join('\n'),
      inline: true,
    });
  }
  if (teams.length > shown.length) embed.setFooter({ text: `${teams.length - shown.length} More Teams Not Shown` });
  if (!teams.length) embed.addFields({ name: 'No Teams', value: view.notReady ? 'Every Team Is Ready.' : 'No Teams Have Signed Up Yet.' });
  return embed;
}
// One team in full: every player with rank, hours, main heroes and where their verification is.
function teamDetailView(t, team, guild = null) {
  const stats = teamStats(t, team);
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`${team.name}: ${t.name}`)
    .setDescription([
      `Status: ${teamState(t, team)}`,
      `Players: **${stats.players}** of **${t.teamSize}**`,
      stats.subs ? `Substitutes: **${stats.subs}**` : null,
      `Average Rank: ${averageText(guild, stats)}`,
      [team.textId && `<#${team.textId}>`, team.roleId && `<@&${team.roleId}>`].filter(Boolean).join(' '),
    ].filter(Boolean).join('\n'));
  for (const [id, m] of Object.entries(team.members).slice(0, 25)) {
    const v = m.verification;
    const r = v?.report;
    const role = team.captainId === id ? 'Captain' : m.sub ? 'Substitute' : 'Player';
    const lines = [`<@${id}>: ${m.status === 'approved' ? 'Verified' : v ? 'In Review' : 'Not Verified Yet'}`];
    if (r) {
      lines.push(`Rank: ${V.rankText(guild, r)}`, `Hours: ${r.hours == null ? 'Unknown' : `**${fmt(r.hours)}**`}`, `Heroes: ${r.heroes.slice(0, 3).map((h) => V.heroLine(guild, h)).join(', ') || 'None'}`);
    } else if (v?.badge) lines.push(`Rank: ${V.badgeText(guild, v.badge)}`);
    if (v?.flags?.length) lines.push(`Flags: ${v.flags.map((f) => f.replace(/\.$/, '')).join('; ')}`);
    embed.addFields({ name: role, value: lines.join('\n').slice(0, 1024), inline: true });
  }
  return embed;
}
// The reply for /tournament teams and its buttons: sort buttons, a Not Ready filter and a team picker.
// `view.team` shows one team.
function teamsPanel(guild, t, view = {}) {
  const sort = SORTS[view.sort] ? view.sort : 'order';
  const nr = view.notReady ? 1 : 0;
  const team = view.team ? t.teams[view.team] : null;
  const id = (...rest) => [TEAMS_ID, t.id, ...rest].join(':');
  const embed = team ? teamDetailView(t, team, guild) : teamsView(t, guild, { sort, notReady: Boolean(nr) });
  const components = [];
  const { teams } = sortedTeams(t, { sort });
  if (teams.length) {
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id('pick', sort, nr)).setPlaceholder('Look at One Team')
      .addOptions(teams.slice(0, 25).map((x) => ({ label: x.name.slice(0, 100), value: x.id, description: (teamReady(t, x) ? 'Ready' : `${unverified(x)} not verified`).slice(0, 100), default: x.id === team?.id })))));
  }
  const buttons = team
    ? [new ButtonBuilder().setCustomId(id(sort, nr)).setLabel('Back to All Teams').setStyle(ButtonStyle.Secondary)]
    : [...Object.entries(SORTS).map(([key, label]) => new ButtonBuilder().setCustomId(id(key, nr)).setLabel(label).setStyle(key === sort ? ButtonStyle.Primary : ButtonStyle.Secondary)),
      new ButtonBuilder().setCustomId(id(sort, nr ? 0 : 1)).setLabel('Not Ready Only').setStyle(nr ? ButtonStyle.Primary : ButtonStyle.Secondary)];
  components.push(new ActionRowBuilder().addComponents(buttons));
  return { embeds: [embed], components, allowedMentions: { parse: [] } };
}
// A field holds 1,024 characters: the lines that fit, then how many more.
function fitField(lines) {
  if (!lines.length) return 'None';
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const more = `\nAnd **${lines.length - i}** More.`;
    if (out.length + lines[i].length + 1 + more.length > 1024) return `${out}${more}`;
    out += `${out ? '\n' : ''}${lines[i]}`;
  }
  return out;
}
// /tournament verifications: every player not approved yet, by where they are: a review waiting, a review
// marked Investigating, or no Steam link sent.
// Each review has a link to its post (in the channel it was posted in, which may be an older review channel).
function verificationsView(guildId, t) {
  const groups = { waiting: [], investigating: [], none: [] };
  for (const team of T.teamsInOrder(t)) {
    for (const [userId, m] of Object.entries(team.members)) {
      if (m.status === 'approved') continue;
      const v = m.verification;
      const who = `**${team.name}:** <@${userId}>${team.captainId === userId ? ', Captain' : m.sub ? ', Substitute' : ''}`;
      if (!v) { groups.none.push(who); continue; }
      const review = v.messageId ? `, [Review](https://discord.com/channels/${guildId}/${v.channelId ?? t.reviewChannelId}/${v.messageId})` : '';
      groups[v.decision?.kind === 'investigating' ? 'investigating' : 'waiting'].push(`${who}${review}`);
    }
  }
  return new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`${t.name}: Verifications`).addFields(
    { name: `Waiting for Review: ${groups.waiting.length}`, value: fitField(groups.waiting) },
    { name: `Investigating: ${groups.investigating.length}`, value: fitField(groups.investigating) },
    { name: `Not Verified Yet: ${groups.none.length}`, value: fitField(groups.none) },
  ).setFooter({ text: 'Reviews Appear Here When A Player Sends Their Steam Link.' });
}

module.exports = {
  TEAMS_ID, average, badgesOf, teamStats, teamsView, teamsPanel, fitField, verificationsView,
};
