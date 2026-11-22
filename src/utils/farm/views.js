// Hero Farming: every farm message, drawn like the approved previews. Each view
// returns { embeds, components, files }. Heroes have no pronouns in the text, on purpose. Souls-coloured
// embeds are the menus and live
// fights, green is a win, red a loss.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.
const { titleCase } = require('../format');

module.exports = {
  titleCase,
  ...require('./views/shared'),
  ...require('./views/screens'),
  ...require('./views/shop'),
  ...require('./views/fights'),
  ...require('./views/breakdown'),
};
