// Animated GIFs for the games (gifenc). One palette for all frames, and pixels that didn't change since the
// last frame become transparent, so only the moving parts are stored and the file stays small.
const { GIFEncoder, quantize, applyPalette } = require('gifenc');

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// A copy of `rgba` with an ordered (Bayer) pattern added, so soft gradients don't band once the colours are matched.
// The pattern depends on the pixel's place only, so still parts of the picture stay identical from frame to frame.
function dithered(rgba, width) {
  const ditheredRgba = new Uint8ClampedArray(rgba);
  for (let byteIndex = 0; byteIndex < ditheredRgba.length; byteIndex += 4) {
    const pixelIndex = byteIndex >> 2;
    const bayerCell = ((Math.floor(pixelIndex / width) & 3) << 2) | (pixelIndex % width & 3);
    const shift = (BAYER[bayerCell] / 16 - 0.47) * 12;
    ditheredRgba[byteIndex] += shift;
    ditheredRgba[byteIndex + 1] += shift;
    ditheredRgba[byteIndex + 2] += shift;
  }
  return ditheredRgba;
}

// Four frames spread through the animation, so colours that only show up mid-way are in the palette.
const spreadPicks = (frameCount) => [0, Math.floor(frameCount / 3), Math.floor((frameCount * 2) / 3), frameCount - 1];

// Marks every pixel of `paletteIndexes` that matches what is already on screen as unchanged, and updates `shown` with the rest.
function hideUnchangedPixels(paletteIndexes, shown, unchangedIndex) {
  for (let pixelIndex = 0; pixelIndex < paletteIndexes.length; pixelIndex++) {
    if (paletteIndexes[pixelIndex] === shown[pixelIndex]) paletteIndexes[pixelIndex] = unchangedIndex;
    else shown[pixelIndex] = paletteIndexes[pixelIndex];
  }
}

// The GIF file as a Buffer.
// frames: [{ rgba, delay }]. rgba is a Uint8ClampedArray of width*height*4, or a function that draws it: then only one
// frame is held at a time. delay is in milliseconds.
// Plays once, then stays on the last frame; { loop: true } plays forever, and { picks } says which frames the
// palette is made from (default: four spread through the animation; fewer is faster when most frames look alike).
// { dither: true } runs each frame through `dithered` first.
function encodeGif(frames, width, height, { loop = false, dither = false, picks = spreadPicks(frames.length) } = {}) {
  const rawPixels = (frame) => (typeof frame.rgba === 'function' ? frame.rgba() : frame.rgba);
  const pixels = dither ? (frame) => dithered(rawPixels(frame), width) : rawPixels;

  const frameBytes = width * height * 4;
  const paletteSample = new Uint8ClampedArray(frameBytes * picks.length);
  picks.forEach((frameIndex, pickIndex) => paletteSample.set(pixels(frames[frameIndex]), pickIndex * frameBytes));
  const palette = quantize(paletteSample, 255);
  const unchangedIndex = palette.length; // one extra palette slot = "unchanged"

  const gif = GIFEncoder();
  let shown = null; // what the viewer sees so far, as palette indexes
  frames.forEach((frame, frameIndex) => {
    const paletteIndexes = applyPalette(pixels(frame), palette);
    if (shown) hideUnchangedPixels(paletteIndexes, shown, unchangedIndex);
    else shown = new Uint8Array(paletteIndexes);
    gif.writeFrame(paletteIndexes, width, height, {
      palette: frameIndex === 0 ? [...palette, [0, 0, 0]] : undefined,
      delay: frame.delay,
      repeat: loop ? 0 : -1, // forever, or once
      transparent: frameIndex > 0,
      transparentIndex: unchangedIndex,
      dispose: 1, // keep the previous frame under the transparent pixels
    });
  });
  gif.finish();
  return Buffer.from(gif.bytes());
}

module.exports = { encodeGif };
