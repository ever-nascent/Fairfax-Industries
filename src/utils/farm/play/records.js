// Reading and saving each member's farm record: heroes, cooldowns and tokens.
const { getStore } = require('../../../storage');
const { currentGuild } = require('../../guildContext');
const ledger = require('../../economy/soulsLedger');
const { roster } = require('../hero');
const { TARGETS, SIEGE, WAVES, LANES, LANED } = require('../targets');
const { COOLDOWN: ROAM_COOLDOWN } = require('../roam');
const { LEGENDARY_NAMES, itemsOf } = require('../levels');
const { HAUNTS } = require('../refresh');

const MAX_REJUVS = 3; // like the game's 3 credits per Mid-Boss kill; placeholder until decided
const FRAME_STEPS = 30; // a snapshot every 3 seconds of fight
const MAX_FRAMES = 14; // the live message plays back at most this many snapshots (3 s apart on screen)
const DESCEND_SECONDS = 300; // a /farm descend room nobody has won by then counts as lost (descent.js)
const farm = () => getStore('farm');
const blankRecord = () => ({ hero: null, heroes: {}, tokens: 0, siegeTokens: [] });
// Before the legendary slot a legendary sat in one of the 12; it moves to its own slot.
const legendaryOut = (items) =>
  Object.fromEntries(Object
    .entries(items)
    .map(([slot, names]) => [slot, names.filter((itemName) => !LEGENDARY_NAMES.includes(itemName))]));
// One hero's saved part -> the working copy, and back (empty parts are left out of the file).
const heroPart = (mine = {}) => ({
  souls: mine.souls
    ?? 0, earned: mine.earned
      ?? 0, tiers: { ...mine.tiers }, items: legendaryOut(itemsOf(mine.items)), legendary: mine.legendary
    ?? null, legendaries: mine.legendaries ?? (mine.legendary ? [mine.legendary] : []), corrupted: mine.corrupted
      ?? null,
  // (`glass`: Glass Cannon's alone, Oct 22)
  imbues: { ...mine.imbues }, egg: mine.egg
    ?? 0, giftTime: mine.giftTime ?? 0, gifts: { ...mine.gifts }, kept: { ...(mine.glass
    ? { 'Glass Cannon': mine.glass }
    : {}), ...mine.kept },
  cooldowns: { ...mine.cooldowns }, down: { ...mine.down }, clears: { ...mine.clears }, rejuvs: mine.rejuvs
    ?? 0, buffs: { ...mine.buffs }, bridge: [...(mine.bridge ?? [])],
  // has won a siege; the highest /farm descend ascension it cleared after that (Rebirth, rebirth.js)
  sieged: !!mine.sieged, rebirth: mine.rebirth ?? 0,
});
const HERO_KEYS = Object.keys(heroPart());
const savedPart = (record) =>
  Object.fromEntries(HERO_KEYS
    .map((key) => [key, record[key]])
    .filter(([key, amount]) => ['earned', 'tiers', 'items'].includes(key)
      || (amount && (typeof amount !== 'object' || Object.keys(amount).length))));
// Shared by all of a member's heroes until Oct 11, each hero's own since. What a member had then goes to Haze
// (the only hero
// anyone had played), or to their current hero if they have no Haze.
const SHARED_UNTIL_OCT_11 = ['cooldowns', 'down', 'clears', 'rejuvs', 'buffs', 'bridge'];
const OLD_OWNER = 'Haze';
// Saved record -> the one the code works with: the current hero's own part (`heroes[hero]`) is laid out on
// the record itself, so everything
// else reads and edits it there (`r.souls`, `r.items`, `r.cooldowns`...). (The storage hands out copies, so
// this may be edited freely.)
function load(saved) {
  // switchedAt: the once-a-day switch wait, gone since Oct 11
  const { earned, tiers, items, midbossKills, switchedAt, ...rest } = saved ?? {};
  const record = { ...blankRecord(), ...rest, heroes: { ...rest.heroes } };
  // records from before progress was per hero kept the current hero's level, tiers and items on the member
  if (record.hero && !record.heroes[record.hero]) record.heroes[record.hero] = { earned, tiers, items };
  const old = Object.fromEntries(SHARED_UNTIL_OCT_11.filter((key) => key in record).map((key) => [key, record[key]]));
  for (const key of SHARED_UNTIL_OCT_11) delete record[key];
  // the first version counted only the Mid-Boss
  if (midbossKills) old.clears = { ...old.clears, 'mid-boss': midbossKills };
  const owner = record.heroes[OLD_OWNER] ? OLD_OWNER : record.hero;
  if (owner && Object.keys(old).length) record.heroes[owner] = savedPart(heroPart({ ...old, ...record.heroes[owner] }));
  // siege wins from before Rebirth
  for (const [name, heroRecord] of Object.entries(record.heroes)) if (!heroRecord.sieged
    && (record.siegeTokens.includes(name) || heroRecord.clears?.siege > 0)) record.heroes[name] = {
      ...heroRecord,
      sieged: true,
    };
  return { ...record, ...heroPart(record.heroes[record.hero]) };
}
//... and back: the hero's part goes into `heroes[hero]`, the other heroes' progress is left as it was.
function unload(working) {
  const record = Object.fromEntries(Object.entries(working).filter(([key]) => !HERO_KEYS.includes(key)));
  if (record.hero) record.heroes[record.hero] = savedPart(working);
  return record;
}
const getFarmUser = async (id) => load(await farm().get(id));
// One of the member's heroes' own part (souls, level, buffs...) to read, whether or not it is the current one.
const heroOf = (record, name) => (name === record.hero ? record : heroPart(record.heroes[name]));
// Changes one member's record inside the store lock; `change(record)` edits the copy and returns what the caller wants.
async function updateFarmUser(id, change) {
  let changeResult;
  await farm().update(id, (current) => {
    const record = load(current);
    changeResult = change(record);
    return unload(record);
  });
  return changeResult;
}
// Changes one hero's own part (`change(hero, record)`), whether or not it is the current hero: a fight is
// settled on the hero that
// fought it, even if the member switched heroes while it was being played (switching takes no time since Oct 11).
const updateHero = (id, name, change) => updateFarmUser(id, (record) => {
  if (record.hero === name) return change(record, record);
  const part = heroPart(record.heroes[name]);
  const changeResult = change(part, record);
  record.heroes[name] = savedPart(part);
  return changeResult;
});
// A hero's own souls: every change is a line in the souls ledger (soulsLedger.js), tagged with the hero and
// that hero's souls after it.
const logSouls = (userId, hero, delta, reason, after) => ledger.record(userId, delta, { reason, hero }, after);
// Picks their first hero (free). Returns false if they already have one or it isn't pickable; more heroes:
// unlockHero / switchHero.
const chooseHero = (id, name) => updateFarmUser(id, (record) => {
  if (record.hero || !roster().includes(name)) return false;
  record.hero = name;
  return true;
});
// Testing switch (/farm-config): with cooldowns off every target is always Ready. Kept in memory on purpose,
// so a restart turns them back on.
let cooldownsOn = true;
const setCooldowns = (on) => { cooldownsOn = on; };
const cooldownsActive = () => cooldownsOn;
// ---- more heroes: unlock each extra one once, then switch between the unlocked ones (any time) ----
const hasHero = (record, name) => record.hero === name || !!record.heroes?.[name];
// A Character Unlock Token is only given while it can still be used ('If you have heroes to unlock'): the
// member has more heroes
// left to unlock than tokens in hand. Every source asks this: a hero's first siege win, a Descend run
// reaching TOKEN_ROOM, each ascension cleared.
const tokenUseful = (record) => roster().filter((heroName) => !hasHero(record, heroName)).length > (record.tokens ?? 0);
// Unlocks another hero with a Character Unlock Token (no souls price; a token comes from each hero's first siege win).
// It starts at level 0 with nothing (no souls, buffs or Rejuvs either) and doesn't switch.
// Returns { ok: true } or { error: 'unknown' | 'no-hero' | 'owned' | 'token' }.
const unlockHero = (userId, name) => updateFarmUser(userId, (record) => {
  if (!roster().includes(name)) return { error: 'unknown' };
  if (!record.hero) return { error: 'no-hero' };
  if (hasHero(record, name)) return { error: 'owned' };
  if (!(record.tokens > 0)) return { error: 'token' };
  record.tokens -= 1;
  record.heroes[name] = { earned: 0, tiers: {}, items: {} };
  // a rival waiting as that hero has nothing left to offer (only that one: the others keep their time)
  offers.get(who(userId))?.delete(name);
  return { ok: true };
});
// Makes an unlocked hero the current one, any time (no wait). The hero left behind keeps everything that is its own
// (souls, level, abilities, items, cooldowns, buffs, Rejuvs...) for when the member comes back.
// Returns { ok: true } or { error: 'no-hero' | 'same' | 'locked' }.
const switchHero = (userId, name) => updateFarmUser(userId, (record) => {
  if (!record.hero) return { error: 'no-hero' };
  if (record.hero === name) return { error: 'same' };
  if (!record.heroes[name]) return { error: 'locked' };
  record.heroes[record.hero] = savedPart(record);
  Object.assign(record, { hero: name, ...heroPart(record.heroes[name]) });
  return { ok: true };
});
// ---- the lanes (the rules are spelled out at LANES in targets.js) ----
// A Guardian or Walker exists once per lane, so its cooldown and its "down" time are kept under
// '<key>:<lane>' (its slot); other targets under their key.
// a wave run (`/farm lane run`) is per lane too, but nothing about it is ever "down" or locked
const PER_LANE = new Set([...LANED, 'waves']);
const slotOf = (key, lane) => (PER_LANE.has(key) ? `${key}:${lane}` : key);
const isDown = (record, key, lane, now = Date.now()) => (record.down?.[`${key}:${lane}`] ?? 0) > now;
const walkersDown = (record, now = Date.now()) =>
  Object.keys(LANES).filter((lane) => isDown(record, 'walker', lane, now)).length;
// What still stands in the way of a target: 'guardian' (a Walker whose lane Guardian is up), 'walkers' (the
// siege while a Walker stands), or null.
const lockedBy = (record, key, lane, now = Date.now()) => (key === 'walker'
  && !isDown(record, 'guardian', lane, now) ? 'guardian'
  : key === 'siege' && walkersDown(record, now) < Object.keys(LANES).length ? 'walkers' : null);
const cooldownSeconds = (slot) => {
  const key = slot.split(':')[0];
  return key === 'siege'
    ? SIEGE.cooldown
    : key === 'roam' ? ROAM_COOLDOWN : key === 'waves' ? WAVES.cooldown : TARGETS[key].cooldown;
};
const cooldownLeft = (record, key, now = Date.now()) => (cooldownsActive()
  ? Math.max(0, (record.cooldowns[key] ?? 0) - now)
  : 0);
const familyName = (key) => key.split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
const CAMP_SIZE = { 'small-camp': 'small', 'medium-camp': 'medium', 'large-camp': 'large' };
// Each Haunt in a camp rolls a trait (random resistances): armoured ones shrug off bullets, warded ones spirit damage.
// the trait list and its sizes are placeholders.
const TRAITS = [{ name: null, bullet: 0, spirit: 0 }, { name: 'Armored', bullet: 0.2, spirit: -0.1 }, { name: 'Warded', bullet: -0.1, spirit: 0.2 },
  { name: 'Ironclad', bullet: 0.1, spirit: 0.1 }, { name: 'Brittle', bullet: -0.1, spirit: -0.1 }];
const resistClamp = (resist) => Math.max(0, Math.min(0.9, resist));
// The Haunt families a camp can hold (the ones that come in its size).
const campFamilies = (key) =>
  Object.entries(HAUNTS).filter(([, sizes]) => sizes[CAMP_SIZE[key]]).map(([campKey]) => campKey);
const who = (userId) => `${currentGuild()}:${userId}`; // offers are per server, like the rest of a member's progress
const offers = new Map(); // server:user id -> Map(rival -> ms timestamp it leaves)

module.exports = {
  MAX_REJUVS, FRAME_STEPS, MAX_FRAMES, DESCEND_SECONDS, heroPart, savedPart, OLD_OWNER, getFarmUser, heroOf,
  updateFarmUser, updateHero, logSouls, chooseHero, setCooldowns, cooldownsActive, hasHero, tokenUseful,
  unlockHero, switchHero, PER_LANE, slotOf, isDown, walkersDown, lockedBy, cooldownSeconds, cooldownLeft,
  familyName, CAMP_SIZE, TRAITS, resistClamp, campFamilies, who, offers,
};
