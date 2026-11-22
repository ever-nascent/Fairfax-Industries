// Registry of button/select/modal handlers, so interactionCreate doesn't need to know
// every feature's custom IDs. Add new features' routes here.
// The first route that matches wins, so the order below matters.
const routes = [
  ...require('./reactionRoles'),
  ...require('./shop'),
  ...require('./games'),
  ...require('./paige'),
  ...require('./mate'),
  ...require('./trivia'),
  ...require('./lockle'),
  ...require('./lfgPings'),
  ...require('./lfgRegions'),
  ...require('./urn'),
  ...require('./soulsReset'),
  ...require('./hideout'),
  ...require('./farm'),
  ...require('./soulBag'),
  ...require('./item'),
  ...require('./help'),
  ...require('./jackpot'),
  ...require('./tournament'),
  ...require('./teamDraft'),
  ...require('./tempVoice'),
  ...require('./tickets'),
  ...require('./giveaways'),
];

// The route that handles this button, dropdown or pop-up, or null when no feature claims it.
function findComponentRoute(interaction) {
  return routes.find((route) => route.matches(interaction)) ?? null;
}

module.exports = { findComponentRoute };
