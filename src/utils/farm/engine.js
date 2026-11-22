// Hero Farming: the fight engine. Fixed 0.1 s steps; heroes shoot, melee, dash, reload and cast their
// abilities on their own
// (idle farming, nobody steers), enemies hit the first hero they can see. Everything a hero's ability or item
// can do to the
// fight goes through the Fight methods below (damage, heal, status, cc, at), so ability and item files stay
// small and the rules
// (resists, lifesteal, evasion, wake-on-damage, healing, crowd control) live in one place..
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./engine/units'),
  ...require('./engine/fight'),
  ...require('./engine/breakdown'),
};
