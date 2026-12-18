// Tournaments after sign-up (steps 3 to 7 of "Scrims and tournaments"): verification reviews, closing
// sign-ups, making the bracket,
// match times, pings, Check-In, results, scrims, ending a tournament, its history and cleanup.
// Teams and sign-up: tournaments.js. Bracket maths: bracket.js. Lookups and the review embed: verification.js.
// Commands: commands/general/tournament.js, team.js. Buttons: components/tournament.js. The minute sweep:
// events/tournamentReady.js.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./tournamentPlay/teams'),
  ...require('./tournamentPlay/verification'),
  ...require('./tournamentPlay/bracketing'),
  ...require('./tournamentPlay/review'),
  ...require('./tournamentPlay/matches'),
  ...require('./tournamentPlay/format'),
  ...require('./tournamentPlay/announcements'),
  ...require('./tournamentPlay/ending'),
};
