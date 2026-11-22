// /farm descend: a roguelite mode for Hero Farming. One of the member's unlocked heroes goes down room after
// room from level 0 with no items. Every won room is a level (boons, ability points, abilities unlock at 0 /
// 2 / 4 / 7 as usual) and an offer of
// 3 items (vitality / weapon / spirit, like Street Brawl's pick), pick 1 or skip to heal. 12 item slots,
// upgrade paths kept: an offered upgrade of
// an item the hero holds replaces it in place. Every 5th room is a boss (one of the real ones, sized to the
// depth) that gives a bigger pick and a
// Rejuv; now and then a rival hero blocks the way and wants a duel. One death ends the run (unless a Rejuv).
// Score: rooms cleared.
// It ends: 8 floors, 40 rooms; the last is the Patron then the Weakened Patron in one fight, like the siege's
// end. Clearing it is
// "Descent Cleared" and a place on the leaderboard, nothing more.
// No souls: a run never touches a hero's own souls, items or level (it lives on the member: `descent` on the
// farm record, next to `bestWave`).
// descent: { hero, seed, room (the next room to fight, from 1), level, tiers, items: { weapon | vitality |
// spirit: [names] }, legendary, corrupted (the Broker's one, Oct 30), buffs, bridge, find,
// rejuvs, health (share of max), kept (kill stacks), imbues, offer: { kind: 'items' | 'buffs' |
// 'legendaries', choices, room } | null,
//     phase: 'ready' (the next room waits) | 'offer' (picking) | 'fighting' (Fight was pressed), fightingAt }
// bestDescent: { rooms, hero } (the member's best run), descentBest: { <hero>: rooms }, descentToken: true
// once the token was paid,
//   descentClears: runs that beat the last room.
// Everything random about a room or an offer comes from `seed` + the room, so closing Discord can't reroll either.
// the enemy numbers (TUNE, BOSS), the archetypes and affixes, the tier weights and the rewards are
// placeholders tuned with
// `node tools/farm-sim.js descend`.
//
// The code lives in ./descent, one file per part of a run. This file hands every part's exports to the rest of the bot.
const { FRAGILE_BREAK } = require('./stats');

module.exports = {
  FRAGILE_BREAK,
  ...require('./descent/tuning'),
  ...require('./descent/enemies'),
  ...require('./descent/rooms'),
  ...require('./descent/doors'),
  ...require('./descent/runHero'),
  ...require('./descent/minions'),
  ...require('./descent/offers'),
  ...require('./descent/runChanges'),
  ...require('./descent/events'),
  ...require('./descent/deals'),
  ...require('./descent/memberRun'),
};
