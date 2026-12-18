// Tournaments: the organizer roles, a tournament's settings and its sign-up embed. Rules and decisions "Scrims and tournaments".
// Commands: commands/admin/tournament-config.js, commands/general/tournament.js; buttons: components/tournament.js.
// Built so far: step 1 (organizer roles, creating a tournament, the sign-up embed) and step 2 (teams: sign-up, role and channels, invites, the waiting list;
// commands/general/team.js, events/tournamentMemberLeft.js). Verification, brackets and matches come next.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageType, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } = require('discord.js');
const { getStore } = require('../../storage');
const { BRAND_COLOR } = require('../../config');
const { shortId } = require('../random');
const { RANKS } = require('./lfg');
const { VERIFY_ID, verifyButton } = require('./verification');
const { replyEmbed } = require('../embeds');

const FORMATS = { single: 'Single Elimination', double: 'Double Elimination', robin: 'Round Robin' };
const SEEDINGS = { rank: 'By Team Rank', random: 'Random', staff: 'Staff Set It' };
const DEFAULT_PING_MINUTES = 30; // how long before a match both teams are pinged
const MAX_NAME = 60;
const SIGNUP_ID = 'tournament_signup'; // custom id: tournament_signup:<tournament id>

// server id -> { organizerRoles: [role id], verifiedRole: role id | null, captainRole: role id | null }
const settings = () => getStore('tournamentSettings');
const tournaments = () => getStore('tournaments'); // tournament id -> the tournament (it carries its guildId)

// ---------- organizers ----------

const organizerRoles = async (guildId) => (await settings().get(guildId))?.organizerRoles ?? [];

// Adds (on = true) or removes an organizer role. Returns the new list.
async function setOrganizerRole(guildId, roleId, on) {
  const next = await settings().update(guildId, (current) => {
    const roles = (current?.organizerRoles ?? []).filter((id) => id !== roleId);
    return { ...current, organizerRoles: on ? [...roles, roleId] : roles };
  });
  return next.organizerRoles;
}

// The Verified Role: an approved player gets it, and a player who has it is verified in every tournament on this server. Null = off.
const verifiedRole = async (guildId) => (await settings().get(guildId))?.verifiedRole ?? null;
const setVerifiedRole = (guildId, roleId) => settings().update(guildId, (current) => ({ ...current, verifiedRole: roleId }));

// The Captain Role: the Captain of every team in a running tournament on this server holds it. Null = off.
// `syncCaptainRole` is what gives and takes it.
const captainRole = async (guildId) => (await settings().get(guildId))?.captainRole ?? null;
const setCaptainRole = (guildId, roleId) => settings().update(
  guildId,
  (current) => ({ ...current, captainRole: roleId }),
);

// What a member who is not an organizer is told when they press an organizer's button.
const ORGANIZERS_ONLY = 'Only tournament organizers can answer this.';
// May this member run tournaments? An organizer role, or Manage Server.
async function isOrganizer(interaction) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roles = await organizerRoles(interaction.guildId);
  return roles.some((id) => interaction.member?.roles?.cache?.has(id));
}

// ---------- times ----------

// A time staff typed, as milliseconds: "2026-11-20 18:00" (in their UTC offset, hours), a Discord timestamp (<t:1763661600>) or plain Unix seconds. Null if it is none of those.
function parseTime(text, offsetHours = 0) {
  const unix = /^(?:<t:)?(\d{9,11})(?::[a-zA-Z])?>?$/.exec(text.trim());
  if (unix) return Number(unix[1]) * 1000;
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi) - offsetHours * 3_600_000;
  const back = new Date(ms + offsetHours * 3_600_000); // 2026-02-31 or 25:00 would roll over: refuse them
  return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d && back.getUTCHours() === h && mi < 60 ? ms : null;
}

// ---------- a tournament ----------

const WHY_NOT = {
  name: `The name needs 1 to ${MAX_NAME} characters.`,
  taken: 'A tournament with that name is already running here.',
  time: 'I could not read that time. Write it like `2026-11-20 18:00`, or paste a Discord timestamp.',
  past: 'Sign-ups have to close in the future.',
  ranks: 'The lowest rank allowed is above the highest rank allowed.',
};

// Checks and saves a new tournament. Returns { ok, tournament } or { ok: false, reason } (a key of WHY_NOT).
async function createTournament(guildId, input, now = Date.now()) {
  const name = (input.name ?? '').trim();
  if (!name || name.length > MAX_NAME) return { ok: false, reason: 'name' };
  if (input.closesAt == null) return { ok: false, reason: 'time' };
  if (input.closesAt <= now) return { ok: false, reason: 'past' };
  if (input.minRank && input.maxRank && RANKS.indexOf(input.minRank) > RANKS.indexOf(input.maxRank)) return { ok: false, reason: 'ranks' };
  const running = Object.values(await tournaments().all()).filter((t) => t.guildId === guildId && !t.endedAt);
  if (running.some((t) => t.name.toLowerCase() === name.toLowerCase())) return { ok: false, reason: 'taken' };

  const tournament = {
    id: shortId(),
    guildId,
    name,
    format: input.format,
    seeding: input.seeding,
    teamSize: input.teamSize,
    substitutes: input.substitutes ?? 0,
    teamCap: input.teamCap,
    closesAt: input.closesAt,
    minRank: input.minRank ?? null,
    maxRank: input.maxRank ?? null,
    teamChannels: Boolean(input.teamChannels),
    reviewChannelId: input.reviewChannelId,
    signupChannelId: input.signupChannelId,
    messageId: null, // the sign-up embed, once posted
    matchChannelId: input.matchChannelId ?? null, // where match messages go when teams have no channel (else the sign-up channel)
    utcOffset: input.utcOffset ?? 0, // the organizer's time zone, the default for every time typed later
    pingMinutes: input.pingMinutes ?? DEFAULT_PING_MINUTES,
    createdBy: input.createdBy,
    createdAt: now,
    teams: {}, // filled by sign-ups (step 2)
  };
  await tournaments().set(tournament.id, tournament);
  return { ok: true, tournament };
}

const getTournament = (id) => tournaments().get(id);
const updateTournament = (id, change) => tournaments().update(id, (t) => { const copy = { ...t }; change(copy); return copy; });
const deleteTournament = (id) => tournaments().delete(id);

// "Seeker to Oracle", "Oracle and Below", "Seeker and Above" or "None".
function rankLimitText(t) {
  if (t.minRank && t.maxRank) return t.minRank === t.maxRank ? `${t.minRank} Only` : `${t.minRank} to ${t.maxRank}`;
  if (t.maxRank) return `${t.maxRank} and Below`;
  if (t.minRank) return `${t.minRank} and Above`;
  return 'None';
}

const plural = (n, word) => `**${n}** ${word}${n === 1 ? '' : 's'}`;
const teamSizeText = (t) => (t.substitutes ? `${plural(t.teamSize, 'Player')}, ${plural(t.substitutes, 'Substitute')}` : plural(t.teamSize, 'Player'));

// The sign-up message for a tournament: a message payload.
function signupView(t, now = Date.now()) {
  const closed = now >= t.closesAt || Boolean(t.endedAt);
  const seconds = Math.floor(t.closesAt / 1000);
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(t.name)
    .setDescription(t.endedAt ? 'This tournament is over.' : closed ? 'Sign-ups are closed.' : 'Press **Sign Up** to enter your team. You become its Captain and invite your players.\n\nOn a team? Press **Verify** to send your Steam account to the organizers.')
    .addFields(
      { name: 'Format', value: FORMATS[t.format], inline: true },
      { name: 'Team Size', value: teamSizeText(t), inline: true },
      { name: 'Teams', value: `**${Object.keys(t.teams ?? {}).length}** / **${t.teamCap}**`, inline: true },
      { name: closed ? 'Sign-Ups Closed' : 'Sign-Ups Close', value: `<t:${seconds}:F>\n<t:${seconds}:R>`, inline: true },
      { name: 'Rank Limit', value: rankLimitText(t), inline: true },
    );
  const button = new ButtonBuilder().setCustomId(`${SIGNUP_ID}:${t.id}`).setLabel('Sign Up').setStyle(ButtonStyle.Success).setDisabled(closed);
  // Verify stays on after sign-ups close: players still verify while rosters are locked.
  const verify = new ButtonBuilder().setCustomId(`${VERIFY_ID}:${t.id}`).setLabel('Verify').setStyle(ButtonStyle.Primary).setDisabled(Boolean(t.endedAt));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button, verify)] };
}

// ---------- teams (step 2) ----------
// A team: { id, name, captainId, roleId, textId, voiceId, createdAt, members: { userId: { sub, status, at } }, invites: { userId: { sub, at, messageId } } }.
// coCaptainId is there only while the Captain has picked a Co-Captain. It is always a member who is not the Captain.
// status is 'pending' until staff approve the player's verification (step 3), or the player has the Verified Role. Everyone gets the team role on joining.

const MAX_TEAM_NAME = 32;
const TEAM_MODAL_ID = 'tournament_team'; // custom id: tournament_team:<tournament id>
const INVITE_ID = 'tournament_invite'; // custom id: tournament_invite:<tournament id>:<team id>:<user id>:<a|d>
const DISBAND_ID = 'tournament_disband'; // custom id: tournament_disband:<tournament id>:<team id>:<user id>
const HISTORY_ID = 'tournament_history'; // custom id: tournament_history:<tournament id>:<team id>

const allRunning = async () => Object.values(await tournaments().all()).filter((t) => !t.endedAt); // every server's
const running = async (guildId) => Object.values(await tournaments().all()).filter((t) => t.guildId === guildId && !t.endedAt);
const isClosed = (t, now = Date.now()) => now >= t.closesAt; // sign-ups closed: rosters are locked
const teamOf = (t, userId) => Object.values(t.teams).find((team) => team.members[userId]) ?? null;
const teamsInOrder = (t) => Object.values(t.teams).sort((a, b) => a.createdAt - b.createdAt);
// 0 = in the tournament; 1, 2,... = its place on the waiting list.
const waitingPlace = (t, teamId) => Math.max(0, teamsInOrder(t).findIndex((team) => team.id === teamId) - t.teamCap + 1);
const count = (team, sub) => [...Object.values(team.members), ...Object.values(team.invites)].filter((m) => Boolean(m.sub) === sub).length;

// Whether the member leads the team: its Captain or its Co-Captain.
// A Co-Captain can invite, Check In, report a win, answer a report and scrim. Everything else is the Captain's.
const isTeamLeader = (team, userId) => team.captainId === userId || team.coCaptainId === userId;
// The Captain and the Co-Captain as mentions, to ping whoever can answer for the team.
const leaderMentions = (team) => [team.captainId, team.coCaptainId]
  .filter(Boolean)
  .map((leaderId) => `<@${leaderId}>`)
  .join(' ');

// What the Captain or organizer who picked a Co-Captain is told. `replacedId` is the Co-Captain before, or null.
function coCaptainPickedText(team, pickedId, replacedId) {
  const replacedText = replacedId ? ` <@${replacedId}> is no longer the Co-Captain.` : '';
  return `<@${pickedId}> is the Co-Captain of **${team.name}** now.${replacedText}`;
}
// What the Captain or organizer who removed the Co-Captain is told.
const coCaptainRemovedText = (team, removedId) => (
  `<@${removedId}> is no longer the Co-Captain of **${team.name}**. <@${removedId}> is still on the team.`
);

// Forgets a team's Co-Captain once they are off the team or have become its Captain.
function dropStaleCoCaptain(team) {
  const { coCaptainId } = team;
  if (!coCaptainId) return;
  if (team.members[coCaptainId] && coCaptainId !== team.captainId) return;
  delete team.coCaptainId;
}

// Runs applyChange(tournament) inside the store's lock and saves the tournament only when it returns { ok: true }.
// Returns what applyChange returned. Every saved change also forgets Co-Captains who left their team.
async function change(id, applyChange) {
  let outcome = { ok: false, reason: 'gone' };
  await tournaments().update(id, (savedTournament) => {
    if (!savedTournament || savedTournament.endedAt) return savedTournament;
    const tournamentCopy = structuredClone(savedTournament);
    outcome = applyChange(tournamentCopy);
    if (!outcome.ok) return savedTournament;
    Object.values(tournamentCopy.teams).forEach(dropStaleCoCaptain);
    return tournamentCopy;
  });
  return outcome;
}
const no = (reason) => ({ ok: false, reason });

const TEAM_WHY_NOT = {
  gone: 'This tournament is over.',
  closed: 'Sign-ups are closed.',
  locked: 'Sign-ups are closed, so rosters are locked. Ask an organizer.',
  onTeam: 'They are already on a team in this tournament.',
  youOnTeam: 'You are already on a team in this tournament.',
  teamName: `A team name needs 2 to ${MAX_TEAM_NAME} characters.`,
  teamTaken: 'A team with that name is already signed up.',
  roleTaken: 'That role is already a team in this tournament.',
  notCaptain: "Only the team's Captain can do that.",
  notLeader: "Only the team's Captain or Co-Captain can do that.",
  noTeam: 'That team is gone.',
  invited: 'They already have an invite from your team.',
  full: 'Your team has no Player spot left.',
  subsFull: 'Your team has no Substitute spot left.',
  noInvite: 'That invite is gone.',
  self: "You can't do that to yourself.",
  notOnTeam: 'They are not on your team.',
  started: 'The tournament has started, so the team stays in the bracket. Ask an organizer.',
  captain: 'You are the Captain. Hand the team over with `/team transfer` or end it with `/team disband`.',
  noCoCaptain: 'Your team has no Co-Captain.',
  sameName: 'That is already your team name.',
  noRename: 'This rename request is gone. The Captain may have sent a newer one.',
  channelPerms: "I can't post in that channel. Give me View Channel and Send Messages there, or pick another one.",
};

// A member signs a team up and becomes its Captain.
const addTeam = (id, { name, captainId }, now = Date.now()) => change(id, (t) => {
  name = (name ?? '').trim().replace(/\s+/g, ' ');
  if (isClosed(t, now)) return no('closed');
  if (teamOf(t, captainId)) return no('youOnTeam');
  if (name.length < 2 || name.length > MAX_TEAM_NAME) return no('teamName');
  if (Object.values(t.teams).some((team) => team.name.toLowerCase() === name.toLowerCase())) return no('teamTaken');
  const team = { id: shortId(), name, captainId, roleId: null, textId: null, voiceId: null, createdAt: now, members: { [captainId]: { sub: false, status: 'pending', at: now } }, invites: {} };
  t.teams[team.id] = team;
  return { ok: true, team, waiting: waitingPlace(t, team.id) };
});

// An organizer signs up a team that already exists in the server: its role, channels and the members with that role.
// Players fill the team first (the Captain always), the rest become Substitutes, anyone past that is returned in `skipped`. Imported teams are never deleted from Discord.
const importTeam = (id, { name, captainId, roleId, textId, voiceId, memberIds }, now = Date.now()) => change(id, (t) => {
  name = (name ?? '').trim().replace(/\s+/g, ' ');
  if (t.bracket) return no('started');
  if (name.length < 2 || name.length > MAX_TEAM_NAME) return no('teamName');
  if (Object.values(t.teams).some((x) => x.name.toLowerCase() === name.toLowerCase())) return no('teamTaken');
  if (Object.values(t.teams).some((x) => x.roleId === roleId)) return no('roleTaken');
  const ids = [captainId, ...memberIds.filter((m) => m !== captainId)];
  const team = { id: shortId(), name, captainId, roleId, textId, voiceId, imported: true, createdAt: now, members: {}, invites: {} };
  const skipped = [];
  for (const userId of ids) {
    if (teamOf(t, userId)) { skipped.push(userId); continue; }
    const sub = count(team, false) >= t.teamSize;
    if (sub && count(team, true) >= t.substitutes) { skipped.push(userId); continue; }
    team.members[userId] = { sub, status: 'pending', at: now };
  }
  if (!team.members[captainId]) return no('onTeam');
  t.teams[team.id] = team;
  return { ok: true, team, skipped, waiting: waitingPlace(t, team.id) };
});

// Changes one team in place (its role and channel ids, an invite's message id).
const editTeam = (id, teamId, edit) => change(id, (t) => {
  if (!t.teams[teamId]) return no('noTeam');
  edit(t.teams[teamId], t);
  return { ok: true, team: t.teams[teamId] };
});

// The Captain asks for a new team name; an organizer answers it in the review channel. A new ask replaces an open one (`old`).
const askRename = (id, teamId, byId, name, now = Date.now()) => change(id, (t) => {
  const team = t.teams[teamId];
  name = (name ?? '').trim().replace(/\s+/g, ' ');
  if (!team) return no('noTeam');
  if (team.captainId !== byId) return no('notCaptain');
  if (name.length < 2 || name.length > MAX_TEAM_NAME) return no('teamName');
  if (name === team.name) return no('sameName');
  if (Object.values(t.teams).some((x) => x.id !== teamId && x.name.toLowerCase() === name.toLowerCase())) return no('teamTaken');
  const old = team.rename ?? null;
  team.rename = { name, at: now };
  return { ok: true, t, team, name, old };
});

// An organizer approves or denies the open rename request. Returns the names before and after (`from`, `to`).
const answerRename = (id, teamId, approve) => change(id, (t) => {
  const team = t.teams[teamId];
  if (!team?.rename) return no('noRename');
  const [from, to] = [team.name, team.rename.name];
  if (approve && Object.values(t.teams).some((x) => x.id !== teamId && x.name.toLowerCase() === to.toLowerCase())) return no('teamTaken');
  if (approve) team.name = to;
  delete team.rename;
  return { ok: true, t, team, from, to };
});

// The Captain or the Co-Captain invites a member as a Player or a Substitute.
const invite = (id, teamId, byId, userId, sub, now = Date.now()) => change(id, (t) => {
  const team = t.teams[teamId];
  if (!team) return no('noTeam');
  if (!isTeamLeader(team, byId)) return no('notLeader');
  if (isClosed(t, now)) return no('locked');
  if (teamOf(t, userId)) return no('onTeam');
  if (team.invites[userId]) return no('invited');
  if (count(team, Boolean(sub)) >= (sub ? t.substitutes : t.teamSize)) return no(sub ? 'subsFull' : 'full');
  team.invites[userId] = { sub: Boolean(sub), at: now, messageId: null };
  return { ok: true, team };
});

// The invited member presses Accept or Decline. An accepted invite makes them a pending member.
const answerInvite = (id, teamId, userId, accept, now = Date.now()) => change(id, (t) => {
  const team = t.teams[teamId];
  const inv = team?.invites[userId];
  if (!inv) return no('noInvite');
  if (accept && isClosed(t, now)) return no('closed');
  if (accept && teamOf(t, userId)) return no('youOnTeam');
  delete team.invites[userId];
  if (accept) team.members[userId] = { sub: inv.sub, status: 'pending', at: now };
  return { ok: true, team, accepted: Boolean(accept), sub: inv.sub };
});

// The Captain takes a player off the team, or takes an invite back. messageId: the invite message to delete.
const removeMember = (id, teamId, byId, userId, now = Date.now()) => change(id, (t) => {
  const team = t.teams[teamId];
  if (!team) return no('noTeam');
  if (team.captainId !== byId) return no('notCaptain');
  if (isClosed(t, now)) return no('locked');
  if (userId === byId) return no('self');
  const inv = team.invites[userId];
  if (!inv && !team.members[userId]) return no('notOnTeam');
  delete team.invites[userId];
  delete team.members[userId];
  return { ok: true, team, wasInvite: Boolean(inv), messageId: inv?.messageId ?? null };
});

// A player leaves their team. The Captain can't: they hand it over or disband it.
const leaveTeam = (id, userId) => change(id, (t) => {
  const team = teamOf(t, userId);
  if (!team) return no('notOnTeam');
  if (team.captainId === userId) return no('captain');
  delete team.members[userId];
  return { ok: true, team };
});

// The Captain hands the team to another member of it. An organizer does the same with byId null, whoever the
// Captain is. The old Captain stays on the team as a player and is returned as `oldCaptainId`.
const transferTeam = (id, teamId, byId, userId) => change(id, (tournament) => {
  const team = tournament.teams[teamId];
  if (!team) return no('noTeam');
  if (byId && team.captainId !== byId) return no('notCaptain');
  if (userId === byId) return no('self');
  if (userId === team.captainId) return no('alreadyCaptain');
  if (!team.members[userId]) return no('notOnTeam');
  const oldCaptainId = team.captainId;
  team.captainId = userId;
  return { ok: true, team, oldCaptainId };
});

// The Captain makes a member of the team its Co-Captain. An organizer does the same with byId null.
// A team has one, so the member takes over from `replacedId`, the Co-Captain before them, or null.
const setCoCaptain = (id, teamId, byId, userId) => change(id, (tournament) => {
  const team = tournament.teams[teamId];
  if (!team) return no('noTeam');
  if (byId && team.captainId !== byId) return no('notCaptain');
  if (userId === byId) return no('self');
  if (userId === team.captainId) return no('alreadyCaptain');
  if (!team.members[userId]) return no('notOnTeam');
  if (team.coCaptainId === userId) return no('alreadyCoCaptain');
  const replacedId = team.coCaptainId ?? null;
  team.coCaptainId = userId;
  return { ok: true, team, replacedId };
});

// The Captain takes the Co-Captain's place away. An organizer does the same with byId null.
// They stay on the team as a player and are returned as `removedId`.
const clearCoCaptain = (id, teamId, byId) => change(id, (tournament) => {
  const team = tournament.teams[teamId];
  if (!team) return no('noTeam');
  if (byId && team.captainId !== byId) return no('notCaptain');
  if (!team.coCaptainId) return no('noCoCaptain');
  const removedId = team.coCaptainId;
  delete team.coCaptainId;
  return { ok: true, team, removedId };
});

// The team that moves off the waiting list if `teamId` goes, or null.
const nextUp = (t, teamId) => (waitingPlace(t, teamId) === 0 ? teamsInOrder(t)[t.teamCap] ?? null : null);

// Removes a team (the Captain's own, when byId is given). promoted: the team that moved off the waiting list because of it, if any.
const disbandTeam = (id, teamId, byId = null) => change(id, (t) => {
  const team = t.teams[teamId];
  if (!team) return no('noTeam');
  if (byId && team.captainId !== byId) return no('notCaptain');
  if (byId && t.bracket) return no('started');
  const promoted = nextUp(t, teamId);
  delete t.teams[teamId];
  return { ok: true, team, promoted };
});

// Who takes over a team whose Captain is gone: its Co-Captain, else the member who has been on it the longest.
// Undefined when nobody is left on the team.
function nextCaptainId(team) {
  if (team.members[team.coCaptainId]) return team.coCaptainId;
  const [longestStanding] = Object.entries(team.members)
    .sort(([, leftMember], [, rightMember]) => leftMember.at - rightMember.at);
  return longestStanding?.[0];
}

// Takes a member off their team in `t` (they left the server, or staff denied them). A Captain's team goes to its Co-Captain, else its longest-standing member,
// or is disbanded if they were alone; once the bracket is made the team is never deleted. Returns { ok, t, team, disbanded, promoted, newCaptainId } (ok: something changed).
function dropFromTeam(t, userId) {
  const out = { ok: false, t };
  for (const other of Object.values(t.teams)) if (other.invites[userId]) { delete other.invites[userId]; out.ok = true; }
  const team = teamOf(t, userId);
  if (!team) return out;
  Object.assign(out, { ok: true, team });
  delete team.members[userId];
  if (team.captainId !== userId) return out;
  const heirId = nextCaptainId(team);
  if (heirId) { team.captainId = heirId; out.newCaptainId = heirId; return out; }
  if (t.bracket) return out;
  out.promoted = nextUp(t, team.id);
  out.disbanded = true;
  delete t.teams[team.id];
  return out;
}

// A member left the server: off every team and invite here. Returns what happened, one entry per tournament they were on a team in.
async function memberLeft(guildId, userId) {
  const done = [];
  for (const { id } of await running(guildId)) {
    const result = await change(id, (t) => dropFromTeam(t, userId));
    if (result.ok && result.team) done.push(result);
  }
  return done;
}

// ---------- teams in Discord: the role, the channels, the messages ----------

const CATEGORY_ROOM = 48; // a Discord category holds 50 channels; a team needs 2

const hidden = (guild, extra = []) => [
  { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
  { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.SendMessages] },
  ...extra.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] })),
];

// A category of this tournament with room for one more team, made if there is none.
async function categoryWithRoom(guild, t) {
  for (const id of t.categoryIds ?? []) {
    const category = guild.channels.cache.get(id);
    if (category && category.children.cache.size <= CATEGORY_ROOM) return category;
  }
  const n = (t.categoryIds ?? []).length + 1;
  const category = await guild.channels.create({ name: n === 1 ? t.name : `${t.name} ${n}`, type: ChannelType.GuildCategory, permissionOverwrites: hidden(guild), reason: 'Tournament team channels' });
  await updateTournament(t.id, (saved) => { saved.categoryIds = [...(saved.categoryIds ?? []), category.id]; });
  return category;
}

// Makes a new team's role (given to its Captain) and, when the tournament has team channels, its text and voice channel. Saves their ids.
// If anything fails, what was made is removed again and the error is thrown.
async function makeTeamSpaces(guild, t, team) {
  const made = [];
  try {
    const role = await guild.roles.create({ name: team.name, mentionable: false, reason: `Tournament team (${t.name})` });
    made.push(role);
    const ids = { roleId: role.id, textId: null, voiceId: null };
    if (t.teamChannels) {
      const parent = await categoryWithRoom(guild, t);
      const permissionOverwrites = hidden(guild, [role.id, ...(await organizerRoles(guild.id)).filter((id) => guild.roles.cache.has(id))]);
      const text = await guild.channels.create({ name: team.name, type: ChannelType.GuildText, parent: parent.id, permissionOverwrites, reason: 'Tournament team' });
      made.push(text);
      const voice = await guild.channels.create({ name: team.name, type: ChannelType.GuildVoice, parent: parent.id, permissionOverwrites, reason: 'Tournament team' });
      made.push(voice);
      Object.assign(ids, { textId: text.id, voiceId: voice.id });
    }
    await guild.members.addRole({ user: team.captainId, role: role.id, reason: 'Team Captain' });
    await editTeam(t.id, team.id, (saved) => Object.assign(saved, ids));
    await syncCaptainRole(guild, [team.captainId]);
    return Object.assign(team, ids);
  } catch (error) {
    for (const thing of made) await thing.delete('Team sign-up failed').catch(() => null);
    throw error;
  }
}

async function deleteMessage(guild, channelId, messageId) {
  if (!messageId) return;
  const message = await guild.channels.cache.get(channelId)?.messages.fetch(messageId).catch(() => null);
  await message?.delete().catch(() => null);
}

// Deletes a removed team's channels, role and open invite messages.
async function removeTeamSpaces(guild, t, team) {
  for (const inv of Object.values(team.invites)) await deleteMessage(guild, t.signupChannelId, inv.messageId);
  if (team.imported) return; // its role and channels were there before the tournament: keep them
  for (const id of [team.textId, team.voiceId]) await guild.channels.cache.get(id)?.delete('Tournament team removed').catch((e) => console.error('[tournament] Channel delete failed:', e.message));
  await guild.roles.cache.get(team.roleId)?.delete('Tournament team removed').catch((e) => console.error('[tournament] Role delete failed:', e.message));
}

const takeRole = async (guild, team, userId) => (team.roleId ? guild.members.removeRole({ user: userId, role: team.roleId, reason: 'Left the team' }).catch(() => null) : null);
const giveRole = async (guild, team, userId) => (team.roleId ? guild.members.addRole({ user: userId, role: team.roleId, reason: 'Joined the team' }).catch((e) => console.error('[tournament] Role add failed:', e.message)) : null);

// The members who are the Captain of a team in a running tournament on this server.
// A Captain who came off a team that stays in the bracket with nobody on it is not one of them.
async function captainIdsOf(guildId) {
  return (await running(guildId))
    .flatMap((tournament) => Object.values(tournament.teams))
    .filter((team) => team.members[team.captainId])
    .map((team) => team.captainId);
}

const CAPTAIN_ROLE_REASON = 'Tournament Captain Role';
const takeCaptainRole = (guild, roleId, memberId) => guild.members
  .removeRole({ user: memberId, role: roleId, reason: CAPTAIN_ROLE_REASON })
  .catch(() => null);
const giveCaptainRole = (guild, roleId, memberId) => guild.members
  .addRole({ user: memberId, role: roleId, reason: CAPTAIN_ROLE_REASON })
  .catch((error) => console.error('[tournament] Captain Role add failed:', error.message));

// Makes the Captain Role match who is a Captain. Each of `memberIds` gets the role when they are the Captain
// of a team in a running tournament here, and loses it when they are not. Call it after the change is saved.
// Does nothing while the server has no Captain Role.
async function syncCaptainRole(guild, memberIds) {
  const roleId = await captainRole(guild.id);
  if (!roleId) return;
  const captainIds = new Set(await captainIdsOf(guild.id));
  for (const memberId of memberIds) {
    if (captainIds.has(memberId)) await giveCaptainRole(guild, roleId, memberId);
    else await takeCaptainRole(guild, roleId, memberId);
  }
}

// Saves the Captain Role, or turns it off with null. The Captains of running tournaments lose the old role
// and get the new one. Returns how many Captains there are.
async function changeCaptainRole(guild, roleId) {
  const oldRoleId = await captainRole(guild.id);
  const captainIds = await captainIdsOf(guild.id);
  if (oldRoleId && oldRoleId !== roleId) {
    for (const captainId of captainIds) await takeCaptainRole(guild, oldRoleId, captainId);
  }
  await setCaptainRole(guild.id, roleId);
  await syncCaptainRole(guild, captainIds);
  return captainIds.length;
}

// Renames the team's role and channels after an approved rename. An imported team's role and channels belonged to the server first: they keep their names.
async function renameTeamSpaces(guild, team) {
  if (team.imported) return;
  const things = [guild.roles.cache.get(team.roleId), guild.channels.cache.get(team.textId), guild.channels.cache.get(team.voiceId)].filter(Boolean);
  for (const thing of things) await thing.setName(team.name, 'Tournament team renamed').catch((e) => console.error('[tournament] Team rename failed:', e.message));
}

// A message as an embed: plain text, or { content } without embeds, moves into a green embed. Pings stay in `content` only when the caller adds embeds itself.
function asEmbed(message) {
  const { content, ...rest } = typeof message === 'string' ? { content: message } : message;
  if (!content || rest.embeds) return typeof message === 'string' ? { content } : { ...message };
  return { ...rest, embeds: [replyEmbed(content)] };
}

// Posts in the team's text channel (nothing when the tournament has no team channels).
const tellTeam = async (guild, team, message) =>
  guild.channels.cache.get(team.textId)?.send({ allowedMentions: { parse: ['users'] }, ...asEmbed(message) }).catch((e) => console.error('[tournament] Team message failed:', e.message)) ?? null;

// The sign-up post. A running tournament's post that someone deleted is posted again in the sign-up channel. Null when that channel is gone or the post can't be made.
// The minute sweep calls this, so a deleted post comes back within a minute. The fetch is answered from the message cache while the post is there.
async function signupMessage(guild, id) {
  const t = await getTournament(id);
  const channel = guild.channels.cache.get(t?.signupChannelId);
  if (!t?.messageId || !channel) return null;
  let gone = false;
  const message = await channel.messages.fetch(t.messageId).catch((e) => { gone = e.code === 10008; return null; }); // 10008: Unknown Message, it was deleted
  if (message || !gone || t.endedAt) return message;
  const fresh = await channel.send(signupView(t)).catch((e) => console.error('[tournament] Sign-up repost failed:', e.message));
  if (!fresh) return null;
  const saved = await change(id, (now) => { if (now.messageId !== t.messageId) return no('moved'); now.messageId = fresh.id; return { ok: true }; });
  if (!saved.ok) { await fresh.delete().catch(() => null); return null; } // moved or reposted at the same moment
  return fresh;
}

// Redraws the sign-up embed (the Teams count).
async function refreshSignup(guild, id) {
  const message = await signupMessage(guild, id);
  const t = await getTournament(id);
  await message?.edit(signupView(t)).catch((e) => console.error('[tournament] Sign-up embed edit failed:', e.message));
}

// Moves a running tournament's sign-up or review channel. A new sign-up channel gets the sign-up embed and every open invite, and the old posts go.
// Reviews already posted stay where they are: their buttons still work. Returns { ok: true, t } or { ok: false, reason }.
async function moveChannels(guild, id, { signupChannelId, reviewChannelId }) {
  const t = await getTournament(id);
  for (const channelId of [signupChannelId, reviewChannelId].filter(Boolean)) {
    if (!guild.channels.cache.get(channelId)?.permissionsFor(guild.members.me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return no('channelPerms');
  }
  const moving = signupChannelId && signupChannelId !== t.signupChannelId;
  const posted = { invites: [] }; // the new posts: the embed and [teamId, userId, messageId] per invite
  if (moving) {
    const channel = guild.channels.cache.get(signupChannelId);
    posted.embed = await channel.send(signupView(t)).catch((e) => console.error('[tournament] Sign-up post failed:', e.message));
    if (!posted.embed) return no('channelPerms');
    for (const team of Object.values(t.teams)) {
      for (const [userId, inv] of Object.entries(team.invites)) {
        const message = await channel.send(inviteView(t, team, userId, inv.sub)).catch((e) => console.error('[tournament] Invite post failed:', e.message));
        if (message) posted.invites.push([team.id, userId, message.id]);
      }
    }
  }
  const stale = []; // new invite posts whose invite was answered while they were being posted
  const result = await change(id, (now) => {
    if (reviewChannelId) now.reviewChannelId = reviewChannelId;
    if (!moving) return { ok: true, t: now };
    now.signupChannelId = signupChannelId;
    now.messageId = posted.embed.id;
    for (const [teamId, userId, messageId] of posted.invites) {
      const inv = now.teams[teamId]?.invites[userId];
      if (inv) inv.messageId = messageId;
      else stale.push(messageId);
    }
    return { ok: true, t: now };
  });
  if (!result.ok) {
    if (moving) for (const messageId of [posted.embed.id, ...posted.invites.map((x) => x[2])]) await deleteMessage(guild, signupChannelId, messageId);
    return result;
  }
  if (!moving) return result;
  for (const messageId of stale) await deleteMessage(guild, signupChannelId, messageId);
  const reposted = new Set(posted.invites.map(([teamId, userId]) => `${teamId}:${userId}`));
  await deleteMessage(guild, t.signupChannelId, t.messageId);
  for (const team of Object.values(t.teams)) {
    for (const [userId, inv] of Object.entries(team.invites)) if (reposted.has(`${team.id}:${userId}`)) await deleteMessage(guild, t.signupChannelId, inv.messageId);
  }
  return result;
}

// Everything after a team was removed from the data: its spaces, its Captain's Captain Role, the embed,
// and the team that moved up.
async function afterDisband(guild, t, team, promoted) {
  await removeTeamSpaces(guild, t, team);
  await syncCaptainRole(guild, [team.captainId]);
  await refreshSignup(guild, t.id);
  if (promoted) await note(guild, t.id, promoted.id, `A team dropped out. **${promoted.name}** is off the waiting list and in **${t.name}**.`);
}

// ---------- team messages ----------

function teamModal(t) {
  return new ModalBuilder().setCustomId(`${TEAM_MODAL_ID}:${t.id}`).setTitle('Sign Up Your Team').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('name').setLabel('Team Name').setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(MAX_TEAM_NAME).setRequired(true),
    ),
  );
}

const waitingLine = (place) => (place ? `\n\nThe tournament is full. Your team is **#${place}** on the waiting list. It moves up when a team drops out.` : '');

// The invite posted in the sign-up channel. Only the invited member can press its buttons.
function inviteView(t, team, userId, sub) {
  const id = (answer) => `${INVITE_ID}:${t.id}:${team.id}:${userId}:${answer}`;
  return {
    content: `<@${userId}>`,
    embeds: [replyEmbed(`**${team.name}** invited you to play in **${t.name}** as a ${sub ? 'Substitute' : 'Player'}.`)],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('a')).setLabel('Accept').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(id('d')).setLabel('Decline').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { users: [userId] },
  };
}

// The roster tag of a team's Captain and Co-Captain. Empty for everyone else.
function leaderTag(team, userId) {
  if (userId === team.captainId) return ', Captain';
  if (userId === team.coCaptainId) return ', Co-Captain';
  return '';
}
// The roster tag of a member who is not verified yet. Empty once an organizer approved them.
function verificationTag(member) {
  if (member.status === 'approved') return '';
  return member.verification ? ', in review' : ', not verified yet';
}

// The roster: an embed.
function rosterView(t, team) {
  const rosterLine = (userId, member) => `<@${userId}>${leaderTag(team, userId)}${verificationTag(member)}`;
  const of = (sub) => Object.entries(team.members).filter(([, m]) => Boolean(m.sub) === sub).map(([id, m]) => rosterLine(id, m));
  const invited = Object.entries(team.invites).map(([id, m]) => `<@${id}>, ${m.sub ? 'Substitute' : 'Player'}`);
  const place = waitingPlace(t, team.id);
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(team.name).setDescription(place ? `**${t.name}**\nWaiting List: **#${place}**` : `**${t.name}**`)
    .addFields({ name: `Players: ${of(false).length} / ${t.teamSize}`, value: of(false).join('\n') || 'None' });
  if (t.substitutes) embed.addFields({ name: `Substitutes: ${of(true).length} / ${t.substitutes}`, value: of(true).join('\n') || 'None' });
  if (invited.length) embed.addFields({ name: 'Invited', value: invited.join('\n') });
  return embed;
}

// The team panel: one pinned message in the team channel, redrawn on every roster change. team.log keeps the last LOG_KEEP events; the panel shows the newest LOG_SHOWN.
const LOG_KEEP = 30;
const LOG_SHOWN = 8;
const logLine = (e) => `<t:${Math.floor(e.at / 1000)}:R> ${e.text}`;

function teamPanel(t, team, now = Date.now()) {
  const place = waitingPlace(t, team.id);
  const lock = isClosed(t, now) ? 'Sign-ups are closed. Rosters are locked.' : `Rosters lock when sign-ups close, <t:${Math.floor(t.closesAt / 1000)}:R>.`;
  const embed = rosterView(t, team).setDescription([
    `Signed up for **${t.name}**. <@${team.captainId}> is the Captain.${waitingLine(place)}`,
    '',
    'Every player and Substitute has to be verified. Press **Verify** or run `/team verify`. A player gets the team role once an organizer approves them.',
    '',
    lock,
  ].join('\n'));
  const recent = (team.log ?? []).slice(-LOG_SHOWN).reverse().map(logLine);
  while (recent.join('\n').length > 1024) recent.pop();
  if (recent.length) embed.addFields({ name: 'Recent Activity', value: recent.join('\n') });
  embed.addFields(
    { name: 'Captain Commands', value: '`/team invite` invites a Player or a Substitute.\n`/team remove` takes a player off the team or takes an invite back.\n`/team transfer` hands the team to another player.\n`/team disband` removes the team from the tournament.' },
    { name: 'Everyone', value: '`/team roster` shows the team.\n`/team leave` leaves the team.' },
  );
  const row = verifyButton(t.id).addComponents(new ButtonBuilder().setCustomId(`${HISTORY_ID}:${t.id}:${team.id}`).setLabel('History').setStyle(ButtonStyle.Secondary));
  return { content: '', embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// The team's whole saved log, for the History button.
function historyView(team) {
  const lines = [...(team.log ?? [])].reverse().map(logLine);
  while (lines.join('\n').length > 4000) lines.pop();
  return new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`${team.name} History`).setDescription(lines.join('\n') || 'Nothing has happened yet.');
}

// The team's panel message: the saved one, else the old welcome message (the Bot's first post with a Verify button), else null.
async function findPanel(channel, team) {
  if (team.panelId) {
    const saved = await channel.messages.fetch(team.panelId).catch(() => null);
    if (saved) return saved;
  }
  const first = await channel.messages.fetch({ after: channel.id, limit: 20 }).catch(() => null);
  return first?.filter((m) => m.author.id === channel.client.user.id && m.components[0]?.components.some((c) => c.customId?.startsWith(`${VERIFY_ID}:`)))
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp).first() ?? null;
}

// Redraws the team panel in the team channel, or posts and pins it when there is none. Nothing when the team has no channel.
// ponytail: two events at the same moment on a team with no panel yet can post two; add a per-team lock if that shows up.
async function refreshPanel(guild, id, teamId) {
  const t = await getTournament(id);
  const team = t?.teams[teamId];
  const channel = guild.channels.cache.get(team?.textId);
  if (!channel) return;
  const view = teamPanel(t, team);
  let message = await findPanel(channel, team);
  if (message) await message.edit(view).catch((e) => console.error('[tournament] Team panel edit failed:', e.message));
  else message = await channel.send(view).catch((e) => console.error('[tournament] Team panel post failed:', e.message));
  if (!message) return;
  if (team.panelId !== message.id) await editTeam(id, teamId, (saved) => { saved.panelId = message.id; });
  if (message.pinned) return;
  await message.pin('Team panel').catch((e) => console.error('[tournament] Team panel pin failed:', e.message));
  const notice = (await channel.messages.fetch({ limit: 5 }).catch(() => null))?.find((m) => m.type === MessageType.ChannelPinnedMessage && m.reference?.messageId === message.id);
  await notice?.delete().catch(() => null);
}

// Adds a line to the team's log and redraws its panel. The roster events go here; nothing new is posted in the team channel.
async function note(guild, id, teamId, text, now = Date.now()) {
  await editTeam(id, teamId, (team) => { team.log = [...(team.log ?? []), { at: now, text }].slice(-LOG_KEEP); });
  return refreshPanel(guild, id, teamId);
}

module.exports = {
  FORMATS,
  SEEDINGS,
  DEFAULT_PING_MINUTES,
  MAX_NAME,
  SIGNUP_ID,
  WHY_NOT,
  organizerRoles,
  setOrganizerRole,
  verifiedRole,
  setVerifiedRole,
  captainRole,
  changeCaptainRole,
  syncCaptainRole,
  ORGANIZERS_ONLY,
  isOrganizer,
  parseTime,
  createTournament,
  getTournament,
  updateTournament,
  deleteTournament,
  rankLimitText,
  teamSizeText,
  signupView,
  MAX_TEAM_NAME,
  TEAM_MODAL_ID,
  INVITE_ID,
  DISBAND_ID,
  TEAM_WHY_NOT,
  running,
  allRunning,
  isClosed,
  teamOf,
  teamsInOrder,
  waitingPlace,
  addTeam,
  importTeam,
  editTeam,
  askRename,
  answerRename,
  renameTeamSpaces,
  invite,
  answerInvite,
  removeMember,
  leaveTeam,
  transferTeam,
  setCoCaptain,
  clearCoCaptain,
  isTeamLeader,
  leaderMentions,
  coCaptainPickedText,
  coCaptainRemovedText,
  disbandTeam,
  memberLeft,
  change,
  no,
  dropFromTeam,
  nextUp,
  count,
  makeTeamSpaces,
  hidden,
  categoryWithRoom,
  removeTeamSpaces,
  deleteMessage,
  takeRole,
  giveRole,
  tellTeam,
  signupMessage,
  refreshSignup,
  moveChannels,
  afterDisband,
  teamModal,
  inviteView,
  rosterView,
  HISTORY_ID,
  teamPanel,
  historyView,
  refreshPanel,
  note,
  asEmbed,
};
