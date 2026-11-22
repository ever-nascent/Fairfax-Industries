// /help's pages: every category and what each page says.
const { PermissionFlagsBits } = require('discord.js');
const { emojiNamed } = require('../guild');
const targets = require('../farm/targets');
const levels = require('../farm/levels');
const descent = require('../farm/descent');
const { canUse, dur, games, list, multOf, pct, times } = require('./format');

// One file per /help category, in the order the menu shows them.
const CATEGORY_FILES = [
  require('./pages/start'),
  require('./pages/xp'),
  require('./pages/shop'),
  require('./pages/games'),
  require('./pages/trivia'),
  require('./pages/farm'),
  require('./pages/descend'),
  require('./pages/lfg'),
  require('./pages/stream'),
  require('./pages/tickets'),
  require('./pages/tournaments'),
  require('./pages/more'),
  require('./pages/staff'),
];

// ---- the pages ----
// Every page is { title, text, command?, home? }; `home` pages only show in the Fairfax server.
function book(ctx) {
  const ic = (name) => { const e = emojiNamed(ctx.guild, name); return e ? `${e} ` : ''; };
  const { TARGETS, SIEGE, WAVES, LANES, WALKER_STEP, CLEAR_CAP } = targets;
  const lanes = list(Object.values(LANES).map((l) => `${l.name} (${l.color})`));
  const unlockAt = Array.from({ length: levels.MAX_LEVEL + 1 }, (_, l) => l).filter((l) => l === 0 || levels.UNLOCKS(l) > levels.UNLOCKS(l - 1));
  const { doorman, blackjack, sinclair, bebop, yamato, silver, rem, pocket, paige, abrams, solomon } = games;
  const pays = (result) => times(blackjack.payout({ result, bet: 1000 }) / 1000);
  const ascensions = descent.ASCENSIONS.slice(1).map((a, i) => `**${i + 1}.** ${a.text}`);

  // Each category lives in its own file under ./pages. They all get the lookups built above.
  const tools = {
    ic, TARGETS, SIEGE, WAVES, WALKER_STEP, CLEAR_CAP, lanes, unlockAt, doorman, sinclair, bebop, yamato,
    silver, rem, pocket, paige, abrams, solomon, pays, ascensions,
  };
  const categories = CATEGORY_FILES.map((categoryOf) => categoryOf(tools));

  // What this member may see: pages of commands they can't use, Fairfax-only pages elsewhere, and empty
  // categories are left out.
  const member = !ctx.perms.has(PermissionFlagsBits.ManageGuild);
  return categories
    .map((c) => ({ ...c, pages: c.pages.filter((p) => (!p.home || ctx.home) && (!p.command || canUse(ctx.commands.get(p.command), ctx)) && !(c.key === 'staff' && p.command === 'souls' && member)) }))
    .filter((c) => c.pages.length);
}

module.exports = { book };
