// When staff set or switch the Verified Role in /tournament-config, this asks what to do about the tournaments that are running:
// give the new role to the players already verified, and, on a switch, keep, take off or delete the old role.
// Players who already hold the new role are verified at once, without asking. The buttons are in components/tournament.js.
// The Verified Role itself: tournaments.js (verifiedRole) and tournamentPlay.js (autoVerify).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const T = require('./tournaments');
const P = require('./tournamentPlay');
const { BRAND_COLOR } = require('../../config');

const SWITCH_ID = 'tournament_vrole'; // custom id: tournament_vrole:<user id>:<new role id>:<old role id or 0>:<players given the new role>:<g give|s skip|k keep|t take off|d delete|y confirm delete|b back>
const REASON = 'Verified Role changed';

const plural = (n, word) => `**${n}** ${word}${n === 1 ? '' : 's'}`;
const screen = (embed, components = []) => ({ embeds: [embed], components, allowedMentions: { parse: [] } });
const embed = (title, description, fields = []) => new EmbedBuilder().setColor(BRAND_COLOR).setTitle(title).setDescription(description).addFields(fields);

// Everyone on a team in a running tournament here, as ids. verifiedOnly: only the players staff or a role have approved.
function participants(tournaments, verifiedOnly) {
  const ids = new Set();
  for (const t of tournaments) for (const team of Object.values(t.teams)) for (const [id, m] of Object.entries(team.members)) if (!verifiedOnly || m.status === 'approved') ids.add(id);
  return [...ids];
}

const fetchMember = (guild, id) => guild.members.fetch(id).catch(() => null);

// Pending players who already hold the Verified Role are verified, in every running tournament. Returns how many.
async function verifyHolders(guild) {
  let count = 0;
  for (const t of await T.running(guild.id)) {
    const pending = Object.values(t.teams).flatMap((team) => Object.entries(team.members).filter(([, m]) => m.status !== 'approved').map(([id]) => id));
    count += (await P.autoVerify(guild, t, pending)).length;
  }
  return count;
}

// The verified players who do not hold `roleId` yet.
async function lacking(guild, roleId) {
  const out = [];
  for (const id of participants(await T.running(guild.id), true)) {
    const member = await fetchMember(guild, id);
    if (member && !member.roles.cache.has(roleId)) out.push(id);
  }
  return out;
}

const buttons = (userId, newId, oldId, given, list) => new ActionRowBuilder().addComponents(list.map(([answer, label, style]) =>
  new ButtonBuilder().setCustomId(`${SWITCH_ID}:${userId}:${newId}:${oldId ?? 0}:${given}:${answer}`).setLabel(label).setStyle(style)));

const changed = (newId, oldId) => (oldId ? `<@&${oldId}> is replaced by <@&${newId}> as the Verified Role.` : `<@&${newId}> is the Verified Role.`);

// The first screen, right after the role was set. Skips a question that has no one to ask about.
async function start(guild, newId, oldId, userId) {
  const already = await verifyHolders(guild);
  const holders = already ? `\n${plural(already, 'player')} ${already === 1 ? 'was' : 'were'} verified because they already hold it.` : '';
  const need = await lacking(guild, newId);
  if (need.length) {
    const ask = { name: 'New Role', value: `Give <@&${newId}> to the ${plural(need.length, 'verified player')} in running tournaments who do not hold it?` };
    return screen(embed('Verified Role Changed', `${changed(newId, oldId)}${holders}`, [ask]), [buttons(userId, newId, oldId, 0, [['g', 'Give It To Them', ButtonStyle.Success], ['s', 'Skip', ButtonStyle.Secondary]])]);
  }
  return oldId ? askOld(userId, newId, oldId, 0, `${changed(newId, oldId)}${holders}`) : summary(userId, newId, oldId, 0, [], `${changed(newId, oldId)}${holders}`);
}

const askOld = (userId, newId, oldId, given, description = null) => screen(
  embed('Verified Role Changed', description ?? changed(newId, oldId), [{ name: 'Old Role', value: `What should happen to <@&${oldId}>?` }]),
  [buttons(userId, newId, oldId, given, [['k', 'Keep It', ButtonStyle.Secondary], ['t', 'Take It Off Participants', ButtonStyle.Primary], ['d', 'Delete It', ButtonStyle.Danger]])]);

const confirmDelete = (userId, newId, oldId, given) => screen(
  embed('Verified Role Changed', changed(newId, oldId), [{ name: 'Delete The Old Role', value: `Delete <@&${oldId}> from the server? Everyone who holds it loses it, also people who are not in a tournament. This can't be undone.` }]),
  [buttons(userId, newId, oldId, given, [['y', 'Delete Role', ButtonStyle.Danger], ['b', 'Back', ButtonStyle.Secondary]])]);

function summary(userId, newId, oldId, given, lines, head = null) {
  const out = [...(given ? [`${plural(given, 'player')} got <@&${newId}>.`] : []), ...lines];
  return screen(embed('Verified Role Updated', [head, ...out].filter(Boolean).join('\n') || changed(newId, oldId)));
}

// Gives `roleId` to these members one by one. Returns how many got it, and the last error.
async function give(guild, ids, roleId) {
  let done = 0;
  let error = null;
  for (const id of ids) {
    try { await guild.members.addRole({ user: id, role: roleId, reason: REASON }); done++; } catch (e) { error = e; }
  }
  return { done, error };
}

// A button on those screens. Returns the next screen.
async function answer(guild, userId, newId, oldId, given, choice) {
  oldId = oldId === '0' ? null : oldId;
  given = Number(given);
  const oldRole = oldId ? guild.roles.cache.get(oldId) : null;
  const oldName = oldRole ? `**${oldRole.name}**` : 'The old role';
  if (choice === 'g' || choice === 's') {
    const failed = [];
    if (choice === 'g') {
      const result = await give(guild, await lacking(guild, newId), newId);
      given = result.done;
      if (result.error) failed.push(`Some players did not get <@&${newId}>. I need Manage Roles, and my role has to be above it.`);
    }
    if (oldId) return askOld(userId, newId, oldId, given, [changed(newId, oldId), ...failed].join('\n'));
    return summary(userId, newId, oldId, given, failed);
  }
  if (choice === 'b') return askOld(userId, newId, oldId, given);
  if (choice === 'd') return confirmDelete(userId, newId, oldId, given);
  if (choice === 'k') return summary(userId, newId, oldId, given, [`<@&${oldId}> stays as it is.`]);
  if (choice === 't') {
    let taken = 0;
    let failed = false;
    for (const id of participants(await T.running(guild.id), false)) {
      const member = await fetchMember(guild, id);
      if (!member?.roles.cache.has(oldId)) continue;
      try { await guild.members.removeRole({ user: id, role: oldId, reason: REASON }); taken++; } catch { failed = true; }
    }
    const lines = [`${oldName} was taken off ${plural(taken, 'participant')}.`, ...(failed ? ['Some players kept it. I need Manage Roles, and my role has to be above it.'] : [])];
    return summary(userId, newId, oldId, given, lines);
  }
  // y: delete the old role
  const deleted = oldRole ? await oldRole.delete(REASON).then(() => true, () => false) : true;
  return summary(userId, newId, oldId, given, [deleted ? `${oldName} was deleted.` : `I could not delete ${oldName}. I need Manage Roles, and my role has to be above it.`]);
}

module.exports = { SWITCH_ID, start, answer };
