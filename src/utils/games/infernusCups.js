// Infernus' Special Cocktail: the five cups (infernusDrinks.js GLASSES), drawn on canvas in the Deadlock comic look:
// ink outlines with a seeded wobble, two-tone cel shading with a hard edge and halftone dots on the shadow
// side, one crisp
// highlight stroke on glass. Glass is see-through (the liquid and whatever is behind it show through a faint tint); the
// Cultist Chalice and the Krill Tiki Mug are opaque, so their drink shows only as the surface inside the rim.
// Every cup is a lathe profile ([y, half width] pairs from the foot up to the rim, y up is negative) at scale 1 with
// (0, 0) the bottom-center of the foot. Light comes from the upper left. The wobble is seeded per cup and per
// line, so a
// cup draws the same on every frame whatever is in it.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./infernusCups/shapes'),
  ...require('./infernusCups/bodies'),
  ...require('./infernusCups/decoration'),
  ...require('./infernusCups/contract'),
};
