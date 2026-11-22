// Run: node --test. Throwaway data folder, never the live data/.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const G = require('../src/utils/server/giveaways');
const { getStore } = require('../src/storage');
const routes = require('../src/components/giveaways');

// A channel and guild that remember what was posted.
const sent = [];
const channel = { id: 'c1', send: async (p) => { sent.push(p); return { id: `m${sent.length}` }; } };
const guild = { channels: { fetch: async () => ({ id: 'c1', send: async (p) => sent.push(p), messages: { fetch: async () => null } }) } };
const NOW = 1_000_000;

test('durations: 1 minute to 30 days, parts add up, junk is refused', () => {
  assert.strictEqual(G.parseDuration('30m'), 30 * 60_000);
  assert.strictEqual(G.parseDuration('1d 12h'), 36 * 3_600_000);
  for (const bad of ['', 'soon', '30s', '0m', '31d', '5', '2h later']) assert.strictEqual(G.parseDuration(bad), null, bad);
});

test('pick: different entries, never more than there are', () => {
  const got = G.pick(['a', 'b', 'c'], 2, () => 0);
  assert.deepStrictEqual(got, ['a', 'b']);
  assert.deepStrictEqual(G.pick(['a'], 5), ['a']);
  assert.deepStrictEqual(G.pick([], 3), []);
});

test('enter toggles, ended giveaways refuse, then the draw happens once and a reroll skips the winners', async () => {
  const rec = await G.create(channel, { guildId: 'g1', prize: 'A Key', winners: 2, ms: 60_000, hostId: 'h' }, NOW);
  assert.ok(rec.messageId && sent.length === 1);
  for (const u of ['a', 'b', 'c', 'd']) assert.strictEqual((await G.toggle(rec.messageId, u)).state, 'joined');
  assert.strictEqual((await G.toggle(rec.messageId, 'd')).state, 'left');
  assert.strictEqual((await G.toggle('nope', 'a')).state, 'gone');
  assert.strictEqual((await G.list('g1', { active: true })).length, 1);
  assert.strictEqual((await G.list('g2')).length, 0, 'another server sees nothing');

  const done = await G.finish(guild, rec.messageId, NOW + 60_000, () => 0);
  assert.deepStrictEqual(done.winnerIds, ['a', 'b']);
  assert.strictEqual(await G.finish(guild, rec.messageId), null, 'only once');
  assert.strictEqual((await G.toggle(rec.messageId, 'z')).state, 'ended');

  const again = await G.reroll(guild, rec.messageId, () => 0);
  assert.deepStrictEqual(again.winnerIds, ['c'], 'only entries who have not won');
  assert.strictEqual(await G.reroll(guild, 'nope'), null);

  // a second reroll never hands it back to an earlier winner, and with nobody left it says so, not "Nobody entered"
  const empty = await G.reroll(guild, rec.messageId, () => 0);
  assert.deepStrictEqual(empty.winnerIds, []);
  assert.match(G.view(empty).embeds[0].data.description, /Everyone who entered has already won/);
  assert.match(sent.at(-1).content, /A Key\*\*: Everyone who entered has already won/);
  assert.match(G.view({ ...empty, entries: [] }).embeds[0].data.description, /Nobody entered/);
});

test('the sweep ends what is due, leaves the rest, and forgets old ones', async () => {
  const due = await G.create(channel, { guildId: 'g1', prize: 'Due', winners: 1, ms: 60_000, hostId: 'h' }, NOW);
  const later = await G.create(channel, { guildId: 'g1', prize: 'Later', winners: 1, ms: 3_600_000, hostId: 'h' }, NOW);
  const client = { guilds: { cache: new Map([['g1', guild]]) } };
  await G.sweep(client, NOW + 61_000);
  const all = await getStore('giveaways').all();
  assert.ok(all[due.messageId].ended && !all[later.messageId].ended);
  assert.deepStrictEqual(all[due.messageId].winnerIds, [], 'nobody entered');
  await G.sweep(client, NOW + 61_000 + 31 * 86_400_000);
  assert.strictEqual((await getStore('giveaways').all())[due.messageId], undefined);
});

test('the Enter button joins, refreshes the count and answers privately', async () => {
  const rec = await G.create(channel, { guildId: 'g1', prize: 'Btn', winners: 1, ms: 60_000, hostId: 'h' }, NOW);
  const calls = [];
  const click = { isButton: () => true, customId: G.ENTER_ID, message: { id: rec.messageId }, user: { id: 'u1' },
    update: async (p) => calls.push(['update', p.embeds[0].data.fields.find((f) => f.name === 'Entries').value]),
    followUp: async (p) => calls.push(['followUp', p.content]), reply: async (p) => calls.push(['reply', p.content]) };
  assert.ok(routes[0].matches(click));
  await routes[0].execute(click);
  assert.deepStrictEqual(calls, [['update', '**1**'], ['followUp', "You're in. Press Enter again to leave."]]);
});
