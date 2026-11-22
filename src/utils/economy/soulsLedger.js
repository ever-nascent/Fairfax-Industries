// The souls ledger: one line for every change to a member's souls: who, how much, the balance after,
// why. Append-only JSON lines in data/soulsLedger.jsonl, with one older file kept, so a wrong balance
// can be traced, a staff slip undone from the old value, and the economy checked: what each faucet
// pays and each sink takes.
// A Hero Farming hero's own souls are logged here too, tagged with the hero in `h`. They are separate
// per hero, not the server balance, and their `b` is that hero's souls after the change.
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('../../storage/jsonAdapter');
const { currentGuild } = require('../guildContext');
const { GUILD_ID } = require('../../config');
const { rejuvIcon } = require('../format');

const currentLedgerPath = () => path.join(DATA_DIR, 'soulsLedger.jsonl');
const oldLedgerPath = () => path.join(DATA_DIR, 'soulsLedger.1.jsonl');
const MAX_BYTES = 8 * 1024 * 1024; // past this the file becomes the "old" one

// Reason names, as each caller passes them, and how they read to members.
const LABELS = {
  'level-up': 'Level-up',
  urn: 'Soul Urn',
  trivia: 'Trivia',
  'soul-bag': 'Soul Bag',
  lockle: 'Lockle',
  quest: 'Quest',
  jackpot: 'Jackpot', // Tickets bought take souls and the pot won pays them, economy/jackpot.js
  farm: 'Hero Farming',
  'farm-shop': 'Hero Farming Item Shop',
  // Oct 11, once: the server balance went into Haze's own souls, economy.js moveToHeroes
  'farm-move': 'Moved to Hero Souls',
  'shop:card': 'Hero Card',
  'shop:boost': 'Soul Boost',
  'shop:rejuv': 'Rejuv',
  'shop:color': 'Color Role',
  hideout: 'Hideout',
  staff: 'Staff Edit',
  other: 'Other',
};
const GAME_LABELS = {
  doorman: 'Guess the Door',
  bj: 'Blackjack',
  hat: 'Rabbit in the Hat',
  clock: 'Borrowed Time',
  mines: "Bebop's Bombs",
  keg: 'Powder Keg',
  duel: 'Duel of Stances',
  roulette: 'Shotgun Roulette',
  remling: 'Remling Race',
  suitcase: 'Deal or No Deal',
  case: "Abrams' Interrogation",
};

// How a reason reads to members. 'game:<id>' reads as that game's name, and Rejuv gets the
// Rejuv emoji in front. A reason with no label reads as itself.
function label(reason) {
  if (reason === 'shop:rejuv') return `${rejuvIcon()}Rejuv`;
  if (!reason.startsWith('game:')) return LABELS[reason] ?? reason;
  const gameId = reason.slice(5);
  return GAME_LABELS[gameId] ?? gameId;
}

// Every line says which server it happened in, in `g`. Lines from before the bot went per-server
// have none: they are Fairfax's.
const guildOf = (line) => line.g ?? GUILD_ID;

// Once the current file passes MAX_BYTES it becomes the old file, replacing the one before.
function rotateFullLedger() {
  const ledgerPath = currentLedgerPath();
  const isFull = fs.existsSync(ledgerPath) && fs.statSync(ledgerPath).size > MAX_BYTES;
  if (isFull) fs.renameSync(ledgerPath, oldLedgerPath());
}

// Adds a line. `meta` is a reason string or { reason, with, hero }: `with` is the other member,
// for a duel's pot, and `hero` marks a farm hero's own souls.
// Never throws: a full disk must not undo a purchase.
function record(userId, delta, meta, balance) {
  if (!delta) return;
  const lineMeta = typeof meta === 'string' ? { reason: meta } : meta ?? {};
  const { reason = 'other', with: otherMemberId, hero } = lineMeta;
  const guildId = currentGuild();
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    rotateFullLedger();
    const line = {
      t: Date.now(),
      g: guildId,
      u: userId,
      d: delta,
      b: balance,
      r: reason,
      ...(otherMemberId ? { w: otherMemberId } : {}),
      ...(hero ? { h: hero } : {}),
    };
    fs.appendFileSync(currentLedgerPath(), `${JSON.stringify(line)}\n`);
  } catch (error) {
    console.error('[ledger] Could not write:', error.message);
  }
}

// One ledger line parsed, or null when the line is damaged.
function parseLine(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Every line in one ledger file, parsed, or none when the file doesn't exist.
function readLedgerFile(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(parseLine);
}

// Every line of the current server, oldest first: the old file, then the current one.
function readGuildLines() {
  const guildId = currentGuild();
  return [oldLedgerPath(), currentLedgerPath()]
    .flatMap(readLedgerFile)
    .filter((line) => line && guildOf(line) === guildId);
}

// A member's last `count` changes, newest first. `heroes: false` keeps only the server balance,
// leaving out their farm heroes' own souls; `hero: '<name>'` keeps only that hero's.
const history = (userId, count = 10, { heroes = true, hero } = {}) =>
  readGuildLines()
    .filter((line) => line.u === userId && (heroes || !line.h) && (!hero || line.h === hero))
    .slice(-count)
    .reverse();

// Adds a ledger line to its reason's row: souls in, souls out and how many lines.
function tallyReason(rowsByReason, line) {
  const row = rowsByReason.get(line.r) ?? { reason: line.r, in: 0, out: 0, count: 0 };
  if (line.d > 0) row.in += line.d;
  else row.out -= line.d;
  row.count++;
  rowsByReason.set(line.r, row);
}

// Adds a duel pot's line to its winner>loser pair.
function tallyDuelPot(pairsByKey, line) {
  const pairKey = `${line.u}>${line.w}`;
  const pair = pairsByKey.get(pairKey) ?? { winner: line.u, loser: line.w, count: 0, souls: 0 };
  pair.count++;
  pair.souls += line.d / 2; // a pot is both stakes; the winner's own half isn't a transfer
  pairsByKey.set(pairKey, pair);
}

const netSouls = (row) => row.in - row.out;

// What came in and went out per reason since `since`, a ms timestamp, plus duel pots by pair.
// Returns { rows: [{ reason, in, out, count }] sorted by net,
// pairs: [{ winner, loser, count, souls }] sorted by count }.
function report(since = 0) {
  const rowsByReason = new Map();
  const pairsByKey = new Map();
  for (const line of readGuildLines()) {
    if (line.t < since) continue;
    tallyReason(rowsByReason, line);
    if (line.w) tallyDuelPot(pairsByKey, line);
  }
  return {
    rows: [...rowsByReason.values()].sort((left, right) => netSouls(right) - netSouls(left)),
    pairs: [...pairsByKey.values()].sort((left, right) => right.count - left.count),
  };
}

module.exports = { record, history, report, label, LABELS };
