// The bot's own permissions: naming what it lacks when Discord refuses, and the setup checks.
const test = require('./group')(__filename);
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');
const { permissionProblem, botMissing } = require('../src/utils/permissions');

test('bot permission messages', () => {
  const bits = (...names) => new PermissionsBitField(names);
  const refused = { code: 50013 };

  // a refused command names what the bot lacks in the channel
  const msg = permissionProblem({ appPermissions: bits('ViewChannel', 'SendMessages') }, refused);
  assert.match(msg, /\*\*Move Members\*\*/);
  assert.doesNotMatch(msg, /Send Messages/);
  // has everything here: still says it's a permission, not "something went wrong"
  assert.match(permissionProblem({ appPermissions: bits(PermissionsBitField.All) }, { code: 50001 }), /Discord doesn't say which/);
  // any other error is left to the usual message
  assert.equal(permissionProblem({ appPermissions: bits() }, new Error('boom')), null);

  // setup checks: in a category, and server-wide when there is none
  const guild = (server, inCategory) => ({ members: { me: { permissions: server, permissionsIn: () => inCategory } } });
  const category = { toString: () => '<#cat>' };
  assert.match(botMissing(guild(bits(), bits('ManageChannels')), category, ['ManageChannels', 'MoveMembers']), /missing \*\*Move Members\*\* in <#cat>\. Give my role that/);
  assert.equal(botMissing(guild(bits('ManageChannels', 'MoveMembers'), bits()), null, ['ManageChannels', 'MoveMembers']), null);
});

test('the hello when the bot joins a server', () => {
  const { helloChannel } = require('../src/events/guilds');
  const text = (id, rawPosition, canPost) => ({ id, rawPosition, type: 0, canPost });
  const guild = (system, ...channels) => ({
    systemChannel: system,
    channels: { cache: new Map(channels.map((c) => [c.id, c])) },
    members: { me: { permissionsIn: (c) => ({ has: () => c.canPost }) } },
  });
  const rules = text('rules', 0, false), general = text('general', 1, true), chat = text('chat', 2, true);
  // the system channel when the bot can post there
  assert.equal(helloChannel(guild(chat, rules, general, chat)), chat);
  // else the top channel it can post in
  assert.equal(helloChannel(guild(rules, rules, chat, general)), general);
  // nowhere to post: nothing is sent
  assert.equal(helloChannel(guild(null, rules)), null);
});
