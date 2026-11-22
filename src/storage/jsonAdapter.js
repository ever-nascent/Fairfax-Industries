// Where all saved data lives: one JSON file per store in data/. DATA_DIR points at a temp folder
// in tests.
// Each file is kept in memory and written through on every change, atomically: a .tmp file is
// renamed over the old one, so a crash never leaves half a file.
// Use it through storage/index.js `getStore(name)`; never write data/ files by hand while the bot
// runs.
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { withLock } = require('./mutex');

// DATA_DIR env var lets tests use a throwaway folder instead of the live data.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

// The path of the JSON file a collection is saved in.
function filePathFor(collection) {
  return path.join(DATA_DIR, `${collection}.json`);
}

// The text a collection is saved as: JSON with two-space indents.
const toFileText = (collectionData) => JSON.stringify(collectionData, null, 2);

// A clone of the entry saved under `key`, or null when there is none.
const cloneEntry = (collectionData, key) => structuredClone(collectionData[key] ?? null);

// Each collection is read from disk once and kept in memory; every write goes to disk too.
// Only this process writes data/, so the copy can't go stale. Callers get clones, so nothing they
// do to a returned value changes the cache without going through set/update.
const cachedCollections = new Map(); // collection -> parsed data
// Collections changed in memory but not yet on disk, from deferred writes.
const unsavedCollections = new Set();
let flushTimer = null;
const FLUSH_DELAY_MS = 5000;

// The collection's data, read from disk the first time and from memory after. This is the cached
// object itself, so anything handed to a caller has to be cloned first.
function readCollection(collection) {
  if (cachedCollections.has(collection)) return cachedCollections.get(collection);
  const filePath = filePathFor(collection);
  const savedData = fs.existsSync(filePath)
    ? JSON.parse(fs.readFileSync(filePath, 'utf8') || '{}')
    : {};
  cachedCollections.set(collection, savedData);
  return savedData;
}

// Writes every collection with deferred changes, synchronously. It also runs on exit.
// A collection that fails to save is logged and stays unsaved for the next flush.
function flushPending() {
  clearTimeout(flushTimer);
  flushTimer = null;
  for (const collection of unsavedCollections) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(filePathFor(collection), toFileText(cachedCollections.get(collection)));
      unsavedCollections.delete(collection);
    } catch (error) {
      console.error(`[storage] Could not save ${collection}:`, error.message);
    }
  }
}
process.on('exit', flushPending);

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [25, 50, 100, 200, 400];

// The last resort when the rename keeps failing: a plain copy over the live file. It isn't atomic,
// but it is far better than losing the write or crashing the caller. If the copy fails too, the
// staging file is removed and the rename's error is thrown.
function copyOverOrThrow(stagingPath, filePath, renameError) {
  try {
    fs.copyFileSync(stagingPath, filePath);
    fs.unlinkSync(stagingPath);
  } catch {
    try {
      fs.unlinkSync(stagingPath);
    } catch {
      // Best-effort cleanup: the rename/copy failure below is the real
      // error, and a leftover temp file must not mask it.
    }
    throw renameError;
  }
}

// Write to a temp file then rename so a crash mid-write can't truncate or
// corrupt the live collection file. A rename is atomic on the same filesystem.
// On Windows the rename can transiently fail with EPERM/EBUSY while antivirus
// or the search indexer holds the destination file: retry with backoff, then
// fall back to a plain copy.
async function writeCollection(collection, collectionData) {
  unsavedCollections.delete(collection); // this write carries any deferred changes too
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const filePath = filePathFor(collection);
  const stagingPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, toFileText(collectionData));

  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(stagingPath, filePath);
      return;
    } catch (error) {
      const canRetry = RETRYABLE_RENAME_CODES.has(error.code)
        && attempt < RENAME_RETRY_DELAYS_MS.length;
      if (!canRetry) return copyOverOrThrow(stagingPath, filePath, error);
      await sleep(RENAME_RETRY_DELAYS_MS[attempt]);
    }
  }
}

// A store saved in data/<collection>.json. Reads hand back clones. Every change holds the
// collection's lock and is on disk before it resolves, unless an update asks to be deferred.
function createJsonStore(collection) {
  return {
    async get(key) {
      return cloneEntry(readCollection(collection), key);
    },
    async set(key, entry) {
      return withLock(collection, async () => {
        const collectionData = readCollection(collection);
        collectionData[key] = structuredClone(entry);
        await writeCollection(collection, collectionData);
        return entry;
      });
    },
    async delete(key) {
      return withLock(collection, async () => {
        const collectionData = readCollection(collection);
        delete collectionData[key];
        await writeCollection(collection, collectionData);
      });
    },
    // Atomically read the current value for a key, run it through `mutator`, and
    // persist the result. The whole sequence holds the collection lock, so
    // concurrent updates can't lose each other's writes. If `mutator` returns the
    // value it was given unchanged, nothing is written.
    // `defer: true`: the change is kept in memory and written within FLUSH_DELAY_MS, by the next
    // normal write to this collection, or on exit, whichever comes first. Only for changes that
    // can be lost in a crash, like chat XP.
    async update(key, mutator, { defer = false } = {}) {
      return withLock(collection, async () => {
        const collectionData = readCollection(collection);
        const currentEntry = cloneEntry(collectionData, key);
        const nextEntry = mutator(currentEntry);
        if (nextEntry === currentEntry) return nextEntry;
        collectionData[key] = structuredClone(nextEntry);
        if (!defer) return writeCollection(collection, collectionData).then(() => nextEntry);
        unsavedCollections.add(collection);
        flushTimer ??= setTimeout(flushPending, FLUSH_DELAY_MS).unref();
        return nextEntry;
      });
    },
    // Deletes `key` if `predicate(value)` holds, inside the lock, so nothing can change it in
    // between. Returns the deleted value, or null.
    async take(key, predicate) {
      return withLock(collection, async () => {
        const collectionData = readCollection(collection);
        const currentEntry = cloneEntry(collectionData, key);
        if (!currentEntry || !predicate(currentEntry)) return null;
        delete collectionData[key];
        await writeCollection(collection, collectionData);
        return currentEntry;
      });
    },
    async all() {
      return structuredClone(readCollection(collection));
    },
    // Replaces the whole collection in one write.
    // The per-server migration rekeys every entry at once.
    async replaceAll(newCollectionData) {
      return withLock(collection, async () => {
        readCollection(collection); // make sure the cache has this collection before it is replaced
        cachedCollections.set(collection, structuredClone(newCollectionData));
        await writeCollection(collection, newCollectionData);
      });
    },
  };
}

module.exports = { createJsonStore, DATA_DIR, flushPending };
