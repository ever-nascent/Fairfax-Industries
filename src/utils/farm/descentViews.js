// /farm descend's messages (rules: descent.js). The same look as the farm's: souls-coloured menus and live
// fights, green a win, red the end of a run.
// One message per room: the room screen becomes the live fight and stays on its last moment; the result and
// the pick (the spinning cylinder,
// descentCard.js) are a new message, which becomes the next room's screen once a pick is made.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./descentViews/shared'),
  ...require('./descentViews/start'),
  ...require('./descentViews/room'),
  ...require('./descentViews/pick'),
  ...require('./descentViews/endings'),
};
