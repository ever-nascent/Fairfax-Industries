// The rules of a team draft: the draft orders, the timers, the coin flip, lock ins and the exports.
// A draft is one of three kinds. A Solo draft is one member practising. A scrim draft is two teams
// outside the bracket, and its challenger sets the Deadlock lobby code before the request is sent.
// A match draft is for a bracket match: once it is finished an organizer approves it and types the
// lobby code, or denies it.
// Drafts are saved in the teamDrafts store.
// The messages and buttons: teamDraftViews.js. The pictures: draftCard.js.
// The button handlers and the step timeout: components/teamDraft.js.
const { getStore } = require('../../storage');
const { HEROES, getHero } = require('../heroes');
const { randomInt, pickRandom, shortId } = require('../random');

const drafts = () => getStore('teamDrafts'); // draft id -> the draft. It carries its guildId.
const DRAFT_KEEP_MS = 14 * 24 * 3_600_000; // a draft is deleted this long after it was made
// The two teams of a draft, as the keys they are saved under.
const TEAM_KEYS = ['challenger', 'opponent'];
const LOBBY_CODE_MAX_LENGTH = 32; // the most characters a typed lobby code may have

// Why a draft action was refused, in words for the member.
const WHY_NOT = {
  gone: 'That draft is gone. Start a new one with `/team-draft`.',
  notCaptain: "Only the team's Captain can do that.",
  notAsked: "Only the other team's Captain can answer this.",
  notYourTurn: "It is the other team's turn.",
  heroTaken: 'That hero is already banned or picked. Choose another.',
  alreadyReady: 'You already pressed **Ready**.',
  redrafted: 'This draft was already started again.',
  sameTeam: "You can't draft against your own team.",
  noLobbyCode: 'Set the **Lobby Code** first.',
  noMatch: 'Your team has no match with that code waiting to be played. `/tournament bracket` shows them.',
  answered: 'An organizer already answered this draft.',
};

// The two sides of a Deadlock match, each with the colour of its embeds and its outlines on the board.
const SIDES = {
  hk: { name: 'Hidden King', color: 0xe8a03a },
  am: { name: 'Archmother',  color: 0x5f8be8 },
};
// The side that is not `side`.
const otherSide = (side) => (side === 'hk' ? 'am' : 'hk');

// Who acts in a step: the team with First Pick, or the other team.
const FIRST = 'first';
const SECOND = 'second';
const PICK_ROUND_ONE = [FIRST, SECOND, SECOND, FIRST, SECOND, FIRST];
const PICK_ROUND_TWO = [SECOND, FIRST, FIRST, SECOND, FIRST, SECOND];

// Each order is its phases in the order they are played. A phase is one action and the teams that take
// it in turn. Competitive, 3 Bans is Statlocker's 18 steps. Competitive, 2 Bans is the same with one
// ban each per ban phase.
const ORDERS = {
  bans3: {
    label: 'Competitive, 3 Bans',
    summary: 'Each team bans 3 and picks 6',
    phases: [
      { action: 'ban',  actors: [FIRST, SECOND, FIRST, SECOND] },
      { action: 'pick', actors: PICK_ROUND_ONE },
      { action: 'ban',  actors: [SECOND, FIRST] },
      { action: 'pick', actors: PICK_ROUND_TWO },
    ],
  },
  bans2: {
    label: 'Competitive, 2 Bans',
    summary: 'Each team bans 2 and picks 6',
    phases: [
      { action: 'ban',  actors: [FIRST, SECOND] },
      { action: 'pick', actors: PICK_ROUND_ONE },
      { action: 'ban',  actors: [SECOND, FIRST] },
      { action: 'pick', actors: PICK_ROUND_TWO },
    ],
  },
};

// Each timer and the times it uses. stepClock is the time every step gets. bankClock is the time a team
// has for the whole draft, which runs down once a step's own time is used up. Both are keys of CLOCKS,
// or null.
const TIMERS = {
  round:    { label: 'Round',    stepClock: 'perStepSeconds', bankClock: null },
  hybrid:   { label: 'Hybrid',   stepClock: 'perStepSeconds', bankClock: 'reserveSeconds' },
  duration: { label: 'Duration', stepClock: null,             bankClock: 'perTeamSeconds' },
};
// The times a Captain can set, each with its smallest and largest number of seconds.
// ponytail: the countdown GIF has one frame per second, about 2 KB each, so the largest times are kept
// low. Raise them once the GIF only stores the pixels that change.
const CLOCKS = {
  perStepSeconds: { label: 'Per Step', min: 10, max: 120 },
  reserveSeconds: { label: 'Reserve',  min: 0,  max: 600 },
  perTeamSeconds: { label: 'Per Team', min: 60, max: 900 },
};

// The choices of each setting the setup menu's dropdown and toggles change.
const SETTING_CHOICES = { order: ORDERS, firstPick: SIDES, timer: TIMERS };

// What /team-draft opens with: Statlocker's own defaults.
const DEFAULT_SETTINGS = {
  order: 'bans3',
  firstPick: 'hk',
  timer: 'hybrid',
  perStepSeconds: 30,
  reserveSeconds: 120,
  perTeamSeconds: 600,
};

// The side that acts in a step, for a draft where `firstPick` is the side with First Pick.
const sideOf = (actor, firstPick) => (actor === FIRST ? firstPick : otherSide(firstPick));

// The order's phases with each actor turned into its side: [{ action, sides: ['hk', 'am', ...] }].
const phasesOf = (settings) => ORDERS[settings.order].phases.map((phase) => ({
  action: phase.action,
  sides: phase.actors.map((actor) => sideOf(actor, settings.firstPick)),
}));

// Every step of the draft in the order it is played: [{ action: 'ban' or 'pick', side: 'hk' or 'am' }].
const stepsOf = (settings) => phasesOf(settings)
  .flatMap((phase) => phase.sides.map((side) => ({ action: phase.action, side })));

// The keys of CLOCKS the draft's timer uses, the step's own time first.
const clocksOf = (settings) => [TIMERS[settings.timer].stepClock, TIMERS[settings.timer].bankClock]
  .filter(Boolean);
// Seconds every step gets before the team's bank starts to run down. 0 when the timer has no step time.
const stepSeconds = (settings) => settings[TIMERS[settings.timer].stepClock] ?? 0;
// Seconds each team's bank starts the draft with. 0 when the timer has no bank.
const startingBankSeconds = (settings) => settings[TIMERS[settings.timer].bankClock] ?? 0;

// Seconds as minutes and seconds, like 2:00 or 0:45.
const minutesText = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

// What a saved draft holds:
//   status: 'setup', 'requested', 'ready', 'drafting' or 'finished'.
//   isSolo: true for a Solo draft, where one member drafts both sides. Both teams then carry that
//     member as their Captain and have no name.
//   settings: the Order, First Pick, Timer and times, shaped like DEFAULT_SETTINGS.
//   challenger, opponent: the two teams, each { teamId, name, captainId }.
//   sides: which team plays which side once the coin is flipped, like { hk: 'challenger', am: 'opponent' }.
//   readyCaptainIds: the Captains who pressed Ready.
//   heroes: the slug locked in at each step so far, in step order.
//   stepStartedAt: when the current step began, in milliseconds.
//   bankSeconds: what each side's bank has left, like { hk: 120, am: 92 }.
//   posts: where its cards are, each { channelId, messageId, teamKeys }.
//   matchId, matchTitle: the bracket match a match draft is for, like 'R1-2' and how it reads.
//   lobbyCode: the Deadlock lobby code. The challenger types a scrim draft's, an organizer a match
//     draft's.
//   approval: an organizer's answer to a finished match draft, { isApproved, organizerId }.

// A scrim draft: two teams drafting outside the bracket.
const isScrimDraft = (draft) => !draft.isSolo && !draft.matchId;

// The team playing `side`.
const teamOn = (draft, side) => draft[draft.sides[side]];
// Who drafts for `side`, as members read it: the team's name, or the side's own name in a Solo draft.
const drafterName = (draft, side) => (draft.isSolo ? SIDES[side].name : teamOn(draft, side).name);

// The index of the step being drafted now, or -1 when the draft is not running.
const currentStepIndex = (draft) => (draft.status === 'drafting' ? draft.heroes.length : -1);
// The step being drafted now as { action, side }, or undefined when the draft is not running.
const currentStep = (draft) => stepsOf(draft.settings)[currentStepIndex(draft)];
// Every step of the draft with what was locked in: [{ action, side, number, heroSlug }].
// heroSlug is undefined for a step that is not locked in yet.
const draftedSteps = (draft) => stepsOf(draft.settings).map((step, stepIndex) => ({
  ...step,
  number: stepIndex + 1,
  heroSlug: draft.heroes[stepIndex],
}));
// The heroes nobody has banned or picked yet.
const openHeroes = (draft) => HEROES.filter((hero) => !draft.heroes.includes(hero.slug));

// When the team drafting now is out of time and the Bot locks in for it, in milliseconds: the step's
// own time, then what is left of that team's bank.
const timeRunsOutAt = (draft) => draft.stepStartedAt
  + (stepSeconds(draft.settings) + draft.bankSeconds[currentStep(draft).side]) * 1000;

// Whole seconds the step being drafted now has run for at `now`.
const secondsIntoStep = (draft, now = Date.now()) => Math.floor((now - draft.stepStartedAt) / 1000);

// Whether the member is the Captain of either team in the draft.
const isCaptainIn = (draft, userId) => TEAM_KEYS.some((teamKey) => draft[teamKey].captainId === userId);

// ---------- saving ----------

// Saves a new draft in the setup stage and returns it. Drafts older than DRAFT_KEEP_MS are deleted
// first. `teams` is { guildId, tournamentId, challenger, opponent }, with isSolo for a Solo draft,
// matchId and matchTitle for a match draft, and lobbyCode for a scrim draft started again.
// `settings` default to Statlocker's.
async function createDraft(teams, settings = DEFAULT_SETTINGS, now = Date.now()) {
  const savedDrafts = await drafts().all();
  const isStale = (draftId) => now - savedDrafts[draftId].createdAt > DRAFT_KEEP_MS;
  const staleIds = Object.keys(savedDrafts).filter(isStale);
  for (const draftId of staleIds) await drafts().delete(draftId);
  const draft = {
    ...teams,
    id: shortId(),
    status: 'setup',
    settings: { ...settings },
    sides: null,
    readyCaptainIds: [],
    heroes: [],
    posts: [],
    createdAt: now,
  };
  return drafts().set(draft.id, draft);
}

// The saved draft, or null when it is gone.
const getDraft = (draftId) => drafts().get(draftId);
// Deletes the saved draft.
const deleteDraft = (draftId) => drafts().delete(draftId);
// Deletes every match draft of a tournament, for when its bracket is made again and the matches they were
// for are gone. Scrim and Solo drafts stay.
async function deleteMatchDrafts(tournamentId) {
  const matchDrafts = Object.values(await drafts().all())
    .filter((draft) => draft.tournamentId === tournamentId && draft.matchId);
  for (const draft of matchDrafts) await deleteDraft(draft.id);
}

// Why a rule refused: { ok: false, reason }, with `reason` a key of WHY_NOT.
const refuse = (reason) => ({ ok: false, reason });
// A rule's go-ahead: the draft was changed and should be saved.
const ACCEPTED = { ok: true };

// Runs rule(draft) on a copy of the saved draft inside the store's lock, and saves the copy only when
// the rule returns { ok: true }. Returns the rule's result with the draft as it now is saved: { ok,
// reason, draft }. A draft that is gone gives { ok: false, reason: 'gone' }.
async function changeDraft(draftId, rule) {
  let outcome = refuse('gone');
  await drafts().update(draftId, (savedDraft) => {
    if (!savedDraft) return savedDraft;
    const changedDraft = structuredClone(savedDraft);
    const ruling = rule(changedDraft);
    outcome = { ...ruling, draft: ruling.ok ? changedDraft : savedDraft };
    return ruling.ok ? changedDraft : savedDraft;
  });
  return outcome;
}

// ---------- the rules, each for changeDraft ----------

// The challenging Captain changes Order, First Pick or Timer in the setup menu.
function setSetting(draft, settingKey, choice) {
  if (draft.status !== 'setup') return refuse('gone');
  if (!SETTING_CHOICES[settingKey]?.[choice]) return refuse('gone');
  draft.settings[settingKey] = choice;
  return ACCEPTED;
}

// The challenging Captain sets the times of the draft's timer. `typedTimes` is { clock key: text typed
// }. A time that is not a whole number inside its clock's range is refused with { reason: 'badTime',
// clock }.
function setTimes(draft, typedTimes) {
  if (draft.status !== 'setup') return refuse('gone');
  const isValid = (clock) => /^\d+$/.test(typedTimes[clock])
    && Number(typedTimes[clock]) >= CLOCKS[clock].min
    && Number(typedTimes[clock]) <= CLOCKS[clock].max;
  const badClock = clocksOf(draft.settings).find((clock) => !isValid(clock));
  if (badClock) return { ...refuse('badTime'), clock: badClock };
  for (const clock of clocksOf(draft.settings)) draft.settings[clock] = Number(typedTimes[clock]);
  return ACCEPTED;
}

// The typed lobby code with the spaces around it cut off, or null when nothing is left.
const cleanLobbyCode = (typedCode) => typedCode.trim().slice(0, LOBBY_CODE_MAX_LENGTH) || null;

// The challenging Captain types a scrim draft's lobby code in the setup menu.
function setLobbyCode(draft, typedCode) {
  if (draft.status !== 'setup' || !isScrimDraft(draft)) return refuse('gone');
  const lobbyCode = cleanLobbyCode(typedCode);
  if (!lobbyCode) return refuse('noLobbyCode');
  draft.lobbyCode = lobbyCode;
  return ACCEPTED;
}

// Why the Draft Request can't be sent yet, as a key of WHY_NOT, or null when it can.
// A scrim draft needs its lobby code first.
function sendProblem(draft) {
  if (draft.status !== 'setup') return 'gone';
  if (isScrimDraft(draft) && !draft.lobbyCode) return 'noLobbyCode';
  return null;
}

// The Draft Request was posted: the setup menu closes.
function markRequested(draft) {
  const problem = sendProblem(draft);
  if (problem) return refuse(problem);
  draft.status = 'requested';
  return ACCEPTED;
}

// Flips the coin for the sides: each team has an even chance of Hidden King. The draft moves to the
// Ready card. crypto.randomInt draws 0 or 1 with no bias. Tests give `randomIndex` in its place.
function flipForSides(draft, randomIndex = randomInt) {
  const challengerSide = Object.keys(SIDES)[randomIndex(2)];
  draft.sides = { [challengerSide]: 'challenger', [otherSide(challengerSide)]: 'opponent' };
  draft.status = 'ready';
  draft.readyCaptainIds = [];
  draft.heroes = [];
  return ACCEPTED;
}

// The other team's Captain presses Accept or Decline on the Draft Request. Accept flips the coin.
// Decline leaves the draft for the caller to delete.
function answerRequest(draft, userId, isAccepted, randomIndex = randomInt) {
  if (draft.status !== 'requested') return refuse('gone');
  if (draft.opponent.captainId !== userId) return refuse('notAsked');
  return isAccepted ? flipForSides(draft, randomIndex) : ACCEPTED;
}

// Starts the draft: both banks are filled and step 1 begins at `now`.
function beginDrafting(draft, now) {
  const bankSeconds = startingBankSeconds(draft.settings);
  draft.status = 'drafting';
  draft.bankSeconds = { hk: bankSeconds, am: bankSeconds };
  draft.stepStartedAt = now;
  return ACCEPTED;
}

// A Captain presses Ready. Once both have, the draft starts.
function markReady(draft, userId, now = Date.now()) {
  if (draft.status !== 'ready') return refuse('gone');
  if (!isCaptainIn(draft, userId)) return refuse('notCaptain');
  if (draft.readyCaptainIds.includes(userId)) return refuse('alreadyReady');
  draft.readyCaptainIds.push(userId);
  if (draft.readyCaptainIds.length < TEAM_KEYS.length) return ACCEPTED;
  return beginDrafting(draft, now);
}

// Start Draft on a Solo draft's setup menu: the coin is flipped and step 1 begins at `now`.
// One member drafts both sides, so there is no request and no Ready card.
function startSolo(draft, now = Date.now(), randomIndex = randomInt) {
  if (draft.status !== 'setup' || !draft.isSolo) return refuse('gone');
  flipForSides(draft, randomIndex);
  return beginDrafting(draft, now);
}

// Restarts the current step's clock at `now`. Called once the board is posted, so the time it took to
// draw and upload is not taken from the team.
function startStepClock(draft, now = Date.now()) {
  if (draft.status !== 'drafting') return refuse('gone');
  draft.stepStartedAt = now;
  return ACCEPTED;
}

// Locks `heroSlug` in for the current step at `now`. Time spent past the step's own time comes out of
// the team's bank. After the last step the draft is finished.
function applyLock(draft, heroSlug, now) {
  const { side } = currentStep(draft);
  const secondsSpent = (now - draft.stepStartedAt) / 1000;
  const bankSecondsSpent = Math.max(0, secondsSpent - stepSeconds(draft.settings));
  draft.bankSeconds[side] = Math.max(0, Math.round(draft.bankSeconds[side] - bankSecondsSpent));
  draft.heroes.push(heroSlug);
  draft.stepStartedAt = now;
  if (draft.heroes.length === stepsOf(draft.settings).length) draft.status = 'finished';
  return ACCEPTED;
}

// Why the member can't choose a hero right now, as a key of WHY_NOT, or null when it is their turn.
function turnProblem(draft, userId) {
  if (draft.status !== 'drafting') return 'gone';
  if (teamOn(draft, currentStep(draft).side).captainId !== userId) return 'notYourTurn';
  return null;
}

// The Captain whose turn it is locks a hero in.
function lockIn(draft, userId, heroSlug, now = Date.now()) {
  const problem = turnProblem(draft, userId);
  if (problem) return refuse(problem);
  if (!openHeroes(draft).some((hero) => hero.slug === heroSlug)) return refuse('heroTaken');
  return applyLock(draft, heroSlug, now);
}

// Time ran out on step `stepIndex`: a random open hero is locked in for the team. Refused as 'gone'
// when the draft has already moved past that step.
function lockInRandom(draft, stepIndex, now = Date.now(), randomIndex = randomInt) {
  if (currentStepIndex(draft) !== stepIndex) return refuse('gone');
  return applyLock(draft, pickRandom(openHeroes(draft), randomIndex).slug, now);
}

// A Captain presses Draft Again on a finished draft. It works once per draft.
function markRedrafted(draft, userId) {
  if (draft.status !== 'finished') return refuse('gone');
  if (!isCaptainIn(draft, userId)) return refuse('notCaptain');
  if (draft.isRedrafted) return refuse('redrafted');
  draft.isRedrafted = true;
  return ACCEPTED;
}

// Why an organizer can't answer the draft, as a key of WHY_NOT, or null when they can: it is a
// finished match draft no organizer has answered yet.
function approvalProblem(draft) {
  if (!draft.matchId || draft.status !== 'finished') return 'gone';
  return draft.approval ? 'answered' : null;
}

// An organizer approves a finished match draft and types the lobby code both teams join with.
function approveDraft(draft, organizerId, typedCode) {
  const problem = approvalProblem(draft);
  if (problem) return refuse(problem);
  const lobbyCode = cleanLobbyCode(typedCode);
  if (!lobbyCode) return refuse('noLobbyCode');
  draft.lobbyCode = lobbyCode;
  draft.approval = { isApproved: true, organizerId };
  return ACCEPTED;
}

// An organizer denies a finished match draft. The Captains can still press Draft Again.
function denyDraft(draft, organizerId) {
  const problem = approvalProblem(draft);
  if (problem) return refuse(problem);
  draft.approval = { isApproved: false, organizerId };
  return ACCEPTED;
}

// Saves where the draft's cards were posted: [{ channelId, messageId, teamKeys }].
function setPosts(draft, posts) {
  draft.posts = posts;
  return ACCEPTED;
}

// ---------- exports ----------

// One row per step of the finished draft, for both exports: { step, action, side, team, hero }.
const exportRows = (draft) => draftedSteps(draft).map((step) => ({
  step: step.number,
  action: step.action,
  side: SIDES[step.side].name,
  team: teamOn(draft, step.side).name,
  hero: getHero(step.heroSlug).name,
}));

// The finished draft as JSON text: both teams by side, the settings and every step.
const exportJson = (draft) => JSON.stringify({
  hiddenKing: teamOn(draft, 'hk').name,
  archmother: teamOn(draft, 'am').name,
  settings: draft.settings,
  steps: exportRows(draft),
}, null, 2);

// A CSV cell: wrapped in quotes when it holds a comma or a quote, as a team name can.
const csvCell = (cell) => {
  const text = String(cell);
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

// The finished draft as CSV text: a heading row, then one row per step.
function exportCsv(draft) {
  const rows = exportRows(draft);
  const headings = Object.keys(rows[0]);
  return [headings, ...rows.map((row) => Object.values(row))]
    .map((cells) => cells.map(csvCell).join(','))
    .join('\n');
}

module.exports = {
  SIDES, ORDERS, TIMERS, CLOCKS, DEFAULT_SETTINGS, TEAM_KEYS, WHY_NOT, LOBBY_CODE_MAX_LENGTH,
  otherSide, phasesOf, stepsOf, clocksOf, stepSeconds, startingBankSeconds, minutesText,
  teamOn, drafterName, currentStepIndex, currentStep, draftedSteps, openHeroes, timeRunsOutAt,
  secondsIntoStep, isCaptainIn, turnProblem, isScrimDraft, sendProblem, approvalProblem,
  createDraft, getDraft, deleteDraft, deleteMatchDrafts, changeDraft,
  setSetting, setTimes, markRequested, flipForSides, answerRequest, markReady, startSolo, startStepClock,
  lockIn, lockInRandom, markRedrafted, setPosts, setLobbyCode, approveDraft, denyDraft,
  exportJson, exportCsv,
};
