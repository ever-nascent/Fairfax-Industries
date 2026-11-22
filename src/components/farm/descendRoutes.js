// Every /farm descend button and dropdown route.
const { MessageFlags } = require('discord.js');
const { getFarmUser } = require('../../utils/farm/play');
const { npcBuildView } = require('../../utils/farm/enemyBuild');
const { drawbackLine, bonusLines } = require('../../utils/farm/corruption');
const { buffText } = require('../../utils/farm/buffs');
const { ENEMY_ID } = require('../../utils/farm/views');
const descent = require('../../utils/farm/descent');
const descentViews = require('../../utils/farm/descentViews');
const {
  followUpPrivately, isPressedByOwner, matchesButton, matchesButtonOrMenu, matchesMenu, ownerIdOf, percentOf,
  redraw, replaceWithScreen, showPrivateCopy,
} = require('./shared');
const {
  ABILITY_POINT_PROBLEMS, STALE_SCREEN, chooseFirstHero, descendFight, descentAction, describePick, eventNote,
  noFightInRoomText, roomEnemiesTitle, roomNumberOf, roomRivalView, showChoiceInPlace, showRoomItem,
  showTargetEnemies, showWaitingRivalKit,
} = require('./descendShared');

// /farm descend's buttons and dropdowns. module.exports lists them before /farm base's.
const descentRoutes = [
  {
    name: 'farm',
    label: 'Descend view item select', // only the Item Choices text changes; anyone else sees that item privately
    matches: matchesMenu(descentViews.DVIEW_ID),
    async execute(interaction) {
      const savedRun = (await getFarmUser(ownerIdOf(interaction))).descent;
      const choiceIndex = Number(interaction.values[0]);
      const isOwner = interaction.user.id === ownerIdOf(interaction);
      const isPickOver = savedRun?.phase !== 'offer'
        || savedRun.offer.room !== roomNumberOf(interaction)
        || !savedRun.offer.choices[choiceIndex];
      if (isPickOver) {
        if (isOwner) return descentAction(interaction, async () => STALE_SCREEN);
        return interaction.reply({ content: 'That pick is over.', flags: MessageFlags.Ephemeral });
      }
      const choiceText = descentViews.choiceAbout(savedRun, choiceIndex);
      if (!isOwner) {
        return interaction.reply({
          content: choiceText,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
      }
      return showChoiceInPlace(interaction, choiceText);
    },
  },
  {
    name: 'farm',
    label: 'Descend reroll button',
    matches: matchesButton(descentViews.DREROLL_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const reroll = await descent.reroll(interaction.user.id, roomNumberOf(interaction));
      if (reroll.ok) return { animate: true };
      return reroll.error === 'empty' ? { say: 'You have no rerolls left on this Floor.' } : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend first hero select',
    matches: matchesMenu(descentViews.DFIRST_ID),
    execute: (interaction) => redraw(interaction, async () => {
      const record = await getFarmUser(interaction.user.id);
      if (!record.hero) return descentViews.firstHeroView(interaction.member, interaction.values[0]);
      return descentViews.screen(interaction.member, record);
    }),
  },
  {
    name: 'farm',
    label: 'Descend first hero button', // picks the free first hero, then the start screen
    matches: matchesButton(descentViews.DFIRSTPICK_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      await interaction.deferUpdate();
      await chooseFirstHero(interaction, interaction.customId.split(':')[2]);
      const record = await getFarmUser(interaction.user.id);
      return replaceWithScreen(interaction, await descentViews.screen(interaction.member, record));
    },
  },
  {
    name: 'farm',
    label: 'Descend hero select',
    matches: matchesMenu(descentViews.DHERO_ID),
    execute: (interaction) => redraw(interaction, async () => {
      const record = await getFarmUser(interaction.user.id);
      if (record.descent) return descentViews.screen(interaction.member, record);
      const ascension = interaction.customId.split(':')[2];
      const hero = interaction.values[0];
      return descentViews.startView(interaction.member, record, hero, ascension ? Number(ascension) : null);
    }),
  },
  {
    name: 'farm',
    label: 'Descend ascension select',
    matches: matchesMenu(descentViews.DASC_ID),
    execute: (interaction) => redraw(interaction, async () => {
      const record = await getFarmUser(interaction.user.id);
      if (record.descent) return descentViews.screen(interaction.member, record);
      const hero = interaction.customId.split(':')[2] || null;
      return descentViews.startView(interaction.member, record, hero, Number(interaction.values[0]));
    }),
  },
  {
    name: 'farm',
    label: 'Descend begin button',
    matches: matchesButton(descentViews.DBEGIN_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      // a button from before ascensions has none, so 0
      const [, , hero, ascension = '0'] = interaction.customId.split(':');
      const runStart = await descent.startRun(interaction.user.id, hero, undefined, Number(ascension));
      return {
        running: { say: 'You already have a run going. Here it is.' },
        locked: { say: 'Unlock that hero first.' },
        ascension: { say: 'You have not unlocked that Ascension yet.' },
      }[runStart.error];
    }),
  },
  {
    name: 'farm',
    label: 'Descend fight button',
    matches: matchesButton(descentViews.DFIGHT_ID),
    execute: descendFight,
  },
  {
    name: 'farm',
    label: 'Descend door button', // Two Doors: take one of the doors the run stands before
    matches: matchesButton(descentViews.DDOOR_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const doorChoice = interaction.customId.split(':')[3];
      if (doorChoice.startsWith('b')) { // the Doorman's Doorway
        const doorwayIndex = Number(doorChoice.slice(1));
        const stepBack = await descent.backThrough(interaction.user.id, roomNumberOf(interaction), doorwayIndex);
        if (!stepBack.ok) return STALE_SCREEN;
        return { note: 'You stepped back through the Doorway. It closed behind you.' };
      }
      const doorTaken = await descent.door(interaction.user.id, roomNumberOf(interaction), Number(doorChoice));
      return doorTaken.ok ? {} : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend walk away button',
    matches: matchesButton(descentViews.DWALK_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const currentRun = await descent.getRun(interaction.user.id);
      if (currentRun?.room !== roomNumberOf(interaction)) return STALE_SCREEN;
      const walk = await descent.walkPast(interaction.user.id);
      if (walk.kind === 'broker') return { note: "You left the Broker's stall and went on." };
      if (!walk.ok) return STALE_SCREEN;
      const healthCostText = walk.lost > 0 ? ` It cost you **${percentOf(walk.lost)}%** of your health.` : '';
      return { note: `You walked away. The rival lets you pass, and you gain nothing.${healthCostText}` };
    }),
  },
  {
    name: 'farm',
    // an event room's choices: rest, break, urn, recruit, bless, step for the Teleporter, leave
    label: 'Descend event button',
    matches: matchesButton(descentViews.DREST_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const action = interaction.customId.split(':')[3];
      if (action === 'found') { // the Buff window, on to the next room
        return (await descent.seenFind(interaction.user.id)).ok ? {} : STALE_SCREEN;
      }
      if (action === 'continue') { // Violet's result screen, on to the pick
        const roomSeen = await descent.seen(interaction.user.id, roomNumberOf(interaction));
        return roomSeen.ok ? { animate: true } : STALE_SCREEN;
      }
      const outcome = await descent.eventChoice(interaction.user.id, roomNumberOf(interaction), action);
      if (outcome.error === 'carrying') {
        const carryingText = action === 'step'
          ? "You carry the Soul Urn: the Teleporter won't take you."
          : 'You are already carrying the Soul Urn.';
        return { say: carryingText };
      }
      if (outcome.error === 'ally') return { say: 'You already have an ally.' };
      if (!outcome.ok) return STALE_SCREEN;
      if (outcome.pick) return {}; // McGinnis' Upgrade Item with several to aim for: the screen now asks which
      if (action === 'step') return { note: 'The Teleporter hums, and the room around you changes.' };
      // The pick screen that follows says the level too.
      return eventNote({ action, ...outcome }, !(outcome.replay || action === 'burrow'));
    }),
  },
  {
    name: 'farm',
    // the Curiosity Dealer: swap an item for a pick a tier higher, or sell one for a full heal
    label: 'Descend dealer select',
    matches: matchesMenu(descentViews.DDEAL_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const action = interaction.customId.split(':')[3];
      const outcome = await descent.eventChoice(
        interaction.user.id,
        roomNumberOf(interaction),
        action,
        interaction.values[0],
      );
      if (outcome.error === 'none-higher') return { say: 'He has nothing a tier higher for that one.' };
      if (!outcome.ok) return STALE_SCREEN;
      // Violet with a full build: the screen now asks which item to give up for the replica
      if (outcome.pick) return {};
      return eventNote(outcome, !outcome.replay);
    }),
  },
  {
    name: 'farm',
    label: 'Descend tinker select', // a rest stop's Tinker: try to enhance the picked item
    matches: matchesMenu(descentViews.DTINKER_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const outcome = await descent.eventChoice(
        interaction.user.id,
        roomNumberOf(interaction),
        'tinker',
        interaction.values[0],
      );
      if (!outcome.ok) return STALE_SCREEN;
      return eventNote(outcome, !outcome.replay);
    }),
  },
  {
    name: 'farm',
    // the owner's message shows that item's enhanced bonuses; anyone else sees them privately
    label: 'Descend tinker view select',
    matches: matchesMenu(descentViews.DTVIEW_ID),
    execute: (interaction) => showRoomItem(interaction, {
      itemsOf: (savedRun) => descent.tinkerables(savedRun),
      describe: (itemName) => {
        const enhancedBonusText = bonusLines(itemName, 'enhanced').join('\n') || 'None Listed';
        return `**${itemName}**\n${enhancedBonusText}`.slice(0, 1900);
      },
      overText: 'That rest stop is over.',
    }),
  },
  {
    name: 'farm',
    // the owner's message shows that item's corrupted effects; anyone else sees them privately
    label: 'Descend broker view select',
    matches: matchesMenu(descentViews.DBVIEW_ID),
    execute: (interaction) => showRoomItem(interaction, {
      itemsOf: (savedRun) => descent.corruptibles(savedRun),
      describe: (itemName) => descentViews.brokerAbout(itemName),
      overText: 'That stall is over.',
    }),
  },
  {
    name: 'farm',
    label: 'Descend broker select',
    matches: matchesMenu(descentViews.DCORRUPT_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const corruption = await descent.visitBroker(
        interaction.user.id,
        roomNumberOf(interaction),
        interaction.values[0],
      );
      if (corruption.error === 'health') return { say: 'You are too hurt to pay the Broker.' };
      if (!corruption.ok) return STALE_SCREEN;
      return { note: `The Broker corrupted **${corruption.name}**: it keeps its corrupted bonuses and carries **${drawbackLine(corruption)}**. It cost you **${percentOf(corruption.lost)}%** of your health.` };
    }),
  },
  {
    name: 'farm',
    label: 'Descend broker fragile button',
    matches: matchesButton(descentViews.DFRAGILE_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const action = interaction.customId.split(':')[3];
      const deal = await descent.dealBroker(interaction.user.id, roomNumberOf(interaction), action);
      if (!deal.ok) return STALE_SCREEN;
      return { note: action === 'take'
        ? `The Broker pressed a **Fragile ${deal.name}** into your hands. "Don't say I never gave ya nothin'." It's cracked and weaker than it should be, and it shatters if a Rejuv goes off or a fight leaves you under 10% health. Keep it until the next stall.`
        : `The Broker mended your **${deal.name}** into an **Enhanced** one. On the house.` };
    }),
  },
  {
    name: 'farm',
    label: 'Descend pick button',
    matches: matchesButtonOrMenu(descentViews.DTAKE_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      // a rival's build is a dropdown
      const choiceIndex = Number(interaction.values?.[0] ?? interaction.customId.split(':')[3]);
      const pick = await descent.choose(interaction.user.id, roomNumberOf(interaction), choiceIndex);
      if (pick.error === 'full') return { replace: choiceIndex };
      return pick.ok ? { note: describePick(pick) } : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend Take All (Billy)',
    matches: matchesButtonOrMenu(descentViews.DSMASH_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const smash = await descent.takeEverything(
        interaction.user.id,
        roomNumberOf(interaction),
        interaction.values ?? [],
      );
      return smash.ok ? { note: describePick(smash) } : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend feed select', // Rem's Lil Helper: feed it an offered Item you are not taking; the pick screen stays
    matches: matchesMenu(descentViews.DFEED_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const feeding = await descent.feed(interaction.user.id, roomNumberOf(interaction), Number(interaction.values[0]));
      if (!feeding.ok) return STALE_SCREEN;
      return feeding.done ? { note: 'You fed the Lil Helper every Item on offer. There is nothing left to pick.' } : {};
    }),
  },
  {
    name: 'farm',
    label: 'Descend give up select',
    matches: matchesMenu(descentViews.DSWAP_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const choiceIndex = Number(interaction.customId.split(':')[3]);
      const pick = await descent.choose(
        interaction.user.id,
        roomNumberOf(interaction),
        choiceIndex,
        interaction.values[0],
      );
      return pick.ok ? { note: describePick(pick) } : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend skip button',
    matches: matchesButton(descentViews.DSKIP_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const skip = await descent.skip(interaction.user.id, roomNumberOf(interaction));
      if (!skip.ok) return STALE_SCREEN;
      const healedText = skip.healed > 0 ? `Skip: Healed **${percentOf(skip.healed)}%** of max health.` : 'Skip:';
      if (!skip.buffs.length) return { note: healedText };
      const buffLines = skip.buffs.map((buffKey) => buffText(buffKey, 1));
      return { note: [`${healedText} Perma-Buffs:`, ...buffLines].join('\n') };
    }),
  },
  {
    name: 'farm',
    label: 'Descend recruit button', // a beaten rival fights beside you for a few fights, with no item
    matches: matchesButton(descentViews.DRECRUIT_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const recruitment = await descent.recruit(interaction.user.id, roomNumberOf(interaction));
      if (recruitment.error === 'ally') return { say: 'You already have an ally.' };
      if (!recruitment.ok) return STALE_SCREEN;
      return { note: `**${recruitment.hero}** joined you for the next **${recruitment.fights} fights**.` };
    }),
  },
  {
    name: 'farm',
    label: 'Descend imbue ability select',
    matches: matchesMenu(descentViews.DIMBUE_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const imbuing = await descent.imbue(interaction.user.id, Number(interaction.values[0]));
      if (imbuing.ok) return { note: `Imbued **${imbuing.name}** into Ability ${imbuing.slot}.` };
      return {
        locked: { say: "That ability isn't unlocked yet." },
        ultimate: { say: 'That item cannot imbue an ultimate.' },
        none: STALE_SCREEN,
      }[imbuing.error];
    }),
  },
  {
    name: 'farm',
    label: 'Descend bonus replacement select',
    matches: matchesMenu(descentViews.DBONUSSWAP_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const bonusTaken = await descent.takeBonusItem(interaction.user.id, interaction.values[0]);
      return bonusTaken.ok ? { note: `Took BONUS **${bonusTaken.name}**.` } : STALE_SCREEN;
    }),
  },
  {
    name: 'farm',
    label: 'Descend ability point',
    matches: matchesMenu(descentViews.DPOINT_ID),
    execute: (interaction) => descentAction(interaction, async () => {
      const spending = await descent.spend(interaction.user.id, Number(interaction.values[0]));
      if (spending.error === 'none') return STALE_SCREEN;
      const problem = ABILITY_POINT_PROBLEMS[spending.error];
      return problem ? { say: problem } : undefined;
    }),
  },
  {
    name: 'farm',
    // a private message: a target's enemies, or the rival waiting. Anyone may look: it shows the owner's
    label: 'View Enemy Build button',
    matches: matchesButton(ENEMY_ID),
    async execute(interaction) {
      // after the target key: a rival's name, or a camp's Haunt family or a lane
      const [, ownerId, targetKey, ...detailParts] = interaction.customId.split(':');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (targetKey === 'rival') return showWaitingRivalKit(interaction, ownerId, detailParts.join(':'));
      return showTargetEnemies(interaction, ownerId, targetKey, detailParts.join(':'));
    },
  },
  {
    name: 'farm',
    // a private message: what is in this room. Anyone may look: it shows the owner's run
    label: 'Descend enemy build button',
    matches: matchesButton(descentViews.DENEMY_ID),
    async execute(interaction) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const savedRun = (await getFarmUser(ownerIdOf(interaction))).descent;
      if (!savedRun || savedRun.room !== roomNumberOf(interaction) || savedRun.phase === 'offer') {
        return interaction.editReply({ content: STALE_SCREEN.say });
      }
      const roomSpec = descent.specOf(savedRun);
      // an event or a hero room, from an old button
      if (!['fight', 'boss', 'rival'].includes(roomSpec.kind)) {
        return interaction.editReply({ content: noFightInRoomText(roomSpec) });
      }
      const roomEnemies = descent.enemiesOf(savedRun, roomSpec);
      if (roomEnemies.rival) return interaction.editReply(await roomRivalView(savedRun, roomEnemies));
      return interaction.editReply(
        npcBuildView(roomEnemiesTitle(roomSpec), [{ units: roomEnemies.units }], 'These are the enemies in this room.'),
      );
    },
  },
  {
    name: 'farm',
    label: 'Descend build button', // the owner's message redraws; anyone else sees the run's build privately
    matches: matchesButton(descentViews.DBUILD_ID),
    execute: (interaction) => {
      if (interaction.user.id !== ownerIdOf(interaction)) {
        return showPrivateCopy(interaction, async () => {
          const savedRun = (await getFarmUser(ownerIdOf(interaction))).descent;
          if (!savedRun) return 'That run is over.';
          const buildScreen = await descentViews.buildView(interaction.member, savedRun);
          return { ...buildScreen, content: `<@${ownerIdOf(interaction)}>'s run.` };
        });
      }
      return redraw(interaction, async () => {
        const record = await getFarmUser(interaction.user.id);
        if (!record.descent) return descentViews.screen(interaction.member, record);
        return descentViews.buildView(interaction.member, record.descent);
      });
    },
  },
  {
    name: 'farm',
    label: 'Descend back button',
    matches: matchesButton(descentViews.DBACK_ID),
    execute: (interaction) => descentAction(interaction),
  },
  {
    name: 'farm',
    label: 'Descend abandon button',
    matches: matchesButton(descentViews.DQUIT_ID),
    async execute(interaction) {
      if (!interaction.customId.endsWith(':yes')) return descentAction(interaction, async () => ({ quit: true }));
      if (!(await isPressedByOwner(interaction))) return;
      await interaction.deferUpdate();
      const endedRun = await descent.abandon(interaction.user.id);
      const record = await getFarmUser(interaction.user.id);
      await replaceWithScreen(interaction, await descentViews.startView(interaction.member, record));
      const abandonedText = endedRun
        ? `You abandoned the run with ${endedRun.hero} after ${endedRun.room - 1} rooms.`
        : 'There is no run to abandon.';
      return followUpPrivately(interaction, abandonedText);
    },
  },
  {
    name: 'farm',
    label: 'Descend again button', // a new message: the end of the last run stays
    matches: matchesButton(descentViews.DAGAIN_ID),
    async execute(interaction) {
      if (!(await isPressedByOwner(interaction))) return;
      await interaction.deferReply();
      const record = await getFarmUser(interaction.user.id);
      return interaction.editReply(await descentViews.screen(interaction.member, record));
    },
  },
];

module.exports = { descentRoutes };
