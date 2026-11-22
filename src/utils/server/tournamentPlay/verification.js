// Tournament step 3: verifying a team's players.
const T = require('../tournaments');
const V = require('../verification');
const { WHY_NOT, tellOrganizers } = require('./teams');

// ---------- step 3: verification ----------

// Another member of `t` who already verified with this Steam account, or null.
const usedByOf = (t, userId, steamId) => Object.values(t.teams).flatMap((x) => Object.entries(x.members)).find(([id, m]) => id !== userId && m.verification?.steamId === steamId)?.[0] ?? null;
// Saves a member's lookup and posts its review for staff. Returns { ok, flags } or { ok: false, reason }.
async function submitVerification(guild, t, userId, report) {
  const team = T.teamOf(t, userId);
  if (!team) return T.no('notOnTeam');
  if (team.members[userId].status === 'approved') return T.no('notPending');
  const flags = V.flagsOf(t, report, usedByOf(t, userId, report.steamId));
  const message = await tellOrganizers(guild, t, V.reviewView(guild, t, team, userId, report, flags));
  if (!message) return T.no('noReview');
  const old = team.members[userId].verification;
  const saved = await T.change(t.id, (now) => {
    const member = T.teamOf(now, userId)?.members[userId];
    if (!member || member.status === 'approved') return T.no('notPending');
    member.verification = { steamId: report.steamId, badge: report.badge, rank: report.rank, messageId: message.id, channelId: message.channelId, at: Date.now(), report, flags };
    return { ok: true };
  });
  if (!saved.ok) { await message.delete().catch(() => null); return saved; }
  // channelId: the review channel may have moved since
  await T.deleteMessage(guild, old?.channelId ?? t.reviewChannelId, old?.messageId);
  await T.note(guild, t.id, team.id, `<@${userId}> sent their Steam account for review.`);
  return { ok: true, flags };
}
WHY_NOT.noReview = 'I could not post your review for the organizers. Tell an organizer.';
// A review button: 'approved' gives the role, 'investigating' only marks the review. Returns { ok, t, team,
// member } or a reason.
const decide = (id, teamId, userId, kind, byId) => T.change(id, (t) => {
  const team = t.teams[teamId];
  const member = team?.members[userId];
  if (!member?.verification || member.status === 'approved') return T.no('notPending');
  member.verification.decision = { kind, by: byId };
  if (kind === 'approved') member.status = 'approved';
  return { ok: true, t, team, member };
});
// Retry on a review: a new lookup of the same account replaces the old one. A Needs Investigation mark stays.
// Returns { ok, t, team, member } or a reason.
const refreshVerification = (id, teamId, userId, report) => T.change(id, (t) => {
  const team = t.teams[teamId];
  const member = team?.members[userId];
  if (!member?.verification || member.status === 'approved') return T.no('notPending');
  Object.assign(member.verification, { badge: report.badge, rank: report.rank, report, flags: V.flagsOf(t, report, usedByOf(t, userId, report.steamId)) });
  return { ok: true, t, team, member };
});
// The Verified Role: these players are approved at once when they have it, and a review they had waiting is
// deleted. Returns the ids it verified.
async function autoVerify(guild, t, userIds) {
  const roleId = await T.verifiedRole(guild.id);
  if (!roleId) return [];
  const holders = [];
  for (const id of userIds) if ((await guild.members.fetch(id).catch(() => null))?.roles.cache.has(roleId)) holders.push(id);
  if (!holders.length) return [];
  const done = [];
  const saved = await T.change(t.id, (now) => {
    done.length = 0;
    for (const id of holders) {
      const team = T.teamOf(now, id);
      const member = team?.members[id];
      if (!member || member.status === 'approved') continue;
      done.push({ id, teamId: team.id, old: member.verification });
      member.status = 'approved';
      member.verifiedByRole = true;
    }
    return done.length ? { ok: true } : T.no('notPending');
  });
  if (!saved.ok) return [];
  for (const { id, teamId, old } of done) {
    await T.deleteMessage(guild, old?.channelId ?? t.reviewChannelId, old?.messageId);
    await T.note(guild, t.id, teamId, `<@${id}> is verified by the <@&${roleId}> role.`);
  }
  return done.map((d) => d.id);
}
// An approved player gets the Verified Role, when the server has one.
async function giveVerifiedRole(guild, userId) {
  const roleId = await T.verifiedRole(guild.id);
  if (roleId) await guild.members.addRole({ user: userId, role: roleId, reason: 'Verified for tournaments' }).catch((e) => console.error('[tournament] Verified Role add failed:', e.message));
}
// An organizer verifies a player without a Steam link, for a player whose link won't resolve.
// A review they already had waiting is marked approved too. Returns { ok, t, team, member, decision } or a reason.
const verifyManually = (id, userId, byId) => T.change(id, (t) => {
  const team = T.teamOf(t, userId);
  const member = team?.members[userId];
  if (!member) return T.no('notOnAnyTeam');
  if (member.status === 'approved') return T.no('alreadyVerified');
  const decision = { kind: 'approved', by: byId };
  member.status = 'approved';
  if (member.verification) member.verification.decision = decision;
  return { ok: true, t, team, member, decision };
});
WHY_NOT.notOnAnyTeam = 'That member is not on a team in this tournament.';
WHY_NOT.alreadyVerified = 'That member is already verified.';
// Deny: the player comes off the team. Returns dropFromTeam's result plus the `member` as they were.
const deny = (id, teamId, userId, byId, reason) => T.change(id, (t) => {
  const member = t.teams[teamId]?.members[userId];
  if (!member?.verification || member.status === 'approved') return T.no('notPending');
  const was = structuredClone(member);
  was.verification.decision = { kind: 'denied', by: byId, reason };
  const teamWas = structuredClone(t.teams[teamId]);
  return { ...T.dropFromTeam(t, userId), member: was, teamWas };
});
// The review message as it reads after a decision.
const reviewAfter = (guild, t, team, userId, member) => V.reviewView(guild, t, team, userId, member.verification.report, member.verification.flags, member.verification.decision);
// The server's audit log (when it has one: /audit-log-config channel) gets every decision.
async function auditDecision(guild, t, team, userId, decision) {
  const audit = require('../../audit/auditLog');
  const what = { approved: 'Approved', denied: 'Denied', investigating: 'Needs Investigation' }[decision.kind];
  const embed = audit.entryEmbed({
    color: decision.kind === 'approved' ? audit.COLOR.add : decision.kind === 'denied' ? audit.COLOR.remove : audit.COLOR.edit,
    title: `Tournament Verification ${what}`,
    fields: [
      { name: 'Staff', value: `<@${decision.by}>`, inline: true },
      { name: 'Player', value: `<@${userId}>`, inline: true },
      { name: 'Team', value: `${team.name}, ${t.name}`, inline: true },
      ...(decision.reason ? [{ name: 'Reason', value: decision.reason }] : []),
    ],
  });
  await audit.log(guild, 'staff-edit', embed, { userIds: [decision.by, userId] }).catch((e) => console.error('[tournament] Audit log failed:', e.message));
}

module.exports = {
  submitVerification, decide, refreshVerification, autoVerify, giveVerifiedRole, verifyManually, deny,
  reviewAfter, auditDecision,
};
