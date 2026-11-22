// Preloaded by `npm test` (node --require./test/setup.js --test): the tests run as one server, like an interaction does.
// A test about two servers uses runInGuild from src/utils/guildContext.js.
// Every test gets a throwaway data folder unless its file sets its own, so no test can ever write the live data/ (a stray run once left
// `test-guild:qq` in data/xp.json and quests.json).
process.env.DATA_DIR ??= require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'));
require('../src/utils/guildContext').enterGuild('test-guild');
