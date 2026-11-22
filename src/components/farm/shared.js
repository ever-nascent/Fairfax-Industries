// Helpers every Hero Farming and Descend route shares: matching clicks, redrawing screens, trips and fight breakdowns.
const { setTimeout: sleep } = require('node:timers/promises');
const { MessageFlags } = require('discord.js');
const { getFarmUser, play, holdOffer } = require('../../utils/farm/play');
const { TARGETS } = require('../../utils/farm/targets');
const { shortId } = require('../../utils/random');
const {
  damageButton, DUEL_ID, WALK_ID, withRival, duelView, duelResultView, HERO_ID, PICK_ID, TARGET_ID, SEND_ID,
  ENEMY_ID, BACK_ID, UPGRADE_ID, ITEM_ID, BUY_ID, SHOPMODE_ID, SELL_ID, SWITCH_ID, SWITCHTO_ID, UNLOCK_ID,
  IMBUE_ID, IMBUESET_ID, SHOPTAB_ID, CORRUPT_ID, HATCH_ID, LEGEND_ID, ROOM_ID, titleCase, pickView, heroView,
  shopView, targetView, fightView, resultView, legendaryView, tokenView, notReady,
} = require('../../utils/farm/views');
const descentViews = require('../../utils/farm/descentViews');

// The live fight message is edited this often. Discord allows about 5 edits per 5 seconds per channel.
// Tests set FARM_FRAME_MS=0.
const FRAME_DELAY_MS = Number(process.env.FARM_FRAME_MS ?? 3000);
// The farm's dropdowns and buttons redraw the member's own message. Only the member who opened it can use them.
// Anyone else is told privately what that button does and where to get their own: a line for each button,
// not one for the whole farm.
const OPEN_FARM_HINT = 'Open your own farm with `/farm base`.';
const START_DESCENT_HINT = 'Start your own descent with `/farm descend run`.';
const OWNER_ONLY_ACTIONS = {
  // /farm base
  [HERO_ID]:      `pick a hero on this screen. ${OPEN_FARM_HINT}`,
  [PICK_ID]:      `pick a hero on this screen. ${OPEN_FARM_HINT}`,
  [TARGET_ID]:    `choose where their hero goes. ${OPEN_FARM_HINT}`,
  [SEND_ID]:      `send this fight. ${OPEN_FARM_HINT}`,
  [BACK_ID]:      `go back on this screen. ${OPEN_FARM_HINT}`,
  [UPGRADE_ID]:   `spend this hero's ability points. ${OPEN_FARM_HINT}`,
  [ITEM_ID]:      `shop for this hero. ${OPEN_FARM_HINT}`,
  [BUY_ID]:       `buy items for this hero. ${OPEN_FARM_HINT}`,
  [ROOM_ID]:      `sell this hero's items. ${OPEN_FARM_HINT}`,
  [SELL_ID]:      `sell this hero's items. ${OPEN_FARM_HINT}`,
  [SHOPMODE_ID]:  `open this hero's Item Shop. ${OPEN_FARM_HINT}`,
  [SHOPTAB_ID]:   `browse this hero's Item Shop. ${OPEN_FARM_HINT}`,
  [LEGEND_ID]:    `change this hero's legendary. ${OPEN_FARM_HINT}`,
  [IMBUE_ID]:     `change what this hero's items are imbued into. ${OPEN_FARM_HINT}`,
  [IMBUESET_ID]:  `change what this hero's items are imbued into. ${OPEN_FARM_HINT}`,
  [CORRUPT_ID]:   `deal with the Broker for this hero. ${OPEN_FARM_HINT}`,
  [HATCH_ID]:     `hatch this hero's egg. ${OPEN_FARM_HINT}`,
  [SWITCH_ID]:    `switch their hero. ${OPEN_FARM_HINT}`,
  [SWITCHTO_ID]:  `switch their hero. ${OPEN_FARM_HINT}`,
  [UNLOCK_ID]:    `spend their Character Unlock Token. ${OPEN_FARM_HINT}`,
  [DUEL_ID]:      'fight this rival: it is waiting for them. Rivals find you after won fights from `/farm base`.',
  [WALK_ID]:      'let this rival go: it is waiting for them.',
  // /farm descend
  [descentViews.DFIRST_ID]:      `pick a hero on this screen. ${START_DESCENT_HINT}`,
  [descentViews.DFIRSTPICK_ID]:  `pick a hero on this screen. ${START_DESCENT_HINT}`,
  [descentViews.DHERO_ID]:       `pick the hero for this descent. ${START_DESCENT_HINT}`,
  [descentViews.DASC_ID]:        `pick the Ascension for this descent. ${START_DESCENT_HINT}`,
  [descentViews.DBEGIN_ID]:      `start this descent. ${START_DESCENT_HINT}`,
  [descentViews.DFIGHT_ID]:      `fight this room. ${START_DESCENT_HINT}`,
  [descentViews.DWALK_ID]:       `flee from this rival or leave this stall. ${START_DESCENT_HINT}`,
  [descentViews.DBVIEW_ID]:      `look at this stall's items. ${START_DESCENT_HINT}`,
  [descentViews.DCORRUPT_ID]:    `deal with the Broker in this run. ${START_DESCENT_HINT}`,
  [descentViews.DFRAGILE_ID]:    `deal with the Broker in this run. ${START_DESCENT_HINT}`,
  [descentViews.DTAKE_ID]:       `pick this run's reward. ${START_DESCENT_HINT}`,
  [descentViews.DFEED_ID]:       `feed this run's Lil Helper. ${START_DESCENT_HINT}`,
  [descentViews.DSWAP_ID]:       `choose what this run gives up. ${START_DESCENT_HINT}`,
  [descentViews.DSKIP_ID]:       `skip this run's reward. ${START_DESCENT_HINT}`,
  [descentViews.DRECRUIT_ID]:    `recruit the rival they beat. ${START_DESCENT_HINT}`,
  [descentViews.DREROLL_ID]:     `reroll this run's items. ${START_DESCENT_HINT}`,
  [descentViews.DPOINT_ID]:      `spend this run's ability points. ${START_DESCENT_HINT}`,
  [descentViews.DBACK_ID]:       `go back on this screen. ${START_DESCENT_HINT}`,
  [descentViews.DQUIT_ID]:       `abandon this run. ${START_DESCENT_HINT}`,
  [descentViews.DAGAIN_ID]:      `start another descent from here. ${START_DESCENT_HINT}`,
  [descentViews.DIMBUE_ID]:      `choose where this run's item is imbued. ${START_DESCENT_HINT}`,
  [descentViews.DBONUSSWAP_ID]:  `choose this run's bonus item. ${START_DESCENT_HINT}`,
  [descentViews.DREST_ID]:       `choose in this run's room. ${START_DESCENT_HINT}`,
  [descentViews.DDOOR_ID]:       `pick this run's door. ${START_DESCENT_HINT}`,
  [descentViews.DDEAL_ID]:       `deal in this run's room. ${START_DESCENT_HINT}`,
  [descentViews.DTINKER_ID]:     `tinker with this run's items. ${START_DESCENT_HINT}`,
  [descentViews.DTVIEW_ID]:      `look at this rest stop's items. ${START_DESCENT_HINT}`,
};
// Route matchers: a click on a button, a dropdown, or either, whose customId starts with `<prefix>:`.
const matchesButton = (prefix) => (interaction) =>
  interaction.isButton() && interaction.customId.startsWith(`${prefix}:`);
const matchesMenu = (prefix) => (interaction) =>
  interaction.isStringSelectMenu() && interaction.customId.startsWith(`${prefix}:`);
const matchesButtonOrMenu = (prefix) => (interaction) =>
  (interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith(`${prefix}:`);
// A share of 1 as a whole percent: 0.25 -> 25.
const percentOf = (fraction) => Math.round(fraction * 100);
// Replaces the clicked message with `screenView`. The old message's files are dropped.
const replaceWithScreen = (interaction, screenView) =>
  interaction.editReply({ ...screenView, attachments: [] });
// Tells the member `content` in a private follow-up message.
const followUpPrivately = (interaction, content) =>
  interaction.followUp({ content, flags: MessageFlags.Ephemeral });
// The member id in a customId, which is `<prefix>:<owner id>:...`.
const ownerIdOf = (interaction) => interaction.customId.split(':')[1];
// Whether the member who clicked owns the message. Anyone else is told privately who can use it and what it does,
// and false comes back.
async function isPressedByOwner(interaction) {
  const [prefix, ownerId] = interaction.customId.split(':');
  if (interaction.user.id === ownerId) return true;
  const ownerOnlyAction = OWNER_ONLY_ACTIONS[prefix] ?? `use this. ${OPEN_FARM_HINT}`;
  await interaction.reply({
    content: `Only <@${ownerId}> can ${ownerOnlyAction}`,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
  return false;
}
// A build screen pressed by someone else: the owner's, shown privately and read-only. Anyone may look at builds;
// only the owner acts. `drawView` returns the screen, or a string to say instead.
async function showPrivateCopy(interaction, drawView) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const drawnView = await drawView();
  if (typeof drawnView === 'string') return interaction.editReply({ content: drawnView });
  return interaction.editReply({ ...drawnView, components: [], allowedMentions: { parse: [] } });
}
// The rival a Fight / Walk Away button belongs to, from farm_duel:<user id>:<rival>.
// Buttons from before Oct 11 have none.
const rivalNameOf = (interaction) => interaction.customId.split(':')[2];
// The fights a Damage Breakdown button can still show. They live in memory, so a restart forgets them.
// Past MAX_BREAKDOWNS the oldest are dropped.
// fight id -> { hero, rival?, seconds, damage, taken, healing, kit, foes or theirs, theirHealth, title }
// `kit` is the hero's build as the fight started, `foes` the enemies as they started, `theirs` a rival's kit.
const fightBreakdowns = new Map();
const MAX_BREAKDOWNS = 500;
// The name over a fight's breakdown: its descent room, the Base Siege, Waves, or the target it was sent to.
function fightTitle(run) {
  if (run.spec) return `Room ${run.spec.room}`;
  if (run.siege) return 'Base Siege';
  if (run.waves) return 'Waves';
  return TARGETS[run.key]?.name ?? run.key ?? 'The Fight';
}
// The rival a fight was against, or null: a farm rival encounter or a descent rival room.
function rivalFoughtIn(run) {
  if (run.encounter) return run.rival;
  return run.spec?.kind === 'rival' ? run.spec.rival : null;
}
// Keeps the fight for its Damage Breakdown and returns the breakdown's id.
function rememberBreakdown(run) {
  const breakdownId = shortId();
  fightBreakdowns.set(breakdownId, {
    hero: run.hero,
    rival: rivalFoughtIn(run),
    seconds: run.seconds,
    damage: run.damage ?? [],
    taken: run.taken ?? [],
    healing: run.healing,
    kit: run.kit,
    foes: run.foes ?? [],
    theirs: run.theirs,
    theirHealth: run.theirHealth ?? 1,
    title: fightTitle(run),
  });
  if (fightBreakdowns.size > MAX_BREAKDOWNS) fightBreakdowns.delete(fightBreakdowns.keys().next().value);
  return breakdownId;
}
// Adds a Damage Breakdown button to `view`: beside Your Build when that row is there, else on a row of its own.
// Changes and returns `view`.
function withBreakdown(view, run, ownerId) {
  const damageRow = damageButton(ownerId, rememberBreakdown(run));
  const hasBuildButton = (row) => row.toJSON().components.some((component) => component.label === 'Your Build');
  const buildRow = view.components.find(hasBuildButton);
  if (buildRow) buildRow.addComponents(damageRow.components[0]);
  else view.components.push(damageRow);
  return view;
}
// The result's buttons once its rival is fought or let go: the Damage Breakdown stays.
const rowsWithoutRival = (interaction) => {
  const isRivalButton = (component) => component.customId?.startsWith(`${DUEL_ID}:`)
    || component.customId?.startsWith(`${ENEMY_ID}:${interaction.user.id}:rival:`);
  return (interaction.message?.components ?? []).filter((row) => !row.components.some(isRivalButton));
};
// Replays the fight the member just paid for, which was already settled when they pressed Send. Then sends the
// result as a new message, so the fight message stays on its last moment.
async function replayTrip(interaction, run) {
  for (const frame of run.frames) {
    await interaction.editReply(fightView(run, frame));
    await sleep(FRAME_DELAY_MS);
  }
  // its 5 minutes start now; it is dropped if it was unlocked meanwhile
  if (run.rival) run.rival = holdOffer(interaction.user.id, run.rival);
  const resultScreen = resultView(run);
  const shownResult = run.rival ? await withRival(resultScreen, run.rival, interaction.user.id) : resultScreen;
  // its own embed with Fight / Walk Away
  await interaction.followUp(withBreakdown(shownResult, run, interaction.user.id));
  if (run.legendary) {
    const legendaryScreen = legendaryView(run.legendary.name, run.legendary.equipped);
    await interaction.followUp({ ...legendaryScreen, flags: MessageFlags.Ephemeral }); // its own message
  }
  if (run.token) await interaction.followUp({ ...tokenView(run.hero), flags: MessageFlags.Ephemeral });
}
// Why a Send could not go, or null: on cooldown, or locked behind its lane's Guardian or the Walkers.
function blockedTripText(trip) {
  if (trip.error === 'cooldown') return notReady('That', trip.left);
  if (trip.by === 'guardian') return "That lane's Guardian must fall first.";
  if (trip.by === 'walkers') return 'All three Walkers must be down first.';
  return null;
}
// A Send that could not go: redraws the target's screen, which says why, and tells the member privately.
async function showBlockedTrip(interaction, targetKey, variant, trip) {
  const record = await getFarmUser(interaction.user.id);
  await replaceWithScreen(interaction, await targetView(interaction.member, targetKey, record, Date.now(), variant));
  const problem = blockedTripText(trip);
  return problem ? followUpPrivately(interaction, problem) : null;
}
// The Send button: settles the trip at once, then replays it.
async function sendTrip(interaction) {
  // a camp's Send carries the Haunt family its screen showed, a Guardian's or Walker's its lane
  const [, , targetKey, variant] = interaction.customId.split(':');
  await interaction.deferUpdate();
  const trip = await play(interaction.user.id, targetKey, { family: variant, lane: variant });
  if (trip.error === 'no-hero') return replaceWithScreen(interaction, await pickView(interaction.member));
  if (trip.error) return showBlockedTrip(interaction, targetKey, variant, trip);
  return replayTrip(interaction, trip.run);
}
// Redraws the clicked message with the screen `drawView` returns. Only the owner may; anyone else is told privately.
async function redraw(interaction, drawView) {
  if (!(await isPressedByOwner(interaction))) return;
  await interaction.deferUpdate();
  await replaceWithScreen(interaction, await drawView());
}
// The hero pick: the first pick for a member with no hero, the switch / unlock screen for one who has a hero.
const pickScreen = async (interaction, selectedHero, mode) =>
  pickView(interaction.member, selectedHero, await getFarmUser(interaction.user.id), mode);
// both show the current hero's own souls
const heroScreen = async (interaction, mode = 'main') =>
  heroView(interaction.member, await getFarmUser(interaction.user.id), mode);
// The item shop on `tab` and `tier`, showing `pickedItem` if one is picked. `isMakingRoom` asks which item to sell
// for `pickedItem` when the build is full.
const shopScreen = async (interaction, tab = 'weapon', tier = 1, pickedItem = null, isMakingRoom = false) =>
  shopView(interaction.member, await getFarmUser(interaction.user.id), tab, Date.now(), tier, pickedItem, isMakingRoom);
// 'hero:<mode>', 'shop:<tab>[:<tier>]' or 'shop:<tab>:<tier>:room:<item>' -> that screen.
// The room form is for a full build: it asks which item to sell for the new one.
const screenAt = (interaction, screenPath) => {
  const [kind, ...screenParts] = screenPath.split(':');
  if (kind !== 'shop') return heroScreen(interaction, screenParts.join(':') || 'main');
  const [tab, tier, mode] = screenParts;
  if (mode !== 'room') return shopScreen(interaction, tab, tier);
  return shopScreen(interaction, tab, tier, screenParts.slice(3).join(':'), true);
};
// Redraws the hero screen or the item shop at `screenPath` after an action. `act` returns the problem to tell the
// member privately, if any, or { say, where } to tell `say` and show the screen at `where` instead.
async function heroAction(interaction, act, screenPath = 'hero:main') {
  if (!(await isPressedByOwner(interaction))) return;
  await interaction.deferUpdate();
  const actionReply = await act();
  const asksForScreen = actionReply && typeof actionReply === 'object';
  const problem = asksForScreen ? actionReply.say : actionReply;
  const shownPath = asksForScreen && actionReply.where !== undefined ? actionReply.where : screenPath;
  await replaceWithScreen(interaction, await screenAt(interaction, shownPath));
  if (problem) await followUpPrivately(interaction, problem);
}
// Why /farm base could not buy an item, by buyItem's error.
const BUY_PROBLEMS = {
  souls:   "Your hero can't afford that item.",
  owned:   'You already have that item.',
  unknown: 'That item is not for sale.',
  banned:  "Your hero can't buy that item.",
};
// Why /farm base could not sell an item to make room for a new one, by buyItem's error.
const SELL_TO_BUY_PROBLEMS = {
  ...BUY_PROBLEMS,
  souls:   "Your hero can't afford that item, even after selling.",
  missing: 'You do not have that item to sell.',
  full:    'Your build is still full.',
};
// A buy blocked by an item the hero holds: it is already inside a bigger item, or it would use up the hero's
// corrupted item. null for any other result.
function heldItemProblem(purchase) {
  if (purchase.error === 'inside') return titleCase(`You already have that in ${purchase.holder}.`);
  if (purchase.error === 'corrupted') {
    return titleCase(`That would use up your corrupted ${purchase.item}. Sell it first.`);
  }
  return null;
}
// The Rival Fight button's duel, settled already: plays it in a message of its own, one frame every
// FRAME_DELAY_MS, then sends its result as a new message.
async function playDuel(interaction, run) {
  const [firstFrame, ...laterFrames] = run.frames;
  const duelMessage = await interaction.followUp(await duelView(run, firstFrame));
  for (const frame of laterFrames) {
    await sleep(FRAME_DELAY_MS);
    await interaction.editReply({ ...(await duelView(run, frame)), message: duelMessage });
  }
  await sleep(FRAME_DELAY_MS);
  return interaction.followUp(withBreakdown(await duelResultView(run), run, interaction.user.id));
}
// Tells the member privately that a fight's breakdown was forgotten, because the bot restarted since.
const replyBreakdownGone = (interaction) => interaction.reply({
  content: 'That breakdown is gone: the Bot restarted since this fight.',
  flags: MessageFlags.Ephemeral,
});

module.exports = {
  FRAME_DELAY_MS, matchesButton, matchesMenu, matchesButtonOrMenu, percentOf, replaceWithScreen,
  followUpPrivately, ownerIdOf, isPressedByOwner, showPrivateCopy, rivalNameOf, fightBreakdowns,
  withBreakdown, rowsWithoutRival, sendTrip, redraw, pickScreen, heroScreen, shopScreen, heroAction,
  BUY_PROBLEMS, SELL_TO_BUY_PROBLEMS, heldItemProblem, playDuel, replyBreakdownGone,
};
