// The 44 heroes for Shop hero cards: names, art, colours and their server emojis.
// Art comes in two styles (sold separately in the Shop): 'icon' = the hero's chat icon (assets/heroes),
// 'portrait' = their full-body render (assets/heroes/full body, downloaded by tools/startup-check.js; the icon
// stands in if a render is missing). Colours are sampled from the art.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS } = require('./art');

// Same list and order as setup.py HEROES (deadlock.wiki Category:Heroes, Sept 2026; Baba, Rat King and Solomon added Oct 10, Deadman Danny Oct 16, Nurse Harrow and Violet Oct 20).
const NAMES = [
  'Abrams', 'Apollo', 'Baba', 'Bebop', 'Billy', 'Calico', 'Celeste', 'Deadman Danny', 'The Doorman', 'Drifter',
  'Dynamo', 'Graves', 'Grey Talon', 'Haze', 'Holliday', 'Infernus', 'Ivy', 'Kelvin',
  'Lady Geist', 'Lash', 'McGinnis', 'Mina', 'Mirage', 'Mo & Krill', 'Nurse Harrow', 'Paige', 'Paradox',
  'Pocket', 'Rat King', 'Rem', 'Seven', 'Shiv', 'Silver', 'Sinclair', 'Solomon', 'Venator', 'Victor',
  'Vindicta', 'Violet', 'Viscous', 'Vyper', 'Warden', 'Wraith', 'Yamato',
];
// slug = file name and emoji name, like setup.py: "Mo & Krill" -> mo_krill
const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const HEROES = NAMES.map((name) => ({ name, slug: slugOf(name) }));
const heroBySlug = new Map(HEROES.map((hero) => [hero.slug, hero]));
// The hero with this slug, or null when there is none.
const getHero = (slug) => heroBySlug.get(slug) ?? null;

// Hand-picked colours win over the sampled ones: { slug: '#rrggbb' }. Empty until one needs fixing.
const COLOR_OVERRIDES = {};

const renderPath = (slug) => path.join(ASSETS, 'heroes', 'full body', `${slug}.png`);
const iconPath = (slug) => path.join(ASSETS, 'heroes', `${slug}.png`);

// Loaded once per hero and style: { image, isRender, color }.
const artCache = new Map();

// The full-body files are ~1440 px tall (~10 MB each once decoded); the card draws them ~345 px tall,
// so keep a 400 px copy in memory instead.
function shrink(image, height = 400) {
  if (image.height <= height) return image;
  const canvas = createCanvas(Math.round(image.width * (height / image.height)), height);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// The hero's art for a Shop card: { image, isRender, color }. Loaded from disk the first time, then kept in memory.
// The icon stands in when the full-body render is missing.
async function heroArt(slug, style = 'portrait') {
  const cacheKey = `${slug}:${style}`;
  if (artCache.has(cacheKey)) return artCache.get(cacheKey);

  const isRender = style === 'portrait' && fs.existsSync(renderPath(slug));
  const image = shrink(await loadImage(isRender ? renderPath(slug) : iconPath(slug)));
  artCache.set(cacheKey, { image, isRender, color: COLOR_OVERRIDES[slug] ?? sampleColor(image) });
  return artCache.get(cacheKey);
}

// Where the hue sits on the colour wheel, from 0 to 6, for a colour whose strongest channel is `max`.
function hueSextant(red, green, blue, max, spread) {
  if (max === red) return (green - blue) / spread + (green < blue ? 6 : 0);
  if (max === green) return (blue - red) / spread + 2;
  return (red - green) / spread + 4;
}

// [hue, saturation, lightness], each from 0 to 1, for red, green and blue from 0 to 255.
function rgbToHsl(red255, green255, blue255) {
  const red = red255 / 255;
  const green = green255 / 255;
  const blue = blue255 / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const spread = max - min;
  const saturation = lightness > 0.5 ? spread / (2 - max - min) : spread / (max + min);
  return [hueSextant(red, green, blue, max, spread) / 6, saturation, lightness];
}

// '#rrggbb' for a hue, saturation and lightness that each run from 0 to 1.
function hslToHex(hue, saturation, lightness) {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset) => {
    const wheelPosition = (offset + hue * 12) % 12;
    return Math.round(255 * (lightness - chroma * Math.max(-1, Math.min(wheelPosition - 3, 9 - wheelPosition, 1))));
  };
  const hexPair = (channelValue) => channelValue.toString(16).padStart(2, '0');
  return `#${[channel(0), channel(8), channel(4)].map(hexPair).join('')}`;
}

const HUE_BIN_COUNT = 36;
const SAMPLE_SIZE = 64;

// The image's colourful pixels sorted into hue bins. Each bin holds its total weight and its weighted red, green and blue.
function fillHueBins(pixels) {
  const hueBins = Array.from({ length: HUE_BIN_COUNT }, () => ({ weight: 0, red: 0, green: 0, blue: 0 }));
  for (let byteIndex = 0; byteIndex < pixels.length; byteIndex += 4) {
    if (pixels[byteIndex + 3] < 200) continue; // transparent background
    const [red, green, blue] = [pixels[byteIndex], pixels[byteIndex + 1], pixels[byteIndex + 2]];
    const [hue, saturation, lightness] = rgbToHsl(red, green, blue);
    // favour saturated mid-tones over greys, black, white
    const weight = saturation * saturation * (1 - Math.abs(2 * lightness - 1));
    const hueBin = hueBins[Math.floor(hue * HUE_BIN_COUNT) % HUE_BIN_COUNT];
    hueBin.weight += weight;
    hueBin.red += red * weight;
    hueBin.green += green * weight;
    hueBin.blue += blue * weight;
  }
  return hueBins;
}

// The heaviest bin, counting half of each neighbour so a hue split across two bins still wins.
function heaviestHueBin(hueBins) {
  const neighbour = (binIndex, step) => hueBins[(binIndex + HUE_BIN_COUNT + step) % HUE_BIN_COUNT];
  let bestIndex = 0;
  let bestScore = -1;
  hueBins.forEach((hueBin, binIndex) => {
    const score = neighbour(binIndex, -1).weight / 2 + hueBin.weight + neighbour(binIndex, 1).weight / 2;
    if (score > bestScore) [bestIndex, bestScore] = [binIndex, score];
  });
  return hueBins[bestIndex];
}

// The art's main colour: the most common hue among its colourful pixels (greys count little),
// then brightened/saturated enough to read as a bar and flask liquid on the dark card.
function sampleColor(image) {
  const canvas = createCanvas(SAMPLE_SIZE, SAMPLE_SIZE);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const pixels = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;

  const mainBin = heaviestHueBin(fillHueBins(pixels));
  if (!mainBin.weight) return '#6aa98a'; // no colour at all: the plain card's green
  const [hue, saturation, lightness] = rgbToHsl(
    mainBin.red / mainBin.weight,
    mainBin.green / mainBin.weight,
    mainBin.blue / mainBin.weight,
  );
  return hslToHex(hue, Math.max(saturation, 0.45), Math.min(Math.max(lightness, 0.5), 0.65));
}

// The hero's server emoji (uploaded by `setup.py hero-emojis`), for select menu options.
// Undefined when no server has one.
function heroEmoji(guild, slug) {
  // the member's server, else Fairfax (where the emojis live)
  const emoji = require('./guild').emojiNamed(guild, slug);
  return emoji ? { id: emoji.id, name: emoji.name } : undefined;
}

module.exports = { HEROES, getHero, heroArt, heroEmoji };
