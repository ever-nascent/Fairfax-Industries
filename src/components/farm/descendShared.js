// Helpers the Descend routes share: stale screens, room fights, picks and the enemy views.
const { setTimeout: sleep } = require('node:timers/promises');
const { MessageFlags } = require('discord.js');
const { getFarmUser, chooseHero, rivalKitOf, targetEnemies } = require('../../utils/farm/play');
const { npcBuildView, rivalBuildView, heroBuildView } = require('../../utils/farm/enemyBuild');
const { TARGETS, LANES } = require('../../utils/farm/targets');
const { damageTabs, damageView, enemyDamageView, healingView } = require('../../utils/farm/views');
const descent = require('../../utils/farm/descent');
const descentViews = require('../../utils/farm/descentViews');
const {
  FRAME_DELAY_MS, fightBreakdowns, followUpPrivately, isPressedByOwner, ownerIdOf, percentOf,
  replaceWithScreen, withBreakdown,
} = require('./shared');

// ---- /farm descend. The rules: utils/farm/descent.js. The messages: descentViews.js. ----
// Redraws the run's message. `act` changes the run and may return { say }, told privately, along with options
// for the screen: { note, quit, replace }.
async function descentAction(interaction, act = async () => ({})) {
  if (!(await isPressedByOwner(interaction))) return;
  await interaction.deferUpdate();
  const { say, ...screenOptions } = (await act()) ?? {};
  const record = await getFarmUser(interaction.user.id);
  await replaceWithScreen(interaction, await descentViews.screen(interaction.member, record, screenOptions));
  if (say) await followUpPrivately(interaction, say);
}
// The descent room a button was drawn for, from `<prefix>:<owner id>:<room>:...`.
const roomNumberOf = (interaction) => Number(interaction.customId.split(':')[2]);
// What a descent action returns when its screen no longer matches the run: the run's current screen, and this line.
const STALE_SCREEN = { say: 'That screen is out of date. Here is where your run stands.' };
// The private line for a Fight press in a room that has no fight, by descent.fight's error.
const NO_FIGHT_REPLIES = {
  busy:       'That room is already being fought.',
  broker:     'The Broker has no fight. Corrupt an item or leave.',
  rest:       'A rest stop has no fight. Rest or tinker.',
  breather:   'Nothing here wants a fight. Break the crates open.',
  urn:        'This room has no fight.',
  wounded:    'This room has no fight.',
  dealer:     'This room has no fight.',
  patron:     'This room has no fight.',
  teleporter: 'This room has no fight.',
  visit:      'This hero is not here to fight. Accept or turn them down.',
  none:       'You have no run going. Start one with `/farm descend run`.',
  offer:      'Pick your reward first.',
};
// What a pick did, for the next room's screen.
function describePick(pick) {
  if (pick.kind === 'buffs') return `Took **${descentViews.buffLine(pick.name, pick.stacks)}** for this run.`;
  if (pick.taken) {
    const gaveUpText = pick.dropped?.length ? ` Gave up **${pick.dropped.join('**, **')}**.` : '';
    return `Billy smashed the case. Took **${pick.taken.join('**, **') || 'nothing'}**, all Fragile.${gaveUpText}`;
  }
  const itemName = `${pick.enhanced ? 'Enhanced ' : ''}${pick.name}`;
  if (pick.kind === 'legendaries') return `**${itemName}** is in the legendary slot.`;
  if (pick.enhancedHeld) return `You Enhanced **${pick.name}**.`; // the enhanced copy of an item already held
  if (pick.used?.length) {
    const bonusText = pick.bonus ? ` BONUS: **${pick.bonus}**.` : '';
    return `Upgraded ${pick.used.join(' + ')} into **${itemName}**.${bonusText}`;
  }
  return pick.replaced ? `Gave up ${pick.replaced} for **${itemName}**.` : `Took **${itemName}**.`;
}
// Sends the run's current screen as a new message, with the note `noteFor` writes from the member's fresh record.
async function followUpRunScreen(interaction, noteFor) {
  const record = await getFarmUser(interaction.user.id);
  return interaction.followUp(await descentViews.screen(interaction.member, record, { note: noteFor(record) }));
}
// Plays a settled room fight in the room's message, one frame every FRAME_DELAY_MS. The last frame gets the
// Damage Breakdown button.
async function replayRoomFight(interaction, run) {
  for (const [frameIndex, frame] of run.frames.entries()) {
    const view = await descentViews.fightView(run, frame);
    const isLastFrame = frameIndex === run.frames.length - 1;
    await interaction.editReply(isLastFrame ? withBreakdown(view, run, interaction.user.id) : view);
    await sleep(FRAME_DELAY_MS);
  }
}
// The private message for a Character Unlock Token the run just earned with `hero`.
const followUpDescentToken = (interaction, hero) =>
  interaction.followUp({ ...descentViews.tokenView(hero), flags: MessageFlags.Ephemeral });
// After a room fight, as new messages: the end of the run, the next room, or the pick it earned.
async function followUpAfterRoomFight(interaction, run) {
  if (run.over) return interaction.followUp(await descentViews.overView(interaction.member, run));
  if (run.fled) { // the Rift lost: the hero fled and the run goes on, to the next room
    return followUpRunScreen(
      interaction,
      (record) => `You fled the Rift with **${percentOf(record.descent.health)}%** health. No Rift Troopers this time.`,
    );
  }
  if (run.rescued) { // Ivy's Rescue: the fight is lost, the run goes on, back at a Rest Stop
    return followUpRunScreen(
      interaction,
      (record) => `**Ivy** dropped in and pulled you out of Room ${run.rescued.until}. She set you down at a Rest Stop in Room ${run.rescued.back} with **${percentOf(record.descent.health)}%** Health.`,
    );
  }
  if (run.complete) {
    await interaction.followUp(await descentViews.completeView(interaction.member, run));
    return run.token ? followUpDescentToken(interaction, run.hero) : null;
  }
  if (run.next.phase === 'ready') { // a room fought again after Ivy's Rescue: no Level and no pick
    return followUpRunScreen(
      interaction,
      () => 'You cleared this room again. There is no Level and no pick for a room you already cleared.',
    );
  }
  await interaction.followUp(await descentViews.offerView(interaction.member, run.next, { run, animate: true }));
  if (run.token) await followUpDescentToken(interaction, run.hero);
}
// Fight: settled at once by descent.fight, replayed in the room's message, then the result and the pick,
// or the end of the run, as a new message.
async function descendFight(interaction) {
  if (!(await isPressedByOwner(interaction))) return;
  await interaction.deferUpdate();
  const record = await getFarmUser(interaction.user.id);
  if (record.descent?.room !== roomNumberOf(interaction) || record.descent?.phase === 'offer') {
    await replaceWithScreen(interaction, await descentViews.screen(interaction.member, record));
    return followUpPrivately(interaction, STALE_SCREEN.say);
  }
  const fight = await descent.fight(interaction.user.id);
  if (fight.error) return followUpPrivately(interaction, NO_FIGHT_REPLIES[fight.error]);
  await replayRoomFight(interaction, fight.run);
  return followUpAfterRoomFight(interaction, fight.run);
}
// The foes page of a breakdown: a rival's kit, or the enemies as the fight started.
function drawFoesPage(run) {
  if (!run.theirs) return npcBuildView(run.title, run.foes, 'The enemies as the fight started.');
  return rivalBuildView(run.rival, run.theirs, { health: run.theirHealth, note: 'The kit it fought with.' });
}
// The screen for one breakdown tab: damage, taken, heal, build or foes. Any other tab draws damage.
async function drawBreakdownTab(run, tab) {
  if (tab === 'taken') return enemyDamageView(run);
  if (tab === 'heal') return healingView(run);
  if (tab === 'build') return run.kit ? heroBuildView(run.hero, run.kit) : { content: 'That build was not kept.' };
  if (tab === 'foes') return drawFoesPage(run);
  return damageView(run);
}
// One page of a fight's breakdown, with the page buttons under it.
async function breakdownPage(breakdownId, tab) {
  const run = fightBreakdowns.get(breakdownId);
  const page = await drawBreakdownTab(run, tab);
  return { content: '', embeds: [], files: [], ...page, components: [damageTabs(breakdownId, run, tab)] };
}
// The sent embed's pictures came back as CDN links. Points each one back at the message's attachment of the same
// name, or Discord shows them loose above the embed. Changes `embed`.
function pointPicturesAtAttachments(embed, message) {
  const attachedNames = new Set(message.attachments.map((attachment) => attachment.name));
  const reattach = (url) => {
    const fileName = url && decodeURIComponent(new URL(url).pathname.split('/').pop());
    return attachedNames.has(fileName) ? `attachment://${fileName}` : url;
  };
  const pictureParts = [embed.image, embed.thumbnail].filter((embedPart) => embedPart?.url);
  for (const picturePart of pictureParts) picturePart.url = reattach(picturePart.url);
  const iconParts = [embed.author, embed.footer].filter((embedPart) => embedPart?.icon_url);
  for (const iconPart of iconParts) iconPart.icon_url = reattach(iconPart.icon_url);
}
// A message row as JSON, with the clicked dropdown's default moved to the option just picked.
function rowWithChoiceMarked(row, interaction) {
  const rowJson = row.toJSON();
  const clickedMenus = rowJson.components.filter((component) => component.custom_id === interaction.customId);
  for (const menu of clickedMenus) {
    menu.options = menu.options.map((option) => ({ ...option, default: option.value === interaction.values[0] }));
  }
  return rowJson;
}
// The owner's View Item pick: only the Item Choices text changes, to `choiceText`, and the dropdown keeps the choice.
async function showChoiceInPlace(interaction, choiceText) {
  const embed = interaction.message.embeds[0].toJSON();
  embed.fields = embed.fields.map((field) => (field.name === 'Item Choices' ? { ...field, value: choiceText } : field));
  await interaction.deferUpdate();
  pointPicturesAtAttachments(embed, interaction.message);
  const components = interaction.message.components.map((row) => rowWithChoiceMarked(row, interaction));
  // An edit's attachment:// only reaches files uploaded with that edit. On Oct 29 they still showed loose,
  // so the message's own files go up again.
  const files = interaction.message.attachments.map((attachment) => ({
    attachment: attachment.url,
    name: attachment.name,
  }));
  return interaction.editReply({ embeds: [embed], components, files, attachments: [] });
}
// Gives the member their free first hero. Tells them privately if they already picked one.
async function chooseFirstHero(interaction, hero) {
  if (await chooseHero(interaction.user.id, hero)) return;
  await followUpPrivately(interaction, 'You already picked a hero.');
}
// Why an ability point could not be spent, by the error from /farm base's upgradeAbility or Descend's spend.
const ABILITY_POINT_PROBLEMS = {
  locked: "That ability isn't unlocked yet.",
  max:    'That ability is fully upgraded.',
  points: "You don't have enough ability points for that tier.",
};
// The room's note after an event choice: the event's own text, then the level it gave, if it gave one.
const eventNote = (eventDetails, gainedLevel) =>
  ({ note: `${descentViews.eventText(eventDetails)}${gainedLevel ? ' You gained a level.' : ''}` });
// An item dropdown at a rest stop or the Broker's stall. The owner's message shows the item; anyone else gets
// `describe(itemName)` privately. `itemsOf(savedRun)` lists the items the room still offers; `overText` is said
// to anyone else once the room is over.
async function showRoomItem(interaction, { itemsOf, describe, overText }) {
  const savedRun = (await getFarmUser(ownerIdOf(interaction))).descent;
  const itemName = interaction.values[0];
  const isLive = savedRun?.room === roomNumberOf(interaction) && itemsOf(savedRun).includes(itemName);
  if (interaction.user.id !== ownerIdOf(interaction)) {
    return interaction.reply({
      content: isLive ? describe(itemName) : overText,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
  return descentAction(interaction, async () => (isLive ? { viewing: itemName } : STALE_SCREEN));
}
// The rival waiting for `ownerId` and the kit it will fight with, as the deferred private reply.
async function showWaitingRivalKit(interaction, ownerId, rivalName) {
  const kit = rivalKitOf(ownerId, rivalName);
  if (!kit) return interaction.editReply({ content: 'That rival has already left.' });
  return interaction.editReply(await rivalBuildView(rivalName, kit, { note: 'The kit it will fight with.' }));
}
// A /farm base target's name: Base Siege, Waves, or the target's own name.
function targetName(targetKey) {
  if (targetKey === 'siege') return 'Base Siege';
  if (targetKey === 'waves') return 'Waves';
  return TARGETS[targetKey]?.name ?? targetKey;
}
// The enemies at one of `ownerId`'s targets, as the deferred private reply. `variant` is a camp's Haunt family
// or a Guardian's or Walker's lane.
async function showTargetEnemies(interaction, ownerId, targetKey, variant) {
  const record = await getFarmUser(ownerId);
  const { sections, note } = targetEnemies(record, targetKey, { family: variant });
  const plainName = targetName(targetKey);
  const title = LANES[variant] ? `${LANES[variant].name} ${plainName}` : plainName;
  return interaction.editReply(npcBuildView(title, sections, note));
}
// What a descent room with no fight says when its enemies are asked for: the Rift's rivals, or that nothing fights.
const noFightInRoomText = (roomSpec) => (roomSpec.kind === 'rift'
  ? `The Rift: ${roomSpec.rivals.join(', ')}, everyone against everyone.`
  : 'Nothing in this room wants a fight.');
// How a room rival's level compares to the member's: some levels under yours, or at your level.
const levelGapText = (levelsUnder) => {
  const levelsText = levelsUnder === 1 ? 'one level' : `${levelsUnder} levels`;
  return levelsUnder > 0 ? `${levelsText} under yours` : 'at your level';
};
// The rival in a descent room and the kit it will fight with, its level gap, and its health.
// `roomEnemies` is what descent.enemiesOf returns for the room.
function roomRivalView(savedRun, roomEnemies) {
  const levelsUnder = savedRun.level - roomEnemies.kit?.boons;
  return rivalBuildView(roomEnemies.rival, roomEnemies.kit, {
    health: roomEnemies.health,
    note: `The kit it will fight with, ${levelGapText(levelsUnder)} and at ${percentOf(roomEnemies.health)}% health.`,
  });
}
// The title over a descent room's enemies: its final boss, its boss, or its room number.
function roomEnemiesTitle(roomSpec) {
  if (roomSpec.final) {
    const finalBoss = descent.BOSSES[descent.finalKeys(roomSpec)[0]];
    return `The ${finalBoss.name}`;
  }
  if (roomSpec.kind === 'boss') return `The ${descent.bossName(roomSpec, true)}`;
  return `Room ${roomSpec.room}`;
}

module.exports = {
  descentAction, roomNumberOf, STALE_SCREEN, describePick, descendFight, breakdownPage, showChoiceInPlace,
  chooseFirstHero, ABILITY_POINT_PROBLEMS, eventNote, showRoomItem, showWaitingRivalKit, showTargetEnemies,
  noFightInRoomText, roomRivalView, roomEnemiesTitle,
};
