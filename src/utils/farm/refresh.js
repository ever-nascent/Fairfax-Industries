// Hero Farming: downloads the wiki data the farm runs on into assets/farm (run `npm run farm-data`; re-run after a game
// patch or to add heroes). Touches nothing in Discord and nothing in data/. Credits: assets/CREDITS.txt.
//   heroes.json    the starter heroes' stats (Data:HeroData.json)
//   abilities.json their abilities (Data:AbilityData.json)
//   items.json     every shop item, tiers 1-4 (Data:ItemCards.json)
// legendaries.json the Tier 5 legendaries (Street Brawl's; the wiki has no cards for them), from the game's
// own item list on
// deadlock-api.com (unofficial), in the wiki's card shape: innate stats in an Innate Info, each other effect
// in its own Info
//   npcs.json      the farm targets (Data:NpcData.json) + the wiki's structure soul values (Data:GenericData.json)
//   icons/         target icons, haunts/  Haunt portraits, buffs/  the permanent buff pictures (deadlock.wiki files)
const fs = require('node:fs/promises');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const path = require('node:path');
const { ASSETS } = require('../art');
const { wikiFetch } = require('../wikiFetch');

const WIKI = 'https://deadlock.wiki';
const OUT = path.join(ASSETS, 'farm');
const FARM_HEROES = ['Mina', 'Haze', 'Celeste', 'Paige', 'Abrams', // the starter 5,
  // then the rest A to Z, one at a time (each added with addHero below)
  'Apollo', 'Bebop', 'Billy', 'Calico', 'The Doorman', 'Drifter', 'Dynamo', 'Graves', 'Grey Talon',
  'Holliday', 'Infernus', 'Ivy', 'Kelvin', 'Lady Geist', 'Lash', 'McGinnis', 'Mirage', 'Mo & Krill',
  'Paradox', 'Pocket', 'Rem', 'Seven', 'Shiv', 'Silver', 'Sinclair', 'Venator', 'Victor', 'Vindicta',
  'Viscous', 'Vyper', 'Warden', 'Wraith', 'Yamato',
  // the City Never Sleeps heroes, as they come out (Oct 10, Danny Oct 16, Harrow and Violet Oct 20; the wiki
  // still flags them InDevelopment, so a selectable one counts as live)
  'Baba', 'Rat King', 'Solomon', 'Deadman Danny', 'Nurse Harrow', 'Violet'];

// Target icons: the minimap camp icons (small / medium / large), each boss's / structure's own icon, and for
// Crate and Sinner's
// Sacrifice (the wiki has no icons for them) a square crop of its picture (CROPS) so it fits an embed thumbnail.
// icons/base-guardian.png, shrine.png, patron.png, patron-weakened.png and trooper*.png (the renders he
// supplied Oct 3, their background cut off) and icons/lane-*.png (the lane badges from his picture) are not
// downloaded either, so a refresh leaves them. icons/golden-statue.png is not downloaded: it is the owl
// statue picture he supplied, kept at its own proportions, so a refresh leaves it.
const ICONS = {
  'small-camp': 'MapEasyCampIcon.png', 'medium-camp': 'MapMediumCampIcon.png', 'large-camp': 'MapHardCampIcon.png',
  crate: 'Fairfax_crates.png', 'tough-crate': 'Tough_Crate.png',
  'sinners-sacrifice': "Sinner's_Sacrifice_machine.png", 'mid-boss': 'Midboss.png',
  guardian: 'Guardian_Icon.png', walker: 'Walker_Icon.png',
};

// Haunt portraits (Haunts page): family -> size -> file. A camp's family depends on its district in the game;
// a fight picks
// a random family that has the camp's size.
const HAUNTS = {
  crabbage_pot: { small: 'Neutral_plant_weak.png', medium: 'Neutral_plant_normal.png', large: 'Neutral_plant_heavy.png' },
  gutter_ghoul: {
    small: 'Neutral_drain_creature_weak.png', medium: 'Neutral_drain_creature_normal.png',
    large: 'Neutral_drain_creature_strong.png',
  },
  specimen: { small: 'Neutral_specimen_weak.png', medium: 'Neutral_specimen_normal.png' },
  past_due: { small: 'Neutral_book_weak.png', medium: 'Neutral_book_normal.png' },
  barrel_mimic: { medium: 'Neutral_barrel_normal.png', large: 'Neutral_barrel_heavy.png' },
  festival_spirit: { medium: 'Neutral_lantern_normal.png', large: 'Neutral_lantern_strong.png' },
  slum_shroom: { medium: 'Neutral_mushroom_normal.png', large: 'Neutral_mushroom_heavy.png' },
  stage_hand: { medium: 'Neutral_stagehand_normal.png', large: 'Neutral_stagehand_heavy.png' },
  underhand: { medium: 'Neutral_underground_normal.png', large: 'Neutral_underground_heavy.png' },
};

// [x, y, size] of the square to keep from a downloaded picture
const CROPS = { crate: [366, 112, 160], 'tough-crate': [48, 0, 388], 'sinners-sacrifice': [60, 250, 440] };

// The buff pictures (the wiki's "Permanent Buff" tomes). Which tome is which buff is from the game's own data
// (Data:MiscData.json,
// each pickup's model), not from the file names: the "damage" tome is Fire Rate, "weapon" is Max Ammo and
// "battle" is Weapon Damage.
const BUFF_TOMES = {
  fireRate: 'Powerup_damage_tome.webp', maxAmmo: 'Powerup_weapon_tome.webp',
  cooldownReduction: 'Powerup_cooldown_tome.webp',
  weaponDamage: 'Powerup_battle_tome.webp', maxHealth: 'Powerup_health_tome.webp',
  spiritPower: 'Powerup_spirit_tome.webp',
  bulletResist: 'Powerup_armor_tome.webp', spiritResist: 'Powerup_spiritresist_tome.webp',
  moveSpeed: 'Powerup_movespeed_tome.webp',
  abilityRange: 'Powerup_spiritrange_tome.webp',
};

// bridge/<key>.png: the minimap icons of the four bridge buffs (buffs.js `BRIDGE`)
const BRIDGE_ICONS = {
  casting: 'Powerup_spirit.png',
  gun: 'Powerup_gun.png',
  movement: 'Powerup_movement.png',
  survival: 'Powerup_survival.png',
};

const NPC_KEYS = ['neutral_trooper_weak', 'neutral_trooper_normal', 'neutral_trooper_strong', 'neutral_sinners_sacrifice',
  'npc_boss_tier1', 'npc_boss_tier2', 'npc_boss_tier3', 'npc_barrack_boss', 'npc_super_neutral', 'destroyable_building',
  'trooper_normal', 'trooper_melee', 'trooper_medic']; // the lane troopers (waves)

// the wiki's firewall blocks some user agents (e.g. a browser one with "bot" in it); this plain one works.
// Wiki requests are paced (wikiFetch).
const UA = 'FairfaxBot/1.0';
const get = (url) => (new URL(url).host.endsWith('deadlock.wiki')
  ? wikiFetch(url, { userAgent: UA })
  : fetch(url, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': UA } }));
// Pictures already in assets/farm are kept (Oct 16: the daily startup check runs this; they rarely change);
// `--all` downloads every one again.
const ALL = process.argv.includes('--all');
const have = (dir, name) => require('node:fs').existsSync(path.join(OUT, dir, name));
// A Data: page's JSON through the wiki's API (Oct 16: index.php?action=raw started answering 403 to this user
// agent; api.php still answers it).
const raw = async (page) => {
  const response = await get(`${WIKI}/api.php?${new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', formatversion: 2, format: 'json', titles: page })}`);
  if (!response.ok) throw new Error(`deadlock.wiki answered ${response.status} for ${page}`);
  const content = (await response.json()).query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
  if (content === undefined) throw new Error(`deadlock.wiki sent no ${page}`);
  return JSON.parse(content);
};
const save = (file, content) =>
  fs.writeFile(path.join(OUT, file), typeof content === 'string' ? content : JSON.stringify(content, null, 1));

const SLOT_NAMES = { weapon: 'Weapon', vitality: 'Armor', spirit: 'Tech' }; // deadlock-api's slot -> the wiki's
async function legendaries(itemData = {}) {
  const api = await (await get('https://api.deadlock-api.com/v1/assets/items/by-type/upgrade')).json();
  const numberOf = (page) => {
    const number = parseFloat(page?.value);
    return Number.isFinite(number) ? number : null;
  };
  const type = (wikiItem, sec) =>
    ({ innate: 'Innate', active: 'Active', passive: 'Passive' })[sec.section_type]
      ?? (wikiItem.is_active_item ? 'Active' : 'Passive');
  return Object.fromEntries(api.filter((wikiItem) => wikiItem.shopable
    && !wikiItem.disabled
    && wikiItem.item_tier === 5).map((wikiItem) => {
    const card = { Key: wikiItem.class_name, Name: wikiItem.name, Description: wikiItem.description?.desc
      ?? null, Cost: wikiItem.cost, Tier: 5, Slot: SLOT_NAMES[wikiItem.item_slot_type],
      Activation: wikiItem.is_active_item
        ? 'Active'
        : 'Passive', Components: null, StreetBrawl: true, PropertyUpgrades: itemData[wikiItem.class_name]?.PropertyUpgrades ?? {} };
    (wikiItem.tooltip_sections ?? []).forEach((sec, position) => {
      const keys = sec.section_attributes.flatMap((attribute) => [
        ...(attribute.properties ?? []),
        ...(attribute.elevated_properties ?? []),
        ...(attribute.important_properties ?? []),
      ]);
      // x spirit power (Nullification Burst, Prism Blast, Shadow Strike)
      const scale = (propertyKey) => {
        const scaleFunction = wikiItem.properties[propertyKey]?.scale_function;
        return scaleFunction?.specific_stat_scale_type === 'ETechPower' && scaleFunction.stat_scale
          ? { Scale: { Value: scaleFunction.stat_scale, Type: 'spirit' } }
          : {};
      };
      // the game's own label, sign and unit (shown on a drop)
      const lines = [...new Set(keys)].map((statKey) => ({ Key: statKey, Value: numberOf(wikiItem.properties[statKey]), Label: wikiItem.properties[statKey]?.label ?? statKey,
        Prefix: wikiItem.properties[statKey]?.prefix ?? '', Postfix: wikiItem.properties[statKey]?.postfix
          ?? '', ...scale(statKey) })).filter((line) => line.Value !== null);
      card[`Info${position + 1}`] = {
        Type: type(wikiItem, sec),
        DescKey: null,
        Cooldown: numberOf(wikiItem.properties.AbilityCooldown),
        ChargeUp: null,
        Main: lines,
        Alt: [],
      };
    });
    return [wikiItem.class_name, card];
  }));
}

// wiki file name -> download url, for up to 50 files per request
async function fileUrls(files) {
  const urls = {};
  for (let index = 0; index < files.length; index += 50) {
    const titles = files.slice(index, index + 50).map((file) => `File:${file}`).join('|');
    const url = `${WIKI}/api.php?action=query&titles=${encodeURIComponent(titles)}&prop=imageinfo&iiprop=url&format=json`;
    const { query } = await (await get(url)).json();
    // the wiki's title -> ours
    const alias = Object.fromEntries((query.normalized || []).map((title) => [title.to, title.from]));
    for (const page of Object.values(query.pages)) if (page.imageinfo) urls[alias[page.title]
      || page.title] = page.imageinfo[0].url;
  }
  return urls;
}

// Downloads { savedName: wikiFile } into `dir` (only the missing ones, unless --all); returns how many are
// there now (missing ones
// are reported). The names saved this time go into `saved`.
async function download(dir, files, saved = []) {
  await fs.mkdir(path.join(OUT, dir), { recursive: true });
  const wanted = Object.entries(files).filter(([name]) => ALL || !have(dir, name));
  const urls = wanted.length ? await fileUrls(wanted.map(([, file]) => file)) : {};
  let filesLeft = Object.keys(files).length - wanted.length;
  for (const [name, file] of wanted) {
    const url = urls[`File:${file}`];
    if (!url) { console.log(`[FAIL] ${name}: no File:${file} on the wiki`); continue; }
    await fs.writeFile(path.join(OUT, dir, name), Buffer.from(await (await get(url)).arrayBuffer()));
    saved.push(name);
    filesLeft++;
  }
  return filesLeft;
}

// (The rival portraits, rivals/<hero>_gloat.png and _critical.png, are not downloaded here:
// tools/startup-check.js owns every hero image.)

// A hero's second form (Silver's wolf): the wiki lists it as a hero of its own. Its entry is kept on the hero
// as `OtherForm`, its abilities with the rest.
const FORMS = { Silver: 'Silver (Transformed)' };
const withForm = (hero, heroList) => (FORMS[hero.Name]
  ? { ...hero, OtherForm: heroList.find((candidate) => candidate.Name === FORMS[hero.Name]) }
  : hero);
const slotsOf = (hero) =>
  [...Object.values(hero.BoundAbilities), ...Object.values(hero.OtherForm?.BoundAbilities ?? {})];

// Adds one hero's wiki data (stats and abilities) to heroes.json / abilities.json without touching anything
// else: a new hero joins without a
// full refresh moving the other heroes' numbers under the tuning. Put the name in FARM_HEROES too, so the
// next full refresh keeps it.
// node -e "require('./src/utils/farm/refresh').addHero('Apollo')"
async function addHero(name) {
  const heroList = Object.values(await raw('Data:HeroData.json'));
  const found = heroList.find((candidate) => candidate.Name === name);
  if (!found
    || found.IsDisabled
    || (found.InDevelopment && !found.IsSelectable)) throw new Error(`${name}: not a live hero in the wiki's HeroData`);
  const hero = withForm(found, heroList);
  const all = await raw('Data:AbilityData.json');
  const read = async (file) => JSON.parse(await fs.readFile(path.join(OUT, file), 'utf8'));
  const [heroes, abilities] = [await read('heroes.json'), await read('abilities.json')];
  heroes[name] = hero;
  for (const slot of slotsOf(hero)) {
    if (!all[slot.Key]) throw new Error(`${name}: no ability data for ${slot.Key}`);
    abilities[slot.Key] = all[slot.Key];
  }
  await Promise.all([save('heroes.json', heroes), save('abilities.json', abilities)]);
  const weapon = hero.Weapon;
  console.log(`[ok] ${name}: ${hero.MaxHealth} HP, ${weapon.BulletDamage} x ${weapon.RoundsPerSecond.toFixed(1)}/s, clip ${weapon.ClipSize}, reload ${weapon.ReloadTime}s, ${Math.round(weapon.DPS)} DPS; ${Object.values(hero.BoundAbilities).map((stats) => all[stats.Key].Name).join(', ')}`);
}

// What a refresh would change in one saved file: the keys (heroes, abilities, items...) whose data differs,
// added or removed.
async function changedKeys(file, next) {
  const old = await fs.readFile(path.join(OUT, file), 'utf8').then(JSON.parse, () => ({}));
  return [...new Set([
    ...Object.keys(old),
    ...Object.keys(next),
  ])].filter((propertyKey) => JSON.stringify(old[propertyKey]) !== JSON.stringify(next[propertyKey]));
}

async function refresh() {
  await fs.mkdir(OUT, { recursive: true });
  const heroData = Object.values(await raw('Data:HeroData.json'));
  const heroes = {};
  // the game numbers are saved only when every one of them came down (Start Bot runs this on its own, Oct 16)
  const failed = [];
  for (const name of FARM_HEROES) {
    const heroEntry = heroData.find((candidate) => candidate.Name === name);
    if (!heroEntry || heroEntry.IsDisabled || (heroEntry.InDevelopment && !heroEntry.IsSelectable)) {
      console.log(`[FAIL] ${name}: not a live hero in the wiki's HeroData`);
      failed.push(name);
      continue;
    }
    heroes[name] = withForm(heroEntry, heroData);
    const weapon = heroEntry.Weapon;
    console.log(`[ok] ${name} (${heroEntry.Type}): ${heroEntry.MaxHealth} HP, ${weapon.BulletDamage} x ${weapon.RoundsPerSecond.toFixed(1)}/s, clip ${weapon.ClipSize}, reload ${weapon.ReloadTime}s, ${Math.round(weapon.DPS)} DPS`);
  }
  const allAbilities = await raw('Data:AbilityData.json');
  const abilities = {};
  for (const hero of Object.values(heroes)) {
    for (const slot of slotsOf(hero)) {
      if (allAbilities[slot.Key]) abilities[slot.Key] = allAbilities[slot.Key];
      else { console.log(`[FAIL] ${slot.Name}: no ability data on the wiki`); failed.push(slot.Name); }
    }
  }
  const cards = await raw('Data:ItemCards.json');
  const itemData = await raw('Data:ItemData.json');
  const items = Object.fromEntries(Object
    .entries(cards)
    .filter(([, card]) => card.Name && !card.IsDisabled && [1, 2, 3, 4].includes(card.Tier))
    .map(([key, card]) => [key, { ...card, PropertyUpgrades: itemData[key]?.PropertyUpgrades ?? {} }]));
  const allNpcs = await raw('Data:NpcData.json');
  const npcs = {
    npcs: Object.fromEntries(NPC_KEYS.map((propertyKey) => [propertyKey, allNpcs[propertyKey]])),
    objectives: (await raw('Data:GenericData.json')).ObjectiveParams,
  };
  const legends = await legendaries(itemData);
  if (!Object.keys(legends).length) failed.push('the legendaries (deadlock-api.com)');
  if (Object.keys(items).length < 100) failed.push(`only ${Object.keys(items).length} items (expected about 150)`);
  if (failed.length) {
    console.log(`\nNOTHING WAS SAVED. The download has problems: ${failed.join(', ')}`);
    return false;
  }
  const output = {
    'heroes.json': heroes,
    'abilities.json': abilities,
    'items.json': items,
    'npcs.json': npcs,
    'legendaries.json': legends,
  };
  for (const [file, next] of Object.entries(output)) {
    const changed = await changedKeys(file, next);
    console.log(changed.length
      ? `Changed in ${file} (${changed.length}): ${changed.slice(0, 12).join(', ')}${changed.length > 12 ? ', ...' : ''}`
      : `No changes in ${file}`);
  }
  await Promise.all(Object.entries(output).map(([file, next]) => save(file, next)));

  const fresh = [];
  const icons = await download(
    'icons',
    Object.fromEntries(Object.entries(ICONS).map(([cropKey, fileName]) => [`${cropKey}.png`, fileName])),
    fresh,
  );
  // only a picture just downloaded is cropped
  for (const [key, [cropX, cropY, size]] of Object
    .entries(CROPS)
    .filter(([cropKey]) => fresh.includes(`${cropKey}.png`))) {
    const file = path.join(OUT, 'icons', `${key}.png`);
    const canvas = createCanvas(Math.min(size, 256), Math.min(size, 256));
    canvas.getContext('2d').drawImage(
      await loadImage(file),
      cropX,
      cropY,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    await fs.writeFile(file, canvas.toBuffer('image/png'));
  }
  const haunts = await download(
    'haunts',
    Object.fromEntries(Object
      .entries(HAUNTS)
      .flatMap(([fam, sizes]) => Object.entries(sizes).map(([size, fileName]) => [`${fam}_${size}.png`, fileName]))),
  );
  // buffs/<key>.png: the tomes are 512 px webp files, kept as 256 px PNGs
  await fs.mkdir(path.join(OUT, 'buffs'), { recursive: true });
  const tomesWanted = Object.entries(BUFF_TOMES).filter(([key]) => ALL || !have('buffs', `${key}.png`));
  const tomeUrls = tomesWanted.length ? await fileUrls(tomesWanted.map(([, file]) => file)) : {};
  let tomes = Object.keys(BUFF_TOMES).length - tomesWanted.length;
  for (const [key, file] of tomesWanted) {
    const url = tomeUrls[`File:${file}`];
    if (!url) { console.log(`[FAIL] ${key}: no File:${file} on the wiki`); continue; }
    const img = await loadImage(Buffer.from(await (await get(url)).arrayBuffer()));
    const canvas = createCanvas(256, 256);
    canvas.getContext('2d').drawImage(img, 0, 0, 256, 256);
    await fs.writeFile(path.join(OUT, 'buffs', `${key}.png`), canvas.toBuffer('image/png'));
    tomes++;
  }
  await download(
    'bridge',
    Object.fromEntries(Object.entries(BRIDGE_ICONS).map(([propertyKey, fileName]) => [`${propertyKey}.png`, fileName])),
  );
  const haunt = Object.values(HAUNTS).reduce((total, sizes) => total + Object.keys(sizes).length, 0);
  console.log(`\nSaved ${Object.keys(heroes).length}/${FARM_HEROES.length} heroes, ${Object.keys(abilities).length} abilities, ${Object.keys(items).length} items, ${Object.keys(legends).length} legendaries, ${NPC_KEYS.length} farm targets, ${icons}/${Object.keys(ICONS).length} icons, ${haunts}/${haunt} Haunt portraits, ${tomes}/${Object.keys(BUFF_TOMES).length} buff pictures to ${OUT}`);
  const isSaved = Object.keys(heroes).length === FARM_HEROES.length
    && Object.keys(legends).length > 0
    && icons === Object.keys(ICONS).length
    && haunts === haunt
    && tomes === Object.keys(BUFF_TOMES).length;
  console.log(isSaved
    ? 'Checkpoint: compare the numbers above with each hero\'s wiki page'
    : 'FAILED: see the FAIL lines above');
  return isSaved;
}

module.exports = { refresh, addHero, FARM_HEROES, ICONS, HAUNTS, BUFF_TOMES };

// exitCode, not process.exit(): exiting with a download still open crashes Node on Windows ("Assertion
// failed:... UV_HANDLE_CLOSING", Oct 16)
if (require.main === module) refresh().then((isSaved) => { process.exitCode = isSaved ? 0 : 1; }, (error) => {
  console.error(`NOTHING WAS SAVED. ${error.message}`);
  process.exitCode = 1;
});
