// Abrams' Interrogation: the case board picture (the corkboard, with the case folder worked in; no circles,
// X's or stamps). A corkboard in a wooden frame: the case folder top left (case number, suspects left or the status), a
// "WHO?" card top right, the suspects still in as pinned photos (as big as fits) with red string to the WHO?
// card once 12 or
// fewer are left, and a manila "Cleared" folder along the bottom with every ruled-out suspect tucked into it.
// Each question
// asked pins up a sticky note of its clue plus one random item (a clipping, a map, a receipt...: "random stuff gets
// added over time"), placed where nothing else is. When the case ends everyone else is filed away and the
// culprit stays up,
// with a tape label (CAUGHT, or YOUR PICK and THE CULPRIT joined by string). A duel draws two boards side by side.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./abramsBoard/paper'),
  ...require('./abramsBoard/clutter'),
  ...require('./abramsBoard/board'),
};
