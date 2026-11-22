// Daily copies of the files that hold members' souls and progress: data/backups/<UTC date>/, the newest 7 kept.
// The live files are written write-through, so a deleted or damaged file would otherwise lose everything.
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR, flushPending } = require('../../storage/jsonAdapter');

const BACKED_UP_FILES = [
  'xp.json',
  'xpSettings.json',
  'farm.json',
  'economy.json',
  'hideouts.json',
  'lockle.json',
  'quests.json',
  'jackpot.json',
  'soulsLedger.jsonl',
  'tournaments.json',
  'tournamentSettings.json',
  'ticketSettings.json',
  'ticketPanels.json',
  'tickets.json',
  'ticketHistory.json',
  'ticketFeedback.json',
  'ticketTags.json',
  'tempvoiceConfig.json',
  'tempvoiceRooms.json',
  'tempvoiceSaved.json',
  'shopSettings.json',
  'colorRoles.json',
];
const KEEP_DAYS = 7;

// Copies each of `fileNames` that exists in data/ into `intoDir`, which must already exist.
// `copyNameOf` names each copy; by default a copy keeps its file's name.
function copyDataFiles(fileNames, intoDir, copyNameOf = (fileName) => fileName) {
  for (const fileName of fileNames) {
    const sourcePath = path.join(DATA_DIR, fileName);
    if (!fs.existsSync(sourcePath)) continue;
    fs.copyFileSync(sourcePath, path.join(intoDir, copyNameOf(fileName)));
  }
}

// Copies BACKED_UP_FILES into today's folder unless it already exists, then deletes all but
// the newest KEEP_DAYS folders. Returns the folder made, or null when today's was already there.
function backupToday(now = new Date()) {
  const backupsDir = path.join(DATA_DIR, 'backups');
  const todayDir = path.join(backupsDir, now.toISOString().slice(0, 10));
  if (fs.existsSync(todayDir)) return null;
  flushPending(); // chat XP is held in memory for a few seconds
  fs.mkdirSync(todayDir, { recursive: true });
  copyDataFiles(BACKED_UP_FILES, todayDir);
  // Folder names are UTC dates, so sorting puts the oldest first.
  const oldFolders = fs.readdirSync(backupsDir).sort().slice(0, -KEEP_DAYS);
  for (const oldFolder of oldFolders) {
    fs.rmSync(path.join(backupsDir, oldFolder), { recursive: true, force: true });
  }
  return todayDir;
}

module.exports = { backupToday, copyDataFiles, KEEP_DAYS };
