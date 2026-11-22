// Run: node --test
// Uses a throwaway data folder so the bot's real data is never touched.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert');
const rr = require('../src/utils/server/reactionRoles');

test('drafts are saved to storage (survive a restart)', async () => {
  await rr.startDraft('g', 'u', { title: 'T', channelId: 'c', mode: 'single' });
  const draft = await rr.getDraft('g', 'u');
  rr.addPair(draft, '🔥', { id: 'r1' });
  await rr.saveDraft('g', 'u', draft);
  delete require.cache[require.resolve('../src/utils/server/reactionRoles')]; // fresh module, like a restart
  const again = await require('../src/utils/server/reactionRoles').getDraft('g', 'u');
  assert.deepStrictEqual(again.pairs, [{ key: '🔥', display: '🔥', roleId: 'r1' }]);
  await rr.clearDraft('g', 'u');
  assert.strictEqual(await rr.getDraft('g', 'u'), null);
});

test('a draft is full at 20 options, but re-adding an emoji is allowed', () => {
  const draft = { pairs: [] };
  for (let i = 0; i < rr.MAX_OPTIONS; i++) rr.addPair(draft, `<:e${i}:${100000000000000000n + BigInt(i)}>`, { id: `r${i}` });
  assert.strictEqual(rr.draftIsFull(draft, '🔥'), true);
  assert.strictEqual(rr.draftIsFull(draft, '<:e3:100000000000000003>'), false);
  assert.strictEqual(rr.draftIsFull({ pairs: [] }, '🔥'), false);
});

test('roleProblem blocks roles the bot cannot give', () => {
  const guild = { id: 'g', members: { me: { roles: { highest: { position: 5 } } } } };
  const role = (position, extra = {}) => ({
    id: 'r',
    managed: false,
    toString: () => '@Role',
    comparePositionTo: (other) => position - other.position,
    ...extra,
  });
  assert.strictEqual(rr.roleProblem(role(3), guild), null);
  assert.match(rr.roleProblem(role(5), guild), /at or above my highest role/);
  assert.match(rr.roleProblem(role(9), guild), /at or above my highest role/);
  assert.match(rr.roleProblem(role(1, { managed: true }), guild), /Bot or integration/);
  assert.match(rr.roleProblem(role(0, { id: 'g' }), guild), /@everyone/);
});

test('a menu whose emoji was replaced: stale keys found, ids swapped in the roles and the text, order kept', () => {
  const A = '100000000000000001', B = '100000000000000002', C = '100000000000000003', NEW = '200000000000000002';
  const menu = { roles: { [A]: 'r1', [B]: 'r2', '🔥': 'r3', [C]: 'r4' } };
  assert.deepStrictEqual(rr.staleKeys(menu, new Set([A, C])), [B]); // unicode keys are never stale
  assert.deepStrictEqual(rr.staleKeys(menu, new Set([A, B, C])), []);
  const text = `> <:haze:${A}> \`-\` <@&r1>\n> <:abrams:${B}> \`-\` <@&r2>`;
  assert.deepStrictEqual([...rr.emojiNames(text)], [[A, 'haze'], [B, 'abrams']]);
  const fixed = rr.swapEmojis(menu, text, new Map([[B, NEW]]));
  assert.deepStrictEqual(Object.entries(fixed.roles), [[A, 'r1'], [NEW, 'r2'], ['🔥', 'r3'], [C, 'r4']]);
  assert.strictEqual(fixed.text, `> <:haze:${A}> \`-\` <@&r1>\n> <:abrams:${NEW}> \`-\` <@&r2>`);
});

test('a menu made as a gate also gives its unlock role, and only that menu does', async () => {
  const { saveMenu, getMenu, saveMenuUnlock } = require('../src/utils/server/reactionRoles');
  await saveMenu('gate1', 'srv', 'chan', { mode: 'multi', unlockRoleId: 'member-role', pairs: [{ key: 'a', roleId: 'r1' }] });
  assert.strictEqual((await getMenu('gate1')).unlockRoleId, 'member-role');
  await saveMenu('plain1', 'srv', 'chan', { mode: 'multi', pairs: [{ key: 'a', roleId: 'r1' }] });
  assert.strictEqual((await getMenu('plain1')).unlockRoleId, undefined);
  await saveMenuUnlock('gate1', await getMenu('gate1'), null);
  assert.strictEqual((await getMenu('gate1')).unlockRoleId, undefined);
});

test('a Dropdown menu: 25 roles to a dropdown, optional emojis, keyed by role, up to 125', () => {
  const ids = Array.from({ length: 50 }, (_, i) => String(100000000000000000n + BigInt(i)));
  const guild = { roles: { cache: new Map(ids.map((id, i) => [id, { name: `Role ${i}` }])) } };
  const options = ids.map((id, i) => [id, i === 0 ? '<:haze:123456789012345678>' : i === 1 ? '🔥' : null]);
  const [a, b] = rr.dropdownRows(guild, 'multi', options).map((row) => row.toJSON().components[0]);
  assert.deepStrictEqual([a.options.length, b.options.length, a.max_values], [25, 25, 25]);
  assert.strictEqual(a.placeholder, 'Roles: Role 0 – Role 24');
  assert.strictEqual(a.options[0].emoji.id, '123456789012345678');
  assert.strictEqual(a.options[1].emoji.name, '🔥');
  assert.strictEqual(a.options[2].emoji, undefined);
  assert.strictEqual(rr.dropdownRows(guild, 'single', options.slice(0, 3))[0].toJSON().components[0].placeholder, 'Pick a role');
  assert.strictEqual(rr.dropdownRows(guild, 'multi', options.slice(0, 3))[0].toJSON().components[0].placeholder, 'Pick your roles');
  assert.strictEqual(rr.dropdownRows(guild, 'single', options)[1].toJSON().components[0].max_values, 1);

  const draft = { style: 'dropdown', pairs: [] };
  rr.addPair(draft, null, { id: 'r1' });
  rr.addPair(draft, '🔥', { id: 'r1' }); // re-adding a role replaces its emoji
  assert.deepStrictEqual(draft.pairs, [{ key: 'r1', display: '🔥', roleId: 'r1' }]);
  assert.strictEqual(rr.buildEmbed(draft).data.description, undefined); // the dropdowns list the roles, not the embed
  draft.pairs = Array.from({ length: rr.DROPDOWN_MAX }, (_, i) => ({ key: `r${i}`, roleId: `r${i}` }));
  assert.strictEqual(rr.draftIsFull(draft, null, { id: 'new' }), true);
  assert.strictEqual(rr.draftIsFull(draft, null, { id: 'r3' }), false);
});

test('a Dropdown menu pick toggles roles; Single takes off the others; the unlock role stays', async () => {
  const pick = require('../src/components/reactionRoles').find((route) => route.label === 'Dropdown pick');
  await rr.saveMenu('dd1', 'srv', 'chan', { style: 'dropdown', mode: 'multi', unlockRoleId: 'unlock', pairs: ['r1', 'r2', 'r3'].map((id) => ({ key: id, roleId: id, display: id === 'r2' ? '🔥' : null })) });
  assert.deepStrictEqual(rr.menuOptions(await rr.getMenu('dd1')), [['r1', null], ['r2', '🔥'], ['r3', null]]);
  assert.deepStrictEqual(rr.staleKeys(await rr.getMenu('dd1'), new Set()), []);
  const has = new Set(['r2']);
  const said = [];
  const member = { roles: { cache: has, add: async (id) => has.add(id), remove: async (id) => has.delete(id) } };
  const click = (values, id = 'dd1') => pick.execute({
    message: { id, components: [] }, guildId: 'srv', member, values,
    update: async () => {}, followUp: async ({ embeds }) => said.push(embeds[0].data.description),
  });
  await click(['r1', 'r2']);
  assert.deepStrictEqual([...has].sort(), ['r1', 'unlock']);
  assert.strictEqual(said.at(-1), 'Added <@&r1>. Removed <@&r2>.');
  await rr.saveMenuMode('dd1', await rr.getMenu('dd1'), 'single');
  await click(['r3']);
  assert.deepStrictEqual([...has].sort(), ['r3', 'unlock']);
  assert.strictEqual(said.at(-1), 'Added <@&r3>. Removed <@&r1>.');
  await click(['r3']);
  assert.strictEqual(said.at(-1), 'Removed <@&r3>.');
  assert.ok(has.has('unlock'));
  await click(['r1'], 'untracked');
  assert.strictEqual(said.length, 3);
});
