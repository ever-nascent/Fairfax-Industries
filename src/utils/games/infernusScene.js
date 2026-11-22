// Infernus' Special Cocktail: the pictures. renderMix(view) is the mixing screen at Infernus' bar (1200 x 680 JPEG):
// his back bar with the bottles, Infernus behind the counter, the Patron at it, the glass being built, and the UI
// (the Order ticket, the flavor meter, the matchstick timer, the step tabs). renderPour(view, key) is a short GIF of
// drops of one ingredient falling into the glass (600 x 340, plays once).
// Look: the Deadlock comic style of the rest of the bot's art: ink lines with a seeded hand wobble, flat
// two-tone shading
// with a hard edge, halftone dots in the shadows, art-deco trim, film grain. Everything is seeded, so the
// same view always
// draws the same picture.
// view: { order, drink, step: 'glass'|'ice'|'pour'|'garnish'|'serve', msLeft, bet } (infernusDrinks.js shapes).
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./infernusScene/bottles'),
  ...require('./infernusScene/bar'),
  ...require('./infernusScene/stage'),
  ...require('./infernusScene/ui'),
  ...require('./infernusScene/pictures'),
};
