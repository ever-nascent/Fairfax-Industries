// Hero Farming's and Descend's buttons and dropdowns. Each button, dropdown or pop-up route has `matches`,
// which says whether a click is this route's, usually by the customId prefix, and `execute`.
// components/index.js lists every route file.
// Each route mostly calls the rules in utils/farm/play.js and a screen in utils/farm/views.js or descentViews.js.
//
// The code lives in ./farm, one file per part. Loading the last part, routes.js, loads the rest.

module.exports = require('./farm/routes');
