// Hero Farming: what items do in a fight. An item's stats (health, fire rate, lifesteal...) are added by
// stats.js; this file is the rest of what
// its card says: procs, buffs that start after a reload, a cast, a dash or a melee, debuffs on enemies,
// barriers, heals, parries, imbues and the
// actives a hero uses by itself. Numbers come from the wiki card through `value()` (with spirit power, boon
// and duration scaling), so only the rules
// live here, grouped by the system that drives them. Every shop item and legendary is here or is plain stats
// (stats.js)..
// The engine (engine.js) calls these hooks, like it does for a hero's abilities (ability.js):
// on(event, fight, payload) 'damage' 'bulletHit' 'kill' 'cast' 'reloadStart' 'reloadEnd' 'melee' 'dash'
// 'slide' 'heal' 'attacked' (an enemy hit
// about to land: change hit.amount) 'blast' (set parried) 'cc' (set blocked) 'ccLanded' 'unstealth'
// tick(fight, dt) every step; the engine counts `cdLeft` and `procLeft` down and ticks the item's damage over
// time
//   dynamicMods(fight)           stat changes that depend on the moment (health, stacks), as { fireRate: 0.07 } or null
// weaponBonus(fight, target) extra weapon damage (a fraction) against that target; meleeBonus the same for a
// heavy melee
//   wantsMelee(fight, target)    true when the hero should walk up and melee now (a melee item's proc is ready)
//   shotOpts(fight, target)      options for the next bullet ({ ignoreBulletResist })
//   want(fight) / cast(fight)    actives: when to use it, and what it does
// imbue what it adds to the ability it is imbued into ({ spirit, cdr, duration, range, charges,
// chargesNonCharge })
//   preventDeath(fight)          true to survive a killing blow; respawnCut(fight) how much shorter a Rejuv's wait is
// Enemies on a farm are all NPCs, so "enemy hero" effects work on every enemy here; the wiki's own NPC
// reductions are kept where it gives them.
// Allies' items work on the hero only (it fights alone).
// headshots (the hero's Precision) and the active-reload timing are chances, the engine has no aiming.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./items/core'),
  ...require('./items/weapon'),
  ...require('./items/buffs'),
  ...require('./items/defense'),
  ...require('./items/actives'),
  ...require('./items/imbues'),
};
