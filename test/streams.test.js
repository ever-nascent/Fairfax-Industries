// Run: node --test
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const { checkLive, liveMessage, setDescription, getDescription } = require('../src/utils/server/streams');
const { GUILD_ID } = require('../src/config');

// Fake Twitch + TikTok: `live[platform]` is the current stream id (or null). First Twitch token is "expired".
const live = { twitch: null, tiktok: null };
let tokens = 0;
global.fetch = async (url, opts = {}) => {
  const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
  if (url.includes('oauth2/token')) return json({ access_token: `t${++tokens}` });
  if (url.includes('tiktok.com')) {
    const user = { roomId: live.tiktok || '', nickname: 'charmed.dl', avatarThumb: 'https://x/pfp.jpg' };
    return json({ data: { user, liveRoom: { status: live.tiktok ? 2 : 4, title: 'RANKED | DEADLOCK' } } });
  }
  if (opts.headers.Authorization === 'Bearer t1') return json({}, 401);
  if (url.includes('/streams')) return json({ data: live.twitch ? [{ id: live.twitch, user_login: 'charmedvt', user_name: 'CharmedVT', title: 'Deadlock ranked', game_name: 'Deadlock', thumbnail_url: 'https://x/live_{width}x{height}.jpg' }] : [] });
  if (url.includes('/users')) return json({ data: [{ profile_image_url: 'https://x/pfp.png' }] });
  throw new Error(url);
};
process.env.TWITCH_CLIENT_ID = process.env.TWITCH_CLIENT_SECRET = 'x';
const sent = [];
const channel = { send: async (m) => sent.push(m) };
const target = (platform) => ({ guildId: GUILD_ID, login: platform === 'twitch' ? 'charmedvt' : 'charmed.dl', channel });
const MIN = 60_000;
const T0 = Date.now();

for (const platform of ['twitch', 'tiktok']) {
  test(`${platform}: posts once per broadcast, not on a quick reconnect`, async () => {
    sent.length = 0;
    live[platform] = null;
    assert.strictEqual(await checkLive(platform, target(platform), T0), false); // first check, offline
    live[platform] = 'a';
    assert.strictEqual(await checkLive(platform, target(platform), T0 + 1 * MIN), true); // went live (Twitch: after an expired-token retry)
    assert.strictEqual(await checkLive(platform, target(platform), T0 + 2 * MIN), false); // still the same stream (or a bot restart)
    live[platform] = null;
    await checkLive(platform, target(platform), T0 + 3 * MIN);
    live[platform] = 'b';
    assert.strictEqual(await checkLive(platform, target(platform), T0 + 6 * MIN), false); // dropped 3 min, back: no second ping
    live[platform] = 'c';
    assert.strictEqual(await checkLive(platform, target(platform), T0 + 30 * MIN), true); // new stream after 24 min off
    assert.strictEqual(sent.length, 2);
    assert.deepStrictEqual(sent[0].allowedMentions, { parse: [] }); // nobody by default, never @everyone
    assert.doesNotMatch(sent[0].content, /@everyone|@here/);
    live[platform] = null;
  });
}

test('the very first check stays quiet even if already live (e.g. TikTok switched on mid-stream)', async () => {
  await require('../src/storage').getStore('twitch').delete('lastTiktok'); // as if TikTok alerts were just added
  sent.length = 0;
  live.tiktok = 'x';
  assert.strictEqual(await checkLive('tiktok', target('tiktok'), T0), false);
  assert.strictEqual(await checkLive('tiktok', target('tiktok'), T0 + MIN), false); // same stream: still quiet
  assert.strictEqual(sent.length, 0);
});

test('the messages link the stream; Twitch shows a thumbnail, TikTok the profile picture', () => {
  const tw = liveMessage('twitch', { name: 'CharmedVT', title: 't', url: 'https://www.twitch.tv/charmedvt', game: 'Deadlock', image: 'https://x/i.jpg' }).embeds[0].toJSON();
  assert.strictEqual(tw.url, 'https://www.twitch.tv/charmedvt');
  assert.strictEqual(tw.image.url, 'https://x/i.jpg');
  assert.strictEqual(tw.fields[0].value, 'Deadlock');
  const tt = liveMessage('tiktok', { name: 'charmed.dl', title: 't', url: 'https://www.tiktok.com/@charmed.dl/live', avatar: 'https://x/pfp.jpg' });
  assert.strictEqual(tt.content, ''); // no ping set: the embed says it all
  assert.match(tt.embeds[0].toJSON().author.name, /Is Live on TikTok/);
  assert.strictEqual(tt.embeds[0].toJSON().thumbnail.url, 'https://x/pfp.jpg');
});

test('the saved description goes under the title; empty means none', async () => {
  assert.strictEqual(await getDescription(GUILD_ID), '');
  await setDescription(GUILD_ID, 'Come hang out!');
  const s = { name: 'n', title: 't', url: 'https://x' };
  assert.strictEqual(liveMessage('tiktok', s, await getDescription(GUILD_ID)).embeds[0].toJSON().description, 'Come hang out!');
  assert.strictEqual(liveMessage('tiktok', s, '').embeds[0].toJSON().description, undefined);
});

test('a ping setting changes what an alert mentions', () => {
  const s = { name: 'n', title: 't', url: 'https://x' };
  assert.deepStrictEqual(liveMessage('tiktok', s, '', 'none').allowedMentions, { parse: [] });
  const role = liveMessage('tiktok', s, '', '123456');
  assert.strictEqual(role.content, '<@&123456>');
  assert.deepStrictEqual(role.allowedMentions, { roles: ['123456'] });
});

test('another server has its own state and nothing is set by default', async () => {
  const { getConfig } = require('../src/utils/server/streams');
  assert.strictEqual((await getConfig('999')).channelId, null);
  sent.length = 0;
  const other = { guildId: '999', login: 'someone', channel };
  live.twitch = 'z';
  assert.strictEqual(await checkLive('twitch', other, T0), false); // its first check stays quiet, whatever Fairfax's state is
  live.twitch = null;
});

test('added streamers: capped, no duplicates, each has its own live state', async () => {
  const S = require('../src/utils/server/streams');
  assert.deepStrictEqual(await S.addStreamer('777', 'twitch', 'Alpha', 'u1'), { ok: true });
  assert.deepStrictEqual(await S.addStreamer('777', 'twitch', 'alpha', 'u2'), { ok: false, reason: 'dup' });
  assert.deepStrictEqual(await S.addStreamer('777', 'tiktok', 'alpha', 'u2'), { ok: true }, 'same name, other platform');
  for (let i = 0; i < S.MAX_STREAMERS - 2; i++) await S.addStreamer('777', 'twitch', `name${i}`, 'u1');
  assert.deepStrictEqual(await S.addStreamer('777', 'twitch', 'toomany', 'u1'), { ok: false, reason: 'full' });
  assert.strictEqual((await S.getConfig('777')).streamers.length, S.MAX_STREAMERS);
  assert.strictEqual(await S.removeStreamer('777', 'tiktok', 'alpha'), 'ok');
  assert.strictEqual(await S.removeStreamer('777', 'tiktok', 'alpha'), 'none');
  assert.strictEqual(await S.removeStreamer('777', 'twitch', 'ALPHA'), 'ok');
  assert.strictEqual((await S.getConfig('778')).streamers.length, 0, 'another server starts empty');
  // an added streamer's first check stays quiet and does not share state with the server's main Twitch
  sent.length = 0;
  live.twitch = 'q';
  const target = { guildId: '777', login: 'name0', channel, stateName: S.streamerState('twitch', 'name0') };
  assert.strictEqual(await S.checkLive('twitch', target, T0), false);
  live.twitch = 'q2';
  assert.strictEqual(await S.checkLive('twitch', target, T0 + 11 * 60_000), true);
  live.twitch = null;
});

test('alerts ping @everyone only when staff chose it, and never @here', () => {
  for (const ping of ['here', 'none', 'Everyone', '']) {
    const m = liveMessage('twitch', { name: 'x', title: 't', url: 'https://www.twitch.tv/x' }, '', ping);
    assert.deepStrictEqual(m.allowedMentions, { parse: [] });
    assert.doesNotMatch(m.content, /@everyone|@here/);
  }
  const all = liveMessage('twitch', { name: 'x', title: 't', url: 'https://www.twitch.tv/x' }, '', 'everyone');
  assert.deepStrictEqual(all.allowedMentions, { parse: ['everyone'] });
  assert.strictEqual(all.content, '@everyone');
  assert.deepStrictEqual(liveMessage('twitch', { name: 'x', title: 't', url: 'https://www.twitch.tv/x' }, '', '123').allowedMentions, { roles: ['123'] });
});

test('one streamer live on both platforms pings once', async () => {
  const S = require('../src/utils/server/streams');
  const both = (platform) => ({ guildId: '555', login: 'dual', channel, person: 'x:dual', ping: '123' });
  sent.length = 0;
  live.twitch = live.tiktok = null;
  await S.checkLive('twitch', both(), T0);
  await S.checkLive('tiktok', both(), T0);
  live.twitch = 't1';
  assert.strictEqual(await S.checkLive('twitch', both(), T0 + MIN), true);
  live.tiktok = 'k1';
  assert.strictEqual(await S.checkLive('tiktok', both(), T0 + 2 * MIN), true);
  assert.strictEqual(sent.length, 2);
  assert.strictEqual(sent[0].content, '<@&123>');
  assert.strictEqual(sent[1].content, '', 'the second platform posts without the ping');
  live.twitch = live.tiktok = null;
});

test('Twitch: a name that does not exist is refused, an offline one is fine', async () => {
  const { PLATFORMS } = require('../src/utils/server/streams');
  const saved = global.fetch;
  global.fetch = async (url) => ({ ok: true, status: 200, json: async () => ({ data: url.includes('nobody') ? [] : [{}] }) });
  await assert.rejects(PLATFORMS.twitch.verify('nobody'));
  await PLATFORMS.twitch.verify('someone');
  global.fetch = saved;
});
