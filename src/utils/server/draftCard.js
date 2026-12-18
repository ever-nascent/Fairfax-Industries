// Pictures of a team draft: the Draft Order card on the setup menu, the board both teams watch, and the
// countdown GIF beside it.
// Order card: Hidden King's lane is on top, Archmother's is below, and the step numbers run between
// them, so a step's chip sits in the lane of the team that takes it.
// Board: the step strip, then a row per side with its six Picks and its Bans. The slot being drafted
// now is lit.
// Timer: one frame a second, so it counts down in Discord with no message edits. A board redrawn
// part way through a step gets a timer that starts at the time left.
const { createCanvas } = require('@napi-rs/canvas');
const { jpeg } = require('../art'); // also registers the Radiance and Retail fonts
const { encodeGif } = require('../gif');
const { TEXT_FONT } = require('../economy/rankCard');
const { getHero, heroArt } = require('../heroes');
const {
  SIDES, ORDERS, TIMERS, CLOCKS,
  phasesOf, stepsOf, stepSeconds, minutesText, teamOn, currentStepIndex, currentStep, draftedSteps,
} = require('./teamDraft');

const CARD_WIDTH = 920;
const PADDING = 32;
const HEADER_HEIGHT = 58;
const LANE_LABEL_WIDTH = 160;
const COLUMN_WIDTH = 70;
const CHIP_WIDTH = 62;
const CHIP_HEIGHT = 40;
const CHIP_RADIUS = 4;
const NUMBER_ROW_HEIGHT = 34;
const ROW_HEIGHT = CHIP_HEIGHT * 2 + NUMBER_ROW_HEIGHT;
const ROW_GAP = 30;
const LANES_LEFT = PADDING + LANE_LABEL_WIDTH;
// How far down its row each side's lane starts.
const LANE_OFFSETS = { hk: 0, am: CHIP_HEIGHT + NUMBER_ROW_HEIGHT };

const COLORS = {
  background: '#141518',
  lane:       '#1b1d21',
  title:      '#fcf0da',
  muted:      '#8a8f98',
  banFill:    '#101114',
  banText:    '#f2f3f5',
  slot:       '#1b1d21',
  slotEdge:   '#2e3138',
  banMark:    '#d2504a',
  nameBand:   'rgba(10, 11, 13, 0.82)',
};
// A colour number like 0xe8a03a as the '#e8a03a' the canvas takes.
const cssColor = (color) => `#${color.toString(16).padStart(6, '0')}`;
// Each side's colours: `bright` for outlines and its name, `fill` and `text` for its Pick chips.
const SIDE_COLORS = {
  hk: { bright: cssColor(SIDES.hk.color), fill: '#5c3f15', text: '#ffd28a' },
  am: { bright: cssColor(SIDES.am.color), fill: '#23355f', text: '#bcd0fb' },
};
const CHIP_LABELS = { ban: 'BAN', pick: 'PICK' };

// The draft's numbered steps in two rows: everything before the second ban phase, then the rest.
function orderRows(settings) {
  const numberedSteps = stepsOf(settings)
    .map((step, stepIndex) => ({ ...step, number: stepIndex + 1 }));
  const firstRowLength = phasesOf(settings)
    .slice(0, 2)
    .reduce((stepCount, phase) => stepCount + phase.sides.length, 0);
  return [numberedSteps.slice(0, firstRowLength), numberedSteps.slice(firstRowLength)];
}

// A chip's rounded rectangle in the box { x, y, width, height }, as the current path.
function traceChip(context, { x, y, width, height }) {
  context.beginPath();
  context.roundRect(x, y, width, height, CHIP_RADIUS);
}

// One step's chip in the box { x, y, width, height }, with its label half as tall as the box.
// A Ban is dark with the side's outline, a Pick is filled.
function drawChip(context, step, chipBox) {
  const { x, y, width, height } = chipBox;
  const sideColors = SIDE_COLORS[step.side];
  const isBan = step.action === 'ban';
  traceChip(context, chipBox);
  context.fillStyle = isBan ? COLORS.banFill : sideColors.fill;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = sideColors.bright;
  context.stroke();
  context.font = `${Math.round(height / 2)}px Retail`;
  context.textAlign = 'center';
  context.fillStyle = isBan ? COLORS.banText : sideColors.text;
  context.fillText(CHIP_LABELS[step.action], x + width / 2, y + height / 2 + 1);
}

// A side's lane in a row: its name on the left and a dark track as wide as the row's steps.
function drawLane(context, side, rowTop, stepCount) {
  const laneTop = rowTop + LANE_OFFSETS[side];
  context.font = '20px Retail';
  context.textAlign = 'left';
  context.fillStyle = SIDE_COLORS[side].bright;
  context.fillText(SIDES[side].name.toUpperCase(), PADDING, laneTop + CHIP_HEIGHT / 2 + 1);
  context.fillStyle = COLORS.lane;
  context.beginPath();
  context.roundRect(LANES_LEFT - 6, laneTop - 4, stepCount * COLUMN_WIDTH + 2, CHIP_HEIGHT + 8, 6);
  context.fill();
}

// One row of the card: both lanes, then each step's chip in its side's lane with its number between the
// lanes.
function drawOrderRow(context, steps, rowTop) {
  for (const side of Object.keys(SIDES)) drawLane(context, side, rowTop, steps.length);
  steps.forEach((step, columnIndex) => {
    const x = LANES_LEFT + columnIndex * COLUMN_WIDTH;
    drawChip(context, step, {
      x, y: rowTop + LANE_OFFSETS[step.side], width: CHIP_WIDTH, height: CHIP_HEIGHT,
    });
    context.font = '18px Retail';
    context.textAlign = 'center';
    context.fillStyle = COLORS.muted;
    const numberY = rowTop + CHIP_HEIGHT + NUMBER_ROW_HEIGHT / 2 + 1;
    context.fillText(String(step.number), x + CHIP_WIDTH / 2, numberY);
  });
}

// The card's heading: Draft Order, then the order's name.
function drawHeader(context, settings) {
  context.textAlign = 'left';
  context.font = '26px Retail';
  context.fillStyle = COLORS.title;
  context.fillText('DRAFT ORDER', PADDING, PADDING + 14);
  const titleWidth = context.measureText('DRAFT ORDER').width;
  context.font = `19px ${TEXT_FONT}`;
  context.fillStyle = COLORS.muted;
  context.fillText(ORDERS[settings.order].label, PADDING + titleWidth + 18, PADDING + 15);
}

// The Draft Order card for these settings, as PNG bytes.
function renderOrderCard(settings) {
  const rows = orderRows(settings);
  const rowsHeight = rows.length * ROW_HEIGHT + (rows.length - 1) * ROW_GAP;
  const cardHeight = PADDING * 2 + HEADER_HEIGHT + rowsHeight;
  const canvas = createCanvas(CARD_WIDTH, cardHeight);
  const context = canvas.getContext('2d');
  context.fillStyle = COLORS.background;
  context.fillRect(0, 0, CARD_WIDTH, cardHeight);
  context.textBaseline = 'middle';
  drawHeader(context, settings);
  rows.forEach((steps, rowIndex) => {
    drawOrderRow(context, steps, PADDING + HEADER_HEIGHT + rowIndex * (ROW_HEIGHT + ROW_GAP));
  });
  return canvas.toBuffer('image/png');
}

const BOARD_PADDING = 24;
const SIDE_HEADER_HEIGHT = 46;
const SLOT_SIZE = 96;
const SLOT_GAP = 10;
const PICKS_PER_SIDE = 6;
const MOST_BANS_PER_SIDE = 3;
const BANS_GAP = 30; // between a side's last Pick and its first Ban
const PICKS_WIDTH = PICKS_PER_SIDE * (SLOT_SIZE + SLOT_GAP) - SLOT_GAP;
const BANS_LEFT = BOARD_PADDING + PICKS_WIDTH + BANS_GAP;
const BOARD_WIDTH = BANS_LEFT + MOST_BANS_PER_SIDE * (SLOT_SIZE + SLOT_GAP) - SLOT_GAP + BOARD_PADDING;
const SIDE_HEIGHT = SIDE_HEADER_HEIGHT + SLOT_SIZE;
const SIDE_GAP = 28;
const STRIP_STEPS = 8; // the step being drafted and the next seven
const STRIP_HEIGHT = 42;
const STRIP_CHIP_GAP = 12;
const STRIP_MARGIN = 24; // between the step strip and Hidden King's heading
const BAN_ICON_ALPHA = 0.55;
const NAME_BAND_HEIGHT = 24;
// Hero names and clock times are in the text font: Retail has no & or : of its own.
const NAME_FONT_SIZES = [15, 13, 11, 10];

// A side's Ban or Pick slots in the order they are filled: [{ side, action, number, heroSlug, isCurrent
// }]. heroSlug is undefined until that step is locked in.
function slotsOf(draft, side, action) {
  const currentNumber = currentStepIndex(draft) + 1;
  return draftedSteps(draft)
    .filter((step) => step.side === side && step.action === action)
    .map((step) => ({ ...step, isCurrent: step.number === currentNumber }));
}

// A slot's rounded square, as the current path.
function traceSlot(context, x, y) {
  context.beginPath();
  context.roundRect(x, y, SLOT_SIZE, SLOT_SIZE, 6);
}

// A slot nobody has filled yet. The slot being drafted now is lit in its side's colour.
function drawEmptySlot(context, slot, x, y) {
  const sideColors = SIDE_COLORS[slot.side];
  traceSlot(context, x, y);
  context.fillStyle = slot.isCurrent ? sideColors.fill : COLORS.slot;
  context.fill();
  context.lineWidth = slot.isCurrent ? 4 : 2;
  context.strokeStyle = slot.isCurrent ? sideColors.bright : COLORS.slotEdge;
  context.stroke();
}

// The hero's name on a dark band along the bottom of a slot, in the largest font that fits.
function drawHeroName(context, heroSlug, x, y) {
  const heroName = getHero(heroSlug).name.toUpperCase();
  const nameFont = (fontSize) => `bold ${fontSize}px ${TEXT_FONT}`;
  const fits = (fontSize) => {
    context.font = nameFont(fontSize);
    return context.measureText(heroName).width <= SLOT_SIZE - 8;
  };
  context.fillStyle = COLORS.nameBand;
  context.fillRect(x, y + SLOT_SIZE - NAME_BAND_HEIGHT, SLOT_SIZE, NAME_BAND_HEIGHT);
  context.font = nameFont(NAME_FONT_SIZES.find(fits) ?? NAME_FONT_SIZES.at(-1));
  context.textAlign = 'center';
  context.fillStyle = COLORS.title;
  context.fillText(heroName, x + SLOT_SIZE / 2, y + SLOT_SIZE - NAME_BAND_HEIGHT / 2 + 1);
}

// A locked-in slot: the hero's icon and name. A Pick has its side's outline.
// A Ban is dimmed inside a red outline.
function drawHeroSlot(context, slot, heroImage, x, y) {
  const isBan = slot.action === 'ban';
  context.save();
  traceSlot(context, x, y);
  context.fillStyle = COLORS.slot;
  context.fill();
  context.clip();
  context.globalAlpha = isBan ? BAN_ICON_ALPHA : 1;
  context.drawImage(heroImage, x, y, SLOT_SIZE, SLOT_SIZE);
  context.globalAlpha = 1;
  drawHeroName(context, slot.heroSlug, x, y);
  context.restore();
  traceSlot(context, x, y);
  context.lineWidth = 2;
  context.strokeStyle = isBan ? COLORS.banMark : SIDE_COLORS[slot.side].bright;
  context.stroke();
}

// A row of slots, the first one with its top left corner at x, y.
function drawSlots(context, slots, heroImages, x, y) {
  slots.forEach((slot, slotIndex) => {
    const slotX = x + slotIndex * (SLOT_SIZE + SLOT_GAP);
    if (!slot.heroSlug) return drawEmptySlot(context, slot, slotX, y);
    return drawHeroSlot(context, slot, heroImages.get(slot.heroSlug), slotX, y);
  });
}

// The heading of one side: its name in its colour, its team's name, and BANS over the ban slots.
function drawSideHeader(context, draft, side, sideTop) {
  const headerMiddle = sideTop + SIDE_HEADER_HEIGHT / 2 - 3;
  const sideName = SIDES[side].name.toUpperCase();
  context.textAlign = 'left';
  context.font = '26px Retail';
  context.fillStyle = SIDE_COLORS[side].bright;
  context.fillText(sideName, BOARD_PADDING, headerMiddle);
  const sideNameWidth = context.measureText(sideName).width;
  context.font = `22px ${TEXT_FONT}`;
  context.fillStyle = COLORS.title;
  context.fillText(teamOn(draft, side).name, BOARD_PADDING + sideNameWidth + 16, headerMiddle + 1);
  context.font = '20px Retail';
  context.fillStyle = COLORS.banMark;
  context.fillText('BANS', BANS_LEFT, headerMiddle + 1);
}

// One side of the board: its heading, its Picks on the left and its Bans on the right.
function drawSide(context, draft, side, sideTop, heroImages) {
  const slotsTop = sideTop + SIDE_HEADER_HEIGHT;
  drawSideHeader(context, draft, side, sideTop);
  drawSlots(context, slotsOf(draft, side, 'pick'), heroImages, BOARD_PADDING, slotsTop);
  drawSlots(context, slotsOf(draft, side, 'ban'), heroImages, BANS_LEFT, slotsTop);
}

// The icon of every hero locked in so far, by slug.
async function loadHeroImages(heroSlugs) {
  const imageEntries = await Promise.all(
    heroSlugs.map(async (heroSlug) => [heroSlug, (await heroArt(heroSlug, 'icon')).image]),
  );
  return new Map(imageEntries);
}

// The line of step chips along the top of a running draft, like Statlocker's: the step being drafted
// now with its own outline turned white, then the next few. Only STRIP_STEPS are shown so each chip
// is wide enough to read in Discord.
function drawStepStrip(context, draft) {
  const currentIndex = currentStepIndex(draft);
  const chipPitch = (BOARD_WIDTH - BOARD_PADDING * 2 + STRIP_CHIP_GAP) / STRIP_STEPS;
  const shownSteps = draftedSteps(draft).slice(currentIndex, currentIndex + STRIP_STEPS);
  shownSteps.forEach((step, chipIndex) => {
    const chipBox = {
      x: BOARD_PADDING + chipIndex * chipPitch,
      y: BOARD_PADDING,
      width: chipPitch - STRIP_CHIP_GAP,
      height: STRIP_HEIGHT,
    };
    drawChip(context, step, chipBox);
    if (chipIndex > 0) return;
    traceChip(context, chipBox);
    context.lineWidth = 3;
    context.strokeStyle = COLORS.banText;
    context.stroke();
  });
}

// The draft board as JPEG bytes: Hidden King's row, then Archmother's, with every hero locked in so
// far. A running draft has the step strip above them. `draft` needs its settings, sides, heroes, status
// and teams.
async function renderBoard(draft) {
  const isRunning = currentStepIndex(draft) >= 0;
  const sidesTop = BOARD_PADDING + (isRunning ? STRIP_HEIGHT + STRIP_MARGIN : 0);
  const boardHeight = sidesTop + SIDE_HEIGHT * 2 + SIDE_GAP + BOARD_PADDING;
  const canvas = createCanvas(BOARD_WIDTH, boardHeight);
  const context = canvas.getContext('2d');
  context.fillStyle = COLORS.background;
  context.fillRect(0, 0, BOARD_WIDTH, boardHeight);
  context.textBaseline = 'middle';
  if (isRunning) drawStepStrip(context, draft);
  const heroImages = await loadHeroImages(draft.heroes);
  Object.keys(SIDES).forEach((side, sideIndex) => {
    drawSide(context, draft, side, sidesTop + sideIndex * (SIDE_HEIGHT + SIDE_GAP), heroImages);
  });
  return jpeg(canvas);
}

const TIMER_SIZE = 160;
const TIMER_FRAME_MS = 1000;
const TIMER_IDLE_COLOR = 'rgba(255, 255, 255, 0.45)';
// Where a clock's label and time sit on the timer, and how big its time is drawn.
// A timer with one clock shows it large in the middle. A timer with two stacks them.
const TIMER_LAYOUTS = {
  alone:  { labelY: 46,  timeY: 96,  timeFontSize: 50 },
  top:    { labelY: 24,  timeY: 58,  timeFontSize: 40 },
  bottom: { labelY: 100, timeY: 132, timeFontSize: 36 },
};

// What the timer shows each second until the team is out of time: [{ stepLeft, bankLeft }].
// The step's own time runs down first, then the team's bank. The last entry is both at 0.
function timerSeconds(stepTotal, bankTotal) {
  const stepCountdown = Array.from(
    { length: stepTotal },
    (_unused, elapsed) => ({ stepLeft: stepTotal - elapsed, bankLeft: bankTotal }),
  );
  const bankCountdown = Array.from(
    { length: bankTotal + 1 },
    (_unused, elapsed) => ({ stepLeft: 0, bankLeft: bankTotal - elapsed }),
  );
  return [...stepCountdown, ...bankCountdown];
}

// One clock of the timer: its label, then its time. The clock that is running is white, the other is
// faded.
function drawTimerClock(context, label, timeText, layout, isRunning) {
  context.fillStyle = isRunning ? COLORS.banText : TIMER_IDLE_COLOR;
  context.font = '17px Retail';
  context.fillText(label.toUpperCase(), TIMER_SIZE / 2, layout.labelY);
  context.font = `bold ${layout.timeFontSize}px ${TEXT_FONT}`;
  context.fillText(timeText, TIMER_SIZE / 2, layout.timeY);
}

// Draws one second of the timer in the side's colours: the step's own time, the team's bank, or both.
function drawTimerFrame(context, settings, side, { stepLeft, bankLeft }) {
  const { stepClock, bankClock } = TIMERS[settings.timer];
  const sideColors = SIDE_COLORS[side];
  context.fillStyle = sideColors.fill;
  context.fillRect(0, 0, TIMER_SIZE, TIMER_SIZE);
  context.lineWidth = 8;
  context.strokeStyle = sideColors.bright;
  context.strokeRect(0, 0, TIMER_SIZE, TIMER_SIZE);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const isStepRunning = stepLeft > 0;
  if (stepClock) {
    const layout = bankClock ? TIMER_LAYOUTS.top : TIMER_LAYOUTS.alone;
    drawTimerClock(context, CLOCKS[stepClock].label, `${stepLeft}s`, layout, isStepRunning);
  }
  if (bankClock) {
    const layout = stepClock ? TIMER_LAYOUTS.bottom : TIMER_LAYOUTS.alone;
    drawTimerClock(context, CLOCKS[bankClock].label, minutesText(bankLeft), layout, !isStepRunning);
  }
}

// The countdown for the step being drafted now, as GIF bytes. It plays once at one frame a second and
// stops on 0: the step's own time first, then what the drafting team's bank has left.
// `secondsElapsed` is how long the step has already run: the countdown starts that far in. Past the
// end it is the one frame at 0.
function renderTimerGif(draft, secondsElapsed = 0) {
  const { side } = currentStep(draft);
  const canvas = createCanvas(TIMER_SIZE, TIMER_SIZE);
  const context = canvas.getContext('2d');
  const wholeCountdown = timerSeconds(stepSeconds(draft.settings), draft.bankSeconds[side]);
  const countdown = wholeCountdown.slice(Math.min(secondsElapsed, wholeCountdown.length - 1));
  const frames = countdown.map((secondsLeft) => ({
    delay: TIMER_FRAME_MS,
    rgba: () => {
      drawTimerFrame(context, draft.settings, side, secondsLeft);
      return context.getImageData(0, 0, TIMER_SIZE, TIMER_SIZE).data;
    },
  }));
  return encodeGif(frames, TIMER_SIZE, TIMER_SIZE);
}

module.exports = { renderOrderCard, renderBoard, renderTimerGif };
