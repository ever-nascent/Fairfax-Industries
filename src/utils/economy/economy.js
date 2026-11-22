// One knob for the whole souls economy. Souls are one universal currency, x10 everywhere.
// Every faucet and every price is written as "the old number x SCALE", so they stay in step.
// The faucets are /urn, level-ups, /trivia, Lockle and farm trips; the prices are the Shop,
// the Hideout and the games' minimum bets.
// Since Oct 11 Hero Farming's souls are each hero's own, apart from the server balance:
// see moveToHeroes below.
// Hero Farming's item prices are the wiki's own and are NOT scaled; the souls the economy pays
// are what grew to meet them.
const fs = require('node:fs');
const path = require('node:path');
const { getStore, getRawStore } = require('../../storage');
const { DATA_DIR } = require('../../storage/jsonAdapter');
const { copyDataFiles } = require('./backup');

const SCALE = 10;

// A copy of the souls files in data/economy-backup/ before a migration changes them.
// Each copy is named by the time, then `tag` if given, then the file.
function backupFiles(tag) {
  const backupDir = path.join(DATA_DIR, 'economy-backup');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const copyNameOf = (file) => `${stamp}${tag ? `-${tag}` : ''}-${file}`;
  copyDataFiles(['xp.json', 'farm.json'], backupDir, copyNameOf);
}

// Multiplies every member's server balance by `factor`, in every server.
async function growBalances(factor) {
  // every server's members, keys as saved, whichever server this runs for
  const xpStore = getRawStore('xp');
  for (const memberKey of Object.keys(await xpStore.all())) {
    await xpStore.update(memberKey, (member) => ({
      ...member,
      souls: Math.round((member.souls || 0) * factor),
    }));
  }
}

// One hero's progress, its earned farm souls and any own souls grown by `factor`.
const growProgress = (progress, factor) => ({
  ...progress,
  earned: Math.round((progress.earned || 0) * factor),
  ...('souls' in progress ? { souls: Math.round(progress.souls * factor) } : {}),
});

// A farm record with every hero's progress grown by `factor`.
// Older records keep one `earned` on the member, so that grows too.
function growFarmRecord(record, factor) {
  const grownRecord = 'earned' in record ? growProgress(record, factor) : record;
  const grownHeroes = Object.entries(record.heroes ?? {})
    .map(([heroName, progress]) => [heroName, growProgress(progress, factor)]);
  return { ...grownRecord, heroes: Object.fromEntries(grownHeroes) };
}

// Grows every member's hero progress by `factor`, in every server.
async function growHeroProgress(factor) {
  const farmStore = getRawStore('farm');
  for (const memberKey of Object.keys(await farmStore.all())) {
    await farmStore.update(memberKey, (record) => growFarmRecord(record, factor));
  }
}

// Run once at startup: when SCALE went up since the last run, members' balances and hero
// progress grow by the same factor, after a backup copy of both files. Hero progress is each
// hero's own souls and the farm souls earned, which sets the level. The stored scale makes it
// run only once per increase. Returns whether it ran.
async function migrate() {
  const settings = getStore('economy');
  const savedScale = (await settings.get('scale')) ?? 1;
  if (savedScale >= SCALE) return false;
  const factor = SCALE / savedScale;
  backupFiles();
  await growBalances(factor);
  await growHeroProgress(factor);
  await settings.set('scale', SCALE);
  console.log(`[economy] Souls scale ${savedScale} -> ${SCALE}: balances and hero progress x${factor} (backup in data/economy-backup)`);
  return true;
}

// Run once at startup, after `migrate`. It ran for Fairfax, the only server then, so it runs in
// that server's context. Hero Farming souls became each hero's own, so every member who has a hero
// gets their whole server balance moved into Haze's own souls. Haze was the only hero anyone had
// played; a member with no Haze gets their current hero. A backup copy of both files is made first.
// Their buffs, Rejuvs, growth, cooldowns and lanes, shared until now, go to the same hero:
// see farm/play.js `load`. Every farm record is rewritten in the per-hero layout.
// Both sides of each move are lines in the souls ledger, as 'farm-move'. Returns whether it ran.
async function moveToHeroes() {
  const settings = getStore('economy');
  if (await settings.get('heroSouls')) return false;
  backupFiles('hero-souls');
  // Loaded here, not at the top: xp.js and farm/play.js need this file,
  // so top-level requires would be circular.
  const { getUser, changeSouls } = require('./xp');
  const { updateFarmUser, updateHero, hasHero, OLD_OWNER } = require('../farm/play');
  const ledger = require('./soulsLedger');
  const farm = getStore('farm');
  let movedMembers = 0;
  let movedSouls = 0;
  for (const userId of Object.keys(await farm.all())) {
    // read and written back in the new layout
    const record = await updateFarmUser(userId, (savedRecord) => savedRecord);
    if (!record.hero) continue;
    const toHero = hasHero(record, OLD_OWNER) ? OLD_OWNER : record.hero;
    const { souls } = await getUser(userId);
    if (!(souls > 0) || !(await changeSouls(userId, -souls, 'farm-move'))) continue;
    const heroSoulsAfter = await updateHero(userId, toHero, (heroProgress) => {
      heroProgress.souls += souls;
      return heroProgress.souls;
    });
    ledger.record(userId, souls, { reason: 'farm-move', hero: toHero }, heroSoulsAfter);
    movedMembers++;
    movedSouls += souls;
  }
  await settings.set('heroSouls', true);
  console.log(`[economy] Hero souls: moved ${movedSouls} souls of ${movedMembers} members into their heroes (backup in data/economy-backup)`);
  return true;
}

module.exports = { SCALE, migrate, moveToHeroes };
