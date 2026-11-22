// What every Hero Farming screen shares: custom ids, embeds, pictures, bars and small text helpers.
const path = require('node:path');
const { ActionRowBuilder, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS } = require('../../art');
const { HEROES: HERO_DATA } = require('../stats');
const { LANES, LANED } = require('../targets');
const { brokerIcon } = require('../shopCard');
const { cooldownLeft, PER_LANE, slotOf, isDown, lockedBy } = require('../play');
const { HEROES, heroEmoji, heroArt } = require('../../heroes');
const { fmt, soulsIcon, rejuvIcon } = require('../../format');
const { streakBar } = require('../../games/trivia');

const DUEL_ID = 'farm_duel'; // button: farm_duel:<user id>:<rival> (fight the rival that showed up)
const WALK_ID = 'farm_walk'; // button: farm_walk:<user id>:<rival> (let it go)
const HERO_ID = 'farm_hero'; // select: farm_hero:<user id> (the second dropdown of a split list: farm_hero:<user id>:1)
const PICK_ID = 'farm_pick'; // button "Select": farm_pick:<user id>:<hero>
const TARGET_ID = 'farm_target'; // select: farm_target:<user id>
// button "View Enemy Build": farm_enemy:<user id>:<target>[:<camp family | lane>], or farm_enemy:<user
// id>:rival:<rival> (a private message)
const ENEMY_ID = 'farm_enemy';
const SEND_ID = 'farm_send'; // button "Send": farm_send:<user id>:<target>
const BACK_ID = 'farm_back'; // button "Back": farm_back:<user id>
const HEROCARD_ID = 'farm_herocard'; // button "Hero": farm_herocard:<user id>
const UPGRADE_ID = 'farm_upgrade'; // select: farm_upgrade:<user id>, value = ability slot
// select (item shop): farm_item:<user id>:<weapon | vitality | spirit>:<tier>, value = item name
const ITEM_ID = 'farm_item';
// button "Buy (price)" (item shop): farm_buy:<user id>:<weapon | vitality | spirit>:<tier>:<item name>
const BUY_ID = 'farm_buy';
const SHOPMODE_ID = 'farm_shopmode'; // button: farm_shopmode:<user id>:<on (the item shop) | off (the hero screen)>
const SELL_ID = 'farm_sell'; // select: farm_sell:<user id>, value = item name
const SWITCH_ID = 'farm_switch'; // buttons "Switch Hero" and "Unlock Hero" (home): farm_switch:<user id>[:unlock]
const SWITCHTO_ID = 'farm_switchto'; // button "Switch": farm_switchto:<user id>:<hero>
const UNLOCK_ID = 'farm_unlock'; // button "Unlock": farm_unlock:<user id>:<hero>
// select (hero screen): farm_imbue:<user id>, value = an owned imbue item -> its ability pick
const IMBUE_ID = 'farm_imbue';
const IMBUESET_ID = 'farm_imbueset'; // select: farm_imbueset:<user id>:<item>, value = ability slot
// button (item shop): farm_shoptab:<user id>:<weapon | vitality | spirit | broker | sell>[:<tier 1-4>]
const SHOPTAB_ID = 'farm_shoptab';
const CORRUPT_ID = 'farm_corrupt'; // select (Broker screen): farm_corrupt:<user id>, value = item name
const HATCH_ID = 'farm_hatch'; // button "Hatch Egg": farm_hatch:<user id>
// select (hero screen): farm_legend:<user id>, value = one of the hero's legendaries -> into the legendary
// slot
const LEGEND_ID = 'farm_legend';
// select (item shop, a full build): farm_room:<user id>:<tab>:<tier>:<item to buy>, value = the item to sell
// for it
const ROOM_ID = 'farm_room';
const COLOR = 0xabffe3; // the souls glyph's colour
const WIN = 0x57f287; // Discord green, like /trivia's right answer
const LOSS = 0xed4245; // Discord red
const ICONS = path.join(ASSETS, 'farm', 'icons');
const LABELS = {
  'small-camp': 'Tier 1 Camp', 'medium-camp': 'Tier 2 Camp', 'large-camp': 'Tier 3 Camp',
  guardian: 'Guardian', walker: 'Walker',
  'mid-boss': 'Mid-Boss', siege: 'Base Siege', waves: 'Waves',
};
const HOME_ORDER = ['small-camp', 'medium-camp', 'large-camp', 'guardian', 'walker', 'mid-boss', 'roam', 'siege'];
// the descriptions are mine, short and plain; reword them in one place here.
const TEXT = {
  'small-camp': 'Three small Haunts guard this camp.',
  'medium-camp': 'Five Haunts guard this camp: two medium and three small.',
  'large-camp': 'Three large Haunts guard this camp.',
  guardian: 'A lane Guardian, the first line of defense.',
  walker: 'A giant Walker, the second line of defense.',
  'mid-boss': () =>
    `A huge boss with a shield that keeps coming back.\nDefeating it drops a ${rejuvIcon()}Rejuv to keep.`,
};
const CAMP_ENEMIES = {
  'small-camp': '3 small Haunts',
  'medium-camp': '2 medium + 3 small Haunts',
  'large-camp': '3 large Haunts',
};
// ---- small helpers ----
const embed = (color = COLOR) =>
  new EmbedBuilder().setColor(color).setAuthor({ name: 'Hero Farming', iconURL: 'attachment://souls.png' });
// souls.png centred on a square, so Discord's square author icon doesn't stretch it
const soulsFile = () => new AttachmentBuilder(path.join(ASSETS, 'card', 'souls_icon.png'), { name: 'souls.png' });
// The thumbnail (top right of an embed). Discord shows it at 80 px, but the pictures are up to 280 KB, and a
// live fight re-sends it
// with every edit: so each file is shrunk once (longest side THUMB px, still sharp on a phone) and the small
// copy kept in memory.
// The first time a picture is used it goes as it is while the small copy is made; every use after that gets
// the small copy.
const THUMB = 200;
// file -> the small PNG, a promise while it is being made, or the file itself if it could not be read
const shrunk = new Map();
async function shrink(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, THUMB / Math.max(img.width, img.height));
  const canvas = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toBuffer('image/png'); // stays PNG: the cut-outs have see-through edges
}
function small(file) {
  const got = shrunk.get(file);
  if (Buffer.isBuffer(got) || typeof got === 'string') return got;
  if (!got) shrunk.set(file, shrink(file).then((buffer) => shrunk.set(file, buffer), () => shrunk.set(file, file)));
  return file;
}
// `source` is not sent to Discord: it says which picture this is (the tests check it).
const picture = (file) =>
  Object.assign(
    new AttachmentBuilder(typeof file === 'string' ? small(file) : file, { name: 'thumb.png' }),
    { source: file },
  );
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const span = (secs) => (secs >= 3600
  ? plural(Math.round(secs / 3600), 'hour')
  : plural(Math.round(secs / 60), 'minute'));
const every = (secs) => (secs === 3600 ? 'every hour' : secs === 86400 ? 'once a day' : `every ${span(secs)}`);
const timeLeft = (milliseconds) => {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
};
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
// Where a target stands for this member: 'Ready', 'Ready in 2h 5m', 'Down, back in 9h 0m' (a beaten Guardian
// or Walker) or 'Locked' (lockedBy).
const status = (record, key, now, lane) => {
  const left = cooldownLeft(record, slotOf(key, lane), now);
  if (left > 0) return LANED.has(key) && isDown(record, key, lane, now)
    ? `Down, back in ${timeLeft(left)}`
    : `Ready in ${timeLeft(left)}`;
  return lockedBy(record, key, lane, now) ? 'Locked' : 'Ready';
};
// "York Guardian", "Tier 1 Camp": a target's name, with its lane when it has one.
const nameOf = (key, lane) => (PER_LANE.has(key) && LANES[lane] ? `${LANES[lane].name} ${LABELS[key]}` : LABELS[key]);
// Every place a hero can be sent, in the home order: [key, lane | undefined] (a Guardian and a Walker per lane).
// (a wave run per lane comes after the Walkers; it has no tile on the home card)
const places = () => HOME_ORDER
  .filter((placeKey) => placeKey !== 'roam')
  .flatMap((key) => (LANED.has(key) ? Object.keys(LANES).map((lane) => [key, lane]) : [[key]]))
  .flatMap((place) => (place[0] === 'walker' && place[1] === Object.keys(LANES).at(-1)
    ? [place, ...Object.keys(LANES).map((lane) => ['waves', lane])]
    : [place]));
const souls = (amount) => `${soulsIcon()}${fmt(amount)}`;
const bar = (hp, max) => streakBar(Math.max(hp > 0 ? 1 : 0, Math.round((hp / max) * 10)), 10);
const barLine = (hp, max) => `${bar(hp, max)} ${fmt(Math.round(hp))} / ${fmt(Math.round(max))}`;
const slugOf = (name) => HEROES.find((hero) => hero.name === name).slug;
const heroText = (guild, name) => {
  const icon = heroEmoji(guild, slugOf(name));
  return icon ? `<:${icon.name}:${icon.id}> ` : '';
};
const row = (...components) => new ActionRowBuilder().addComponents(...components);
// The hero's icon (the icon, not the full-body art), kept as a PNG per hero.
const thumbs = new Map();
async function heroPicture(name) {
  const slug = slugOf(name);
  if (!thumbs.has(slug)) {
    const { image } = await heroArt(slug, 'icon');
    const canvas = createCanvas(Math.round((image.width * 220) / image.height), 220);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    thumbs.set(slug, canvas.toBuffer('image/png'));
  }
  return picture(thumbs.get(slug));
}
const brokerPicture = () => picture(brokerIcon()); // the Broker's icon, the thumbnail of his screens (shopCard.js)
const statLines = (name) => {
  const heroData = HERO_DATA[name];
  const weapon = heroData.Weapon;
  return [
    ['Health', fmt(heroData.MaxHealth)], ['Health Regen', `${heroData.BaseHealthRegen} per second`],
    ['Move Speed', `${heroData.MaxMoveSpeed} m/s`],
    ['Weapon DPS', `${Math.round(weapon.DPS)}`], ['Bullet Damage', `${weapon.BulletDamage}`],
    ['Fire Rate', `${weapon.RoundsPerSecond.toFixed(1)} per second`],
    ['Clip', `${weapon.ClipSize}`], [
      'Reload',
      `${weapon.ReloadSingle ? +(weapon.ReloadDelay + weapon.ReloadTime * weapon.ClipSize).toFixed(1) : weapon.ReloadTime} s`,
    ], ['Falloff Range', `${Math.round(weapon.FalloffStartRange)}m to ${weapon.FalloffEndRange}m`],
  ];
};

module.exports = {
  DUEL_ID, WALK_ID, HERO_ID, PICK_ID, TARGET_ID, ENEMY_ID, SEND_ID, BACK_ID, HEROCARD_ID, UPGRADE_ID, ITEM_ID,
  BUY_ID, SHOPMODE_ID, SELL_ID, SWITCH_ID, SWITCHTO_ID, UNLOCK_ID, IMBUE_ID, IMBUESET_ID, SHOPTAB_ID,
  CORRUPT_ID, HATCH_ID, LEGEND_ID, ROOM_ID, WIN, LOSS, ICONS, LABELS, HOME_ORDER, TEXT, CAMP_ENEMIES, embed,
  soulsFile, picture, plural, span, every, timeLeft, clock, status, nameOf, places, souls, barLine, slugOf,
  heroText, row, heroPicture, brokerPicture, statLines,
};
