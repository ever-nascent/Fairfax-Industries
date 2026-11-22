// One-time move to a per-server economy: the bot goes public, and every server has its own souls,
// XP and progress. Until then member data was saved under the user id alone, because the bot served
// one server. Now it is saved under `<server id>:<user id>` by storage/index.js, so everything saved
// so far becomes Fairfax's. Run once at startup, before anything reads the data:
//   1. copy the files into data/pre-per-server-backup/<time>/. If this fails nothing is changed
//      and the bot does not start;
//   2. rekey every member entry of the xp, farm, quests, lockle and hideouts stores. A key that
//      already has a ':' is done, and Lockle's shared 'daily' build stays;
//   3. stamp the games still in progress with their server, since they are paid back in that
//      server when they time out;
//   4. remember it is done: `perServer` in the economy store. Running it again changes nothing.
// The souls ledger is not rewritten: a line without a server, `g`, counts as Fairfax's.
// See soulsLedger.js.
const fs = require('node:fs');
const path = require('node:path');
const { getRawStore, PER_SERVER } = require('../../storage');
const { DATA_DIR, flushPending } = require('../../storage/jsonAdapter');
const { GUILD_ID } = require('../../config');
const { copyDataFiles } = require('./backup');

const NON_MEMBER_KEYS = { lockle: ['daily'] }; // keys in a per-server store that belong to no member
const GAME_STORES = [
  'doormanGames',
  'blackjackGames',
  'hatGames',
  'clockGames',
  'minesGames',
  'kegGames',
  'duelGames',
  'rouletteGames',
  'remlingGames',
  'pocketGames',
  'hangmanGames',
  'interrogationGames',
];

// Copies every file the move rewrites into a new timestamped folder and returns that folder.
function backupFiles() {
  flushPending();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(DATA_DIR, 'pre-per-server-backup', stamp);
  fs.mkdirSync(backupDir, { recursive: true });
  const fileNames = [...PER_SERVER, ...GAME_STORES, 'economy']
    .map((storeName) => `${storeName}.json`)
    .concat(['soulsLedger.jsonl', 'soulsLedger.1.jsonl']);
  copyDataFiles(fileNames, backupDir);
  return backupDir;
}

// Saves every member key of one per-server store under Fairfax as `<server id>:<user id>`.
// Returns how many keys moved.
async function rekeyMemberStore(storeName) {
  const store = getRawStore(storeName);
  const rekeyed = {};
  let movedCount = 0;
  for (const [key, savedEntry] of Object.entries(await store.all())) {
    if (key.includes(':') || NON_MEMBER_KEYS[storeName]?.includes(key)) {
      rekeyed[key] = savedEntry;
      continue;
    }
    rekeyed[`${GUILD_ID}:${key}`] = savedEntry;
    movedCount++;
  }
  if (movedCount) await store.replaceAll(rekeyed);
  return movedCount;
}

// Stamps every game still in progress in one game store with Fairfax's id.
// Returns how many it stamped.
async function stampOpenGames(storeName) {
  const store = getRawStore(storeName);
  const savedGames = await store.all();
  const openGames = Object.entries(savedGames).filter(([, game]) => game && !game.guildId);
  if (!openGames.length) return 0;
  const stampedGames = openGames.map(([gameId, game]) => [gameId, { ...game, guildId: GUILD_ID }]);
  await store.replaceAll({ ...savedGames, ...Object.fromEntries(stampedGames) });
  return openGames.length;
}

// The whole move, steps 1 to 4 above. Returns false when it was already done, true when it ran.
// Throws if the backup fails, before anything is changed.
async function migratePerServer() {
  const economy = getRawStore('economy');
  if (await economy.get('perServer')) return false;
  const backupDir = backupFiles();
  const movedCounts = {};
  for (const storeName of PER_SERVER) movedCounts[storeName] = await rekeyMemberStore(storeName);
  let stampedCount = 0;
  for (const storeName of GAME_STORES) stampedCount += await stampOpenGames(storeName);
  await economy.set('perServer', true);
  const movedSummary = Object.entries(movedCounts)
    .map(([storeName, movedCount]) => `${movedCount} ${storeName}`)
    .join(', ');
  console.log(`[per-server] Member data now saved per server: ${movedSummary}; ${stampedCount} game(s) in progress stamped (backup in ${backupDir})`);
  return true;
}

module.exports = { migratePerServer };
