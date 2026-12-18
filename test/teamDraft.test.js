// Run: node --test. /team-draft: the draft orders, the coin flip, the timers, lock ins, the exports,
// the lobby code of a scrim draft, an organizer's answer to a match draft, and whole drafts played
// through the command and the buttons.
// Throwaway data folder, never the live data/.
process.env.DATA_DIR = require('node:fs').mkdtempSync(
  require('node:path').join(require('node:os').tmpdir(), 'fairfax-test-'),
);
const test = require('./group')(__filename);
const assert = require('node:assert');
const tournaments = require('../src/utils/server/tournaments');
const tournamentPlay = require('../src/utils/server/tournamentPlay');
const { readyMatchesOf } = require('../src/utils/server/teamOptions');
const teamDraft = require('../src/utils/server/teamDraft');
const views = require('../src/utils/server/teamDraftViews');
const { renderTimerGif } = require('../src/utils/server/draftCard');
const [draftRoute] = require('../src/components/teamDraft');
const draftCommand = require('../src/commands/general/team-draft');

const HOUR_MS = 3_600_000;
const STATLOCKER_3_BANS = [
  'hk ban', 'am ban', 'hk ban', 'am ban',
  'hk pick', 'am pick', 'am pick', 'hk pick', 'am pick', 'hk pick',
  'am ban', 'hk ban',
  'am pick', 'hk pick', 'hk pick', 'am pick', 'hk pick', 'am pick',
];
const stepNames = (settings) => teamDraft.stepsOf(settings).map((step) => `${step.side} ${step.action}`);
const countOf = (steps, side, action) => steps
  .filter((step) => step.side === side && step.action === action)
  .length;

// A saved draft between two teams, already at the Ready card with the challenger as Hidden King.
async function readyDraft(settings = teamDraft.DEFAULT_SETTINGS) {
  const draft = await teamDraft.createDraft({
    guildId: 'test-guild',
    tournamentId: 'none',
    challenger: { teamId: 'day', name: 'Day Shift', captainId: 'dayCaptain' },
    opponent: { teamId: 'night', name: 'Night, Shift', captainId: 'nightCaptain' },
  }, settings);
  const flipped = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.flipForSides(savedDraft, () => 0),
  );
  return flipped.draft;
}

// The same draft once both Captains pressed Ready at `startedAt`.
async function runningDraft(settings, startedAt = 0) {
  const draft = await readyDraft(settings);
  await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.markReady(savedDraft, 'dayCaptain', startedAt),
  );
  const started = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.markReady(savedDraft, 'nightCaptain', startedAt),
  );
  return started.draft;
}

// The Captain whose turn it is in the draft.
const captainToMove = (draft) => teamDraft.teamOn(draft, teamDraft.currentStep(draft).side).captainId;

test('the orders: Statlocker’s 18 steps, mirrored for Archmother First Pick, and 2 Bans', () => {
  assert.deepStrictEqual(stepNames(teamDraft.DEFAULT_SETTINGS), STATLOCKER_3_BANS);
  const otherSideOf = { hk: 'am', am: 'hk' };
  const mirrored = STATLOCKER_3_BANS.map((name) => name.replace(/^(hk|am)/, (side) => otherSideOf[side]));
  assert.deepStrictEqual(stepNames({ ...teamDraft.DEFAULT_SETTINGS, firstPick: 'am' }), mirrored);
  const twoBanSteps = teamDraft.stepsOf({ ...teamDraft.DEFAULT_SETTINGS, order: 'bans2' });
  assert.strictEqual(twoBanSteps.length, 16);
  for (const side of ['hk', 'am']) {
    assert.strictEqual(countOf(twoBanSteps, side, 'ban'), 2);
    assert.strictEqual(countOf(twoBanSteps, side, 'pick'), 6);
  }
});

test('the coin flip: 0 and 1 give each side, and the real one is even', () => {
  const sidesFor = (coin) => {
    const draft = { challenger: {}, opponent: {} };
    teamDraft.flipForSides(draft, () => coin);
    return draft.sides;
  };
  assert.deepStrictEqual(sidesFor(0), { hk: 'challenger', am: 'opponent' });
  assert.deepStrictEqual(sidesFor(1), { am: 'challenger', hk: 'opponent' });
  let challengerAsHiddenKing = 0;
  for (let flipIndex = 0; flipIndex < 4000; flipIndex++) {
    const draft = {};
    teamDraft.flipForSides(draft);
    if (draft.sides.hk === 'challenger') challengerAsHiddenKing += 1;
  }
  // 2000 expected; 150 either way is more than 4 standard deviations
  assert.ok(Math.abs(challengerAsHiddenKing - 2000) < 150, `${challengerAsHiddenKing} of 4000`);
});

test('Set Times: only whole numbers inside the range of the clocks the timer uses', async () => {
  const draft = await teamDraft.createDraft({ challenger: {}, opponent: {} });
  const setTimes = (typedTimes) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.setTimes(savedDraft, typedTimes),
  );
  const good = await setTimes({ perStepSeconds: '45', reserveSeconds: '0' });
  assert.ok(good.ok);
  assert.strictEqual(good.draft.settings.perStepSeconds, 45);
  assert.strictEqual(good.draft.settings.reserveSeconds, 0);
  for (const badStepTime of ['9', '121', '', '30.5', 'abc', '-30']) {
    const bad = await setTimes({ perStepSeconds: badStepTime, reserveSeconds: '60' });
    assert.deepStrictEqual([bad.ok, bad.reason, bad.clock], [false, 'badTime', 'perStepSeconds'], badStepTime);
  }
  assert.match(views.badTimeText('perStepSeconds'), /\*\*Per Step\*\* takes \*\*10\*\* to \*\*120\*\* seconds/);
});

test('answering and Ready: only the other Captain answers, and the draft starts once both are ready', async () => {
  const draft = await teamDraft.createDraft({
    challenger: { captainId: 'dayCaptain' }, opponent: { captainId: 'nightCaptain' },
  });
  const noCodeYet = await teamDraft.changeDraft(draft.id, teamDraft.markRequested);
  assert.strictEqual(noCodeYet.reason, 'noLobbyCode', 'a scrim draft needs its lobby code first');
  const typeCode = (typedCode) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.setLobbyCode(savedDraft, typedCode),
  );
  assert.strictEqual((await typeCode('   ')).reason, 'noLobbyCode');
  assert.strictEqual((await typeCode('  ABC12 ')).draft.lobbyCode, 'ABC12');
  await teamDraft.changeDraft(draft.id, teamDraft.markRequested);
  const answer = (userId) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.answerRequest(savedDraft, userId, true, () => 1),
  );
  assert.strictEqual((await answer('dayCaptain')).reason, 'notAsked');
  assert.strictEqual((await answer('nightCaptain')).draft.status, 'ready');
  const ready = (userId) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.markReady(savedDraft, userId, 5000),
  );
  assert.strictEqual((await ready('stranger')).reason, 'notCaptain');
  assert.strictEqual((await ready('dayCaptain')).draft.status, 'ready');
  assert.strictEqual((await ready('dayCaptain')).reason, 'alreadyReady');
  const started = (await ready('nightCaptain')).draft;
  assert.strictEqual(started.status, 'drafting');
  assert.deepStrictEqual(started.bankSeconds, { hk: 120, am: 120 });
  assert.strictEqual(started.stepStartedAt, 5000);
});

test('lock ins: turns, taken heroes, the Reserve, and the last step finishes the draft', async () => {
  const draft = await runningDraft(teamDraft.DEFAULT_SETTINGS);
  const lock = (userId, heroSlug, now) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.lockIn(savedDraft, userId, heroSlug, now),
  );
  assert.strictEqual((await lock('nightCaptain', 'abrams', 1000)).reason, 'notYourTurn');
  // 20 seconds is inside the step's own 30: the Reserve is untouched
  assert.deepStrictEqual((await lock('dayCaptain', 'abrams', 20_000)).draft.bankSeconds, { hk: 120, am: 120 });
  assert.strictEqual((await lock('nightCaptain', 'abrams', 21_000)).reason, 'heroTaken');
  // 40 seconds on a 30 second step takes 10 from Archmother's Reserve
  const slowLock = await lock('nightCaptain', 'haze', 60_000);
  assert.deepStrictEqual(slowLock.draft.bankSeconds, { hk: 120, am: 110 });
  assert.strictEqual(teamDraft.timeRunsOutAt(slowLock.draft), 60_000 + (30 + 120) * 1000);

  let current = slowLock.draft;
  while (current.status === 'drafting') {
    const nextHero = teamDraft.openHeroes(current)[0].slug;
    current = (await lock(captainToMove(current), nextHero, current.stepStartedAt + 1000)).draft;
  }
  assert.strictEqual(current.status, 'finished');
  assert.strictEqual(current.heroes.length, 18);
  assert.strictEqual(new Set(current.heroes).size, 18);
});

test('time running out: a random open hero is locked in, once, and the Reserve is spent', async () => {
  const draft = await runningDraft(teamDraft.DEFAULT_SETTINGS);
  const timeOut = (stepIndex) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.lockInRandom(savedDraft, stepIndex, 152_000, () => 3),
  );
  const timedOut = await timeOut(0);
  assert.deepStrictEqual(timedOut.draft.heroes, [teamDraft.openHeroes(draft)[3].slug]);
  assert.strictEqual(timedOut.draft.bankSeconds.hk, 0);
  assert.strictEqual((await timeOut(0)).reason, 'gone');

  const roundDraft = await runningDraft({ ...teamDraft.DEFAULT_SETTINGS, timer: 'round' });
  assert.strictEqual(teamDraft.timeRunsOutAt(roundDraft), 30_000);
  const durationDraft = await runningDraft({ ...teamDraft.DEFAULT_SETTINGS, timer: 'duration' });
  assert.strictEqual(teamDraft.timeRunsOutAt(durationDraft), 600_000);
});

test('a countdown redrawn mid-step starts at the time left, and past the end it still draws', async () => {
  const draft = await runningDraft({ ...teamDraft.DEFAULT_SETTINGS, timer: 'round' }, 60_000);
  assert.strictEqual(teamDraft.secondsIntoStep(draft, 60_000 + 12_900), 12);
  const wholeCountdown = renderTimerGif(draft);
  const lateCountdown = renderTimerGif(draft, 20);
  const finishedCountdown = renderTimerGif(draft, 999);
  assert.ok(lateCountdown.length < wholeCountdown.length, '20 seconds in has fewer frames');
  assert.ok(finishedCountdown.length > 0 && finishedCountdown.length < lateCountdown.length);
});

test('an organizer answers a finished match draft once: Approve needs a lobby code', async () => {
  const draft = await teamDraft.createDraft({
    matchId: 'R1-1',
    matchTitle: 'Match R1-1, Final',
    challenger: { captainId: 'dayCaptain' },
    opponent: { captainId: 'nightCaptain' },
  });
  const approve = (typedCode) => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.approveDraft(savedDraft, 'organizer', typedCode),
  );
  const deny = () => teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.denyDraft(savedDraft, 'organizer'),
  );
  assert.strictEqual(teamDraft.sendProblem(draft), null, 'a match draft is sent with no lobby code');
  assert.strictEqual((await approve('LOBBY9')).reason, 'gone', 'not finished yet');
  await teamDraft.changeDraft(draft.id, (savedDraft) => {
    savedDraft.status = 'finished';
    return { ok: true };
  });
  assert.strictEqual((await approve('  ')).reason, 'noLobbyCode');
  assert.deepStrictEqual((await deny()).draft.approval, { isApproved: false, organizerId: 'organizer' });
  assert.strictEqual((await approve('LOBBY9')).reason, 'answered');
  assert.strictEqual((await deny()).reason, 'answered');
});

test('the exports: one row per step, and a team name with a comma is quoted', async () => {
  let draft = await runningDraft(teamDraft.DEFAULT_SETTINGS);
  while (draft.status === 'drafting') {
    const nextHero = teamDraft.openHeroes(draft)[0].slug;
    draft = (await teamDraft.changeDraft(
      draft.id,
      (savedDraft) => teamDraft.lockIn(savedDraft, captainToMove(savedDraft), nextHero, 1000),
    )).draft;
  }
  const csvLines = teamDraft.exportCsv(draft).split('\n');
  assert.strictEqual(csvLines.length, 19);
  assert.strictEqual(csvLines[0], 'step,action,side,team,hero');
  assert.strictEqual(csvLines[1], '1,ban,Hidden King,Day Shift,Abrams');
  assert.strictEqual(csvLines[2], '2,ban,Archmother,"Night, Shift",Apollo');
  const exported = JSON.parse(teamDraft.exportJson(draft));
  assert.strictEqual(exported.hiddenKing, 'Day Shift');
  assert.strictEqual(exported.steps.length, 18);
  assert.deepStrictEqual(exported.steps[4], {
    step: 5, action: 'pick', side: 'Hidden King', team: 'Day Shift', hero: 'Billy',
  });
});

test('the hero dropdowns: taken heroes are left out and no dropdown is over 25', async () => {
  const draft = await runningDraft(teamDraft.DEFAULT_SETTINGS);
  const guild = { emojis: { cache: { find: () => undefined } } };
  const optionSlugs = (rows) => rows
    .flatMap((actionRow) => actionRow.toJSON().components)
    .flatMap((component) => component.options ?? [])
    .map((option) => option.value);
  assert.strictEqual(optionSlugs(views.pickerRows(draft, guild)).length, 44);
  const taken = { ...draft, heroes: ['abrams', 'yamato'] };
  const rows = views.pickerRows(taken, guild, 'haze');
  assert.ok(!optionSlugs(rows).includes('abrams') && !optionSlugs(rows).includes('yamato'));
  const components = rows.flatMap((actionRow) => actionRow.toJSON().components);
  for (const component of components) {
    assert.ok((component.options ?? []).length <= 25);
    assert.ok(component.custom_id.length <= 100);
  }
  const lockButton = components.at(-1);
  assert.deepStrictEqual([lockButton.label, lockButton.custom_id], ['Ban Haze', `team_draft:${draft.id}:lock:haze`]);
  const idleButton = views.pickerRows(taken, guild).at(-1).toJSON().components[0];
  assert.deepStrictEqual([idleButton.label, idleButton.disabled], ['Select a Hero to Ban', true]);
});

// A stand-in channel that remembers what was sent to it and each edit of a message in it.
function fakeChannel(channelId) {
  const channel = {
    id: channelId,
    sent: [],
    edits: [],
    send: async (payload) => {
      channel.sent.push(payload);
      return { id: `${channelId}-message-${channel.sent.length}`, channelId };
    },
    messages: { edit: async (messageId, payload) => channel.edits.push({ messageId, payload }) },
  };
  return channel;
}

// A stand-in server with a sign-up channel, the organizers' review channel and one channel per team.
function fakeGuild() {
  const channelIds = ['signup', 'review', 'day-channel', 'night-channel'];
  const channels = new Map(channelIds.map((channelId) => [channelId, fakeChannel(channelId)]));
  return { id: 'test-guild', channels: { cache: channels }, emojis: { cache: { find: () => undefined } } };
}

// A stand-in command, click, dropdown choice or pop-up by `userId`. What the Bot answered is kept in
// `answers`. `isOrganizer` gives the member Manage Server, which makes them an organizer.
function act(
  guild,
  userId,
  { customId, values, typed = {}, options = {}, channelId = 'elsewhere', isOrganizer = false } = {},
) {
  const answers = [];
  const record = async (payload) => answers.push(payload);
  return {
    guild,
    guildId: guild.id,
    channelId,
    customId,
    values,
    answers,
    user: { id: userId, toString: () => `<@${userId}>` },
    memberPermissions: { has: () => isOrganizer },
    options: { getString: (optionName) => options[optionName] ?? null },
    fields: { getTextInputValue: (inputId) => typed[inputId] },
    isButton: () => !values,
    isStringSelectMenu: () => Boolean(values),
    isModalSubmit: () => false,
    reply: record,
    update: record,
    editReply: record,
    followUp: record,
    showModal: record,
    deferUpdate: async () => {},
  };
}

// The text of the Bot's last answer to an interaction: its embed's description.
const lastAnswerText = (interaction) => interaction.answers.at(-1).embeds[0].toJSON().description;
// The custom ids of the buttons and dropdowns in a message payload.
const customIdsIn = (payload) => payload.components
  .flatMap((actionRow) => actionRow.toJSON().components)
  .map((component) => component.custom_id);

// Makes a running tournament with two one-player teams that each have their own channel. Returns its
// teams by name.
async function makeTournamentWithTwoTeams() {
  const now = Date.now();
  const made = await tournaments.createTournament('test-guild', {
    name: 'Draft Cup',
    format: 'single',
    seeding: 'staff',
    teamSize: 1,
    teamCap: 8,
    closesAt: now + HOUR_MS,
    reviewChannelId: 'review',
    signupChannelId: 'signup',
    createdBy: 'organizer',
  }, now);
  const teamsByName = {};
  for (const [teamName, captainId, textId] of [
    ['Day Shift', 'dayCaptain', 'day-channel'],
    ['Night Shift', 'nightCaptain', 'night-channel'],
  ]) {
    const { team } = await tournaments.addTeam(made.tournament.id, { name: teamName, captainId }, now);
    await tournaments.editTeam(made.tournament.id, team.id, (savedTeam) => { savedTeam.textId = textId; });
    teamsByName[teamName] = team;
  }
  return teamsByName;
}

// The one tournament every check below shares, made on first use: a member in two tournaments would
// have to say which one a command is for.
let sharedTeams;
const tournamentWithTwoTeams = () => (sharedTeams ??= makeTournamentWithTwoTeams());

test('a whole draft in Discord: the command, the request, Ready, 18 lock ins, the final draft', async () => {
  const guild = fakeGuild();
  const dayChannel = guild.channels.cache.get('day-channel');
  const nightChannel = guild.channels.cache.get('night-channel');
  const teamsByName = await tournamentWithTwoTeams();
  const press = async (userId, customId, extra = {}) => {
    const interaction = act(guild, userId, { customId, ...extra });
    await draftRoute.execute(interaction);
    return interaction;
  };

  const notCaptain = act(guild, 'stranger', { options: { team: teamsByName['Night Shift'].id } });
  await draftCommand.execute(notCaptain);
  assert.match(lastAnswerText(notCaptain), /not on a team/);

  const command = act(guild, 'dayCaptain', { options: { team: teamsByName['Night Shift'].id } });
  await draftCommand.execute(command);
  const setupMenu = command.answers[0];
  assert.strictEqual(setupMenu.embeds[0].toJSON().title, 'Draft Against Night Shift');
  const draftId = customIdsIn(setupMenu)[0].split(':')[1];
  const idOf = (action) => `team_draft:${draftId}:${action}`;

  const roundTimer = await press('dayCaptain', idOf('timer:round'));
  assert.deepStrictEqual(
    roundTimer.answers[0].embeds[0].toJSON().fields.map((field) => field.name),
    ['Order', 'First Pick', 'Timer', 'Per Step', 'Lobby Code'],
  );
  await press('dayCaptain', idOf('order'), { values: ['bans3'] });
  assert.match(lastAnswerText(await press('dayCaptain', idOf('send'))), /Set the \*\*Lobby Code\*\* first/);
  const coded = await press('dayCaptain', idOf('codePopup'), { typed: { lobbyCode: 'ABC12' } });
  assert.strictEqual(coded.answers[0].embeds[0].toJSON().fields.at(-1).value, '**ABC12**');
  const sent = await press('dayCaptain', idOf('send'));
  assert.match(lastAnswerText(sent), /^Your Draft Request was successfully delivered\.\nPlease wait for \*\*Night Shift\*\*/);
  const request = nightChannel.sent[0];
  assert.strictEqual(request.content, '<@nightCaptain>');
  assert.strictEqual(request.embeds[0].toJSON().title, 'Draft Request from Day Shift');

  assert.match(lastAnswerText(await press('dayCaptain', idOf('accept'))), /other team's Captain/);
  const accepted = await press('nightCaptain', idOf('accept'));
  assert.match(lastAnswerText(accepted), /\*\*Night Shift\*\* accepted \*\*Day Shift\*\*'s Draft Request/);
  const readyCard = dayChannel.sent[0];
  assert.strictEqual(readyCard.content, '<@dayCaptain>');
  assert.deepStrictEqual(
    readyCard.embeds[0].toJSON().fields.map((field) => field.name),
    ['Hidden King', 'Archmother', 'First Pick', 'Lobby Code', 'Waiting For'],
  );
  assert.strictEqual(nightChannel.sent.length, 2);

  await press('dayCaptain', idOf('ready'));
  assert.strictEqual(dayChannel.edits.at(-1).payload.embeds[0].toJSON().fields.at(-1).value, '<@nightCaptain>');
  await press('nightCaptain', idOf('ready'));

  let draft = await teamDraft.getDraft(draftId);
  assert.strictEqual(draft.status, 'drafting');
  const channelOf = (captainId) => (captainId === 'dayCaptain' ? dayChannel : nightChannel);
  const firstCaptain = captainToMove(draft);
  const waitingCaptain = firstCaptain === 'dayCaptain' ? 'nightCaptain' : 'dayCaptain';
  const firstBoard = channelOf(firstCaptain).edits.at(-1).payload;
  assert.deepStrictEqual(firstBoard.files.map((file) => file.name), ['draft-board.jpg', 'draft-timer.gif']);
  assert.strictEqual(firstBoard.components.length, 3);
  assert.strictEqual(channelOf(waitingCaptain).edits.at(-1).payload.components.length, 0);

  const outOfTurn = await press(waitingCaptain, idOf('hero:0'), { values: ['abrams'] });
  assert.match(lastAnswerText(outOfTurn), /other team's turn/);
  const chosen = await press(firstCaptain, idOf('hero:0'), { values: ['abrams'] });
  assert.ok(customIdsIn(chosen.answers[0]).includes(idOf('lock:abrams')));
  assert.deepStrictEqual(
    chosen.answers[0].files.map((file) => file.name),
    ['draft-board.jpg', 'draft-timer.gif'],
    'choosing a hero redraws the countdown, or Discord plays the old one from its start',
  );

  while (draft.status === 'drafting') {
    await press(captainToMove(draft), idOf(`lock:${teamDraft.openHeroes(draft)[0].slug}`));
    draft = await teamDraft.getDraft(draftId);
  }
  for (const channel of [dayChannel, nightChannel]) {
    const finalCard = channel.edits.at(-1).payload;
    assert.deepStrictEqual(customIdsIn(finalCard), [idOf('again'), idOf('export:json'), idOf('export:csv')]);
    assert.deepStrictEqual(finalCard.files.map((file) => file.name), ['draft-board.jpg']);
    assert.deepStrictEqual(finalCard.attachments, []);
    assert.strictEqual(finalCard.embeds[0].toJSON().fields.at(-1).value, '**ABC12**');
  }
  assert.strictEqual(guild.channels.cache.get('review').sent.length, 0, 'a scrim draft needs no organizer');

  const exported = await press('stranger', idOf('export:csv'));
  assert.strictEqual(exported.answers[0].files[0].name, `draft-${draftId}.csv`);
  assert.match(lastAnswerText(await press('stranger', idOf('again'))), /Only the team's Captain/);
  await press('nightCaptain', idOf('again'));
  assert.strictEqual(dayChannel.sent.length, 2);
  const againFields = dayChannel.sent[1].embeds[0].toJSON().fields;
  assert.strictEqual(againFields.find((field) => field.name === 'Lobby Code').value, '**ABC12**');
  assert.match(lastAnswerText(await press('dayCaptain', idOf('again'))), /already started again/);
});

test('a Solo draft: no team needed, one member drafts both sides in one private message', async () => {
  const guild = fakeGuild();
  const command = act(guild, 'soloMember');
  await draftCommand.execute(command);
  const setupMenu = command.answers[0];
  assert.strictEqual(setupMenu.embeds[0].toJSON().title, 'Solo Draft');
  const draftId = customIdsIn(setupMenu)[0].split(':')[1];
  const idOf = (action) => `team_draft:${draftId}:${action}`;
  assert.ok(customIdsIn(setupMenu).includes(idOf('start')) && !customIdsIn(setupMenu).includes(idOf('send')));
  const press = async (userId, customId, extra = {}) => {
    const interaction = act(guild, userId, { customId, ...extra });
    await draftRoute.execute(interaction);
    return interaction;
  };

  const started = await press('soloMember', idOf('start'));
  const firstBoard = started.answers.at(-1);
  assert.strictEqual(firstBoard.embeds[0].toJSON().title, 'Solo Draft');
  assert.match(firstBoard.embeds[0].toJSON().description, /^\*\*(Hidden King|Archmother)\*\* is banning\.$/);
  assert.strictEqual(firstBoard.components.length, 3);
  for (const channel of guild.channels.cache.values()) assert.strictEqual(channel.sent.length, 0);

  const outsider = await press('stranger', idOf('lock:abrams'));
  assert.match(lastAnswerText(outsider), /other team's turn/);

  let draft = await teamDraft.getDraft(draftId);
  let lastLock = started;
  while (draft.status === 'drafting') {
    lastLock = await press('soloMember', idOf(`lock:${teamDraft.openHeroes(draft)[0].slug}`));
    draft = await teamDraft.getDraft(draftId);
  }
  const finalCard = lastLock.answers.at(-1);
  assert.deepStrictEqual(finalCard.embeds[0].toJSON().fields.map((field) => field.name), ['Hidden King', 'Archmother']);
  assert.deepStrictEqual(customIdsIn(finalCard), [idOf('again'), idOf('export:json'), idOf('export:csv')]);

  const again = await press('soloMember', idOf('again'));
  const newBoard = again.answers.at(-1);
  assert.strictEqual(newBoard.embeds[0].toJSON().title, 'Solo Draft');
  assert.notStrictEqual(customIdsIn(newBoard)[0].split(':')[1], draftId);
});

// Verifies both Captains of the shared tournament, closes its sign-ups and makes its bracket: one
// match between the two teams. Returns the saved tournament.
async function startSharedBracket() {
  const teamsByName = await tournamentWithTwoTeams();
  const [tournament] = await tournaments.running('test-guild');
  for (const team of Object.values(teamsByName)) {
    await tournaments.editTeam(tournament.id, team.id, (savedTeam) => {
      savedTeam.members[team.captainId].status = 'approved';
    });
  }
  await tournamentPlay.closeNow(tournament.id);
  const started = await tournamentPlay.start(tournament.id);
  assert.ok(started.ok, 'the bracket is made');
  return started.t;
}

// This check makes the shared tournament's bracket. A scrim draft works the same with or without one.
test('a match draft: picked by its match, and an organizer approves the final draft with a lobby code', async () => {
  const guild = fakeGuild();
  const reviewChannel = guild.channels.cache.get('review');
  const teamChannels = ['day-channel', 'night-channel'].map((channelId) => guild.channels.cache.get(channelId));
  const tournament = await startSharedBracket();
  const dayTeam = tournaments.teamOf(tournament, 'dayCaptain');
  const [{ matchId }] = readyMatchesOf(tournament, dayTeam);
  const press = async (userId, customId, extra = {}) => {
    const interaction = act(guild, userId, { customId, ...extra });
    await draftRoute.execute(interaction);
    return interaction;
  };

  const wrongMatch = act(guild, 'dayCaptain', { options: { match: 'nope' } });
  await draftCommand.execute(wrongMatch);
  assert.match(lastAnswerText(wrongMatch), /no match with that code/);
  const wrongTeam = act(guild, 'dayCaptain', { options: { match: matchId, team: dayTeam.id } });
  await draftCommand.execute(wrongTeam);
  assert.match(lastAnswerText(wrongTeam), /not in that match/);

  const command = act(guild, 'dayCaptain', { options: { match: matchId.toLowerCase() } });
  await draftCommand.execute(command);
  const setupMenu = command.answers[0];
  const draftId = customIdsIn(setupMenu)[0].split(':')[1];
  const idOf = (action) => `team_draft:${draftId}:${action}`;
  assert.strictEqual(setupMenu.embeds[0].toJSON().title, 'Draft Against Night Shift');
  assert.ok(setupMenu.embeds[0].toJSON().fields.some((field) => field.name === 'Match'));
  assert.ok(!customIdsIn(setupMenu).includes(idOf('code')), 'a match draft has no Set Lobby Code');

  await press('dayCaptain', idOf('send'));
  await press('nightCaptain', idOf('accept'));
  await press('dayCaptain', idOf('ready'));
  await press('nightCaptain', idOf('ready'));
  let draft = await teamDraft.getDraft(draftId);
  while (draft.status === 'drafting') {
    await press(captainToMove(draft), idOf(`lock:${teamDraft.openHeroes(draft)[0].slug}`));
    draft = await teamDraft.getDraft(draftId);
  }
  const lobbyCodeOn = (payload) => payload.embeds[0].toJSON().fields
    .find((field) => field.name === 'Lobby Code').value;
  for (const channel of teamChannels) {
    assert.match(lobbyCodeOn(channel.edits.at(-1).payload), /once the finished draft is approved/);
  }
  assert.strictEqual(reviewChannel.sent.length, 1);
  const approvalCard = reviewChannel.sent[0];
  assert.match(approvalCard.embeds[0].toJSON().title, /^Draft to Approve: /);
  assert.deepStrictEqual(customIdsIn(approvalCard), [idOf('approve'), idOf('deny')]);

  assert.match(lastAnswerText(await press('dayCaptain', idOf('approve'))), /Only tournament organizers/);
  assert.match(lastAnswerText(await press('dayCaptain', idOf('deny'))), /Only tournament organizers/);
  const popup = await press('organizer', idOf('approve'), { isOrganizer: true });
  assert.strictEqual(popup.answers[0].toJSON().custom_id, idOf('approvePopup'));
  const approved = await press('organizer', idOf('approvePopup'), {
    isOrganizer: true, typed: { lobbyCode: ' LOBBY9 ' },
  });
  const answeredCard = approved.answers.at(-1);
  assert.match(answeredCard.embeds[0].toJSON().title, /^Draft Approved: /);
  assert.match(answeredCard.embeds[0].toJSON().description, /^Approved by <@organizer>/);
  assert.deepStrictEqual(answeredCard.components, []);
  for (const channel of teamChannels) {
    assert.strictEqual(lobbyCodeOn(channel.edits.at(-1).payload), '**LOBBY9**');
    assert.match(channel.sent.at(-1).embeds[0].toJSON().description, /Lobby Code: \*\*LOBBY9\*\*/);
  }
  const again = await press('organizer', idOf('deny'), { isOrganizer: true });
  assert.match(lastAnswerText(again), /already answered/);
});

test('Decline and Cancel Draft: the draft is deleted and both teams are told', async () => {
  const guild = fakeGuild();
  const dayChannel = guild.channels.cache.get('day-channel');
  const nightChannel = guild.channels.cache.get('night-channel');
  const teamsByName = await tournamentWithTwoTeams();
  const start = async () => {
    const command = act(guild, 'dayCaptain', {
      options: { team: teamsByName['Night Shift'].id }, channelId: 'day-channel',
    });
    await draftCommand.execute(command);
    const draftId = customIdsIn(command.answers[0])[0].split(':')[1];
    const typeCode = act(guild, 'dayCaptain', {
      customId: `team_draft:${draftId}:codePopup`, typed: { lobbyCode: 'ABC12' },
    });
    await draftRoute.execute(typeCode);
    return draftId;
  };
  const press = async (userId, customId) => {
    const interaction = act(guild, userId, { customId });
    await draftRoute.execute(interaction);
    return interaction;
  };

  const declinedId = await start();
  await press('dayCaptain', `team_draft:${declinedId}:send`);
  const declined = await press('nightCaptain', `team_draft:${declinedId}:decline`);
  assert.match(lastAnswerText(declined), /\*\*Night Shift\*\* declined \*\*Day Shift\*\*'s Draft Request/);
  assert.match(dayChannel.sent.at(-1).embeds[0].toJSON().description, /declined your Draft Request/);
  assert.strictEqual(await teamDraft.getDraft(declinedId), null);
  assert.match(lastAnswerText(await press('nightCaptain', `team_draft:${declinedId}:accept`)), /That draft is gone/);

  const cancelledId = await start();
  await press('dayCaptain', `team_draft:${cancelledId}:send`);
  await press('nightCaptain', `team_draft:${cancelledId}:accept`);
  assert.match(lastAnswerText(await press('stranger', `team_draft:${cancelledId}:stop`)), /Only the team's Captain/);
  await press('dayCaptain', `team_draft:${cancelledId}:stop`);
  for (const channel of [dayChannel, nightChannel]) {
    const lastEdit = channel.edits.at(-1).payload.embeds[0].toJSON();
    assert.strictEqual(lastEdit.description, '<@dayCaptain> cancelled the draft.');
  }
  assert.strictEqual(await teamDraft.getDraft(cancelledId), null);
});
