// Run: node --test. Throwaway data folder, never the live data/.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const { Collection, PermissionsBitField, PermissionFlagsBits } = require('discord.js');
const T = require('../src/utils/server/tournaments');
const command = require('../src/commands/general/tournament');
const config = require('../src/commands/admin/tournament-config');
const routes = require('../src/components/tournament');
const W = require('../src/utils/server/tournamentCreate');

const NOW = Date.parse('2026-11-15T12:00:00Z');
const base = { name: 'Fairfax Cup', format: 'single', seeding: 'rank', teamSize: 6, teamCap: 8, closesAt: NOW + 86_400_000, reviewChannelId: 'rev', signupChannelId: 'sign', createdBy: 'u1' };
const member = (roles, perms = []) => ({ guildId: 'g1', memberPermissions: new PermissionsBitField(perms), member: { roles: { cache: new Map(roles.map((r) => [r, true])) } } });

test('organizer roles: added, removed, per server; Manage Server always passes', async () => {
  assert.deepStrictEqual(await T.organizerRoles('g1'), []);
  assert.deepStrictEqual(await T.setOrganizerRole('g1', 'r1', true), ['r1']);
  assert.deepStrictEqual(await T.setOrganizerRole('g1', 'r1', true), ['r1'], 'adding twice keeps one');
  assert.deepStrictEqual(await T.setOrganizerRole('g1', 'r2', true), ['r1', 'r2']);
  assert.deepStrictEqual(await T.setOrganizerRole('g1', 'r1', false), ['r2']);
  assert.deepStrictEqual(await T.organizerRoles('g2'), []);
  assert.strictEqual(await T.isOrganizer(member(['r2'])), true);
  assert.strictEqual(await T.isOrganizer(member(['r1'])), false);
  assert.strictEqual(await T.isOrganizer(member([], [PermissionFlagsBits.ManageGuild])), true);
});

test('parseTime: a date in the typed offset, a Discord timestamp, Unix seconds; nonsense is null', () => {
  assert.strictEqual(T.parseTime('2026-11-20 18:00'), Date.UTC(2026, 10, 20, 18, 0));
  assert.strictEqual(T.parseTime('2026-11-20 18:00', -5), Date.UTC(2026, 10, 20, 23, 0));
  assert.strictEqual(T.parseTime('2026-11-20 00:30', 5.5), Date.UTC(2026, 10, 19, 19, 0));
  assert.strictEqual(T.parseTime(' 2026-11-20T18:00 '), Date.UTC(2026, 10, 20, 18, 0));
  assert.strictEqual(T.parseTime('<t:1763661600:F>'), 1763661600000);
  assert.strictEqual(T.parseTime('1763661600'), 1763661600000);
  for (const bad of ['tomorrow', '2026-02-31 10:00', '2026-11-20 25:00', '2026-11-20 10:75', '2026-13-01 10:00', '']) assert.strictEqual(T.parseTime(bad), null, bad);
});

test('createTournament: saved with its defaults; bad input is refused with a reason', async () => {
  const made = await T.createTournament('g1', base, NOW);
  assert.ok(made.ok);
  const t = made.tournament;
  assert.deepStrictEqual([t.substitutes, t.pingMinutes, t.teamChannels, t.minRank, t.maxRank, t.messageId], [0, T.DEFAULT_PING_MINUTES, false, null, null, null]);
  assert.deepStrictEqual(await T.getTournament(t.id), t);
  const why = async (change, guild = 'g1') => (await T.createTournament(guild, { ...base, name: 'Other', ...change }, NOW)).reason;
  assert.strictEqual(await why({ name: '  ' }), 'name');
  assert.strictEqual(await why({ name: 'x'.repeat(T.MAX_NAME + 1) }), 'name');
  assert.strictEqual(await why({ name: 'fairfax cup' }), 'taken');
  assert.strictEqual(await why({ closesAt: null }), 'time');
  assert.strictEqual(await why({ closesAt: NOW }), 'past');
  assert.strictEqual(await why({ minRank: 'Oracle', maxRank: 'Seeker' }), 'ranks');
  assert.ok((await T.createTournament('g2', base, NOW)).ok, 'another server can use the same name');
  for (const reason of ['name', 'taken', 'time', 'past', 'ranks']) assert.ok(T.WHY_NOT[reason]);
  await T.updateTournament(t.id, (saved) => { saved.messageId = 'm1'; });
  assert.strictEqual((await T.getTournament(t.id)).messageId, 'm1');
});

test('the sign-up embed: fields, rank limit wording, the button closes with sign-ups', () => {
  const t = { ...base, id: 'abc', substitutes: 2, teams: { a: {} }, minRank: 'Seeker', maxRank: 'Oracle' };
  const view = T.signupView(t, NOW);
  const embed = view.embeds[0].toJSON();
  const field = (name) => embed.fields.find((f) => f.name === name)?.value;
  assert.strictEqual(embed.title, 'Fairfax Cup');
  assert.strictEqual(field('Format'), 'Single Elimination');
  assert.strictEqual(field('Team Size'), '**6** Players, **2** Substitutes');
  assert.strictEqual(field('Teams'), '**1** / **8**');
  assert.strictEqual(field('Rank Limit'), 'Seeker to Oracle');
  assert.ok(field('Sign-Ups Close').includes(`<t:${Math.floor(t.closesAt / 1000)}:F>`));
  const button = view.components[0].toJSON().components[0];
  assert.deepStrictEqual([button.custom_id, button.label, button.disabled], ['tournament_signup:abc', 'Sign Up', false]);
  const closed = T.signupView(t, t.closesAt);
  assert.strictEqual(closed.components[0].toJSON().components[0].disabled, true);
  assert.strictEqual(closed.embeds[0].toJSON().description, 'Sign-ups are closed.');
  assert.strictEqual(T.teamSizeText({ teamSize: 1, substitutes: 1 }), '**1** Player, **1** Substitute');
  assert.strictEqual(T.teamSizeText({ teamSize: 4, substitutes: 0 }), '**4** Players');
  assert.deepStrictEqual(
    [{ maxRank: 'Oracle' }, { minRank: 'Seeker' }, { minRank: 'Oracle', maxRank: 'Oracle' }, {}].map(T.rankLimitText),
    ['Oracle and Below', 'Seeker and Above', 'Oracle Only', 'None'],
  );
});

// /tournament create is a private checklist card (utils/server/tournamentCreate.js). Its draft, all answered:
const draft = { name: 'Winter Cup', format: 'double', seeding: 'random', teamSize: 6, substitutes: 1, teamCap: 16, closesAt: Date.UTC(2099, 0, 1, 18), utcOffset: -5,
  minRank: null, maxRank: null, signupChannelId: 'here', reviewChannelId: 'rev', matchChannelId: null, teamChannels: false, pingMinutes: 30, previewed: true };
// A stand-in for the click on Post It.
function postClick({ sendFails = false, perms = ['ManageRoles', 'ManageChannels'], blind = [] } = {}) {
  const sent = [];
  const permissionsFor = (id) => () => ({ has: () => !blind.includes(id) });
  const channel = { id: 'here', toString: () => '<#here>', permissionsFor: permissionsFor('here'), send: async (payload) => { if (sendFails) throw new Error('Missing Access'); sent.push(payload); return { id: 'msg1' }; } };
  const me = { permissions: { has: (p) => perms.some((name) => PermissionFlagsBits[name] === p) } };
  return { guildId: 'g1', user: { id: 'u1' }, guild: { members: { me }, channels: { cache: new Map([['here', channel], ['rev', { id: 'rev', permissionsFor: permissionsFor('rev') }]]) } }, sent };
}

test('/tournament create: organizers only; the card, every section and the preview fit Discord; Post It saves and posts, and a failed post leaves nothing', async () => {
  const replies = [];
  const stranger = { ...member([], []), user: { id: 'u2' }, options: { getSubcommand: () => 'create' }, reply: async (p) => replies.push(p) };
  await command.execute(stranger);
  assert.ok(JSON.stringify(replies[0].embeds[0].toJSON()).includes('Only tournament organizers'));

  const id = (...parts) => ['tcreate', 'r', ...parts].join(':');
  const empty = { ...draft, name: null, format: null, teamCap: null, closesAt: null, reviewChannelId: null, previewed: false };
  for (const d of [empty, draft]) {
    const card = W.cardView({ ...d, name: 'Winter Cup' }, id);
    for (const r of card.components) assert.doesNotThrow(() => r.toJSON());
    assert.strictEqual(card.components[1].toJSON().components[0].disabled, d === empty, 'Preview waits for all four sections');
    assert.strictEqual(card.embeds[0].toJSON().footer.text, `${d === empty ? 0 : 4} of 4 set`);
    for (const s of W.SECTIONS) {
      const view = W.sectionView(d, s.key, id);
      assert.ok(view.components.length <= 5, s.key);
      for (const r of view.components) assert.doesNotThrow(() => r.toJSON(), s.key);
    }
  }
  assert.ok(!W.SECTIONS.find((s) => s.key === 'signups').done({ ...draft, minRank: 'Oracle', maxRank: 'Seeker' }), 'lowest above highest is refused');
  const preview = W.previewView(draft, id);
  assert.strictEqual(preview.embeds[0].toJSON().title, 'Winter Cup');
  for (const r of preview.components) assert.doesNotThrow(() => r.toJSON());

  const blocked = postClick({ perms: [], blind: ['rev'] });
  const missing = await W.post(blocked, { ...draft, teamChannels: true });
  assert.deepStrictEqual(missing.retry.map((x) => x.split(':**')[0]), ['**<#rev>', '**Manage Roles', '**Manage Channels'], 'nothing is posted while the Bot is missing access');
  assert.strictEqual(blocked.sent.length, 0);
  assert.strictEqual(W.previewView(draft, id, missing.retry).embeds[1].toJSON().fields.at(-1).name, 'Fix These Before Posting');
  assert.deepStrictEqual((await W.post(postClick({ perms: ['ManageRoles'] }), { ...draft, teamChannels: false, name: 'No Channels Cup' })).retry ?? [], [], 'Manage Channels is only needed with Team Channels');

  const ok = postClick();
  assert.ok((await W.post(ok, draft)).done.includes('Winter Cup'));
  assert.strictEqual(ok.sent.length, 1);
  const tid = ok.sent[0].components[0].toJSON().components[0].custom_id.split(':')[1];
  const saved = await T.getTournament(tid);
  assert.deepStrictEqual([saved.name, saved.format, saved.messageId, saved.signupChannelId, saved.reviewChannelId, saved.substitutes], ['Winter Cup', 'double', 'msg1', 'here', 'rev', 1]);
  assert.ok((await W.post(postClick(), draft)).retry.includes('already running'), 'the name is taken now');

  const failed = postClick({ sendFails: true });
  assert.ok((await W.post(failed, { ...draft, name: 'Spring Cup' })).retry.includes('could not post'));
  assert.ok((await W.post(postClick(), { ...draft, name: 'Spring Cup' })).done, 'the name is free again after a failed post');
});

test('the commands fit Discord and the Sign Up button answers', async () => {
  assert.doesNotThrow(() => command.data.toJSON());
  assert.doesNotThrow(() => config.data.toJSON());
  const replies = [];
  const click = (customId) => ({ isButton: () => true, customId, reply: async (p) => replies.push(p.embeds[0].toJSON().description) });
  assert.ok(routes[0].matches(click('tournament_signup:x')));
  await routes[0].execute(click('tournament_signup:nope'));
  assert.strictEqual(replies.at(-1), 'This tournament is over.');
});

// ---------- step 2: teams ----------
const teamCmd = require('../src/commands/general/team');
const leftEvent = require('../src/events/tournamentMemberLeft');

const fresh = async (change = {}) => (await T.createTournament(`g-${Math.random()}`, { ...base, substitutes: 1, teamSize: 2, teamCap: 2, ...change }, NOW)).tournament;
const LATER = base.closesAt + 1;

test('teams: sign-up, one team per member, names, the waiting list', async () => {
  const t = await fresh();
  const a = await T.addTeam(t.id, { name: '  Night   Shift ', captainId: 'c1' }, NOW);
  assert.ok(a.ok && a.waiting === 0);
  assert.deepStrictEqual([a.team.name, a.team.captainId, a.team.members.c1], ['Night Shift', 'c1', { sub: false, status: 'pending', at: NOW }]);
  const why = async (input, now = NOW) => (await T.addTeam(t.id, input, now)).reason;
  assert.strictEqual(await why({ name: 'Other', captainId: 'c1' }), 'youOnTeam');
  assert.strictEqual(await why({ name: 'night shift', captainId: 'c2' }), 'teamTaken');
  assert.strictEqual(await why({ name: 'x', captainId: 'c2' }), 'teamName');
  assert.strictEqual(await why({ name: 'x'.repeat(T.MAX_TEAM_NAME + 1), captainId: 'c2' }), 'teamName');
  assert.strictEqual(await why({ name: 'Late', captainId: 'c2' }, LATER), 'closed');
  assert.strictEqual((await T.addTeam('nope', { name: 'Ghosts', captainId: 'c2' }, NOW)).reason, 'gone');
  const b = await T.addTeam(t.id, { name: 'Bravo', captainId: 'c2' }, NOW + 1);
  const c = await T.addTeam(t.id, { name: 'Charlie', captainId: 'c3' }, NOW + 2);
  const d = await T.addTeam(t.id, { name: 'Delta', captainId: 'c4' }, NOW + 3);
  assert.deepStrictEqual([b.waiting, c.waiting, d.waiting], [0, 1, 2], 'the cap is 2');
  const gone = await T.disbandTeam(t.id, c.team.id, 'c1');
  assert.strictEqual(gone.reason, 'notCaptain');
  const out = await T.disbandTeam(t.id, a.team.id, 'c1');
  assert.strictEqual(out.promoted.id, c.team.id, 'the first waiting team moves up');
  const now = await T.getTournament(t.id);
  assert.deepStrictEqual([T.waitingPlace(now, c.team.id), T.waitingPlace(now, d.team.id)], [0, 1]);
  assert.strictEqual((await T.disbandTeam(t.id, d.team.id)).promoted, null, 'a waiting team leaving promotes nobody');
  for (const key of Object.keys(T.TEAM_WHY_NOT)) assert.ok(T.TEAM_WHY_NOT[key]);
});

test('invites: Captain only, spots counted with open invites, Accept / Decline, locked once sign-ups close', async () => {
  const t = await fresh();
  const { team } = await T.addTeam(t.id, { name: 'Alpha', captainId: 'c1' }, NOW);
  const other = (await T.addTeam(t.id, { name: 'Bravo', captainId: 'c2' }, NOW + 1)).team;
  const inv = async (by, user, sub, now = NOW) => { const r = await T.invite(t.id, team.id, by, user, sub, now); return r.ok || r.reason; };
  assert.strictEqual(await inv('p1', 'p2', false), 'notLeader');
  assert.strictEqual(await inv('c1', 'c2', false), 'onTeam');
  assert.strictEqual(await inv('c1', 'p1', false, LATER), 'locked');
  assert.strictEqual(await inv('c1', 'p1', false), true);
  assert.strictEqual(await inv('c1', 'p1', false), 'invited');
  assert.strictEqual(await inv('c1', 'p2', false), 'full', 'the Captain and the open invite fill both Player spots');
  assert.strictEqual(await inv('c1', 'p2', true), true);
  assert.strictEqual(await inv('c1', 'p3', true), 'subsFull');
  assert.strictEqual((await T.answerInvite(t.id, team.id, 'p9', true, NOW)).reason, 'noInvite');
  assert.strictEqual((await T.answerInvite(t.id, team.id, 'p1', true, LATER)).reason, 'closed');
  assert.ok((await T.invite(t.id, other.id, 'c2', 'p1', false, NOW)).ok, 'two teams can invite the same member');
  const yes = await T.answerInvite(t.id, team.id, 'p1', true, NOW + 5);
  assert.deepStrictEqual([yes.accepted, yes.sub, yes.team.members.p1], [true, false, { sub: false, status: 'pending', at: NOW + 5 }]);
  assert.strictEqual((await T.answerInvite(t.id, other.id, 'p1', true, NOW)).reason, 'youOnTeam');
  const nope = await T.answerInvite(t.id, team.id, 'p2', false, LATER);
  assert.ok(nope.ok && !nope.accepted && !nope.team.members.p2 && !nope.team.invites.p2, 'declining works after the lock too');
  assert.strictEqual(await inv('c1', 'p3', true), true, 'the declined spot is free again');
});

test('remove, leave, transfer; a member who leaves the server', async () => {
  const t = await fresh({ teamSize: 3 });
  const { team } = await T.addTeam(t.id, { name: 'Alpha', captainId: 'c1' }, NOW);
  for (const [i, p] of ['p1', 'p2'].entries()) { await T.invite(t.id, team.id, 'c1', p, false, NOW); await T.answerInvite(t.id, team.id, p, true, NOW + 1 + i); }
  await T.invite(t.id, team.id, 'c1', 'p3', true, NOW);
  await T.editTeam(t.id, team.id, (saved) => { saved.invites.p3.messageId = 'm3'; });
  const rm = async (by, user, now = NOW) => { const r = await T.removeMember(t.id, team.id, by, user, now); return r.ok ? r : r.reason; };
  assert.strictEqual(await rm('p1', 'p2'), 'notCaptain');
  assert.strictEqual(await rm('c1', 'c1'), 'self');
  assert.strictEqual(await rm('c1', 'zz'), 'notOnTeam');
  assert.strictEqual(await rm('c1', 'p2', LATER), 'locked');
  const back = await rm('c1', 'p3');
  assert.deepStrictEqual([back.wasInvite, back.messageId], [true, 'm3']);
  assert.strictEqual((await T.leaveTeam(t.id, 'c1')).reason, 'captain');
  assert.strictEqual((await T.leaveTeam(t.id, 'zz')).reason, 'notOnTeam');
  assert.strictEqual((await T.transferTeam(t.id, team.id, 'p1', 'p2')).reason, 'notCaptain');
  assert.strictEqual((await T.transferTeam(t.id, team.id, 'c1', 'zz')).reason, 'notOnTeam');
  assert.strictEqual((await T.transferTeam(t.id, team.id, 'c1', 'p2')).team.captainId, 'p2');
  assert.ok((await T.leaveTeam(t.id, 'c1')).ok, 'the old Captain can leave now');

  // p2 (Captain) leaves the server: p1 has been on the team longest. Then p1 leaves: the team is gone.
  const first = await T.memberLeft(t.guildId, 'p2');
  assert.deepStrictEqual([first.length, first[0].newCaptainId, first[0].disbanded], [1, 'p1', undefined]);
  const last = await T.memberLeft(t.guildId, 'p1');
  assert.strictEqual(last[0].disbanded, true);
  assert.deepStrictEqual((await T.getTournament(t.id)).teams, {});
  assert.deepStrictEqual(await T.memberLeft(t.guildId, 'p1'), []);
});

test('Co-Captain: the Captain picks one; they invite and scrim but nothing else; they inherit the team; an organizer forces a Captain', async () => {
  const P = require('../src/utils/server/tournamentPlay');
  const t = await fresh({ teamSize: 4 });
  const { team } = await T.addTeam(t.id, { name: 'Alpha', captainId: 'c1' }, NOW);
  for (const [joinOrder, playerId] of ['p1', 'p2'].entries()) {
    await T.invite(t.id, team.id, 'c1', playerId, false, NOW);
    await T.answerInvite(t.id, team.id, playerId, true, NOW + 1 + joinOrder);
  }
  const saved = async () => (await T.getTournament(t.id)).teams[team.id];
  const pick = async (by, user) => { const picked = await T.setCoCaptain(t.id, team.id, by, user); return picked.ok ? picked : picked.reason; };

  assert.strictEqual(await pick('p1', 'p2'), 'notCaptain');
  assert.strictEqual(await pick('c1', 'c1'), 'self');
  assert.strictEqual(await pick('c1', 'zz'), 'notOnTeam');
  assert.strictEqual((await T.clearCoCaptain(t.id, team.id, 'c1')).reason, 'noCoCaptain');
  assert.strictEqual((await pick('c1', 'p1')).replacedId, null);
  assert.strictEqual(await pick('c1', 'p1'), 'alreadyCoCaptain');
  assert.strictEqual((await pick('c1', 'p2')).replacedId, 'p1', 'a team has one Co-Captain');
  assert.strictEqual(T.leaderMentions(await saved()), '<@c1> <@p2>');
  const playersField = T.rosterView(t, await saved()).toJSON().fields[0].value;
  assert.strictEqual(playersField, '<@c1>, Captain, not verified yet\n<@p1>, not verified yet\n<@p2>, Co-Captain, not verified yet');

  // What the Co-Captain p2 can do, and what stays the Captain's. p1 is a plain player again.
  const future = NOW + 3_600_000;
  assert.strictEqual((await T.invite(t.id, team.id, 'p1', 'p3', false, NOW)).reason, 'notLeader');
  assert.ok((await T.invite(t.id, team.id, 'p2', 'p3', false, NOW)).ok);
  assert.strictEqual((await P.scrimNew(t.id, 'p1', null, future, NOW)).reason, 'notLeader');
  assert.ok((await P.scrimNew(t.id, 'p2', null, future, NOW)).ok);
  assert.strictEqual((await T.removeMember(t.id, team.id, 'p2', 'p1', NOW)).reason, 'notCaptain');
  assert.strictEqual((await T.transferTeam(t.id, team.id, 'p2', 'p1')).reason, 'notCaptain');
  assert.strictEqual((await T.askRename(t.id, team.id, 'p2', 'Omega', NOW)).reason, 'notCaptain');
  assert.strictEqual((await T.disbandTeam(t.id, team.id, 'p2')).reason, 'notCaptain');
  assert.strictEqual(await pick('p2', 'p1'), 'notCaptain');
  assert.strictEqual((await T.clearCoCaptain(t.id, team.id, 'p2')).reason, 'notCaptain');

  // The place is forgotten when the Co-Captain is taken off, leaves, or becomes the Captain.
  assert.strictEqual((await T.clearCoCaptain(t.id, team.id, 'c1')).removedId, 'p2');
  await pick('c1', 'p2');
  await T.removeMember(t.id, team.id, 'c1', 'p2', NOW);
  assert.strictEqual((await saved()).coCaptainId, undefined, 'removed from the team');
  await pick('c1', 'p1');
  await T.leaveTeam(t.id, 'p1');
  assert.strictEqual((await saved()).coCaptainId, undefined, 'left the team');
  await P.organizerAdd(t.id, team.id, 'p1', false, NOW + 10);
  await P.organizerAdd(t.id, team.id, 'p2', false, NOW + 20);
  await pick('c1', 'p2');
  const handed = await T.transferTeam(t.id, team.id, 'c1', 'p2');
  assert.deepStrictEqual([handed.team.captainId, handed.team.coCaptainId, handed.oldCaptainId], ['p2', undefined, 'c1']);

  // An organizer forces a Captain change with no `byId`. The old Captain stays on the team.
  assert.strictEqual((await T.transferTeam(t.id, team.id, null, 'p2')).reason, 'alreadyCaptain');
  assert.strictEqual((await T.transferTeam(t.id, team.id, null, 'zz')).reason, 'notOnTeam');
  const forced = await T.transferTeam(t.id, team.id, null, 'c1');
  assert.deepStrictEqual([forced.team.captainId, forced.oldCaptainId, Boolean(forced.team.members.p2)], ['c1', 'p2', true]);
  // An organizer also picks and removes the Co-Captain for a team, with no `byId`.
  assert.strictEqual((await T.setCoCaptain(t.id, team.id, null, 'c1')).reason, 'alreadyCaptain');
  assert.strictEqual((await T.setCoCaptain(t.id, team.id, null, 'p1')).team.coCaptainId, 'p1');
  assert.strictEqual((await T.clearCoCaptain(t.id, team.id, null)).removedId, 'p1');

  // /team co-captain: the Captain picks p1, then p2 in p1's place, then nobody. Each refusal names the member.
  const guild = { id: t.guildId, log: [], channels: { cache: new Map() } };
  const coCaptain = async (userId, memberId) => {
    const used = act(guild, userId, { sub: 'co-captain', options: memberId ? { member: memberId } : {} });
    await teamCmd.execute(used);
    return said(used);
  };
  assert.strictEqual(await coCaptain('p1', 'p2'), T.TEAM_WHY_NOT.notCaptain);
  assert.strictEqual(await coCaptain('c1'), T.TEAM_WHY_NOT.noCoCaptain);
  assert.strictEqual(await coCaptain('c1', 'zz'), '<@zz> is not on your team.');
  assert.ok((await coCaptain('c1', 'p1')).startsWith('<@p1> is the Co-Captain of **Alpha** now.\n<@p1> can invite'));
  assert.strictEqual(await coCaptain('c1', 'p1'), '<@p1> is already your Co-Captain.');
  assert.ok((await coCaptain('c1', 'p2')).startsWith('<@p2> is the Co-Captain of **Alpha** now. <@p1> is no longer the Co-Captain.\n'));
  assert.deepStrictEqual((await saved()).log.map((logged) => logged.text).slice(-2), ['<@p1> is the Co-Captain now.', '<@p2> is the Co-Captain now.']);
  assert.strictEqual(await coCaptain('c1'), '<@p2> is no longer the Co-Captain of **Alpha**. <@p2> is still on the team.');
  assert.strictEqual((await saved()).coCaptainId, undefined);

  // /tournament captain: an organizer makes p1 the Captain. Each refusal names the member and the team.
  const organizerRuns = async (sub, memberId) => {
    const used = act(guild, 'org', { sub, options: { team: team.id, ...(memberId ? { member: memberId } : {}) } });
    used.memberPermissions = new PermissionsBitField([PermissionFlagsBits.ManageGuild]);
    await command.execute(used);
    return said(used);
  };
  assert.strictEqual(await organizerRuns('captain', 'c1'), '<@c1> is already the Captain of **Alpha**.');
  assert.strictEqual(await organizerRuns('captain', 'zz'), '<@zz> is not on **Alpha**.');
  assert.strictEqual(await organizerRuns('captain', 'p1'), '<@p1> is the Captain of **Alpha** now. <@c1> is still on the team.');
  assert.strictEqual((await saved()).captainId, 'p1');
  await T.transferTeam(t.id, team.id, null, 'c1');

  // /tournament co-captain: an organizer picks p1, then p2 in p1's place, then nobody.
  assert.strictEqual(await organizerRuns('co-captain'), '**Alpha** has no Co-Captain.');
  assert.strictEqual(await organizerRuns('co-captain', 'c1'), '<@c1> is the Captain of **Alpha**.');
  assert.strictEqual(await organizerRuns('co-captain', 'zz'), '<@zz> is not on **Alpha**.');
  assert.strictEqual(await organizerRuns('co-captain', 'p1'), '<@p1> is the Co-Captain of **Alpha** now.');
  assert.strictEqual(await organizerRuns('co-captain', 'p1'), '<@p1> is already the Co-Captain of **Alpha**.');
  assert.strictEqual(await organizerRuns('co-captain', 'p2'), '<@p2> is the Co-Captain of **Alpha** now. <@p1> is no longer the Co-Captain.');
  assert.strictEqual(await organizerRuns('co-captain'), '<@p2> is no longer the Co-Captain of **Alpha**. <@p2> is still on the team.');
  assert.strictEqual((await saved()).coCaptainId, undefined);

  // The Captain leaves the server: the Co-Captain p2 takes over, though p1 has been on the team longer.
  await pick('c1', 'p2');
  const [left] = await T.memberLeft(t.guildId, 'c1');
  assert.deepStrictEqual([left.newCaptainId, left.team.coCaptainId], ['p2', undefined]);
});

// A stand-in server: remembers the roles and channels made, deleted and given.
// The team panel's Recent Activity, as last edited.
const activity = (channel) => channel.edited.embeds[0].toJSON().fields.find((f) => f.name === 'Recent Activity').value;

function fakeGuild(id) {
  const log = [];
  let n = 0;
  const thing = (kind, options, extra = {}) => {
    const x = { id: `${kind}${++n}`, name: options.name, options, sent: [], ...extra, setName: async (to) => { log.push(`rename ${x.id} ${to}`); x.name = to; }, delete: async () => { log.push(`delete ${x.id}`); guild.channels.cache.delete(x.id); guild.roles.cache.delete(x.id); } };
    return x;
  };
  const guild = {
    id, log,
    roles: { everyone: { id }, cache: new Map(), create: async (o) => { if (guild.failRoles) throw new Error('Missing Permissions'); const r = thing('role', o); guild.roles.cache.set(r.id, r); return r; } },
    members: { me: { id: 'bot' }, addRole: async ({ user, role }) => log.push(`give ${role} ${user}`), removeRole: async ({ user, role }) => log.push(`take ${role} ${user}`) },
    channels: {
      cache: new Map(),
      create: async (o) => {
        const c = thing('chan', o, { children: { cache: new Map() }, permissionsFor: () => ({ has: () => !c.noSend }), send: async (p) => { c.sent.push(p); return { id: `msg${++n}`, pin: async () => {}, delete: async () => log.push('delete invite') }; }, messages: { fetch: async (mid) => (typeof mid === 'string' ? { id: mid, pinned: true, edit: async (p) => { c.edited = p; }, delete: async () => log.push(`delete ${mid}`) } : new Collection()) } });
        guild.channels.cache.set(c.id, c);
        if (o.parent) guild.channels.cache.get(o.parent).children.cache.set(c.id, c);
        return c;
      },
    },
  };
  return guild;
}
// A stand-in click, pop-up answer or /team command in `guild` by `userId`.
function act(guild, userId, { customId, name, sub, options = {}, channelId = 'elsewhere' } = {}) {
  const i = {
    guild, guildId: guild.id, channelId, user: { id: userId, toString: () => `<@${userId}>` }, customId, out: [],
    isButton: () => true, isModalSubmit: () => false,
    fields: { getTextInputValue: () => name },
    options: { getSubcommand: () => sub, getString: (k) => options[k] ?? null, getBoolean: (k) => options[k] ?? null, getUser: (k) => (options[k] ? { id: options[k], bot: options[k] === 'robot', toString: () => `<@${options[k]}>` } : null) },
    message: { delete: async () => guild.log.push('delete invite') },
    showModal: async (m) => i.out.push({ modal: m.toJSON() }),
    reply: async (p) => i.out.push(p), deferReply: async () => {}, deferUpdate: async () => {}, editReply: async (p) => i.out.push(p), update: async (p) => i.out.push(p),
  };
  return i;
}
const said = (i) => { const p = i.out.at(-1); return p.embeds?.[0]?.toJSON ? p.embeds[0].toJSON().description ?? p.embeds[0].toJSON().title : JSON.stringify(p); };
const route = (label) => routes.find((r) => r.label === label);

test('the Verified Role: a holder is verified on signing up, an approved player gets it, the sign-up post has Verify', async () => {
  const P = require('../src/utils/server/tournamentPlay');
  const guild = fakeGuild('g-verified');
  const holders = new Set(['cap']);
  guild.members.fetch = async (id) => ({ id, roles: { cache: { has: (r) => r === 'vRole' && holders.has(id) } } });
  const signup = await guild.channels.create({ name: 'sign-ups' });
  const t = (await T.createTournament(guild.id, { ...base, teamChannels: true, signupChannelId: signup.id }, NOW)).tournament;
  await T.updateTournament(t.id, (saved) => { saved.closesAt = Date.now() + 3_600_000; saved.messageId = 'embed1'; });
  assert.deepStrictEqual(T.signupView(t, NOW).components[0].toJSON().components.map((c) => c.label), ['Sign Up', 'Verify']);

  // Off: nobody is verified by a role.
  const off = act(guild, 'cap', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Off Team' });
  await route('Tournament team name').execute(off);
  assert.strictEqual(Object.values((await T.getTournament(t.id)).teams)[0].members.cap.status, 'pending');

  await T.setVerifiedRole(guild.id, 'vRole');
  assert.strictEqual(await T.verifiedRole(guild.id), 'vRole');
  const press = act(guild, 'cap', { customId: `tournament_verify:${t.id}` });
  await route('Tournament verify').execute(press);
  assert.strictEqual(said(press), 'You are verified by your Verified Role.');
  assert.strictEqual(Object.values((await T.getTournament(t.id)).teams)[0].members.cap.status, 'approved');

  await P.giveVerifiedRole(guild, 'p9');
  assert.ok(guild.log.includes('give vRole p9'), 'an approved player gets the role');
  await T.setVerifiedRole(guild.id, null);
  assert.strictEqual(await T.verifiedRole(guild.id), null);
});

test('in Discord: Sign Up makes the role and channels, an invite is answered, the team is disbanded', async () => {
  const guild = fakeGuild('g-discord');
  await T.setOrganizerRole(guild.id, 'orgRole', true);
  guild.roles.cache.set('orgRole', { id: 'orgRole' });
  const signup = await guild.channels.create({ name: 'sign-ups' });
  const t = (await T.createTournament(guild.id, { ...base, substitutes: 1, teamChannels: true, signupChannelId: signup.id }, NOW)).tournament;
  await T.updateTournament(t.id, (saved) => { saved.closesAt = Date.now() + 3_600_000; saved.messageId = 'embed1'; });

  const open = act(guild, 'cap', { customId: `${T.SIGNUP_ID}:${t.id}` });
  await route('Tournament sign-up').execute(open);
  assert.strictEqual(open.out[0].modal.custom_id, `${T.TEAM_MODAL_ID}:${t.id}`);

  const named = act(guild, 'cap', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Night Shift' });
  await route('Tournament team name').execute(named);
  let team = Object.values((await T.getTournament(t.id)).teams)[0];
  assert.ok(team.roleId && team.textId && team.voiceId, 'ids are saved');
  assert.ok(said(named).includes('you are its Captain') && said(named).includes(`<#${team.textId}>`));
  assert.ok(guild.log.includes(`give ${team.roleId} cap`), 'the Captain has the role at once');
  const text = guild.channels.cache.get(team.textId);
  const allowed = text.options.permissionOverwrites.filter((o) => o.allow).map((o) => o.id);
  assert.deepStrictEqual(allowed, ['bot', team.roleId, 'orgRole'], 'the team, the organizers and the bot see the channel');
  assert.strictEqual(text.options.permissionOverwrites[0].id, guild.id, '@everyone is denied');
  assert.ok(text.sent[0].embeds[0].toJSON().fields.find((f) => f.name === 'Captain Commands').value.includes('/team invite'), 'the team panel is posted');
  assert.ok(signup.edited.embeds[0].toJSON().fields.find((f) => f.name === 'Teams').value.startsWith('**1**'), 'the embed counts the team');

  const twice = act(guild, 'cap', { customId: `${T.SIGNUP_ID}:${t.id}` });
  await route('Tournament sign-up').execute(twice);
  assert.strictEqual(said(twice), T.TEAM_WHY_NOT.youOnTeam);

  // /team invite, then the wrong member and the right member press Accept.
  const inv = act(guild, 'cap', { sub: 'invite', options: { member: 'p1' }, channelId: team.textId });
  await teamCmd.execute(inv);
  const post = signup.sent.at(-1);
  const acceptId = post.components[0].toJSON().components[0].custom_id;
  assert.ok(post.content.includes('<@p1>') && post.embeds[0].toJSON().description.includes('as a Player') && said(inv).includes('is invited'));
  const bot = act(guild, 'cap', { sub: 'invite', options: { member: 'robot' } });
  await teamCmd.execute(bot);
  assert.strictEqual(said(bot), "A Bot can't play.");
  const nosy = act(guild, 'p2', { customId: acceptId });
  await route('Tournament invite').execute(nosy);
  assert.strictEqual(said(nosy), 'This invite is not for you.');
  const yes = act(guild, 'p1', { customId: acceptId });
  await route('Tournament invite').execute(yes);
  assert.ok(said(yes).includes('You joined **Night Shift** as a Player'));
  assert.ok(guild.log.includes(`give ${team.roleId} p1`), 'the team role on joining');
  assert.ok(activity(text).includes('<@p1> accepted'), 'the panel logs it');

  const roster = act(guild, 'p1', { sub: 'roster' });
  await teamCmd.execute(roster);
  const fields = roster.out[0].embeds[0].toJSON().fields;
  assert.strictEqual(fields[0].name, 'Players (2 / 6)');
  assert.ok(fields[0].value.includes('<@cap> (Captain)') && fields[0].value.includes('<@p1>, not verified yet'));

  // Not the Captain: refused. The Captain: a confirm button, then everything is deleted.
  const notCap = act(guild, 'p1', { sub: 'disband' });
  await teamCmd.execute(notCap);
  assert.strictEqual(said(notCap), T.TEAM_WHY_NOT.notCaptain);
  const ask = act(guild, 'cap', { sub: 'disband' });
  await teamCmd.execute(ask);
  const disbandId = ask.out[0].components[0].toJSON().components[0].custom_id;
  const done = act(guild, 'cap', { customId: disbandId });
  await route('Tournament disband').execute(done);
  assert.ok(said(done).includes('is disbanded'));
  for (const id of [team.textId, team.voiceId, team.roleId]) assert.ok(guild.log.includes(`delete ${id}`), `${id} is deleted`);
  assert.deepStrictEqual((await T.getTournament(t.id)).teams, {});
  assert.ok(signup.edited.embeds[0].toJSON().fields.find((f) => f.name === 'Teams').value.startsWith('**0**'));

  // A failed role leaves no team behind. Then a lone Captain leaving the server removes their team.
  guild.failRoles = true;
  const failed = act(guild, 'cap', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Second Try' });
  await route('Tournament team name').execute(failed);
  assert.ok(said(failed).includes('was not signed up'));
  assert.deepStrictEqual((await T.getTournament(t.id)).teams, {});
  guild.failRoles = false;
  await route('Tournament team name').execute(act(guild, 'cap', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Second Try' }));
  team = Object.values((await T.getTournament(t.id)).teams)[0];
  const lost = act(guild, 'nobody', { sub: 'roster' });
  await teamCmd.execute(lost);
  assert.ok(said(lost).includes('You are not on a team'));
  await leftEvent.execute({ id: 'cap', guild });
  assert.deepStrictEqual((await T.getTournament(t.id)).teams, {});
  assert.ok(guild.log.includes(`delete ${team.roleId}`));
  assert.doesNotThrow(() => teamCmd.data.toJSON());
});

test('/team rename: the Captain asks, the review channel gets Approve / Deny, a deny may have no reason, an approve renames the role and channels', async () => {
  const guild = fakeGuild('g-rename');
  const signup = await guild.channels.create({ name: 'sign-ups' });
  const review = await guild.channels.create({ name: 'reviews' });
  const t = (await T.createTournament(guild.id, { ...base, teamChannels: true, signupChannelId: signup.id, reviewChannelId: review.id }, NOW)).tournament;
  await T.updateTournament(t.id, (saved) => { saved.closesAt = Date.now() + 3_600_000; });
  await route('Tournament team name').execute(act(guild, 'cap', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Night Shift' }));
  await route('Tournament team name').execute(act(guild, 'cap2', { customId: `${T.TEAM_MODAL_ID}:${t.id}`, name: 'Day Shift' }));
  const team = Object.values((await T.getTournament(t.id)).teams).find((x) => x.name === 'Night Shift');
  const organizer = (customId, reason) => Object.assign(act(guild, 'org', { customId, name: reason }), { memberPermissions: new PermissionsBitField([PermissionFlagsBits.ManageGuild]) });
  const rename = async (userId, name) => { const i = act(guild, userId, { sub: 'rename', options: { name } }); await teamCmd.execute(i); return said(i); };

  assert.strictEqual(await rename('cap', 'Night Shift'), T.TEAM_WHY_NOT.sameName);
  assert.strictEqual(await rename('cap', 'day shift'), T.TEAM_WHY_NOT.teamTaken);
  assert.ok((await rename('cap', 'Graveyard Shift')).includes('keeps **Night Shift**'));
  let card = review.sent.at(-1);
  assert.deepStrictEqual(card.embeds[0].toJSON().fields.map((f) => f.value), ['Night Shift', 'Graveyard Shift']);
  const [approveId, denyId] = card.components[0].toJSON().components.map((b) => b.custom_id);

  const stranger = act(guild, 'cap', { customId: approveId });
  await route('Tournament rename review').execute(stranger);
  assert.strictEqual(said(stranger), 'Only tournament organizers can answer this.');

  // Deny: a pop-up whose reason may be empty. The team keeps its name and the Captain is told.
  const deny = organizer(denyId);
  await route('Tournament rename review').execute(deny);
  const modalId = deny.out[0].modal.custom_id;
  assert.strictEqual(deny.out[0].modal.components[0].components[0].required, false);
  const noReason = organizer(modalId, '');
  await route('Tournament rename deny reason').execute(noReason);
  assert.strictEqual(noReason.out[0].embeds[0].toJSON().fields.at(-1).value, 'By <@org>');
  assert.deepStrictEqual(noReason.out[0].components, []);
  assert.strictEqual((await T.getTournament(t.id)).teams[team.id].name, 'Night Shift');
  assert.ok(activity(guild.channels.cache.get(team.textId)).includes('denied the name **Graveyard Shift**.'));
  const late = organizer(approveId);
  await route('Tournament rename review').execute(late);
  assert.strictEqual(said(late), T.TEAM_WHY_NOT.noRename, 'an answered request stays answered');

  // A new ask replaces the open one, and Approve renames the team, its role and its channels.
  await rename('cap', 'Graveyard Shift');
  const first = review.sent.length;
  await rename('cap', 'Owl Shift');
  assert.strictEqual(review.sent.length, first + 1);
  card = review.sent.at(-1);
  const approve = organizer(card.components[0].toJSON().components[0].custom_id);
  await route('Tournament rename review').execute(approve);
  assert.strictEqual((await T.getTournament(t.id)).teams[team.id].name, 'Owl Shift');
  for (const id of [team.roleId, team.textId, team.voiceId]) assert.ok(guild.log.includes(`rename ${id} Owl Shift`), `${id} is renamed`);
  assert.ok(approve.out[0].embeds[0].toJSON().fields.at(-1).name === 'Approved');
});

test('importTeam: role members fill Players then Substitutes, overflow is skipped, the role is kept on removal', async () => {
  const { tournament: t } = await T.createTournament('g1', { ...base, name: 'Import Cup', teamSize: 2, substitutes: 1 }, NOW);
  const r = await T.importTeam(t.id, { name: 'Old Guard', captainId: 'c', roleId: 'role1', textId: 'tx', voiceId: 'vc', memberIds: ['a', 'b', 'c', 'd'] });
  assert.ok(r.ok);
  assert.deepStrictEqual(Object.entries(r.team.members).map(([id, m]) => [id, m.sub]), [['c', false], ['a', false], ['b', true]]);
  assert.deepStrictEqual(r.skipped, ['d']);
  assert.strictEqual((await T.importTeam(t.id, { name: 'Other', captainId: 'z', roleId: 'role1', memberIds: [] })).reason, 'roleTaken');
  assert.strictEqual((await T.importTeam(t.id, { name: 'old guard', captainId: 'z', roleId: 'role2', memberIds: [] })).reason, 'teamTaken');
  let deleted = 0;
  const gone = { delete: async () => { deleted++; } };
  const guild = { channels: { cache: { get: () => gone } }, roles: { cache: { get: () => gone } } };
  await T.removeTeamSpaces(guild, t, r.team);
  assert.strictEqual(deleted, 0);
});

test('/tournament channels: a new sign-up channel gets the embed and open invites, the old posts go; reviews just point elsewhere', async () => {
  const guild = fakeGuild('g-move');
  const [oldSign, newSign, newRev, blocked] = await Promise.all(['sign-ups', 'new-sign-ups', 'reviews', 'locked'].map((name) => guild.channels.create({ name })));
  blocked.noSend = true;
  const t = (await T.createTournament(guild.id, { ...base, signupChannelId: oldSign.id }, NOW)).tournament;
  await T.updateTournament(t.id, (saved) => { saved.closesAt = Date.now() + 3_600_000; saved.messageId = 'embed1'; });
  const { team } = await T.addTeam(t.id, { name: 'Owls', captainId: 'cap' });
  assert.ok((await T.invite(t.id, team.id, 'cap', 'p1', false)).ok);
  await T.editTeam(t.id, team.id, (x) => { x.invites.p1.messageId = 'inv1'; });

  assert.strictEqual((await T.moveChannels(guild, t.id, { signupChannelId: blocked.id })).reason, 'channelPerms');
  assert.strictEqual((await T.moveChannels(guild, t.id, { reviewChannelId: blocked.id })).reason, 'channelPerms');
  assert.strictEqual((await T.getTournament(t.id)).signupChannelId, oldSign.id, 'a refused move changes nothing');

  const moved = await T.moveChannels(guild, t.id, { signupChannelId: newSign.id, reviewChannelId: newRev.id });
  assert.ok(moved.ok);
  const saved = await T.getTournament(t.id);
  assert.deepStrictEqual([saved.signupChannelId, saved.reviewChannelId], [newSign.id, newRev.id]);
  assert.strictEqual(newSign.sent[0].embeds[0].toJSON().title, base.name, 'the sign-up embed is posted again');
  assert.ok(newSign.sent[1].content.startsWith('<@p1>') && newSign.sent[1].embeds[0].toJSON().description.includes('Player'), 'the open invite is posted again');
  assert.ok(saved.messageId !== 'embed1' && saved.teams[team.id].invites.p1.messageId !== 'inv1', 'the new posts are remembered');
  assert.ok(guild.log.includes('delete embed1') && guild.log.includes('delete inv1'), 'the old posts are deleted');

  const before = newSign.sent.length;
  assert.ok((await T.moveChannels(guild, t.id, { reviewChannelId: oldSign.id })).ok);
  assert.strictEqual(newSign.sent.length, before, 'moving only the reviews posts nothing');
  assert.strictEqual((await T.getTournament(t.id)).reviewChannelId, oldSign.id);
});

test('the Captain Role: Captains get it, a transfer moves it, a Captain of two teams keeps it, a new role replaces it, the end takes it', async () => {
  const P = require('../src/utils/server/tournamentPlay');
  const guild = fakeGuild('g-captain');
  const signup = await guild.channels.create({ name: 'sign-ups' });
  const makeTournament = async (name) => {
    const made = (await T.createTournament(guild.id, { ...base, name, signupChannelId: signup.id }, NOW)).tournament;
    await T.updateTournament(made.id, (saved) => {
      saved.closesAt = Date.now() + 3_600_000;
      saved.messageId = 'embed1';
    });
    return made;
  };
  const signUp = (tournament, userId, name) => route('Tournament team name')
    .execute(act(guild, userId, { customId: `${T.TEAM_MODAL_ID}:${tournament.id}`, name }));
  const onlyTeam = async (tournament) => Object.values((await T.getTournament(tournament.id)).teams)[0];
  let logMark = 0;
  // The Captain Role gives and takes logged since the last call.
  const captainRoleMoves = () => {
    const moves = guild.log.slice(logMark).filter((line) => /capRole|newRole/.test(line));
    logMark = guild.log.length;
    return moves;
  };

  const firstCup = await makeTournament('First Cup');
  await signUp(firstCup, 'cap', 'First Team');
  assert.deepStrictEqual(captainRoleMoves(), [], 'off: a new Captain gets no Captain Role');

  assert.strictEqual(await T.changeCaptainRole(guild, 'capRole'), 1);
  assert.strictEqual(await T.captainRole(guild.id), 'capRole');
  assert.deepStrictEqual(captainRoleMoves(), ['give capRole cap'], 'turned on: the Captains of today get it');

  const firstTeam = await onlyTeam(firstCup);
  await T.editTeam(firstCup.id, firstTeam.id, (saved) => {
    saved.members.p2 = { sub: false, status: 'approved', at: NOW };
  });
  await teamCmd.execute(act(guild, 'cap', { sub: 'transfer', options: { member: 'p2' } }));
  assert.deepStrictEqual(captainRoleMoves(), ['take capRole cap', 'give capRole p2'], '/team transfer moves it');

  const secondCup = await makeTournament('Second Cup');
  await signUp(secondCup, 'p2', 'Second Team');
  assert.deepStrictEqual(captainRoleMoves(), ['give capRole p2']);
  const secondTeam = await onlyTeam(secondCup);
  await route('Tournament disband')
    .execute(act(guild, 'p2', { customId: `${T.DISBAND_ID}:${secondCup.id}:${secondTeam.id}:p2` }));
  assert.deepStrictEqual(captainRoleMoves(), ['give capRole p2'], 'still the Captain of First Team, so it stays');

  await T.changeCaptainRole(guild, 'newRole');
  assert.deepStrictEqual(captainRoleMoves(), ['take capRole p2', 'give newRole p2'], 'a new role replaces the old one');

  assert.ok((await P.end(guild, firstCup.id)).ok);
  assert.deepStrictEqual(captainRoleMoves(), ['take newRole p2'], 'the tournament ended');
  await T.changeCaptainRole(guild, null);
  assert.strictEqual(await T.captainRole(guild.id), null);
});
