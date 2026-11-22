// JSON-file storage in /data, through jsonAdapter.js. Velvet's bot also supports MongoDB, but it
// isn't needed here yet.
const { createJsonStore } = require('./jsonAdapter');
const { currentGuild } = require('../utils/guildContext');

// Stores whose entries are a member's own progress: one copy per server. Their keys are saved as
// `<server id>:<user id>`. `getStore` hands back a view of the current server's part, so callers
// keep using plain user ids. guildContext.js says which server the work is for. `all()` lists only
// this server's entries, ids without the prefix.
const PER_SERVER = new Set(['xp', 'farm', 'quests', 'lockle', 'hideouts']);

// Wraps a raw store so every key is read and saved under the current server's prefix.
function serverView(rawStore) {
  const keyInServer = (key) => `${currentGuild()}:${key}`;
  return {
    get: (key) => rawStore.get(keyInServer(key)),
    set: (key, entry) => rawStore.set(keyInServer(key), entry),
    delete: (key) => rawStore.delete(keyInServer(key)),
    update: (key, mutator, options) => rawStore.update(keyInServer(key), mutator, options),
    take: (key, predicate) => rawStore.take(keyInServer(key), predicate),
    async all() {
      const prefix = `${currentGuild()}:`;
      const serverEntries = Object.entries(await rawStore.all())
        .filter(([savedKey]) => savedKey.startsWith(prefix))
        .map(([savedKey, entry]) => [savedKey.slice(prefix.length), entry]);
      return Object.fromEntries(serverEntries);
    },
  };
}

// The store called `name`; a per-server one is the current server's view of it.
function getStore(name) {
  const rawStore = createJsonStore(name);
  return PER_SERVER.has(name) ? serverView(rawStore) : rawStore;
}

// Every server's entries together, keys as saved.
// Only for the one-time migration, backups and the transfer.
const getRawStore = createJsonStore;

module.exports = { getStore, getRawStore, PER_SERVER };
