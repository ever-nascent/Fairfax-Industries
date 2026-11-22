// /embed and /say: the form's fields make the embed, a bad color or picture link is refused, and both commands load.
const test = require('./group')(__filename);
const assert = require('node:assert');
const { buildEmbed } = require('../src/commands/admin/embed');
const { REPLY_COLOR } = require('../src/config');

test('fields make the embed; empty ones are left out; bad ones are refused', () => {
  const full = buildEmbed({ title: ' Season 2 ', message: 'Hi', color: '#E0A84F', image: 'https://x.com/a.png', footer: 'Good luck.' }).embed.toJSON();
  assert.deepStrictEqual([full.title, full.description, full.color, full.image.url, full.footer.text], ['Season 2', 'Hi', 0xe0a84f, 'https://x.com/a.png', 'Good luck.']);
  const bare = buildEmbed({ title: '', message: 'Hi', color: '', image: '', footer: '' }).embed.toJSON();
  assert.deepStrictEqual(bare, { color: REPLY_COLOR, description: 'Hi' });
  assert.ok(buildEmbed({ message: 'Hi', color: 'red', image: '' }).error);
  assert.ok(buildEmbed({ message: 'Hi', color: '', image: 'http://x.com/a.png' }).error);
});

test('/embed and /say load as commands with a channel and a ping', () => {
  const commands = require('../src/handlers/loadCommands').loadCommands();
  for (const name of ['embed', 'say']) {
    assert.deepStrictEqual(commands.get(name).data.toJSON().options.map((o) => o.name), ['channel', 'ping'], name);
  }
});
