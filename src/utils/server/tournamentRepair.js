// /tournament repair: a three step wizard. Step 1 scans a tournament and shows what is broken, step 2 lists what it will change, step 3 fixes it and shows what worked.
// It fixes team roles, team channels and their access, who holds the team role, the Verified Role check, and invite posts that are gone. It never adds or removes a player and never deletes anything:
// players who left the server, channels that belong to no team, empty categories and roles on imported teams are only reported.
// Buttons: components/tournament.js. The command: commands/general/tournament.js. Teams and their spaces: tournaments.js. The Verified Role check: tournamentPlay.js.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const T = require('./tournaments');
const P = require('./tournamentPlay');
const { BRAND_COLOR } = require('../../config');

const REPAIR_ID = 'tournament_repair'; // custom id: tournament_repair:<tournament id>:<user id>:<team id or 0>:<c continue|b back|f fix|x cancel|d done>
const MAX_TEAM_FIELDS = 18; // an embed holds 25 fields, and the four counts and the Left For You field take some
const MAX_FIELD = 1000; // a field holds 1024 characters
const REASON = 'Tournament repair';

const list = (ids) => {
  const m = ids.map((id) => `<@${id}>`);
  return m.length < 2 ? m.join('') : `${m.slice(0, -1).join(', ')} and ${m.at(-1)}`;
};
const are = (ids) => (ids.length === 1 ? 'is' : 'are');
const s = (ids) => (ids.length === 1 ? 's' : '');
const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));

// Every member, over REST. guild.members.fetch() asks the gateway, which allows only a few of those requests, and the bot makes them on startup too.
async function loadMembers(guild) {
  let after = '0';
  for (;;) {
    const page = await guild.members.list({ limit: 1000, after });
    if (page.size < 1000) return;
    after = [...page.keys()].reduce((a, b) => (BigInt(b) > BigInt(a) ? b : a));
  }
}

// Can the team role and every organizer role see this channel, and nobody else?
const accessWrong = (guild, channel, roleIds) => {
  const overwrites = channel.permissionOverwrites.cache;
  if (!overwrites.get(guild.id)?.deny.has(PermissionFlagsBits.ViewChannel)) return true;
  return roleIds.some((id) => !id || !overwrites.get(id)?.allow.has(PermissionFlagsBits.ViewChannel));
};

// Looks at a tournament, changes nothing. teamId: only that team. Returns null when the tournament is over.
// { t, teams: [{ team, steps: [{ kind, problem, plan, ids?, fail }] }], reportOnly: [line], counts }
async function scan(guild, id, teamId = null) {
  const t = await T.getTournament(id);
  if (!t || t.endedAt) return null;
  await Promise.all([guild.roles.fetch(), guild.channels.fetch(), loadMembers(guild)]);
  const organizers = (await T.organizerRoles(guild.id)).filter((roleId) => guild.roles.cache.has(roleId));
  const verifiedId = await T.verifiedRole(guild.id);
  const signup = guild.channels.cache.get(t.signupChannelId);
  const counts = { teams: 0, players: 0, channels: 0, roles: 0 };
  const out = { t, teams: [], reportOnly: [], counts };

  for (const team of T.teamsInOrder(t).filter((x) => !teamId || x.id === teamId)) {
    const steps = [];
    const role = guild.roles.cache.get(team.roleId);
    const text = guild.channels.cache.get(team.textId);
    const voice = guild.channels.cache.get(team.voiceId);
    counts.teams++;
    counts.players += Object.keys(team.members).length;
    counts.roles += role ? 1 : 0;
    counts.channels += (text ? 1 : 0) + (voice ? 1 : 0);

    if (!role) steps.push({ kind: 'role', problem: 'The team role is gone.', plan: 'Make the team role again.', fail: 'make the team role' });
    if (t.teamChannels && !team.imported) {
      if (!text) steps.push({ kind: 'text', problem: 'The text channel is gone.', plan: 'Make the text channel again, private to the team and the organizers.', fail: 'make the text channel' });
      if (!voice) steps.push({ kind: 'voice', problem: 'The voice channel is gone.', plan: 'Make the voice channel again, with the same access as the text channel.', fail: 'make the voice channel' });
      const wrong = [text, voice].filter((channel) => channel && accessWrong(guild, channel, [team.roleId, ...organizers]));
      if (wrong.length) steps.push({ kind: 'perms', problem: 'The channel access is wrong.', plan: 'Set the channel access so only the team and the organizers see it.', fail: 'fix the channel access' });
    }

    const everyone = [...new Set([...Object.keys(team.members), team.captainId])];
    const here = everyone.filter((id) => guild.members.cache.has(id));
    const left = Object.keys(team.members).filter((id) => !guild.members.cache.has(id));
    if (left.length) out.reportOnly.push(`${list(left)} left the server and ${are(left)} still on **${team.name}**. Use \`/tournament roster-remove\`.`);

    const missing = here.filter((id) => !role || !guild.members.cache.get(id).roles.cache.has(role.id));
    if (missing.length) steps.push({ kind: 'give', ids: missing, problem: `${list(missing)} ${are(missing)} missing the team role.`, plan: `Give ${list(missing)} the team role.`, fail: 'give the team role' });

    const extra = role ? role.members.filter((m) => !m.user.bot && !team.members[m.id] && m.id !== team.captainId).map((m) => m.id) : [];
    if (extra.length && team.imported) out.reportOnly.push(`${list(extra)} hold${s(extra)} the **${team.name}** role without being on its roster. It is an imported role, so I leave it.`);
    else if (extra.length) steps.push({ kind: 'take', ids: extra, problem: `${list(extra)} hold${s(extra)} the team role without being on the roster.`, plan: `Take the team role from ${list(extra)}.`, fail: 'take the team role' });

    const unverified = verifiedId ? here.filter((id) => team.members[id] && team.members[id].status !== 'approved' && guild.members.cache.get(id).roles.cache.has(verifiedId)) : [];
    if (unverified.length) steps.push({ kind: 'verify', ids: unverified, problem: `${list(unverified)} ${are(unverified)} Not Verified Yet but hold${s(unverified)} the Verified Role.`, plan: `Approve ${list(unverified)} through the Verified Role.`, fail: 'verify them' });

    const noRole = verifiedId && guild.roles.cache.has(verifiedId) ? here.filter((id) => team.members[id]?.status === 'approved' && !guild.members.cache.get(id).roles.cache.has(verifiedId)) : [];
    if (noRole.length) steps.push({ kind: 'verifiedRole', ids: noRole, problem: `${list(noRole)} ${noRole.length === 1 ? 'is' : 'are'} verified but ${noRole.length === 1 ? 'does' : 'do'} not hold the Verified Role.`, plan: `Give ${list(noRole)} the Verified Role.`, fail: 'give the Verified Role' });

    const gone = [];
    if (signup) {
      for (const [userId, inv] of Object.entries(team.invites)) {
        if (!guild.members.cache.has(userId)) continue;
        const message = inv.messageId ? await signup.messages.fetch(inv.messageId).catch(() => null) : null;
        if (!message) gone.push(userId);
      }
    }
    if (gone.length) steps.push({ kind: 'invite', ids: gone, problem: `The invite for ${list(gone)} has no post in the sign-up channel.`, plan: `Post the invite for ${list(gone)} again so Accept and Decline work.`, fail: 'post the invite again' });

    out.teams.push({ team, steps });
  }

  if (!teamId) {
    const known = new Set(Object.values(t.teams).flatMap((x) => [x.textId, x.voiceId]));
    const orphans = [];
    const empty = [];
    for (const categoryId of t.categoryIds ?? []) {
      const category = guild.channels.cache.get(categoryId);
      if (!category) continue;
      if (!category.children.cache.size) empty.push(category.id);
      for (const child of category.children.cache.values()) if (!known.has(child.id)) orphans.push(child.id);
    }
    if (orphans.length) out.reportOnly.push(`**${orphans.length}** channels in the tournament category belong to no team: ${orphans.map((id) => `<#${id}>`).join(', ')}.`);
    if (empty.length) out.reportOnly.push(`**${empty.length}** tournament categories are empty: ${empty.map((id) => `<#${id}>`).join(', ')}.`);
  }
  return out;
}

const stepsOf = (found) => found.teams.flatMap(({ team, steps }) => steps.map((step) => ({ team, step })));

// ---------- the screens ----------

const buttons = (t, userId, teamId, list) => new ActionRowBuilder().addComponents(list.map(([answer, label, style]) =>
  new ButtonBuilder().setCustomId(`${REPAIR_ID}:${t.id}:${userId}:${teamId ?? 0}:${answer}`).setLabel(label).setStyle(style)));

// Lines as bullets that fit a field, with a count of what did not fit.
function bullets(lines) {
  const out = [];
  let used = 0;
  for (const line of lines) {
    const text = `• ${line}`;
    if (used + text.length > MAX_FIELD) { out.push(`...and **${lines.length - out.length}** more.`); break; }
    out.push(text);
    used += text.length + 1;
  }
  return out.join('\n');
}

const wizardEmbed = (step, description) => new EmbedBuilder().setColor(BRAND_COLOR).setTitle('Repair Wizard').setDescription(description).setFooter({ text: step });
const screen = (embed, components = []) => ({ embeds: [embed], components, allowedMentions: { parse: [] } });
const plain = (text) => screen(new EmbedBuilder().setColor(BRAND_COLOR).setDescription(text));
const plural = (n, word, many = `${word}s`) => `**${n}** ${n === 1 ? word : many}`;

// One field per team, the first MAX_TEAM_FIELDS of them. groups: [{ name, lines }]
function teamFields(groups) {
  const fields = groups.slice(0, MAX_TEAM_FIELDS).map(({ name, lines }) => ({ name: name.slice(0, 256), value: bullets(lines) }));
  if (groups.length > MAX_TEAM_FIELDS) fields.push({ name: 'More Teams', value: `**${groups.length - MAX_TEAM_FIELDS}** more teams are listed once these are fixed. Run the wizard again.` });
  return fields;
}
const countFields = ({ counts: c }) => [
  { name: 'Teams', value: `**${c.teams}**`, inline: true },
  { name: 'Players', value: `**${c.players}**`, inline: true },
  { name: 'Channels', value: `**${c.channels}**`, inline: true },
  { name: 'Roles', value: `**${c.roles}**`, inline: true },
];
const leftForYou = (found) => (found.reportOnly.length ? [{ name: 'Left For You', value: `I never change these.\n${bullets(found.reportOnly)}` }] : []);
const problemGroups = (found) => found.teams.filter((x) => x.steps.length).map(({ team, steps }) => ({ name: team.name, lines: steps.map((x) => x.problem) }));

// Step 1: what the scan found.
function scanScreen(found, userId, teamId) {
  const { t } = found;
  const all = stepsOf(found);
  if (!all.length) {
    const embed = wizardEmbed('Scan Complete', `**Nothing Is Broken In ${t.name}.** Every team has its role, its channels and the right people holding them.`).addFields([...countFields(found), ...leftForYou(found)]);
    return screen(embed, [buttons(t, userId, teamId, [['d', 'Done', ButtonStyle.Secondary]])]);
  }
  const embed = wizardEmbed('Step 1 Of 3: Scan', `The scan of **${t.name}** found ${plural(all.length, 'issue')}.`).addFields([...countFields(found), ...teamFields(problemGroups(found)), ...leftForYou(found)]);
  return screen(embed, [buttons(t, userId, teamId, [['c', 'Continue', ButtonStyle.Primary], ['x', 'Cancel', ButtonStyle.Secondary]])]);
}

// Step 2: what it will change. Nothing has happened yet.
function planScreen(found, userId, teamId) {
  const { t } = found;
  const groups = found.teams.filter((x) => x.steps.length).map(({ team, steps }) => ({ name: team.name, lines: steps.map((x) => x.plan) }));
  const never = { name: "What I Won't Do", value: 'I never add or remove a player, delete anything, or touch the bracket. Each team that changes gets one line in its own team channel.' };
  const embed = wizardEmbed('Step 2 Of 3: Review', `Nothing has changed yet. These are the ${plural(stepsOf(found).length, 'change')} I will make in **${t.name}**.`).addFields([...teamFields(groups), never]);
  return screen(embed, [buttons(t, userId, teamId, [['f', 'Fix Everything', ButtonStyle.Success], ['b', 'Back', ButtonStyle.Secondary], ['x', 'Cancel', ButtonStyle.Secondary]])]);
}

// What a team's fixed steps say. `gives` is how the team role reads: 'got the team role' to the organizer, 'have the team role again' in the team channel.
function sayDone(steps, gives) {
  const done = steps.filter((x) => x.ok);
  const byKind = (kind) => done.find((x) => x.kind === kind);
  const give = byKind('give');
  const verify = byKind('verify');
  const merged = give && verify && sameIds(give.done, verify.done);
  const parts = [];
  for (const x of done) {
    if (x.kind === 'role') parts.push('The team role is made again.');
    else if (x.kind === 'text') parts.push('The text channel is made again.');
    else if (x.kind === 'voice') parts.push('The voice channel is made again.');
    else if (x.kind === 'perms') parts.push('The channel access is fixed.');
    else if (x.kind === 'give') parts.push(`${list(x.done)} ${merged ? `${gives} and ${are(x.done)} verified` : gives}.`);
    else if (x.kind === 'take') parts.push(`${list(x.done)} no longer hold${s(x.done)} the team role.`);
    else if (x.kind === 'verify' && !merged) parts.push(`${list(x.done)} ${are(x.done)} verified by the Verified Role.`);
    else if (x.kind === 'verifiedRole') parts.push(`${list(x.done)} got the Verified Role.`);
    else if (x.kind === 'invite') parts.push(`The invite for ${list(x.done)} is posted again.`);
  }
  return parts;
}

// Step 3: what worked.
function doneScreen(result, userId, teamId) {
  const { t, worked, total, groups, found } = result;
  const embed = wizardEmbed('Step 3 Of 3: Done', `**${worked}** of ${plural(total, 'fix', 'fixes')} worked in **${t.name}**.`).addFields([...teamFields(groups), ...leftForYou(found)]);
  return screen(embed, [buttons(t, userId, teamId, [['d', 'Done', ButtonStyle.Secondary]])]);
}

// ---------- fixing ----------

// One fix. Throws when Discord refuses it. `state` carries the team's role id and what is made on the way.
async function runStep(guild, id, team, step, state, organizers) {
  const extra = () => [state.roleId, ...organizers];
  if (step.kind === 'role') {
    const role = await guild.roles.create({ name: team.name, mentionable: false, reason: REASON });
    await T.editTeam(id, team.id, (saved) => { saved.roleId = role.id; });
    state.roleId = role.id;
  } else if (step.kind === 'text' || step.kind === 'voice') {
    const parent = await T.categoryWithRoom(guild, await T.getTournament(id));
    const channel = await guild.channels.create({ name: team.name, type: step.kind === 'text' ? ChannelType.GuildText : ChannelType.GuildVoice, parent: parent.id, permissionOverwrites: T.hidden(guild, extra()), reason: REASON });
    await T.editTeam(id, team.id, (saved) => { saved[step.kind === 'text' ? 'textId' : 'voiceId'] = channel.id; });
  } else if (step.kind === 'perms') {
    const now = (await T.getTournament(id)).teams[team.id];
    for (const channelId of [now.textId, now.voiceId]) await guild.channels.cache.get(channelId)?.permissionOverwrites.set(T.hidden(guild, extra()), REASON);
  } else if (step.kind === 'verify') {
    step.done = await P.autoVerify(guild, await T.getTournament(id), step.ids);
    if (!step.done.length) throw new Error('nobody was verified');
  } else {
    // give, take, verifiedRole, invite: one by one, so one failure does not stop the others
    step.done = [];
    let last;
    const t = await T.getTournament(id);
    const verifiedId = await T.verifiedRole(guild.id);
    const signup = guild.channels.cache.get(t.signupChannelId);
    for (const userId of step.ids) {
      try {
        if (step.kind === 'give') await guild.members.addRole({ user: userId, role: state.roleId, reason: REASON });
        else if (step.kind === 'verifiedRole') await guild.members.addRole({ user: userId, role: verifiedId, reason: REASON });
        else if (step.kind === 'take') await guild.members.removeRole({ user: userId, role: state.roleId, reason: REASON });
        else {
          const inv = t.teams[team.id]?.invites[userId];
          const message = inv && await signup.send(T.inviteView(t, t.teams[team.id], userId, inv.sub));
          if (message) await T.editTeam(id, team.id, (saved) => { if (saved.invites[userId]) saved.invites[userId].messageId = message.id; });
        }
        step.done.push(userId);
      } catch (error) {
        last = error;
      }
    }
    if (!step.done.length) throw last ?? new Error('nothing to do');
  }
}

const NEEDS_ROLE = new Set(['text', 'voice', 'perms', 'give', 'take']);
const WHY = {
  role: 'I need Manage Roles.', give: 'I need Manage Roles, and my role has to be above the team role.', take: 'I need Manage Roles, and my role has to be above the team role.',
  verifiedRole: 'I need Manage Roles, and my role has to be above the Verified Role.',
  text: 'I need Manage Channels.', voice: 'I need Manage Channels.', perms: 'I need Manage Channels.', invite: 'I need to send messages in the sign-up channel.',
};
const reason = (kind, error) => ([50013, 50001].includes(error.code) ? WHY[kind] : 'The console has the error. Run it again.');

// Scans again, so it acts on what is true now, and fixes it. Returns { t, worked, total, groups, found } or null when the tournament is over.
async function fix(guild, id, teamId = null) {
  const found = await scan(guild, id, teamId);
  if (!found) return null;
  const organizers = (await T.organizerRoles(guild.id)).filter((roleId) => guild.roles.cache.has(roleId));
  const groups = [];
  let worked = 0;
  let total = 0;
  for (const { team, steps } of found.teams) {
    if (!steps.length) continue;
    const state = { roleId: team.roleId };
    const bad = [];
    for (const step of steps) {
      total++;
      try {
        if (NEEDS_ROLE.has(step.kind) && !state.roleId) throw Object.assign(new Error('no role'), { code: 'norole' });
        await runStep(guild, id, team, step, state, organizers);
        step.ok = true;
        worked++;
      } catch (error) {
        step.ok = false;
        if (error.code !== 'norole') console.error(`[tournament] Repair of ${team.name} (${step.kind}) failed:`, error.message);
        bad.push(`Failed: I could not ${step.fail}. ${error.code === 'norole' ? 'It needs the team role first.' : reason(step.kind, error)}`);
      }
    }
    const said = sayDone(steps, 'got the team role');
    if (said.length) {
      const fresh = (await T.getTournament(id))?.teams[team.id];
      if (fresh) {
        const inTeam = sayDone(steps, 'have the team role again');
        const channelIsNew = steps.some((x) => x.ok && x.kind === 'text') ? ['This channel is new.'] : [];
        await T.tellTeam(guild, fresh, `An organizer repaired the team. ${[...channelIsNew, ...inTeam.filter((x) => x !== 'The text channel is made again.')].join(' ')}`);
        await T.note(guild, id, team.id, 'An organizer repaired the team.');
      }
    }
    groups.push({ name: team.name, lines: [...said, ...bad] });
  }
  return { t: found.t, worked, total, groups, found: await scan(guild, id, teamId) ?? found };
}

// The command and its buttons call this. answer: undefined starts the wizard, 'c' goes to step 2, 'b' back to step 1, 'f' fixes.
async function wizard(guild, id, teamId, userId, answer) {
  const gone = plain(T.TEAM_WHY_NOT.gone);
  if (answer === 'f') {
    const result = await fix(guild, id, teamId);
    if (!result) return gone;
    return result.total ? doneScreen(result, userId, teamId) : scanScreen(result.found, userId, teamId);
  }
  const found = await scan(guild, id, teamId);
  if (!found) return gone;
  return answer === 'c' && stepsOf(found).length ? planScreen(found, userId, teamId) : scanScreen(found, userId, teamId);
}

module.exports = { REPAIR_ID, wizard };
