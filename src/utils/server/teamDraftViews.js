// Every message of a team draft, in the order members see them: the setup menu a Captain gets from
// /team-draft, the Draft Request the other team's Captain answers, the Ready card both teams get once the
// coin is flipped, the live board with its hero dropdowns, and the final draft.
// The rules: teamDraft.js. The pictures: draftCard.js.
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { BRAND_COLOR } = require('../../config');
const { HEROES, getHero, heroEmoji } = require('../heroes');
const {
  SIDES, ORDERS, TIMERS, CLOCKS,
  stepsOf, clocksOf, minutesText, teamOn, drafterName, currentStep, draftedSteps, openHeroes,
} = require('./teamDraft');
const { renderOrderCard, renderBoard, renderTimerGif } = require('./draftCard');

const DRAFT_ID = 'team_draft'; // custom id: team_draft:<draft id>:<action>:<choice>
const ORDER_CARD_NAME = 'draft-order.png';
const BOARD_NAME = 'draft-board.jpg';
const TIMER_NAME = 'draft-timer.gif';
const SIDES_ARE_RANDOM = 'It will then be randomly decided who is Hidden King and who is Archmother.';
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

// An embed that shows the draft's settings and its Draft Order card, with the card as the file to send
// with it.
function settingsCard(draft, title, description) {
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(title)
    .setDescription(description)
    .addFields(settingsFields(draft.settings))
    .setImage(`attachment://${ORDER_CARD_NAME}`);
  const orderCard = new AttachmentBuilder(renderOrderCard(draft.settings), { name: ORDER_CARD_NAME });
  return { embeds: [embed], files: [orderCard] };
}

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
    description: `Pick the Settings, then press **Send Request**.\n${SIDES_ARE_RANDOM}`,
    action: 'send',
    label: 'Send Request',
  });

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
      row(
        draftButton(draft, 'times', null, 'Set Times', ButtonStyle.Secondary),
        draftButton(draft, wording.action, null, wording.label, ButtonStyle.Success),
        draftButton(draft, 'cancel', null, 'Cancel', ButtonStyle.Danger),
      ),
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
// colour of the side drafting now. The team drafting also gets pickerRows under its copy.
async function boardView(draft) {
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
  const timerFile = new AttachmentBuilder(renderTimerGif(draft), { name: TIMER_NAME });
  return { embeds: [embed], files: [await boardFile(draft), timerFile], components: [] };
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

// The finished draft both teams keep: each side's Picks and Bans, the full board, and the buttons to
// draft again or export it.
async function finalView(draft) {
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(draftTitle(draft))
    .addFields(Object.keys(SIDES).map((side) => sideField(draft, side)))
    .setImage(`attachment://${BOARD_NAME}`);
  return {
    embeds: [embed],
    files: [await boardFile(draft)],
    components: [row(
      draftButton(draft, 'again', null, 'Draft Again', ButtonStyle.Success),
      draftButton(draft, 'export', 'json', 'Export as JSON', ButtonStyle.Secondary),
      draftButton(draft, 'export', 'csv', 'Export as CSV', ButtonStyle.Secondary),
    )],
  };
}

module.exports = {
  DRAFT_ID, BOARD_NAME,
  setupView, timesModal, badTimeText, sentText, requestView, readyView,
  boardView, pickerRows, finalView,
};
