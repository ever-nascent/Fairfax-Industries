// /command-channels rules: only / block / categories / threads / the exempt command.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
const test = require('./group')(__filename);
const assert = require('node:assert/strict');
const { toggle, reset, whereNot } = require('../src/utils/server/commandChannels');

test('command channel rules', async () => {
  const ch = (id, parentId, parent) => ({ id, parentId, parent });
  const cat = ch('cat'), a = ch('a', 'cat', cat), b = ch('b'), thread = ch('t', 'a', a);

  assert.equal(await whereNot('g-cc', 'rank', a), null); // no rule: anywhere
  await toggle('g-cc', 'rank', 'only', 'cat');
  assert.equal(await whereNot('g-cc', 'rank', a), null); // category covers its channel
  assert.equal(await whereNot('g-cc', 'rank', thread), null); // and a thread in it
  assert.match(await whereNot('g-cc', 'rank', b), /only be used in <#cat>/);
  await toggle('g-cc', 'rank', 'block', 'a');
  assert.match(await whereNot('g-cc', 'rank', thread), /can't be used/); // block wins
  assert.equal(await whereNot('g-cc', 'command-channels', b), null); // exempt
  await reset('g-cc', 'rank');
  assert.equal(await whereNot('g-cc', 'rank', b), null);
});
