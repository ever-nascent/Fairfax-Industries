// Every message of a team draft, in the order members see them: the setup menu a Captain gets from
// /team-draft, the Draft Request the other team's Captain answers, the Ready card both teams get once the
// coin is flipped, the live board with its hero dropdowns, the final draft, and the card organizers
// approve a finished match draft on.
// The rules: teamDraft.js. The pictures: draftCard.js.
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { BRAND_COLOR } = require('../../config');
const { HEROES, getHero, heroEmoji } = require('../heroes');
const {
  SIDES, ORDERS, TIMERS, CLOCKS, LOBBY_CODE_MAX_LENGTH,
  stepsOf, clocksOf, minutesText, teamOn, drafterName, currentStep, draftedSteps, openHeroes,
  isScrimDraft, sendProblem,
} = require('./teamDraft');
const { renderOrderCard, renderBoard, renderTimerGif } = require('./draftCard');

const DRAFT_ID = 'team_draft'; // custom id: team_draft:<draft id>:<action>:<choice>
const ORDER_CARD_NAME = 'draft-order.png';
const BOARD_NAME = 'draft-board.jpg';
const TIMER_NAME = 'draft-timer.gif';
const SIDES_ARE_RANDOM = 'It will then be randomly decided who is Hidden King and who is Archmother.';
const LOBBY_CODE_INPUT = 'lobbyCode'; // the custom id of the box in the lobby code pop-up
const MENU_SIZE = 25; // the most options Discord allows in one dropdown
const ACTION_VERBS = { ban: 'banning', pick: 'picking' };
const ACTION_LABELS = { ban: 'Ban', pick: 'Pick' };

// Every hero split into as few dropdowns as MENU_SIZE allows, in the same order as HEROES.
// A hero stays in the same dropdown for the whole draft.
const MENU_COUNT = Math.ceil(HEROES.length / MENU_SIZE);
const HEROES_PER_MENU = Math.ceil(HEROES.length / MENU_COUNT);
const HERO_MENUS = Array.from(
  { length: MENU_COUNT },
  (_unused, menuIndex) => HEROES.slice(menuIndex * HEROES_PER_MENU, (menuIndex + 1) * HEROES_PER_MENU),
);

const row = (...components) => new ActionRowBuilder().addComponents(components);
// A button of the draft. `choice` is left out of the custom id when the action needs none.
const draftButton = (draft, action, choice, label, style) => new ButtonBuilder()
  .setCustomId([DRAFT_ID, draft.id, action, choice].filter(Boolean).join(':'))
  .setLabel(label)
  .setStyle(style);
// Blurple for the choice that is on, grey for the rest, like the segments of a toggle.
const toggleStyle = (isOn) => (isOn ? ButtonStyle.Primary : ButtonStyle.Secondary);

// One inline field per time the draft's timer uses.
const clockFields = (settings) => clocksOf(settings).map((clock) => ({
  name: CLOCKS[clock].label,
  value: `**${settings[clock]}** Seconds`,
  inline: true,
}));

// The dropdown that picks the draft order, with the current one shown.
function orderMenu(draft) {
  const options = Object.entries(ORDERS).map(([orderKey, order]) => ({
    label: order.label,
    description: order.summary,
    value: orderKey,
    default: orderKey === draft.settings.order,
  }));
  return new StringSelectMenuBuilder()
    .setCustomId(`${DRAFT_ID}:${draft.id}:order`)
    .setPlaceholder('Order')
    .addOptions(options);
}

// The settings as inline fields: Order, First Pick, Timer and the timer's times.
const settingsFields = (settings) => [
  { name: 'Order', value: ORDERS[settings.order].label.replace(/\d+/, '**$&**'), inline: true },
  { name: 'First Pick', value: SIDES[settings.firstPick].name, inline: true },
  { name: 'Timer', value: TIMERS[settings.timer].label, inline: true },
  ...clockFields(settings),
];

// What the Lobby Code field says: the code, or why there is none yet.
function lobbyCodeText(draft) {
  if (draft.lobbyCode) return `**${draft.lobbyCode}**`;
  if (!draft.matchId) return 'Not Set';
  if (draft.approval) return 'An organizer denied this draft. Press **Draft Again**.';
  return 'An organizer sends it once the finished draft is approved.';
}

// A match draft's Match as an inline field. No field for a scrim or Solo draft.
const matchFields = (draft) => (draft.matchId
  ? [{ name: 'Match', value: draft.matchTitle, inline: true }]
  : []);
// The Lobby Code as a field. No field for a Solo draft, which is played in no lobby.
const lobbyCodeFields = (draft) => (draft.isSolo
  ? []
  : [{ name: 'Lobby Code', value: lobbyCodeText(draft) }]);

// An embed that shows the draft's settings, its Match or Lobby Code and its Draft Order card, with
// the card as the file to send with it.
function settingsCard(draft, title, description) {
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(title)
    .setDescription(description)
    .addFields(settingsFields(draft.settings))
    .addFields(matchFields(draft))
    .addFields(lobbyCodeFields(draft))
    .setImage(`attachment://${ORDER_CARD_NAME}`);
  const orderCard = new AttachmentBuilder(renderOrderCard(draft.settings), { name: ORDER_CARD_NAME });
  return { embeds: [embed], files: [orderCard] };
}

// What a draft against a team is told to do on the setup menu. A scrim draft needs its lobby code
// first. A match draft gets its code from an organizer once it is finished.
const teamSetupText = (draft) => (isScrimDraft(draft)
  ? `Set the **Lobby Code** and pick the Settings, then press **Send Request**.\n${SIDES_ARE_RANDOM}`
  : `Pick the Settings, then press **Send Request**.\n${SIDES_ARE_RANDOM}\n`
    + 'An organizer approves the finished draft and sends the **Lobby Code**.');

// What differs on the setup menu between a draft against a team and a Solo draft: its title, its
// description, and the action and label of the green button.
const setupWording = (draft) => (draft.isSolo
  ? {
    title: 'Solo Draft',
    description: 'Pick the Settings, then press **Start Draft**.\nYou draft for both sides.',
    action: 'start',
    label: 'Start Draft',
  }
  : {
    title: `Draft Against ${draft.opponent.name}`,
    description: teamSetupText(draft),
    action: 'send',
    label: 'Send Request',
  });

// The buttons along the bottom of the setup menu: Set Times, Set Lobby Code on a scrim draft, the
// green button and Cancel. Send Request is switched off until a scrim draft has its lobby code.
function setupButtons(draft) {
  const wording = setupWording(draft);
  const lobbyCodeButtons = isScrimDraft(draft)
    ? [draftButton(draft, 'code', null, 'Set Lobby Code', ButtonStyle.Secondary)]
    : [];
  const isSendBlocked = sendProblem(draft) === 'noLobbyCode';
  return [
    draftButton(draft, 'times', null, 'Set Times', ButtonStyle.Secondary),
    ...lobbyCodeButtons,
    draftButton(draft, wording.action, null, wording.label, ButtonStyle.Success)
      .setDisabled(isSendBlocked),
    draftButton(draft, 'cancel', null, 'Cancel', ButtonStyle.Danger),
  ];
}

// The draft's title on its cards: both teams, Hidden King's first, or Solo Draft.
const draftTitle = (draft) => (draft.isSolo
  ? 'Solo Draft'
  : `${teamOn(draft, 'hk').name} vs ${teamOn(draft, 'am').name}`);

// The setup menu only the member who ran /team-draft sees: the settings so far, the Draft Order card
// and the controls that change them.
function setupView(draft) {
  const { settings } = draft;
  const wording = setupWording(draft);
  const firstPickButtons = Object.entries(SIDES).map(([sideKey, side]) => draftButton(
    draft, 'first', sideKey, `${side.name} First Pick`, toggleStyle(sideKey === settings.firstPick),
  ));
  const timerButtons = Object.entries(TIMERS).map(([timerKey, timer]) => draftButton(
    draft, 'timer', timerKey, `Timer: ${timer.label}`, toggleStyle(timerKey === settings.timer),
  ));
  return {
    ...settingsCard(draft, wording.title, wording.description),
    components: [
      row(orderMenu(draft)),
      row(...firstPickButtons),
      row(...timerButtons),
      row(...setupButtons(draft)),
    ],
  };
}

// The pop-up Set Times opens: one box per time the draft's timer uses, filled with the time set now.
// Each box's custom id is its clock's key.
function timesModal(draft) {
  const timeInputs = clocksOf(draft.settings).map((clock) => new TextInputBuilder()
    .setCustomId(clock)
    .setLabel(`${CLOCKS[clock].label} in Seconds`)
    .setStyle(TextInputStyle.Short)
    .setValue(String(draft.settings[clock]))
    .setMaxLength(4)
    .setRequired(true));
  return new ModalBuilder()
    .setCustomId(`${DRAFT_ID}:${draft.id}:timesPopup`)
    .setTitle('Set Times')
    .addComponents(timeInputs.map((timeInput) => row(timeInput)));
}

// The pop-up that asks for the Deadlock lobby code, filled with the code set so far. `popupAction`
// is the action its custom id carries. The typed code is read back with lobbyCodeFrom.
function lobbyCodeModal(draft, popupAction, title) {
  const codeInput = new TextInputBuilder()
    .setCustomId(LOBBY_CODE_INPUT)
    .setLabel('Lobby Code')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(LOBBY_CODE_MAX_LENGTH)
    .setRequired(true);
  if (draft.lobbyCode) codeInput.setValue(draft.lobbyCode);
  return new ModalBuilder()
    .setCustomId(`${DRAFT_ID}:${draft.id}:${popupAction}`)
    .setTitle(title)
    .addComponents(row(codeInput));
}

// The code typed in a sent lobby code pop-up.
const lobbyCodeFrom = (interaction) => interaction.fields.getTextInputValue(LOBBY_CODE_INPUT);

// Why a typed time was refused: the clock's name and the range it takes.
function badTimeText(clock) {
  const { label, min, max } = CLOCKS[clock];
  return `**${label}** takes **${min}** to **${max}** seconds.`;
}

// What the setup menu turns into once the request is posted.
const sentText = (draft) => 'Your Draft Request was successfully delivered.\n'
  + `Please wait for **${draft.opponent.name}**'s Captain to **Accept** or **Decline** your request.`;

// The Draft Request posted in the other team's channel. It pings their Captain, who presses Accept or
// Decline.
function requestView(draft) {
  const { challenger, opponent } = draft;
  return {
    content: `<@${opponent.captainId}>`,
    ...settingsCard(
      draft,
      `Draft Request from ${challenger.name}`,
      `**${challenger.name}** wants to draft against **${opponent.name}**.\n`
      + `Press **Accept** to start. ${SIDES_ARE_RANDOM}`,
    ),
    components: [row(
      draftButton(draft, 'accept', null, 'Accept', ButtonStyle.Success),
      draftButton(draft, 'decline', null, 'Decline', ButtonStyle.Secondary),
    )],
  };
}

// The draft board as the file to send with an embed whose image is the board.
const boardFile = async (draft) => new AttachmentBuilder(
  await renderBoard(draft),
  { name: BOARD_NAME },
);

// Mentions of the Captains who have not pressed Ready yet.
const waitingCaptains = (draft) => [draft.challenger, draft.opponent]
  .filter((team) => !draft.readyCaptainIds.includes(team.captainId))
  .map((team) => `<@${team.captainId}>`)
  .join(' ');

// The card both teams get once the request is accepted and the coin is flipped: which team plays which
// side, and the Ready button each Captain presses to start.
function readyView(draft) {
  const hiddenKingTeam = teamOn(draft, 'hk');
  const archmotherTeam = teamOn(draft, 'am');
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`${hiddenKingTeam.name} vs ${archmotherTeam.name}`)
    .addFields(
      { name: SIDES.hk.name, value: hiddenKingTeam.name, inline: true },
      { name: SIDES.am.name, value: archmotherTeam.name, inline: true },
      { name: 'First Pick', value: teamOn(draft, draft.settings.firstPick).name, inline: true },
      ...matchFields(draft),
      ...lobbyCodeFields(draft),
      { name: 'Waiting For', value: waitingCaptains(draft) },
    );
  return {
    embeds: [embed],
    components: [row(
      draftButton(draft, 'ready', null, 'Ready', ButtonStyle.Success),
      draftButton(draft, 'stop', null, 'Cancel Draft', ButtonStyle.Secondary),
    )],
  };
}

// What each team's bank has left, as one inline field. No field for a timer without a bank.
function bankFields(draft) {
  const { bankClock } = TIMERS[draft.settings.timer];
  if (!bankClock) return [];
  const bankLines = Object.keys(SIDES)
    .map((side) => `${drafterName(draft, side)}: **${minutesText(draft.bankSeconds[side])}**`)
    .join('\n');
  return [{ name: CLOCKS[bankClock].label, value: bankLines, inline: true }];
}

// The live board both teams watch: whose turn it is, the countdown GIF and the board picture, in the
// colour of the side drafting now. It has no components: the team drafting gets pickerRows under its
// copy, and a redraw that leaves them out keeps the ones the message has.
// `secondsElapsed` is how long the step has already run, so a redraw's countdown starts at the time
// left.
async function boardView(draft, secondsElapsed = 0) {
  const step = currentStep(draft);
  const embed = new EmbedBuilder()
    .setColor(SIDES[step.side].color)
    .setTitle(draftTitle(draft))
    .setDescription(`**${drafterName(draft, step.side)}** is ${ACTION_VERBS[step.action]}.`)
    .addFields(
      {
        name: 'Step',
        value: `**${draft.heroes.length + 1}** of **${stepsOf(draft.settings).length}**`,
        inline: true,
      },
      ...bankFields(draft),
    )
    .setThumbnail(`attachment://${TIMER_NAME}`)
    .setImage(`attachment://${BOARD_NAME}`)
    .setFooter({ text: 'When time runs out, the Bot locks in a random hero.' });
  const timerGif = renderTimerGif(draft, secondsElapsed);
  const timerFile = new AttachmentBuilder(timerGif, { name: TIMER_NAME });
  return { embeds: [embed], files: [await boardFile(draft), timerFile] };
}

// One dropdown per group of HERO_MENUS, holding the heroes of that group nobody has taken yet and named
// after its first and last one. A group with no hero left gets no dropdown. `selectedSlug` is shown as
// chosen.
function heroMenus(draft, guild, selectedSlug) {
  const openSlugs = new Set(openHeroes(draft).map((hero) => hero.slug));
  return HERO_MENUS
    .map((menuHeroes, menuIndex) => ({
      menuIndex,
      menuHeroes: menuHeroes.filter((hero) => openSlugs.has(hero.slug)),
    }))
    .filter(({ menuHeroes }) => menuHeroes.length)
    .map(({ menuHeroes, menuIndex }) => new StringSelectMenuBuilder()
      .setCustomId(`${DRAFT_ID}:${draft.id}:hero:${menuIndex}`)
      .setPlaceholder(`${menuHeroes[0].name} to ${menuHeroes.at(-1).name}`)
      .addOptions(menuHeroes.map((hero) => ({
        label: hero.name,
        value: hero.slug,
        emoji: heroEmoji(guild, hero.slug),
        default: hero.slug === selectedSlug,
      }))));
}

// The button that locks the step in. It is switched off until a hero is chosen in a dropdown, then it
// names the hero and carries its slug in the custom id.
function lockButton(draft, selectedSlug) {
  const actionLabel = ACTION_LABELS[currentStep(draft).action];
  if (!selectedSlug) {
    return draftButton(draft, 'lock', null, `Select a Hero to ${actionLabel}`, ButtonStyle.Secondary)
      .setDisabled(true);
  }
  const lockLabel = `${actionLabel} ${getHero(selectedSlug).name}`;
  return draftButton(draft, 'lock', selectedSlug, lockLabel, ButtonStyle.Success);
}

// The rows under the board of the team drafting now: the hero dropdowns, then the lock button.
// `selectedSlug` is the hero its Captain chose in a dropdown and has not locked in yet, or null.
const pickerRows = (draft, guild, selectedSlug = null) => [
  ...heroMenus(draft, guild, selectedSlug).map((menu) => row(menu)),
  row(lockButton(draft, selectedSlug)),
];

// The names of the heroes a side banned or picked, in the order they were locked in.
const heroNames = (draft, side, action) => draftedSteps(draft)
  .filter((step) => step.side === side && step.action === action)
  .map((step) => getHero(step.heroSlug).name)
  .join(', ');

// One side of the finished draft as a field: the side and its team, then its Picks and its Bans.
// A Solo draft has no team to name.
const sideField = (draft, side) => ({
  name: draft.isSolo ? SIDES[side].name : `${SIDES[side].name}: ${teamOn(draft, side).name}`,
  value: `**Picks** ${heroNames(draft, side, 'pick')}\n**Bans** ${heroNames(draft, side, 'ban')}`,
});

// An embed of the finished draft under `title`: each side's Picks and Bans, its Match, its Lobby
// Code when `showsLobbyCode` is on, and the full board. Send boardFile with it.
const finishedEmbed = (draft, title, showsLobbyCode) => new EmbedBuilder()
  .setColor(BRAND_COLOR)
  .setTitle(title)
  .addFields(Object.keys(SIDES).map((side) => sideField(draft, side)))
  .addFields(matchFields(draft))
  .addFields(showsLobbyCode ? lobbyCodeFields(draft) : [])
  .setImage(`attachment://${BOARD_NAME}`);

// The finished draft both teams keep: each side's Picks and Bans, the lobby code or why there is none
// yet, the full board, and the buttons to draft again or export it.
async function finalView(draft) {
  return {
    embeds: [finishedEmbed(draft, draftTitle(draft), true)],
    files: [await boardFile(draft)],
    components: [row(
      draftButton(draft, 'again', null, 'Draft Again', ButtonStyle.Success),
      draftButton(draft, 'export', 'json', 'Export as JSON', ButtonStyle.Secondary),
      draftButton(draft, 'export', 'csv', 'Export as CSV', ButtonStyle.Secondary),
    )],
  };
}

// What the approval card says at each stage: its title before the team names, and the line under it.
const APPROVAL_WORDING = {
  waiting: {
    title: 'Draft to Approve',
    describe: () => 'Set up the lobby in Deadlock, then press **Approve** and type its **Lobby Code**.\n'
      + 'Both teams are sent the code.',
  },
  approved: {
    title: 'Draft Approved',
    describe: (approval) => `Approved by <@${approval.organizerId}>. Both teams have the **Lobby Code**.`,
  },
  denied: {
    title: 'Draft Denied',
    describe: (approval) => `Denied by <@${approval.organizerId}>. Both teams were told to draft again.`,
  },
};

// Where a finished match draft stands with the organizers: 'waiting', 'approved' or 'denied'.
function approvalStage(draft) {
  if (!draft.approval) return 'waiting';
  return draft.approval.isApproved ? 'approved' : 'denied';
}

// The card organizers get in the review channel for a finished match draft: the final draft with
// Approve and Deny. Once an organizer answered it has no buttons and says who answered, with the
// lobby code when it was approved.
async function approvalView(draft) {
  const stage = approvalStage(draft);
  const wording = APPROVAL_WORDING[stage];
  const embed = finishedEmbed(draft, `${wording.title}: ${draftTitle(draft)}`, stage === 'approved')
    .setDescription(wording.describe(draft.approval));
  const answerButtons = row(
    draftButton(draft, 'approve', null, 'Approve', ButtonStyle.Success),
    draftButton(draft, 'deny', null, 'Deny', ButtonStyle.Danger),
  );
  return {
    embeds: [embed],
    files: [await boardFile(draft)],
    components: stage === 'waiting' ? [answerButtons] : [],
  };
}

// What both teams are told in their channels once an organizer answered their finished match draft.
const approvalNews = (draft) => (draft.approval.isApproved
  ? `**${draft.matchTitle}:** An organizer approved the draft.\nLobby Code: **${draft.lobbyCode}**`
  : `**${draft.matchTitle}:** An organizer denied the draft. Press **Draft Again** on the final draft.`);

module.exports = {
  DRAFT_ID, BOARD_NAME,
  setupView, timesModal, lobbyCodeModal, lobbyCodeFrom, badTimeText, sentText, requestView, readyView,
  boardView, pickerRows, finalView, approvalView, approvalNews,
};
