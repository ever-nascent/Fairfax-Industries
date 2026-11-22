// Shared drawing helpers for the bot's images: the game fonts, the souls glyph, and the Deadlock comic look of
// halftone dots, film grain and a vignette.
const path = require('node:path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const SOULS_PNG = path.join(ASSETS, 'card', 'souls.png'); // deadlock.wiki
// The game's fonts, from deadlock.wiki.
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'Radiance-Bold.woff2'), 'Radiance');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'Retaildemo-bold.woff2'), 'Retail');

let soulsGlyph;
// The souls glyph image, loaded from disk on the first call and kept after that.
const loadSouls = async () => (soulsGlyph ??= await loadImage(SOULS_PNG));
// The souls glyph is 44x77: draw it by height so it keeps its shape.
const drawSouls = (context, glyph, x, y, height) =>
  context.drawImage(glyph, x, y, (height * glyph.width) / glyph.height, height);

// Cards with no transparency are sent as JPEG, not PNG. The grain and halftone make a PNG 300-930 KB and up to
// 0.2 s to encode, while a JPEG at this quality looks the same and is about a sixth of the size in under 10 ms,
// as measured Oct 29. Smaller files upload faster, so screens open and edit faster. A picture with see-through
// parts, like the rank card's corners, must stay PNG.
const JPEG_QUALITY = 92;
// The canvas as JPEG bytes at JPEG_QUALITY.
const jpeg = (canvas) => canvas.toBuffer('image/jpeg', JPEG_QUALITY);
// Whether the bytes are a JPEG image, told by their first two bytes.
const isJpeg = (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8;

// Seeded random, so textures come out the same in every image. Returns a function that gives the next number
// from 0 to 1 on each call.
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Comic halftone dots over a box. dotSizeAt(u, v) gives the dot size from 0 to 1 at u, v, which run from 0 to 1
// across the box. Every other row is shifted half a step, like printed halftone.
function halftone(context, x, y, width, height, step, dotSizeAt, color) {
  context.fillStyle = color;
  for (let dotY = y, rowIndex = 0; dotY < y + height + step; dotY += step, rowIndex++) {
    for (let dotX = x + (rowIndex % 2 ? step / 2 : 0); dotX < x + width + step; dotX += step) {
      const dotRadius = dotSizeAt((dotX - x) / width, (dotY - y) / height) * step * 0.62;
      if (dotRadius > 0.3) {
        context.beginPath();
        context.arc(dotX, dotY, dotRadius, 0, 7);
        context.fill();
      }
    }
  }
}

// Grey film-grain texture for grainAndVignette(), as a canvas. Make it once and keep it.
function grain(width, height, seed, strength) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  const random = seeded(seed);
  const imageData = context.createImageData(width, height);
  for (let pixelStart = 0; pixelStart < imageData.data.length; pixelStart += 4) {
    const shade = 128 + (random() - 0.5) * strength;
    imageData.data[pixelStart] = imageData.data[pixelStart + 1] = imageData.data[pixelStart + 2] = shade;
    imageData.data[pixelStart + 3] = 255;
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}

// The last layer of every game image: film grain, then a dark vignette from radius `inner` to `outer`.
// grainAlpha is how strong the grain is and `dark` how dark the vignette's edge gets, both from 0 to 1.
function grainAndVignette(context, width, height, grainTexture, { grainAlpha, inner, outer, dark }) {
  context.save();
  context.globalCompositeOperation = 'overlay';
  context.globalAlpha = grainAlpha;
  context.drawImage(grainTexture, 0, 0);
  context.restore();
  const vignette = context.createRadialGradient(width / 2, height / 2, inner, width / 2, height / 2, outer);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, `rgba(0,0,0,${dark})`);
  context.fillStyle = vignette;
  context.fillRect(0, 0, width, height);
}

module.exports = {
  jpeg, isJpeg, JPEG_QUALITY, ASSETS, loadSouls, drawSouls, seeded, halftone, grain, grainAndVignette,
};
