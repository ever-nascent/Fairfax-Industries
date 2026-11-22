// Hero Farming, the member side: their farm record (hero, cooldowns, Rejuvs), and one trip. `play` claims the
// cooldown, runs the whole
// fight at once, pays the souls, and hands back snapshots the command replays as a live message..
// record (data/farm.json, per member). The member's own: { hero (the current one), bestWave: the most waves
// cleared in one run,
//   tokens: Character Unlock Tokens held, siegeTokens: [heroes whose siege win already paid a token] }
// Each hero's own (and Oct 11: "for longevity", so a member can switch heroes and keep playing): heroes: {
// <hero name>: {
// souls: its own souls (trips, roams, egg hatches and sell-backs pay into them, its items and corruption are
// bought with them; never the server balance),
//   earned: souls its trips have paid (hero level, levels.js), tiers: { <ability slot>: tier 0-3 },
// items: { weapon | vitality | spirit: [item names] } (the 12 slots), legendary (the one in the legendary
// slot), legendaries: [every legendary it
//   has got], corrupted: { name, drawback, amount } (its one corrupted item, stats.js),
// imbues: { <item name>: ability slot }, egg: souls its Golden Goose Egg has grown (wiki souls), giftTime:
// fight seconds towards the next
// Eternal Gift buff, gifts: { <buff key>: count } (Eternal Gift's permanent buffs), kept: { <item>: stacks }
// (Glass Cannon's and Trophy Collector's kill stacks, kept until the hero dies),
//   cooldowns: { <target | '<guardian | walker | waves>:<lane>' | 'siege' | 'roam'>: ms timestamp it is ready again },
// down: { '<guardian | walker>:<lane>': ms timestamp until which it stays beaten } (the lanes, below),
// clears: { <target>: times cleared },
// rejuvs, buffs: { <buff key>: how many it holds } (permanent, from roaming; buffs.js), bridge: [bridge buff
// keys held for its next fight] } }.
//   In the code the current hero's part sits on the record itself (`load` below).
// The cooldown is claimed (and the result is known) when they press Send, so a restart mid-replay never loses
// or repeats a payout.
//
// The code lives in ./play, one file per part.

module.exports = {
  ...require('./play/records'),
  ...require('./play/fights'),
  ...require('./play/shop'),
};
